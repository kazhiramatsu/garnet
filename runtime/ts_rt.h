/* ts_rt — lightweight JS runtime for the TS->C AOT compiler.
 *
 * Value representation (docs/unmasked_pointers_design.md; the definitions
 * between the "value representation definitions" markers below): a 64-bit
 * word. A number's word is its double's bits exclusive-or a constant that
 * moves the quiet NaNs with the sign bit set (top 16 bits 0xFFF8 to 0xFFFF)
 * to the top-16 values 0 to 7, which the other values take as selectors:
 *
 *   bits 63..48 : selector 0..6 (object, string, function, bool, undefined, null, short string)
 *   bits 47..0  : 48-bit payload (immediate, cell address, a short string's bytes)
 *
 * An object's word is its address. Only the NaNs that would land on a
 * selector are canonicalized.
 *
 * The AOT compiler emits direct struct/field/vtable code for the typed, stable,
 * non-escaping parts of the program and only falls back to these tagged Values
 * and the generic object model for `any`/dynamic/escaping parts. The runtime is
 * deliberately small because escape + type + devirt analysis remove most of the
 * work before codegen.
 */
#ifndef TS_RT_H
#define TS_RT_H
#include <stdint.h>
#include <limits.h>
#include <stddef.h>
#include <string.h>
#include <stdlib.h>
#include <stdio.h>
#include <math.h>
#include <time.h>
#include <setjmp.h>
#include "json_core.h"

/* JS exceptions do not manage the host thread's signal mask. Darwin's setjmp
   queries that mask with a syscall even on the non-throwing path. Keep the
   no-mask save/restore pair together; embedders can request the POSIX behavior. */
#if defined(__APPLE__) && !defined(TSAOT_PRESERVE_SIGNAL_MASK)
#define ts_setjmp(buf) _setjmp(buf)
#define ts_longjmp(buf, value) _longjmp(buf, value)
#else
#define ts_setjmp(buf) setjmp(buf)
#define ts_longjmp(buf, value) longjmp(buf, value)
#endif
/* A stack cell of a function with a setjmp is in use from its declaration. The C compiler's stack
   coloring starts a slot's lifetime at its first use and has no edge for the longjmp, so a cell first
   touched in a try body and one first touched in its catch body look disjoint and share a slot: a
   closure made in the try and called after the catch ran the catch's. The cells' initializers were
   the use at the entry (Session 371), until a ThinLTO link removed them as the dead stores they are
   and the cells shared a slot again (`exceptions/closures_in_try_and_catch` in a unit build, a fault;
   Session 373). This reads the cell's address where it is declared, in a way no pass sees through. */
#if defined(__GNUC__) || defined(__clang__)
#define TS_STACK_CELL_LIVE(x) __asm__ __volatile__("" : : "r"((void*)&(x)) : "memory")
#else
#define TS_STACK_CELL_LIVE(x) ((void)&(x))
#endif

#ifdef __has_attribute
#if __has_attribute(preserve_most)
#define TS_RT_PRESERVE_MOST __attribute__((preserve_most))
#endif
#endif
#ifndef TS_RT_PRESERVE_MOST
#define TS_RT_PRESERVE_MOST
#endif

#if defined(__GNUC__) || defined(__clang__)
#define TS_RT_ALWAYS_INLINE static inline __attribute__((always_inline))
#define TS_RT_LIKELY(x) __builtin_expect(!!(x), 1)
#define TS_RT_UNLIKELY(x) __builtin_expect(!!(x), 0)
#define TS_RT_NORETURN __attribute__((noreturn, cold))
#define TS_RT_SLOW_CALL __attribute__((noinline)) TS_RT_PRESERVE_MOST
#define TS_RT_COLD_CALL __attribute__((cold, noinline)) TS_RT_PRESERVE_MOST
#else
#define TS_RT_ALWAYS_INLINE static inline
#define TS_RT_LIKELY(x) (x)
#define TS_RT_UNLIKELY(x) (x)
#define TS_RT_NORETURN _Noreturn
#define TS_RT_SLOW_CALL
#define TS_RT_COLD_CALL
#endif
/* TS_RT_NORETURN: a function that throws whatever it is given (ts_throw leaves by longjmp, or ends the process
   when nothing catches). Generated code calls these on the failing side of a guard, at every store to a field
   among others; a C compiler that takes the call to come back keeps every value that is live after the guard
   in a callee-saved register across it, and writes the code that goes on from it. Told that it does not, it
   keeps nothing for it and puts the block out of line.
   TS_RT_SLOW_CALL: the out-of-line half of a test generated code makes in line (the write barrier's remembered
   set, an element past an array's capacity, a number that is none), which does come back. Under the ordinary
   convention every value live after such a call sits in a callee-saved register, saved and restored by each
   call of the function whether or not the slow half runs; preserve_most leaves the caller's registers alone
   (all but the arguments' and the result's), so only the slow half pays for what it uses. TS_RT_COLD_CALL: the
   same for a half that is the failing side of a guard (a receiver that is not what its type says). Every
   declaration of such a function must carry the attribute: the convention is part of the call. */

/* The same setting must reach both the runtime and its callers. The older
   slow calls keep their calling convention in both configurations. */
#ifndef TSAOT_COLD_PATHS
#define TSAOT_COLD_PATHS 1
#endif
#if TSAOT_COLD_PATHS
#define TS_RT_PATH_ATTR(attr) attr
#define TS_RT_HOT_BRANCH TS_RT_LIKELY
#define TS_RT_COLD_BRANCH TS_RT_UNLIKELY
#else
#define TS_RT_PATH_ATTR(attr)
#define TS_RT_HOT_BRANCH(x) (x)
#define TS_RT_COLD_BRANCH(x) (x)
#endif

/* A recursion with no way out keeps its calls: a loop has no stack to overflow (docs/exceptions_design.md). */
#if defined(__clang__)
#define TS_NO_TAIL_CALLS __attribute__((disable_tail_calls))
#elif defined(__GNUC__)
#define TS_NO_TAIL_CALLS __attribute__((optimize("no-optimize-sibling-calls")))
#else
#define TS_NO_TAIL_CALLS
#endif

#if defined(TSAOT_USE_MIMALLOC)
#include <mimalloc.h>
#define malloc  mi_malloc
#define calloc  mi_calloc
#define realloc mi_realloc
#define free    mi_free
/* what the C library allocates is not mimalloc's to free (a fault on Linux): these copy with its allocator */
#undef strdup
#undef strndup
#define strdup  mi_strdup
#define strndup mi_strndup
#endif

typedef uint64_t tsv; /* a tagged Value */

/* Threads, slice A1's accessor experiment (docs/threads_design.md): with
   TS_ISO_MODE 1 the per-isolate state the generated code touches is reached
   through a thread-local isolate pointer, with 2 through an isolate block at
   the base of a stack aligned to its size (the stack pointer masked; the
   runtime runs main on such a stack). 0, the default, keeps the globals. */
#ifndef TS_ISO_MODE
#define TS_ISO_MODE 0
#endif
#if TS_ISO_MODE == 0 || TS_ISO_MODE == 1 || TS_ISO_MODE == 3
/* The entry runs on a thread with a large stack (ts_rt.c defines main:
   TSAOT_MAIN_STACK_MB, default 256, 0 for the process's own thread).
   A deep recursion that fits V8's compact frames overflowed the 8 MB main
   thread with the runtime's larger frames. In TS_ISO_MODE 1/3 the trampoline
   also enters the main isolate on that thread before ts_user_main runs. */
#define main ts_user_main
/* declared without a prototype: a plain program's main is `main(void)`, a
   hosted program's takes argc and argv, and either definition is compatible
   with this declaration (the runtime passes both arguments; a `(void)`
   entry ignores them, as isolate mode's entry does) */
int ts_user_main();
#endif
#if TS_ISO_MODE
struct ts_frame_hdr;
struct ts_gc_pclass;
struct ts_alloc_site;
struct ts_short_key_entry;
typedef struct ts_iso {
  struct ts_frame_hdr* frame_top;
  tsv* cur_env;
  int has_proxies, has_callable_proxies, has_bigint, typed_slow, closed_receivers, class_relinked;
  uint32_t class_relink_epoch;
  int regexp_protocol, proto_elements, array_iter_patched, iter_acquired_sync;
  uint32_t ts_class_layout_epoch;
  tsv* globals;
  tsv* class_proto;
  tsv object_proto;
  tsv array_proto;
  tsv function_proto;
  void* ics;
  void* mics;
  struct ts_gc_pclass* cclass;
  struct ts_gc_pclass* cclass_old;
  struct ts_gc_pclass* cclass_sized;
  struct ts_gc_pclass* cclass_old_sized;
  struct ts_alloc_site* alloc_sites;
  void* class_word_cache;
  struct ts_short_key_entry* short_key_cache;
  void* rx_state;
  int pretenure_ctors;
} ts_iso;
#if TS_ISO_MODE == 1
extern __thread ts_iso* ts_iso_cur;
#define TS_ISO() (ts_iso_cur)
void ts_iso_enter(ts_iso* iso);
#elif TS_ISO_MODE == 3
/* Thread-specific data read directly (Darwin arm64): the thread's slot
   array from tpidrro_el0 (its low three bits hold the CPU number) and a
   pthread key's slot, as Go's runtime reaches g on darwin/arm64 and as
   Apple's own libraries read their slots. A thread's isolate never changes
   while it runs, so the read is one asm without memory operands and the
   key is const to every translation unit: the compiler computes the
   isolate once per function, as it would the masked stack pointer. The
   key's storage is defined in assembly (ts_rt.c), written once by a
   constructor before main and verified against pthread_getspecific; no C
   code ever writes it. Two rules follow: a thread sets its slot
   (ts_iso_enter) in a function that contains no TS_ISO() use, and runs its
   body in a function that is not inlined into it, since the compiler may
   move this pure read above any call; and nothing reads TS_ISO() before the
   constructor ran (the key would be 0: slot 0 holds pthread_self). */
#if !(defined(__APPLE__) && defined(__aarch64__))
#error "TS_ISO_MODE 3 reads Darwin's arm64 thread-specific data"
#endif
extern const long ts_iso_key;
static inline __attribute__((always_inline)) ts_iso* ts_iso_get(void){
  ts_iso* p;
  __asm__("mrs %0, tpidrro_el0\n\tand %0, %0, #-8\n\tldr %0, [%0, %1, lsl #3]" : "=&r"(p) : "r"(ts_iso_key));
  return p;
}
#define TS_ISO() (ts_iso_get())
/* a thread's isolate, set before its body runs (the rules above) */
void ts_iso_enter(ts_iso* iso);
#else
#define TS_ISO_STACK_BITS 26
static inline __attribute__((always_inline)) ts_iso* ts_iso_get(void){
  uintptr_t sp;
#if defined(__aarch64__)
  __asm__("mov %0, sp" : "=r"(sp));
#else
  sp = (uintptr_t)__builtin_frame_address(0);
#endif
  return (ts_iso*)(sp & ~(((uintptr_t)1 << TS_ISO_STACK_BITS) - 1));
}
#define TS_ISO() (ts_iso_get())
/* the program's main runs on the isolate's stack (ts_rt.c defines main) */
#define main ts_iso_user_main
#endif
#define g_ts_frame_top (TS_ISO()->frame_top)
#define g_ts_cur_env (TS_ISO()->cur_env)
/* Process-wide monotonic 0->1 protector shadows: read on hot inline fast paths without a
   per-isolate TLS lookup (tpidrro_el0). When 0, no isolate has triggered the feature; when 1,
   the slow path consults isolate-local state for exact isolation. */
extern int g_proto_elements_any;
extern int g_has_bigint_any;
extern int g_has_proxies_any;
extern int g_has_callable_proxies_any;
extern int g_array_iter_patched_any;
extern int g_class_relinked_any;
#define TS_SET_PROT(flag, any_flag) do { (flag) = 1; __atomic_store_n(&(any_flag), 1, __ATOMIC_RELEASE); } while (0)
#ifdef TS_RT_IMPL
#define g_has_proxies (TS_ISO()->has_proxies)
#define g_has_callable_proxies (TS_ISO()->has_callable_proxies)
#define g_has_bigint (TS_ISO()->has_bigint)
#define g_class_relinked (TS_ISO()->class_relinked)
#define g_proto_elements (TS_ISO()->proto_elements)
#define g_array_iter_patched (TS_ISO()->array_iter_patched)
#else
#define g_has_proxies g_has_proxies_any
#define g_has_callable_proxies g_has_callable_proxies_any
#define g_has_bigint g_has_bigint_any
#define g_class_relinked g_class_relinked_any
#define g_proto_elements g_proto_elements_any
#define g_array_iter_patched g_array_iter_patched_any
#endif
#define g_typed_slow (TS_ISO()->typed_slow)
#define g_closed_receivers (TS_ISO()->closed_receivers)
#define g_class_relink_epoch (TS_ISO()->class_relink_epoch)
#define g_regexp_protocol (TS_ISO()->regexp_protocol)
#define g_iter_acquired_sync (TS_ISO()->iter_acquired_sync)
#define g_ts_class_layout_epoch (TS_ISO()->ts_class_layout_epoch)
#define g_object_proto_v (TS_ISO()->object_proto)
#define g_array_proto_v (TS_ISO()->array_proto)
#define g_function_proto_v (TS_ISO()->function_proto)
#define g_cclass (TS_ISO()->cclass)
#define g_cclass_old (TS_ISO()->cclass_old)
#define g_cclass_sized (TS_ISO()->cclass_sized)
#define g_cclass_old_sized (TS_ISO()->cclass_old_sized)
#define g_alloc_sites (TS_ISO()->alloc_sites)
#define g_class_word_cache ((ts_class_word_cache_entry*)(TS_ISO()->class_word_cache))
#define g_ts_short_key_cache (TS_ISO()->short_key_cache)
#define g_pretenure_ctors (TS_ISO()->pretenure_ctors)
void ts_register_iso_hooks(void (*init_fn)(int is_worker), void (*cleanup_fn)(ts_iso* iso));
#else
#define g_proto_elements_any g_proto_elements
#define g_has_bigint_any g_has_bigint
#define g_has_proxies_any g_has_proxies
#define g_has_callable_proxies_any g_has_callable_proxies
#define g_array_iter_patched_any g_array_iter_patched
#define g_class_relinked_any g_class_relinked
#define TS_SET_PROT(flag, any_flag) do { (flag) = 1; } while (0)
#endif

/* value representation definitions: begin (tests/value_rep_gate.sh: what reads a word's bits is between these markers)
 *
 * The value representation (docs/unmasked_pointers_design.md). A value is a 64-bit word: a number, or a
 * selector 0 to 6 in its top 16 bits over a 48-bit payload (an immediate, a cell's address, a short string's
 * bytes); an object's word is its address. A number's word is its double's bits exclusive-or TS_NUM_XOR,
 * which puts the doubles whose top 16 bits are 0xFFF8 to 0xFFFF (quiet NaNs with the sign bit set) on the
 * selectors; ts_num canonicalizes those NaNs to 0x7FF8..., so no number's word reads as a selector. Nothing
 * outside these definitions reads a word's bits (the source gate). Until Session 370 a double was its own
 * bits and the selectors were those NaNs (representation 0, removed in that session: a bisect across the
 * switch builds a commit from before it, and the link guard below refuses objects of the two). */
#define TS_SEL_SHIFT 48
#define TS_PAYLOAD_MASK 0x0000FFFFFFFFFFFFULL
#define TS_NUM_XOR 0xFFF8000000000000ULL
#define TS_TOP16(v) ((uint16_t)((v) >> TS_SEL_SHIFT))
/* A short string is immediate, including the internal markers. Selector 7 is
   reserved for integer slots and must be boxed on the way out of a slot. */
#ifndef TSAOT_SELECTOR_PAIRS
#define TSAOT_SELECTOR_PAIRS 1
#endif
#if TSAOT_SELECTOR_PAIRS
enum {
  TS_SEL_OBJECT = 0, TS_SEL_FUNC = 1, TS_SEL_STRING = 2, TS_SEL_SHORTSTR = 3,
  TS_SEL_UNDEF = 4, TS_SEL_NULL = 5, TS_SEL_BOOL = 6, TS_SEL_INT32 = 7
};
_Static_assert(TS_SEL_OBJECT == 0 && TS_SEL_FUNC == 1 && TS_SEL_STRING == 2 && TS_SEL_SHORTSTR == 3 &&
               TS_SEL_UNDEF == 4 && TS_SEL_NULL == 5 && TS_SEL_BOOL == 6 && TS_SEL_INT32 == 7,
               "selectors form aligned pairs");
#else
enum {
  TS_SEL_OBJECT = 0, TS_SEL_STRING = 1, TS_SEL_FUNC = 2, TS_SEL_BOOL = 3,
  TS_SEL_UNDEF = 4, TS_SEL_NULL = 5, TS_SEL_SHORTSTR = 6, TS_SEL_INT32 = 7
};
#endif
_Static_assert(__BYTE_ORDER__ == __ORDER_LITTLE_ENDIAN__, "an integer slot's store writes the low half of the word at its address");
#ifdef TS_VALUE_CHECK
/* the checking build (docs/unmasked_pointers_design.md): a word that broke an assumption of these definitions */
TS_RT_NORETURN void ts_value_check_failed(const char* what, tsv v);
#define TS_VALUE_CHECK_NOT_INT32(v, what) (TS_RT_UNLIKELY(TS_TOP16(v) == TS_SEL_INT32) ? ts_value_check_failed((what), (v)) : (void)0)
#else
#define TS_VALUE_CHECK_NOT_INT32(v, what) ((void)0)
#endif
#define TS_BOX(sel, payload) ((((uint64_t)(sel)) << TS_SEL_SHIFT) | ((uint64_t)(payload) & TS_PAYLOAD_MASK))
/* the low 48 bits of a word: an immediate's payload, a reference's address. Hashes by identity take it. */
#define ts_payload(v) ((uint64_t)(v) & TS_PAYLOAD_MASK)

/* ---- numbers ---- */
#ifndef TSAOT_NUM_NONNAN
#define TSAOT_NUM_NONNAN 1
#endif
/* Both numeric boxing and the number predicate use the same boundary. */
static inline int ts_has_number_selector(tsv v) {
#if TSAOT_SELECTOR_PAIRS
  return TS_TOP16(v) > TS_SEL_BOOL;
#else
  return TS_TOP16(v) > TS_SEL_SHORTSTR;
#endif
}
static inline tsv ts_num(double d) {
  uint64_t b; memcpy(&b, &d, 8);
  /* a NaN whose word would read as a selector (its top 16 bits are 0xFFF8 to 0xFFFF): the canonical NaN */
  if (TS_RT_UNLIKELY((b & 0x7FF8000000000000ULL) == 0x7FF8000000000000ULL) && (uint16_t)(b >> 48) >= 0xFFF8U)
    b = 0x7FF8000000000000ULL;
  tsv r = (tsv)(b ^ TS_NUM_XOR);
#if TSAOT_NUM_NONNAN
  if (!ts_has_number_selector(r)) __builtin_unreachable();
#endif
  return r;
}
/* For an integer cast or another result proven never to be NaN. */
static inline tsv ts_num_nonnan(double d) {
#if TSAOT_NUM_NONNAN
  uint64_t b; memcpy(&b, &d, 8);
#ifdef TS_VALUE_CHECK
  if (TS_RT_UNLIKELY(d != d)) ts_value_check_failed("ts_num_nonnan of NaN", (tsv)b);
#endif
  tsv r = (tsv)(b ^ TS_NUM_XOR);
  if (!ts_has_number_selector(r)) __builtin_unreachable();
  return r;
#else
  return ts_num(d);
#endif
}
static inline int ts_is_num(tsv v) { TS_VALUE_CHECK_NOT_INT32(v, "ts_is_num of an integer slot's word"); return ts_has_number_selector(v); }
static inline double ts_to_num(tsv v) { TS_VALUE_CHECK_NOT_INT32(v, "ts_to_num of an integer slot's word"); uint64_t b = v ^ TS_NUM_XOR; double d; memcpy(&d, &b, 8); return d; }
/* A slot of a number that can be undefined (docs/absent_numbers_design.md) is a double: arithmetic reads the NaN that
   undefined is there, and whoever looks at the value gets back the immediate whose word that NaN is (undefined,
   null, a boolean, a short string). A reference does not come back: the collector sees none in such a slot. What
   arithmetic made is settled before it is stored, its NaN can be the one that came in as undefined. */
_Static_assert(TS_SEL_SHORTSTR >= 3 && TS_SEL_UNDEF >= 3 && TS_SEL_NULL >= 3 && TS_SEL_BOOL >= 3 && TS_SEL_INT32 == 7,
               "the immediates are the selectors 3 to 6");
static inline tsv ts_slot_value(double d) {
  uint64_t b; memcpy(&b, &d, 8);
  tsv w = (tsv)(b ^ TS_NUM_XOR);
  if (TS_RT_LIKELY(TS_TOP16(w) > TS_SEL_INT32)) return w;
  return TS_TOP16(w) - 3u <= 3u ? w : (tsv)(0x7FF8000000000000ULL ^ TS_NUM_XOR);
}
static inline double ts_settled(double d) { return TS_RT_LIKELY(d == d) ? d : ts_to_num((tsv)(0x7FF8000000000000ULL ^ TS_NUM_XOR)); }
/* `a === b` of two such slots as they are: a NaN is equal to nothing, the one that is undefined to itself. */
static inline int ts_slot_eq(double a, double b) {
  if (a == b) return 1;
  if (TS_RT_LIKELY(a == a)) return 0;
  uint64_t x, y; memcpy(&x, &a, 8); memcpy(&y, &b, 8);
  return x == y && TS_TOP16(x ^ TS_NUM_XOR) < TS_SEL_INT32;
}
/* the sign bit of a number's word: -0 told from +0 without a conversion */
#define ts_num_sign(v) ((uint64_t)((v) ^ TS_NUM_XOR) >> 63)
/* the word of -0 (no other number has it) */
#define TS_NUM_NEG_ZERO_WORD ((tsv)(0x8000000000000000ULL ^ TS_NUM_XOR))
/* A word that is no value, kept in a value slot (a sparse array's table pointer): stored as the word of the
   number whose bits it is, so nothing that walks value slots takes it for a reference. */
#define ts_raw_word(w) ((tsv)((uint64_t)(w) ^ TS_NUM_XOR))
#define ts_raw_word_value(v) ((uint64_t)(v) ^ TS_NUM_XOR)
/* value representation definitions: end */

/* The emitter has proved that the divisor is a nonzero integer. For a
   wrapped counter the dividend often needs at most one subtraction.
   That subtraction is exact even for fractions (d <= x < 2*d). Preserve
   a dividend of -0 and the sign of an exact multiple's remainder. */
static inline double ts_rem_const_int(double x, double divisor){
  const double d = fabs(divisor);
  if (x >= 0.0 && x < 2.0 * d) return x >= d ? x - d : x;
  /* Check the range before a float-to-integer conversion. Using the
     magnitude of the divisor also avoids INT64_MIN % -1. */
  if (x >= -0x1p63 && x < 0x1p63 && d < 0x1p63 && (double)(int64_t)x == x){
    int64_t r = (int64_t)x % (int64_t)d;
    return r ? (double)r : copysign(0.0, x);
  }
  return fmod(x, divisor);
}

/* `x % y` of two numbers of which nothing is known: most are integers all the same, whose remainder is a division
   (of 32 bits where both fit), and fmod takes ten times as long. */
static inline double ts_rem(double x, double y){
  if (fabs(x) <= 0x1p53 && fabs(y) <= 0x1p53){
    const int64_t xi = (int64_t)x, yi = (int64_t)y;
    if ((double)xi == x && (double)yi == y && yi != 0){
      const int64_t r = (((uint64_t)xi | (uint64_t)yi) >> 32) == 0 ? (int64_t)((uint32_t)xi % (uint32_t)yi) : xi % yi;
      return r ? (double)r : copysign(0.0, x);
    }
  }
  return fmod(x, y);
}

/* JS ToInt32 / ToUint32 (ECMA-262): NaN/Inf -> 0; truncate toward zero; reduce
   modulo 2^32; interpret as signed/unsigned 32-bit. Used by bitwise operators. */
/* ToInt32 / ToUint32 of a value outside the exact range: NaN and infinities
   are 0, the rest truncates toward zero modulo 2^32 (out of line so the
   inline fast path stays a compare and a conversion). */
TS_RT_PATH_ATTR(TS_RT_SLOW_CALL) int32_t ts_to_int32_slow(double d);
TS_RT_PATH_ATTR(TS_RT_SLOW_CALL) uint32_t ts_to_uint32_slow(double d);
#if defined(__ARM_FEATURE_JCVT)
#include <arm_acle.h>
/* ARMv8.3 FJCVTZS is ECMAScript ToInt32 in one instruction: truncation toward
   zero modulo 2^32, NaN and the infinities 0 (docs/TODO.md, Session 350 x56).
   ToUint32 is the same residue read unsigned. */
TS_RT_ALWAYS_INLINE int32_t ts_to_int32(double d) {
  if (__builtin_constant_p(d) && d >= -2147483648.0 && d < 2147483648.0 && (double)(int32_t)d == d)
    return (int32_t)d;
  return __jcvt(d);
}
TS_RT_ALWAYS_INLINE uint32_t ts_to_uint32(double d) {
  if (__builtin_constant_p(d) && d >= 0.0 && d < 4294967296.0 && (double)(uint32_t)d == d)
    return (uint32_t)d;
  return (uint32_t)__jcvt(d);
}
#else
TS_RT_ALWAYS_INLINE int32_t ts_to_int32(double d) {
  /* Flag words and indices are already int32 values: converting back and
     comparing exactly proves it, and skips the floor/fmod reduction. The range
     test keeps the conversion defined (NaN fails both comparisons). */
  if (d >= -2147483648.0 && d < 2147483648.0){
    int32_t i = (int32_t)d;
    if ((double)i == d) return i;
  }
  return ts_to_int32_slow(d);
}
TS_RT_ALWAYS_INLINE uint32_t ts_to_uint32(double d) {
  if (d >= 0.0 && d < 4294967296.0){
    uint32_t u = (uint32_t)d;
    if ((double)u == d) return u;
  }
  return ts_to_uint32_slow(d);
}
#endif

/* ---- immediates ---- */
#define TS_UNDEFINED TS_BOX(TS_SEL_UNDEF, 0)
#define TS_NULL      TS_BOX(TS_SEL_NULL, 0)
static inline tsv ts_bool(int b) { return TS_BOX(TS_SEL_BOOL, b ? 1 : 0); }
static inline int ts_is_bool(tsv v) { return TS_TOP16(v) == TS_SEL_BOOL; }
static inline int ts_is_undef(tsv v) { return TS_TOP16(v) == TS_SEL_UNDEF; }
static inline int ts_is_null(tsv v) { return TS_TOP16(v) == TS_SEL_NULL; }
/* (one shift and one comparison: the selectors 4 to 7, where 7 is no value's) */
static inline int ts_is_bool_or_nullish(tsv v) {
#if TSAOT_SELECTOR_PAIRS
  return TS_TOP16(v) >> 2 == 1;
#else
  return ts_is_bool(v) || ts_is_undef(v) || ts_is_null(v);
#endif
}
int ts_truthy(tsv v);

/* ---- heap object model (the dynamic fallback) ----
 * Every heap cell starts with a common GC header carrying a kind tag and the
 * sweep-list link, so the collector can free objects and strings correctly. */
/* OBJECT and ARRAY are adjacent: both carry shaped named properties, and the
   property caches admit a receiver with one compare (`kind <= TS_KIND_ARRAY`;
   docs/shaped_array_props_design.md). */
/* The kinds below TS_KIND_PROMISE carry the common header and are ordinary
   prototype-chain links; ArrayBuffer and the typed array views
   (docs/typed_arrays_design.md) sit among them. */
enum { TS_KIND_OBJECT = 1, TS_KIND_ARRAY = 2, TS_KIND_STRING = 3, TS_KIND_FUNC = 4, TS_KIND_MAP = 5, TS_KIND_SET = 6,
       TS_KIND_ARRAYBUFFER = 7, TS_KIND_TYPEDARRAY = 8,
       /* a RegExp carries the common header (named properties, lastIndex among them) and sits
          before the exotic kinds: the prototype walk treats every kind from PROMISE on as exotic */
       TS_KIND_REGEXP = 9,
       TS_KIND_PROMISE = 10, TS_KIND_CORO = 11, TS_KIND_ACCESSOR = 12, TS_KIND_SYMBOL = 13, TS_KIND_PROXY = 14,
       TS_KIND_BIGINT = 15,
       TS_KIND_LAST = TS_KIND_BIGINT };
#ifdef TS_HDR_ACCESSORS_ONLY
#define TS_HDR_STATE_FIELD state_hidden_
#define TS_HDR_CSITE_FIELD csite_hidden_
#define TS_OBJ_CLS_FIELD cls_hidden_
#define TS_OBJ_SHAPE_FIELD shape_hidden_
#define TS_HDR_KWORD_FIELD pin_word_hidden_
#define TS_HDR_SITE_FIELD spare_hidden_
#define TS_HDR_CAP_FIELD inline_cap_hidden_
#define TS_HDR_SPARE_FIELD hdr_spare_hidden_
#else
#define TS_HDR_STATE_FIELD state
#define TS_HDR_CSITE_FIELD csite
#define TS_OBJ_CLS_FIELD cls
#define TS_OBJ_SHAPE_FIELD shape
#define TS_HDR_KWORD_FIELD pin_word
#define TS_HDR_SITE_FIELD spare
#define TS_HDR_CAP_FIELD inline_cap
#define TS_HDR_SPARE_FIELD hdr_spare
#endif
typedef struct ts_gc_header {
  /* `state` holds the cell's generation (bits 0-1), the collector's mark (bit 2) and, for every object kind, the
     shape word's ext, compact and integrity bits (3-7, TS_STATE_*), which the object's shape word repeats
     (docs/cell_header_design.md, H3). The runtime reads and writes it through the ts_hdr_* and ts_shape_*
     accessors alone; -DTS_HDR_ACCESSORS_ONLY hides the name (tests/header_access_gate.sh). `csite` is a compact
     class instance's allocation site's ordinal among its class's (0: none), which only its kind reads. */
  uint8_t kind, TS_HDR_STATE_FIELD, TS_HDR_CSITE_FIELD;
  uint8_t flags;   /* TS_HDR_REMEMBERED, TS_HDR_SIZED */
  /* The class word of every kind the object selector admits (the class index word, TS_CLS_PROTO,
     TS_CLS_RELINKED; 0 for a cell of no class), read through ts_obj_cls: this one struct view, whatever the
     prefix's type, since the generated interval tests read it before they know the kind. */
  uint32_t TS_OBJ_CLS_FIELD;
} ts_gc_header;
/* The per-kind word, an object prefix's bytes 12-15 after its shape word: spare = the allocation site id
   (docs/site_pretenuring_design.md). A plain object keeps the number of its in-object value slots after the
   ts_object header in inline_cap (object model v2, slice A3) and its remembered dirty card range in hdr_spare; a
   sized class instance (TS_HDR_SIZED) keeps its struct extent there instead, in words after the prefix
   (inline_cap the low byte, hdr_spare the high one; docs/cell_header_design.md); an array keeps its shift()
   prefix `front` in inline_cap and its packed sparse/readonly/dirty-card flags in hdr_spare; a Set its weak and
   iteration bits in hdr_spare. No other kind reads them. The runtime reads and writes the word through the
   ts_kw_* accessors below, and a cell's site where its kind is not known through ts_cell_site. */
typedef union ts_kword {
  uint32_t TS_HDR_KWORD_FIELD;
  struct { uint16_t TS_HDR_SITE_FIELD; uint8_t TS_HDR_CAP_FIELD; uint8_t TS_HDR_SPARE_FIELD; };
} ts_kword;
/* The first 16 bytes of every object kind's prefix, the one struct view the shape and per-kind word accessors
   read them through (the prefixes' own types differ: clang's type-based alias analysis takes same-offset fields
   of unrelated structs for two objects). */
typedef struct ts_obj_head {
  ts_gc_header h;
  uint32_t TS_OBJ_SHAPE_FIELD;
  ts_kword kw;
} ts_obj_head;
#define TS_OBJ_HEAD(p) ((ts_obj_head*)(void*)(p))
/* The flags byte: in the remembered set (for exactly one cycle; every
   remembered-set reset masks this bit alone); a sized
   class instance whose extent the two bytes above hold; an object whose
   property map lives in a sidecar (arrays, class instances and instances
   converted by `delete`, docs/cell_header_design.md, H2). */
#define TS_HDR_REMEMBERED 1u
#define TS_HDR_SIZED 2u
#define TS_HDR_SIDECAR 4u
/* A cell a `publish` reached (garnet:shared, docs/published_graphs_design.md):
   immutable; a Map or Set with the flag rejects set/add/delete/clear. */
#define TS_HDR_PUBLISHED 8u
/* The cell is, or has been, some object's [[Prototype]] (set where a link is made: ts_set_proto,
   obj_link_fresh_proto, Object.create, an ES5 `new`, and at birth for the objects made as prototypes).
   A read-only data or accessor definition on such a cell can change what an inherited write does, so
   it moves the addition caches' epoch; on any other object it changes that object alone (yaml defined
   a read-only property on every node: the epoch moved 45k times per parse). */
#define TS_HDR_IS_PROTO 16u
/* a prototype of the second or a later evaluation of a class: one class word, a prototype per
   evaluation. The caches keyed by the word hold the first evaluation's chain, so an instance of a
   later one carries TS_CLS_RELINKED (ts_instance_of_evaluation) and takes the full lookup. */
#define TS_HDR_LATER_EVAL 32u
/* This young cell is already in the finalization log for this cycle. */
#define TS_HDR_YOUNG_LOGGED 64u
/* A module namespace object (docs/module_linking_design.md): its exports read as data properties of the live
   bindings ({ value, writable: true, enumerable: true, configurable: false }), and a definition answers as the
   specification's exotic object does (true only for a compatible descriptor). */
#define TS_HDR_MODULE_NS 128u
/* 8 bytes (docs/cell_header_design.md; docs/gc_v2_design.md §4.4): a heap
   reference is the address, so the cell carries no handle and no list link,
   and its size is its size class's (or its large run's), so it carries no
   size. A cell is 8-byte aligned (8-byte steps up to 128 B, 16-byte above);
   its body starts at offset 8. */
_Static_assert(sizeof(ts_gc_header) == 8, "the cell header is 8 bytes");
/* A cell's generation: young 00, old 01, non-heap 11 (a stack or static cell), and the collector's freed 10
   (GC_GEN_FREED, ts_rt.c). Bit 0 set is old or non-heap, bit 1 set non-heap or freed, so that once gen shares a
   byte with the mark and the shape's bits (docs/cell_header_design.md, H3) the write barrier tests single bits.
   Every other reader compares with the names. */
enum { TS_GEN_YOUNG = 0, TS_GEN_OLD = 1, TS_GEN_NONHEAP = 3 };
/* A static cell's header (the string literals, the runtime's static strings): non-heap, unmarked, its other bytes
   zero. Designated, because a positional initializer of the header's five members would still compile after the
   bytes are reordered, with another meaning (H3; tests/header_access_gate.sh refuses one). */
#define TS_HDR_STATIC_INIT(k) { .kind = (k), .TS_HDR_STATE_FIELD = TS_GEN_NONHEAP }
/* The state byte's bits. The object bits are the shape word's bits 27-31 shifted down by 24 (TS_SHAPE_HAS_EXT_BIT,
   TS_SHAPE_COMPACT_BIT, then frozen, non-extensible and sealed), so one shift maps either copy to the other. */
#define TS_STATE_GEN 0x03u
#define TS_STATE_MARK 0x04u
#define TS_STATE_GC_BITS (TS_STATE_GEN | TS_STATE_MARK)
#define TS_STATE_EXT 0x08u
#define TS_STATE_COMPACT 0x10u
#define TS_STATE_FROZEN 0x20u
#define TS_STATE_OBJ_BITS 0xF8u
#define TS_STATE_OF_SHAPE(w) ((uint8_t)(((w) >> 24) & TS_STATE_OBJ_BITS))
/* A plain object whose shape word and property map stand in its own cell: of kind OBJECT, no compact class instance
   (state's bit), no map in a sidecar (flags' bit). The four bytes are read as one word: this is the head of every
   property read in line. A sized instance passes, and has the hidden class NONE. */
_Static_assert(offsetof(ts_gc_header, kind) == 0 && offsetof(ts_gc_header, TS_HDR_STATE_FIELD) == 1 && offsetof(ts_gc_header, flags) == 3,
               "the header's first word is kind, state, csite, flags");
#define TS_HDR_PLAIN_MASK (0xffu | (uint32_t)TS_STATE_COMPACT << 8 | (uint32_t)TS_HDR_SIDECAR << 24)
static inline int ts_hdr_is_plain_object(const ts_gc_header* h){
  uint32_t w;
  memcpy(&w, h, sizeof w);
  return (w & TS_HDR_PLAIN_MASK) == TS_KIND_OBJECT;
}
/* The collector's mark and the cell's generation (young, old, non-heap; the collector's freed state) of a
   ts_gc_header*: read-modify-writes of the state byte, which keep its other bits. A new cell's header takes
   ts_hdr_init_state, one store: unmarked, the generation, no object bits yet. */
#define ts_hdr_gen(h) ((h)->TS_HDR_STATE_FIELD & TS_STATE_GEN)
#define ts_hdr_set_gen(h, g) ((void)((h)->TS_HDR_STATE_FIELD = (uint8_t)(((h)->TS_HDR_STATE_FIELD & (uint8_t)~TS_STATE_GEN) | (uint8_t)(g))))
#define ts_hdr_mark(h) (((h)->TS_HDR_STATE_FIELD >> 2) & 1u)
#define ts_hdr_set_mark(h, m) ((void)((h)->TS_HDR_STATE_FIELD = (uint8_t)(((h)->TS_HDR_STATE_FIELD & (uint8_t)~TS_STATE_MARK) | ((m) ? TS_STATE_MARK : 0u))))
#define ts_hdr_init_state(h, g) ((void)((h)->TS_HDR_STATE_FIELD = (uint8_t)(g)))
/* The write barrier's tests (the barrier alone: every other test of young compares with the name). The owner is
   old: bit 0 set and bit 1 clear, two branches. The value may be young: bit 0 clear, which a freed value shares
   (it is remembered for nothing). */
#define ts_hdr_is_old(h) ((((h)->TS_HDR_STATE_FIELD) & TS_STATE_GEN) == TS_GEN_OLD)
#define ts_hdr_barrier_young(h) (!((h)->TS_HDR_STATE_FIELD & 1u))
/* A shared publish walker claims a cell by setting its mark (publish_visit): nonzero when another had. The other
   walkers' claims are atomic on the same byte, so the claimer's later writes of it are too (ts_hdr_state_or_shared). */
#define ts_hdr_claim_mark(h) (__atomic_fetch_or(&(h)->TS_HDR_STATE_FIELD, (uint8_t)TS_STATE_MARK, __ATOMIC_RELAXED) & TS_STATE_MARK)
#define ts_hdr_state_or_shared(h, b) ((void)__atomic_fetch_or(&(h)->TS_HDR_STATE_FIELD, (uint8_t)(b), __ATOMIC_RELAXED))
/* The per-kind word of a cell (the site, inline_cap and hdr_spare above; what each byte means is its kind's, and
   the kinds' helpers say it: ts_array_front, gc_cards_*, ts_hdr_init_sized and the like). Macros over the fields
   for now. ts_cell_site is a cell's allocation site where the reader does not know its kind (the collector's
   survival counts), ts_cell_set_site the site a runtime allocator notes on a cell of any kind (gc_site_note). */
#define ts_kw_clear(h) ((void)(TS_BODY_CHECK(h), TS_OBJ_HEAD(h)->kw.TS_HDR_KWORD_FIELD = 0))
#define ts_kw_site(h) (TS_BODY_CHECK(h), TS_OBJ_HEAD(h)->kw.TS_HDR_SITE_FIELD)
#define ts_kw_set_site(h, s) ((void)(TS_OBJ_HEAD(h)->kw.TS_HDR_SITE_FIELD = (s)))
#define ts_kw_cap(h) (TS_BODY_CHECK(h), TS_OBJ_HEAD(h)->kw.TS_HDR_CAP_FIELD)
#define ts_kw_set_cap(h, v) ((void)(TS_OBJ_HEAD(h)->kw.TS_HDR_CAP_FIELD = (v)))
#define ts_kw_spare(h) (TS_BODY_CHECK(h), TS_OBJ_HEAD(h)->kw.TS_HDR_SPARE_FIELD)
#define ts_kw_set_spare(h, v) ((void)(TS_OBJ_HEAD(h)->kw.TS_HDR_SPARE_FIELD = (v)))
#define ts_kw_or_spare(h, v) ((void)(TS_OBJ_HEAD(h)->kw.TS_HDR_SPARE_FIELD |= (v)))
#define ts_kw_and_spare(h, v) ((void)(TS_OBJ_HEAD(h)->kw.TS_HDR_SPARE_FIELD &= (v)))
#define ts_cell_set_site(h, s) ts_kw_set_site(h, s)
/* A compact class instance's site, which its allocators write: the runtime id, and the site's ordinal among its
   class's sites (docs/cell_header_design.md, H3), whose block of ids the generated code registers
   (ts_register_class_sites): the id is the class's base plus the ordinal. The collector reads ts_cell_site (ts_rt.c). */
#define ts_compact_set_site(h, s, ord) ((void)((void)(s), (h)->TS_HDR_CSITE_FIELD = (uint8_t)(ord)))
#define ts_hdr_csite(h) ((h)->TS_HDR_CSITE_FIELD)
void ts_register_class_sites(const uint16_t* base_by_word, uint32_t n);
/* The minor collection's filter (ts_rt.c, the young marker's visit) loads the first four bytes as one
   little-endian word: the state byte is its byte 1 (mark and gen its low three bits), the flags byte 3. */
#define TS_HDR_WORD_MARK_GEN ((uint32_t)TS_STATE_GC_BITS << 8)
#define TS_HDR_WORD_GEN_SHIFT 8
#define TS_HDR_WORD_FLAGS_SHIFT 24
#define ts_hdr_load_word(h, w) memcpy(&(w), (h), 4)
#define ts_hdr_word_gen(w) (((w) >> TS_HDR_WORD_GEN_SHIFT) & TS_STATE_GEN)
TS_RT_SLOW_CALL void ts_gc_remember(ts_gc_header* h);

/* ---- heap refs (docs/gc_v2_design.md §6.8, slice D2) ----
 * Heap cells never move (they live in the cell blocks of the heap cage), so
 * a reference is the cell's address under its selector, and two references
 * to one cell always have the same bits. The generation is the header's gen
 * byte. Stack/SROA cells and static literals (TS_GEN_NONHEAP) are only 8-byte
 * aligned and lie outside the cage: the collector tells them from heap cells
 * by the cage, the write barriers by the gen byte. */
/* value representation definitions: begin (heap references) */
/* every cell lies below: a reference's payload is 48 bits (the cage is checked where it is mapped; the stacks
   and the image lie in the user address space, below it on the supported targets) */
#define TS_CELL_ADDR_LIMIT ((uintptr_t)1 << 48)
/* A reference is the cell's address under its selector, a cell outside the heap's too (its header's gen
   byte says NONHEAP), so boxing is no load and an object's word is its address. */
static inline tsv ts_heap_ref_fast(uint16_t sel, void* p) {
  return ((uint64_t)sel << TS_SEL_SHIFT) | (uint64_t)(uintptr_t)p;
}
/* any reference's cell: an object, a heap string, a function */
static inline void* ts_ptr(tsv v) {
  return (void*)(uintptr_t)(v & TS_PAYLOAD_MASK);
}
/* The cell of a word known to carry the object selector: a test that dominates the use, or the allocation
   that made the word, proves it. It is the word itself, where ts_ptr keeps its mask (it serves strings and
   functions too). The checking build aborts on any other word. */
static inline void* ts_obj_ptr(tsv v) {
#ifdef TS_VALUE_CHECK
  if (TS_RT_UNLIKELY(TS_TOP16(v) != TS_SEL_OBJECT)) ts_value_check_failed("ts_obj_ptr of a word that is no object", v);
#elif !defined(TSAOT_NO_OBJ_PTR_ASSUME) && defined(__clang__)
  __builtin_assume(TS_TOP16(v) == TS_SEL_OBJECT);
#elif !defined(TSAOT_NO_OBJ_PTR_ASSUME) && defined(__GNUC__)
  if (TS_TOP16(v) != TS_SEL_OBJECT) __builtin_unreachable();
#endif
  return (void*)(uintptr_t)v;
}
/* ---- compact references (docs/compact_refs_design.md) ----
   A class field whose declared type admits heap objects and undefined only may take four bytes: the cell's
   distance from the cage's base in units of eight bytes, 0 for undefined (no cell lies at the base). The base is
   one constant of the program, so a load decodes without a memory access, and a test of the value against
   undefined, or for an object, is a test of the code. */
#define TS_CAGE_BASE 0x400000000000ull
#define TS_CREF_SPAN_SHIFT 35   /* the codes reach 32 GB */
typedef struct { uint32_t code; } ts_cref;   /* (a type of its own: a read or a write that does not convert is an error) */
void ts_use_compact_fields(void);   /* the program has such fields: before the first allocation */
TS_RT_NORETURN void ts_throw_cref_field(tsv v, uint32_t key);
TS_RT_ALWAYS_INLINE tsv ts_cref_load(ts_cref c){
  return c.code ? (tsv)(TS_CAGE_BASE | ((uint64_t)c.code << 3)) : TS_UNDEFINED;
}
/* (a field that holds an object at every read) */
TS_RT_ALWAYS_INLINE tsv ts_cref_load_object(ts_cref c){ return (tsv)(TS_CAGE_BASE | ((uint64_t)c.code << 3)); }
/* (the proof-check build: a read before the field's first store has no object to give) */
void ts_proof_check_compact_object(uint32_t code, const char* at);
TS_RT_ALWAYS_INLINE tsv ts_cref_load_object_proof(ts_cref c, const char* at){
  ts_proof_check_compact_object(c.code, at);
  return ts_cref_load_object(c);
}
TS_RT_ALWAYS_INLINE ts_cref ts_cref_of_object_k(tsv v, uint32_t key){
  uint64_t off = v - TS_CAGE_BASE;
  if (TS_RT_UNLIKELY((off >> TS_CREF_SPAN_SHIFT) != 0)) ts_throw_cref_field(v, key);
  return (ts_cref){ (uint32_t)(off >> 3) };
}
TS_RT_ALWAYS_INLINE ts_cref ts_cref_of_k(tsv v, uint32_t key){
  uint64_t off = v - TS_CAGE_BASE;
  if (TS_RT_LIKELY((off >> TS_CREF_SPAN_SHIFT) == 0)) return (ts_cref){ (uint32_t)(off >> 3) };
  if (TS_RT_UNLIKELY(v != TS_UNDEFINED)) ts_throw_cref_field(v, key);
  return (ts_cref){ 0 };
}
/* Every compiled unit refers to the symbol for its selector layout. A mixed
   runtime and generated unit must fail to link, including rollback builds. */
#if TSAOT_SELECTOR_PAIRS
extern const char ts_value_rep_2;
static const char* const ts_value_rep_guard __attribute__((used)) = &ts_value_rep_2;
#else
extern const char ts_value_rep_1;
static const char* const ts_value_rep_guard __attribute__((used)) = &ts_value_rep_1;
#endif
/* value representation definitions: end */
static inline tsv ts_obj(void* p) { return ts_heap_ref_fast(TS_SEL_OBJECT, p); }
static inline tsv ts_str_v(void* p){ return ts_heap_ref_fast(TS_SEL_STRING, p); }
static inline tsv ts_func_v(void* p){return ts_heap_ref_fast(TS_SEL_FUNC,   p); }
static inline int ts_is_obj(tsv v) {
#ifdef TS_VALUE_CHECK
  /* the zero word is no value: zeroed memory read as one (docs/unmasked_pointers_design.md, section 7) */
  if (TS_RT_UNLIKELY(v == 0)) ts_value_check_failed("ts_is_obj of the zero word", v);
#endif
  return TS_TOP16(v) == TS_SEL_OBJECT;
}
static inline int ts_is_heap_str(tsv v) { return TS_TOP16(v) == TS_SEL_STRING; }
static inline int ts_is_short_str(tsv v) { return TS_TOP16(v) == TS_SEL_SHORTSTR; }
static inline int ts_is_str(tsv v) {
  uint16_t t = TS_TOP16(v);
  return t == TS_SEL_STRING || t == TS_SEL_SHORTSTR;
}
static inline int ts_is_func(tsv v){ return TS_TOP16(v) == TS_SEL_FUNC; }
static inline int ts_object_like(tsv v){
#if TSAOT_SELECTOR_PAIRS
#ifdef TS_VALUE_CHECK
  if (TS_RT_UNLIKELY(v == 0)) ts_value_check_failed("ts_object_like of the zero word", v);
#endif
  return TS_TOP16(v) <= TS_SEL_FUNC;
#else
  return ts_is_obj(v) || ts_is_func(v);
#endif
}
/* The marker and barriers also see zeroed slots. Test only the selector here. */
static inline int ts_is_heap_ref(tsv v){
#if TSAOT_SELECTOR_PAIRS
  return TS_TOP16(v) <= TS_SEL_STRING;
#else
  return TS_TOP16(v) <= TS_SEL_FUNC;
#endif
}
#define TS_SHORTSTR_MAX 5u
/* The longest string (V8's): past it the string builtins are a RangeError, not a truncated length. */
#define TS_STR_MAX_LENGTH 536870888u
static inline uint32_t ts_short_str_len(tsv v){
  return (uint32_t)((v >> 40) & 7u);
}
static inline uint8_t ts_short_str_byte(tsv v, uint32_t i){
  return (uint8_t)((v >> (i * 8u)) & 0xffu);
}
static inline tsv ts_short_str_ascii(const char* data, uint32_t len){
  uint64_t payload = (uint64_t)len << 40;
  for (uint32_t i=0;i<len;i++) payload |= (uint64_t)(uint8_t)data[i] << (i * 8u);
  return TS_BOX(TS_SEL_SHORTSTR, payload);
}
/* Proxy: gate generated struct-field access. g_has_proxies is 0 until the first
   Proxy is created, so non-proxy code keeps the direct struct path. Exposed here
   (not file-static) so emitted C can inline `this.field` proxy guards. */
#if !TS_ISO_MODE
extern int g_has_proxies;
extern int g_has_callable_proxies;   /* a Proxy whose target is callable was made (ts_proxy_new): typeof and the callable tests look for one only then */
#endif
static inline int ts_is_proxy(tsv v){ return ts_is_obj(v) && ((ts_gc_header*)ts_obj_ptr(v))->kind == TS_KIND_PROXY; }
TS_RT_PATH_ATTR(TS_RT_SLOW_CALL) int ts_proxy_is_callable(tsv v);   /* a Proxy whose target is callable: typeof "function", callable (hono's client is a Proxy of a function at every path step) */
static inline int ts_is_callable_proxy(tsv v){ return TS_RT_COLD_BRANCH(g_has_callable_proxies_any) && ts_is_proxy(v) && ts_proxy_is_callable(v); }
static inline int ts_is_regexp(tsv v){ return ts_is_obj(v) && ((ts_gc_header*)ts_obj_ptr(v))->kind == TS_KIND_REGEXP; }

/* ---- property key space (property_model_redesign §3.6) ----
   A property key is currently an opaque 32-bit token. The key space is logically
   tagged into orthogonal kinds (V8-style: V8 splits keys into integer-indexed
   elements vs named string/symbol). We reserve tag ranges now so the future
   Symbol/Index implementation only fills in reserved ranges rather than reworking
   ts_prop_* / shape / struct-opt:
     STRING : named string property id (interned at compile time). Methods live in
              the upper part of this space (>= TS_METHOD_KEY_BASE).
     SYMBOL : (reserved) user Symbol id, runtime-numbered.
     INDEX  : (reserved) integer-indexed key (arr[i] / plain-object numeric key).
     WKSYM  : (reserved) well-known symbol (Symbol.iterator=0, asyncIterator=1, ...).
   Physical representation stays uint32_t for now (A-2c-1): only the STRING space
   is in use and existing key values are unchanged, so behavior is invariant. A
   later step widens ts_prop.key when Symbol/Index are actually implemented.
   The single source for the method-key partition is TS_METHOD_KEY_BASE below;
   the analyzer emits TS_KEY_METHOD(id) rather than open-coding the arithmetic. */
typedef uint32_t ts_key;
enum ts_key_tag { TS_K_STRING = 0, TS_K_SYMBOL = 1, TS_K_INDEX = 2, TS_K_WKSYM = 3 };
/* (1000000 until Session 363: the millionth distinct property name of a run became a method key: gone from
   Object.keys, and the same id as a method's. Ids are not recycled: ts_intern_field stops at this base.) */
#define TS_METHOD_KEY_BASE 1900000000u
/* a named-method key from a method-name id (single source of the partition). */
#define TS_KEY_METHOD(id) (TS_METHOD_KEY_BASE + (uint32_t)(id))

/* Well-known symbol keys (Symbol.iterator etc.). Stored in a reserved high range
   of the 32-bit key space (above any field id or method-name key) so they never
   collide and have STABLE, program-independent values — unlike the old approach
   that interned the magic string "@@iterator" at a position-dependent id. A class
   method `[Symbol.iterator]()` is registered under TS_WKSYM_ITERATOR, and for-of
   looks it up under the same constant; a future `obj[Symbol.iterator]` will resolve
   to the identical key. The fixed id table (iterator=0, asyncIterator=1, ...) is
   the single source shared by runtime, analyzer and exporter. */
#define TS_WKSYM_KEY_BASE 2000000000u
#define TS_KEY_WKSYM(id) (TS_WKSYM_KEY_BASE + (uint32_t)(id))
/* User Symbol property keys: Symbol(...) values used as `obj[sym]`. Each user
   symbol gets a unique sym_id (0,1,2,...); its property key is
   TS_USERSYM_KEY_BASE + sym_id. Placed above the well-known range and below the
   uint32 ceiling. Distinct from STRING/METHOD/WKSYM so symbol keys never collide
   with (or are stringified into) string property keys. */
#define TS_USERSYM_KEY_BASE 2100000000u
#define TS_KEY_USERSYM(sym_id) (TS_USERSYM_KEY_BASE + (uint32_t)(sym_id))
enum ts_wksym_id {
  TS_WKSYM_ITERATOR       = 0,
  TS_WKSYM_ASYNC_ITERATOR = 1,
  TS_WKSYM_TO_PRIMITIVE   = 2,
  TS_WKSYM_HAS_INSTANCE   = 3,
  TS_WKSYM_TO_STRING_TAG  = 4,
  TS_WKSYM_MATCH          = 5,
  TS_WKSYM_MATCH_ALL      = 6,
  TS_WKSYM_REPLACE        = 7,
  TS_WKSYM_SEARCH         = 8,
  TS_WKSYM_SPLIT          = 9,
  TS_WKSYM_SPECIES        = 10,
  TS_WKSYM_IS_CONCAT_SPREADABLE = 11,
  TS_WKSYM_UNSCOPABLES    = 12,
  TS_WKSYM_DISPOSE        = 13,
  TS_WKSYM_ASYNC_DISPOSE  = 14,
  TS_WKSYM_COUNT          = 15,
};

typedef struct { ts_key key; tsv val; uint8_t flags; } ts_prop;
/* Property attribute flags (property_descriptors_design.md §3.1, option A).
   Bit polarity is "set = allowed" so the default for ordinary properties
   (literals, `o.x=v`) is all-bits-set = fully enumerable/writable/configurable.
   CRITICAL: any code that creates a ts_prop slot MUST initialize flags to
   TS_PROP_DEFAULT (NOT rely on calloc 0, which would mean all-false). Slot
   creation is centralized in find_slot/find_prop, which sets this. */
enum { TS_PROP_ENUMERABLE = 1, TS_PROP_WRITABLE = 2, TS_PROP_CONFIGURABLE = 4,
       TS_PROP_ACCESSOR = 8,
       /* a shaped object's slot holding an int32 zero-extended (docs/record_int_fields_design.md) */
       TS_PROP_INT32 = 16,
       /* a sized instance's record of one struct field's redefined attributes (ts_rt.c
          sized_field_attr_find): an entry under the field's key with the ordinary bits all clear
          and the field's effective enumerable and configurable attributes in the high bits */
       TS_PROP_FIELD_ATTR = 32, TS_PROP_FIELD_ATTR_ENUM = 64, TS_PROP_FIELD_ATTR_CONF = 128,
       TS_PROP_DEFAULT = TS_PROP_ENUMERABLE | TS_PROP_WRITABLE | TS_PROP_CONFIGURABLE };
static inline int prop_is_enumerable(const ts_prop* p){ return (p->flags & TS_PROP_ENUMERABLE) != 0; }
static inline int prop_is_writable(const ts_prop* p){ return (p->flags & TS_PROP_WRITABLE) != 0; }
static inline int prop_is_configurable(const ts_prop* p){ return (p->flags & TS_PROP_CONFIGURABLE) != 0; }
static inline int prop_is_accessor(const ts_prop* p){ return (p->flags & TS_PROP_ACCESSOR) != 0; }
/* Ordinary objects start at the shared empty shape. Shape 0 means dictionary /
   uncacheable layout (currently reached after property deletion). */
enum { TS_SHAPE_NONE = 0, TS_SHAPE_EMPTY = 1, TS_SHAPE_MAX = (1u << 27) - 1u };
/* High bits of `shape` below the 3 integrity bits (29..31):
   - TS_SHAPE_HAS_EXT_BIT (bit 27): a sidecar object with a non-empty dynamic
     property map or custom prototype (ts_sized_head.dyn != NULL or an entry in
     the compact-header extension table). Fast-paths obj_map and vtable shadow
     guards without loading `dyn` or probing the side table.
   - TS_SHAPE_COMPACT_BIT (bit 28): a 16-byte ts_compact_head class instance
     whose default prototype is derived from `cls` and whose optional dynamic
     map / custom prototype live in the compact extension table. */
#define TS_SHAPE_HAS_EXT_BIT 0x08000000u
#define TS_SHAPE_COMPACT_BIT 0x10000000u
/* The shape word of an object prefix (ts_obj_common, ts_sized_head, ts_compact_head, and the cells that embed
   one), read and written through these alone (docs/cell_header_design.md, H3). Its ext, compact and integrity bits
   are also the header's state bits (TS_STATE_OF_SHAPE), for every object kind: a test of a bit reads the state
   byte, the bits answered at their places in the word (as the expressions these replaced did). ts_shape_word is
   the whole word, of any object, which a cache keys and compares; ts_shape_word_plain the same where the path has
   found an object with a shape word of its own (anything but a compact class instance: a plain object, an array,
   a collection), as obj_map_plain is to obj_map; ts_shape_integrity_plain the integrity bits from that word, for
   the plain stores, which have loaded it for their probe. The writers write both copies; the checking build
   (TS_VALUE_CHECK) compares them at each test of a bit. */
/* A compact class instance (kind OBJECT with the compact bit), the cell without a shape word: arrays, Maps and Sets
   carry the compact bit too and keep their word, so a test of the bit alone does not say it. */
#define TS_HDR_IS_COMPACT_INSTANCE(h) ((h)->kind == TS_KIND_OBJECT && ((h)->TS_HDR_STATE_FIELD & TS_STATE_COMPACT))
#ifdef TS_VALUE_CHECK
TS_RT_PATH_ATTR(TS_RT_NORETURN) void ts_abort_msg(const char* m);
/* the plain forms and the per-kind word are a body's: never a compact instance's */
#define TS_BODY_CHECK(h) (TS_HDR_IS_COMPACT_INSTANCE(h) ? ts_abort_msg("TS_VALUE_CHECK: a compact instance's body read as a shape or per-kind word") : (void)0)
static inline void ts_shape_mirror_check(const ts_gc_header* h, uint32_t w){
  if (TS_RT_UNLIKELY((h->TS_HDR_STATE_FIELD & TS_STATE_OBJ_BITS) != TS_STATE_OF_SHAPE(w)))
    ts_abort_msg("TS_VALUE_CHECK: a cell's state bits and its shape word's disagree");
}
#define TS_SHAPE_MIRROR(o) (TS_HDR_IS_COMPACT_INSTANCE(&(o)->h) ? (void)0 : ts_shape_mirror_check(&(o)->h, TS_OBJ_HEAD(o)->TS_OBJ_SHAPE_FIELD))
#else
#define TS_SHAPE_MIRROR(o) ((void)0)
#define TS_BODY_CHECK(h) ((void)0)
#endif
#define ts_shape_state_bits(o, m) (TS_SHAPE_MIRROR(o), (uint32_t)((o)->h.TS_HDR_STATE_FIELD & TS_STATE_OF_SHAPE(m)) << 24)
#define ts_shape_compact(o) ts_shape_state_bits(o, TS_SHAPE_COMPACT_BIT)
#define ts_shape_ext(o) ts_shape_state_bits(o, TS_SHAPE_HAS_EXT_BIT)
#define ts_shape_frozen(o) ts_shape_state_bits(o, TS_OBJ_FROZEN_BIT)
#define ts_shape_integrity(o) (TS_SHAPE_MIRROR(o), (uint32_t)((o)->h.TS_HDR_STATE_FIELD >> 5))
#define ts_shape_bits(o, m) ts_shape_state_bits(o, m)   /* several of the compact, ext and integrity bits */
#define ts_shape_integrity_plain(o) (TS_BODY_CHECK(&(o)->h), TS_OBJ_HEAD(o)->TS_OBJ_SHAPE_FIELD >> 29)
/* the whole word: a compact class instance's from its state bits, with the hidden class NONE */
static inline uint32_t ts_shape_word_of(const ts_gc_header* h){
  if (TS_HDR_IS_COMPACT_INSTANCE(h)) return (uint32_t)(h->TS_HDR_STATE_FIELD & TS_STATE_OBJ_BITS) << 24;
  return ((const ts_obj_head*)(const void*)h)->TS_OBJ_SHAPE_FIELD;
}
#define ts_shape_word(o) ts_shape_word_of(&(o)->h)
#define ts_shape_id(o) (ts_shape_word(o) & TS_SHAPE_MAX)
#define ts_shape_word_plain(o) (TS_BODY_CHECK(&(o)->h), TS_OBJ_HEAD(o)->TS_OBJ_SHAPE_FIELD)
#define ts_shape_id_plain(o) (ts_shape_word_plain(o) & TS_SHAPE_MAX)
/* An object prefix's class word (the interval index, TS_CLS_PROTO, TS_CLS_RELINKED), read and written through
   these alone (H3 moves it into the header's bytes 4-7, one struct view for every kind). Macros for now. */
#define ts_obj_cls(o) (((ts_gc_header*)(void*)(o))->TS_OBJ_CLS_FIELD)
#define ts_obj_set_cls(o, w) ((void)(((ts_gc_header*)(void*)(o))->TS_OBJ_CLS_FIELD = (w)))
#define ts_obj_or_cls(o, b) ((void)(((ts_gc_header*)(void*)(o))->TS_OBJ_CLS_FIELD |= (b)))
/* A compact class instance (kind OBJECT with the compact bit): the cell H3 gives no shape word. Arrays, Maps and
   Sets carry the compact bit too and keep their word, so a test of the bit alone does not say it. */
#define ts_obj_is_compact_instance(o) TS_HDR_IS_COMPACT_INSTANCE(&(o)->h)
/* writes: the whole word (a new cell's, a hidden class's change) and its bits into the state byte; the hidden
   class alone (the state bits stay); bits set (the ext bit, the integrity bits) and cleared, in both copies */
#define ts_shape_store(o, w) ({ __typeof__(o) _so = (o); uint32_t _sw = (uint32_t)(w); \
    if (!(_so->h.kind == TS_KIND_OBJECT && (_sw & TS_SHAPE_COMPACT_BIT))) TS_OBJ_HEAD(_so)->TS_OBJ_SHAPE_FIELD = _sw; \
    _so->h.TS_HDR_STATE_FIELD = (uint8_t)((_so->h.TS_HDR_STATE_FIELD & TS_STATE_GC_BITS) | TS_STATE_OF_SHAPE(_sw)); (void)0; })
#define ts_shape_set_id(o, id) ({ __typeof__(o) _so = (o); if (!TS_HDR_IS_COMPACT_INSTANCE(&_so->h)) \
    TS_OBJ_HEAD(_so)->TS_OBJ_SHAPE_FIELD = (TS_OBJ_HEAD(_so)->TS_OBJ_SHAPE_FIELD & ~TS_SHAPE_MAX) | ((uint32_t)(id) & TS_SHAPE_MAX); (void)0; })
#define ts_shape_set_bits(o, b) ({ __typeof__(o) _so = (o); uint32_t _sb = (uint32_t)(b); \
    if (!TS_HDR_IS_COMPACT_INSTANCE(&_so->h)) TS_OBJ_HEAD(_so)->TS_OBJ_SHAPE_FIELD |= _sb; \
    _so->h.TS_HDR_STATE_FIELD |= TS_STATE_OF_SHAPE(_sb); (void)0; })
#define ts_shape_clear_bits(o, b) ({ __typeof__(o) _so = (o); uint32_t _sb = (uint32_t)(b); \
    if (!TS_HDR_IS_COMPACT_INSTANCE(&_so->h)) TS_OBJ_HEAD(_so)->TS_OBJ_SHAPE_FIELD &= ~_sb; \
    _so->h.TS_HDR_STATE_FIELD &= (uint8_t)~TS_STATE_OF_SHAPE(_sb); (void)0; })
/* a shared publish walker's set of bits in a cell it has claimed (the state byte atomically: ts_hdr_claim_mark) */
#define ts_shape_set_bits_shared(o, b) ({ __typeof__(o) _so = (o); uint32_t _sb = (uint32_t)(b); \
    if (!TS_HDR_IS_COMPACT_INSTANCE(&_so->h)) TS_OBJ_HEAD(_so)->TS_OBJ_SHAPE_FIELD |= _sb; \
    ts_hdr_state_or_shared(&_so->h, TS_STATE_OF_SHAPE(_sb)); (void)0; })
/* Shape-owned key and attribute vectors (object_model_v2_design.md, slice
   A2b). A shaped object (shape != 0) stores only values, 8 bytes each; its
   keys and flags are the vectors of its shape, indexed by slot. Dictionary
   objects (shape 0) keep per-entry keys and flags. */
extern ts_key** g_ts_shape_keys;
extern uint8_t** g_ts_shape_flags;
/* Static-slot probes (docs/static_slots_design.md) index a shape's key vector
   at a compile-time slot below TS_STATIC_SLOT_LIMIT without a length test:
   every vector has at least that many entries, the tail filled with
   TS_KEY_NONE (no key encoding reaches it), and shapes 0 and 1 point at
   all-NONE vectors. */
#define TS_KEY_NONE 0xFFFFFFFFu
#define TS_STATIC_SLOT_LIMIT 16u
/* The probes' tables: per shape, flat ([shape * TS_STATIC_SLOT_LIMIT + slot]),
   the keys of its first slots that a probe may take (for reads every slot
   that is not an accessor, for writes plain writable data), TS_KEY_NONE
   elsewhere: one load validates both the key and its attributes. */
extern ts_key* g_ts_probe_rkeys;
extern ts_key* g_ts_probe_wkeys;
#define TS_PROP_IC_SIZE 4
/* A cache entry's slot word carries the property's attribute flags in its
   top byte, so an inline hit knows whether the slot is plain writable data
   without consulting the shape. */
#define TS_PIC_SLOT_MASK 0x00FFFFFFu
#define TS_PIC_FLAGS_SHIFT 24u
/* What the read and the store in line ask of a plain receiver's entry, one bit each: plain data (no accessor, no integer
   slot), and plain data that is writable. No other entry has them: not a class instance's, nor an empty one, whose shape
   is that of an object without a hidden class. */
#define TS_PIC_READ_BIT 0x80000000u
#define TS_PIC_STORE_BIT 0x40000000u
static inline uint32_t ts_prop_ic_slot_word(uint32_t slot, uint32_t flags){
  uint32_t w = slot | (flags & 0x3Fu) << TS_PIC_FLAGS_SHIFT;
  if (flags & (uint32_t)(TS_PROP_ACCESSOR | TS_PROP_INT32)) return w;
  return w | TS_PIC_READ_BIT | ((flags & (uint32_t)TS_PROP_WRITABLE) ? TS_PIC_STORE_BIT : 0u);
}
/* A sized class instance's entry (docs/pic_sized_inline_design.md): `shape`
   holds the instance's class word tagged with these bits, `slot` the struct
   offset under TS_PIC_SLOT_MASK and the slot's kind above it (the TS_FIELD_*
   kind from the class descriptor). The plain-object probes compare a
   receiver's whole shape word, integrity bits included, with the same
   entries: the tag has the compact bit, which no receiver of theirs has (the
   top bit alone was a sealed object's of the hidden class with the class
   word's number). A class word names one layout for the program's run
   (layouts are registered before main); an instance relinked by the program
   has its allocation class's layout and matches that class's entry. */
#define TS_PIC_SIZED_TAG 0x90000000u
#define TS_PIC_SIZED_FLAG 0x80u
/* the site has read a property a plain receiver inherits from its direct prototype (ts_rt.c,
   the inherited reads' table): only such a site probes the table on its inline misses */
#define TS_PIC_INHERITED_FLAG 0x40u
#define TS_PIC_ABSENT_DEPTH_MASK 0x3fu
typedef struct {
  uint32_t shape;
  uint32_t slot;
} ts_prop_ic_entry;
/* A site's own record carries the epoch of the addition cache (ts_rt.c); a
   read site's absent record carries it with this bit set, so a store's check
   can never accept a read's record or the other way round. The epoch stays
   below the bit (it saturates instead of wrapping). */
#define TS_ABSENT_EPOCH_TAG 0x80000000u
typedef struct {
  /* A plain receiver's entry stands where its shape word says (ts_prop_ic_at): the read and the store in line look at
     that one. The entries of class instances, of dictionaries (shape 0) and of a site whose keys vary stand anywhere:
     their readers compare all four, with their keys. An empty entry's slot is one the site knows from another layout. */
  ts_prop_ic_entry entries[TS_PROP_IC_SIZE];
  ts_key keys[TS_PROP_IC_SIZE];
  uint8_t factor;    /* of the shape word: what tells the site's layouts apart (ts_prop_ic_at; ts_rt.c prop_ic_seat) */
  uint8_t misses;
  uint8_t megamorphic : 1;
  uint8_t next : 3;  /* the entries filled, up to four; then 4 + the next to give up */
  /* the low bits: the absent record's chain depth (at most 3); the top bit
     (TS_PIC_SIZED_FLAG): the site holds an entry for a sized class instance
     (prop_ic_fill_sized_site), so the inline probe for such receivers runs
     only then and a site that only ever sees plain objects pays one byte
     test on its misses; the next one (TS_PIC_INHERITED_FLAG): the site has
     read an inherited property of a plain receiver */
  uint8_t absent_depth;
  /* The site's record: for a store, the addition it last performed
     (docs/site_add_transition_design.md); for a read, the absent property it
     last proved (docs/absent_reads_inline_design.md). rec_epoch is the epoch
     of the addition cache, tagged with TS_ABSENT_EPOCH_TAG for an absent
     record. */
  uint32_t rec_epoch;
  union {
    /* The addition: the receiver's shape word before and after, the slot (its
       length before), the key and the direct prototype. The out-of-line
       store consults it before probing for an existing key, so a
       constructor's field-by-field initialization costs one compare sequence
       and the append. */
    struct { uint32_t add_shape_before, add_shape_after, add_slot; ts_key add_key; tsv add_proto; };
    /* The absent read: receivers with either shape word lack absent_key, and
       so does every link of the prototype chain the out-of-line read walked:
       absent_depth plain shaped objects with these shape words, then the end
       of the chain. A second receiver shape with the same chain (a site that
       sees two layouts of one class) takes absent_shape2, which repeats
       absent_shape until then. */
    struct { uint32_t absent_shape; ts_key absent_key; uint32_t absent_proto_shape[3]; uint32_t absent_shape2; };
  };
} ts_prop_ic;
#define TS_PROP_IC_INIT {0}
/* Which entry is a shape word's: two bits of its product with the site's odd factor (0: the first entry, for a
   site of one layout). Some factor below 256 tells the layouts of 98 of 100 sites of four apart; two neighbouring bits
   of the word itself do that for half of them. */
_Static_assert(offsetof(ts_prop_ic, entries) == 0 && sizeof(ts_prop_ic_entry) == 8 && TS_PROP_IC_SIZE == 4, "an entry's place");
static inline uint32_t ts_prop_ic_at(uint32_t shape_word, uint32_t factor){ return shape_word * factor >> 8 & 3u; }
/* that entry in one load: the shape word below, the slot word above */
static inline uint64_t ts_prop_ic_load(const ts_prop_ic* ic, uint32_t shape_word){
  uint64_t x;
  memcpy(&x, (const char*)ic + 8u * (size_t)ts_prop_ic_at(shape_word, ic->factor), sizeof x);
  return x;
}
#if TS_ISO_MODE
/* a site's inline cache in the isolate's table */
#define TS_ISO_IC(k) (&((ts_prop_ic*)TS_ISO()->ics)[k])
#define TS_ISO_MIC(k) (&((ts_method_site_ic*)TS_ISO()->mics)[k])
#endif
_Static_assert(sizeof(ts_prop_ic) == 80, "ts_prop_ic keeps its size: one per access site");
#ifdef TSAOT_RT_STATS
extern unsigned long long g_ts_pic_get_calls, g_ts_pic_get_hits;
extern unsigned long long g_ts_slot_inline_hits, g_ts_slot_external_hits;
extern unsigned long long g_ts_pic_set_calls, g_ts_pic_set_hits;
#define TS_RT_STAT_PIC_GET_CALL() (g_ts_pic_get_calls++)
#define TS_RT_STAT_PIC_GET_HIT()  (g_ts_pic_get_hits++)
#define TS_RT_STAT_SLOT(o, slot) ((slot) < ts_kw_cap(&(o)->h) ? g_ts_slot_inline_hits++ : g_ts_slot_external_hits++)
extern unsigned long long g_ts_pic_entry_hits[4], g_ts_pic_keyval_hits, g_ts_pic_ool_hits;
#define TS_RT_STAT_PIC_ENTRY(i) (g_ts_pic_entry_hits[(i)]++)
/* Statistics build only: per-key histograms of the inline hits (which keys the
   in-line reads and writes answer). */
extern unsigned long long g_ts_key_inline_get[65536], g_ts_key_inline_set[65536];
#define TS_RT_STAT_INLINE_KEY(arr, key) do { if ((uint32_t)(key) < 65536u) arr[(uint32_t)(key)]++; } while (0)
extern unsigned long long g_ts_static_get_hit, g_ts_static_get_miss, g_ts_static_set_hit, g_ts_static_set_miss, g_ts_static_learned;
extern unsigned long long g_ts_key_static_get_miss[65536], g_ts_key_static_set_miss[65536];
#define TS_RT_STAT_STATIC(c) (g_ts_static_##c++)
#define TS_RT_STAT_STATIC_MISS_KEY(arr, key) do { if ((uint32_t)(key) < 65536u) arr[(uint32_t)(key)]++; } while (0)
/* Statistics build: where a static miss actually found the key (slot 0..15,
   16 = elsewhere or absent, 17 = not a plain shaped object). */
extern unsigned long long g_ts_static_miss_slot[65536u * 18u];
void ts_rt_stat_static_miss_slot(tsv obj, ts_key key);
#define TS_RT_STAT_STATIC_MISS_SLOT(obj, key) ts_rt_stat_static_miss_slot(obj, key)
#define TS_RT_STAT_PIC_KEYVAL() (g_ts_pic_keyval_hits++)
/* Statistics build: the outcomes of the in-line Map and Set probes (ts_map_probe_num and the typed
   probes below): number keys by the direct table or the hash index, hit or absent; string and
   reference keys; the calls that left for the general entry. */
extern unsigned long long g_ts_mapprobe[16];
#define TS_RT_STAT_MAPPROBE(i) (g_ts_mapprobe[(i)]++)
#define TS_RT_STAT_PIC_OOL() (g_ts_pic_ool_hits++)
#define TS_RT_STAT_PIC_SET_CALL() (g_ts_pic_set_calls++)
#define TS_RT_STAT_PIC_SET_HIT()  (g_ts_pic_set_hits++)
#else
#define TS_RT_STAT_PIC_GET_CALL() ((void)0)
#define TS_RT_STAT_PIC_GET_HIT()  ((void)0)
#define TS_RT_STAT_SLOT(o, slot) ((void)0)
#define TS_RT_STAT_PIC_ENTRY(i) ((void)0)
#define TS_RT_STAT_INLINE_KEY(arr, key) ((void)0)
#define TS_RT_STAT_STATIC(c) ((void)0)
#define TS_RT_STAT_STATIC_MISS_KEY(arr, key) ((void)0)
#define TS_RT_STAT_STATIC_MISS_SLOT(obj, key) ((void)0)
#define TS_RT_STAT_PIC_KEYVAL() ((void)0)
#define TS_RT_STAT_MAPPROBE(i) ((void)0)
#define TS_RT_STAT_PIC_OOL() ((void)0)
#define TS_RT_STAT_PIC_SET_CALL() ((void)0)
#define TS_RT_STAT_PIC_SET_HIT()  ((void)0)
#endif
/* accessor property: stored as a prop's value (OBJECT-tagged, kind ACCESSOR).
   getter/setter are function values (TS_UNDEFINED when absent). g_this/s_this
   record whether the getter/setter want `this` as a leading arg: true for
   function-expression accessors (this = the object), false for arrow accessors
   (lexical this; they only see their captured cells). */
typedef struct { ts_gc_header h; tsv getter; tsv setter; uint8_t g_this, s_this; } ts_accessor;
/* A Symbol value (symbol_design.md). OBJECT-tagged heap value with kind
   TS_KIND_SYMBOL (no spare NaN-box selector). sym_id is unique per symbol
   (heap identity); === is pointer equality, so Symbol.for / well-known symbols
   are singletons. wksym = TS_WKSYM_* id if this is a well-known symbol, else
   0xffffffff. registered = created via Symbol.for. description is the desc
   string (or undefined). The property key for obj[sym] is TS_KEY_USERSYM(sym_id)
   for ordinary symbols, or TS_KEY_WKSYM(wksym) for well-known ones.
   A Symbol has the object selector, and the property path reads a property bag's map out of it
   before anything tells its kind (ts_is_propbag leaves out a BigInt only: `JSON.stringify({ v:
   Symbol.match })` looks for the value's own `toJSON`). The cell therefore covers ts_obj_common's
   extent, and the words where an object keeps its map's length and index stay zero (gc_alloc
   zero-fills; asserted below), so that map reads empty. */
typedef struct { ts_gc_header h; uint32_t shape, kw_zero; uint32_t sym_id; uint32_t wksym; tsv description; uint8_t registered; uint8_t pad_[3]; uint32_t map_len_zero; uint32_t* map_index_zero; } ts_symbol;
/* Common object header shared by ALL "object-like" GC values (unified object
   model, see docs/unified_object_model.md). Every object kind (plain object,
   class instance, Array, Map, Set, Function, ...) begins with this prefix so the
   dynamic property path (ts_get/ts_set, proto chain) operates on it uniformly.
   ts_object IS this common header (layout unchanged); specialized kinds embed it
   as their first member and append their own fields. The named-property map
   (props) is lazily allocated: NULL/0 until a named property is actually set, so
   element-only arrays stay light (V8-style fast->dictionary transition). */
/* A named-property map. A shaped object keeps its values past the in-object
   slots in `props` (as tsv, `cap` of them) and its keys in the shape; a
   dictionary keeps ts_prop entries. The map is lazily allocated: NULL/0
   until a named property is actually set, so element-only arrays stay light
   (V8-style fast->dictionary transition). Objects with enough named
   properties get a sparse open-addressing index; small ones keep it NULL
   and the cache-friendly linear scan. */
typedef struct ts_propmap {
  ts_prop* props; uint32_t cap, len;
  uint32_t* prop_index;          /* capacity in prop_index[0], entries after it */
} ts_propmap;
typedef struct ts_obj_common {
  ts_gc_header h;
  /* A sized class instance's class index plus one: its class's position in
     a depth-first numbering of the class forest, so a class and its
     subclasses are one interval (docs/class_index_dispatch_design.md); 0 for
     every other object and after a user-level prototype change, TS_CLS_PROTO
     on a class's prototype object. The generated code's interval tests and the
     inline probes read this word and the shape before they know the cell's kind,
     so a cell that does not embed this prefix (a Symbol, a Proxy, a coroutine)
     keeps both offsets zero (`cls`, `shape` in those structs, asserted there;
     gc_alloc zero-fills): any other bytes there are a class index by chance. */
  /* Low 27 bits are hidden-class identity (TS_SHAPE_MAX). Bit 27 is
     TS_SHAPE_HAS_EXT_BIT, bit 28 is TS_SHAPE_COMPACT_BIT, and bits 29..31
     store integrity flags (frozen, non-extensible, sealed). The runtime reads and
     writes it through the ts_shape_* accessors alone (docs/cell_header_design.md, H3). */
  uint32_t TS_OBJ_SHAPE_FIELD;
  ts_kword kw;
  tsv proto;                   /* prototype chain handle (object/function or null) */
  /* The property map, in place. The runtime reads it through obj_map /
     obj_map_plain (docs/cell_header_design.md, H2; tests/propmap_access_gate.sh);
     the field names stay for generated code. */
  union {
    ts_propmap map;
    struct { ts_prop* props; uint32_t cap, len; uint32_t* prop_index; };
  };
} ts_obj_common;
#define TS_CELL_ZERO_WORDS(T) (offsetof(T, shape) == offsetof(ts_obj_head, TS_OBJ_SHAPE_FIELD) && offsetof(T, kw_zero) == offsetof(ts_obj_head, kw))
_Static_assert(TS_CELL_ZERO_WORDS(ts_symbol), "a Symbol answers the class and shape words with zero");
/* (the index word stood past the 40-byte cell once the size classes went to 8 bytes: the lookup read the
   next cell's header as the index and faulted, tests/conformance/exhaustive/regexp/regexp_protocol.ts) */
/* (the map is the prefix's last member, after `proto`; its words are named through ts_propmap here, not
   through the prefix: tests/propmap_access_gate.sh) */
#define TS_OBJ_COMMON_MAP_AT (offsetof(ts_obj_common, proto) + sizeof(tsv))
_Static_assert(sizeof(ts_obj_common) == TS_OBJ_COMMON_MAP_AT + sizeof(ts_propmap), "the property map ends the common prefix");
_Static_assert(sizeof(ts_symbol) >= sizeof(ts_obj_common) &&
               offsetof(ts_symbol, map_len_zero) == TS_OBJ_COMMON_MAP_AT + offsetof(ts_propmap, len) &&
               offsetof(ts_symbol, map_index_zero) == TS_OBJ_COMMON_MAP_AT + offsetof(ts_propmap, prop_index),
               "a Symbol read as a property bag has an empty map inside its own cell");
/* The class index word of a class's prototype object: no instance's, so
   intervals and tables reject it, and relinking such an object
   (setPrototypeOf on a class prototype) is what can change an instance's
   chain (g_class_relinked). */
#define TS_CLS_PROTO 0xFFFFFFFFu
/* Set on a sized instance's class index word by a user-level prototype
   change (docs/closed_receivers_design.md, slice 2): the word stays its
   allocation class, so its layout is still found from it, but it falls out
   of every interval (instanceof, field guards, dispatch tables). */
#define TS_CLS_RELINKED 0x80000000u
/* ts_object is exactly the common header (plain object / class-instance prefix). */
typedef struct ts_obj_common ts_object;
/* A sidecar object's prefix (docs/cell_header_design.md, H2): the common
   prefix's header, class word, shape and prototype at the same offsets, and
   instead of the 24-byte property map one pointer to an owned sidecar
   holding it, NULL until the first own dynamic property. Used by arrays,
   collections, functions, typed arrays, and frozen-emitter class structs. */
typedef struct ts_sized_head {
  ts_gc_header h;
  uint32_t TS_OBJ_SHAPE_FIELD;
  ts_kword kw;
  tsv proto;
  ts_propmap* dyn;
} ts_sized_head;
_Static_assert(sizeof(ts_sized_head) == 32, "a sidecar prefix is 32 bytes");
_Static_assert(offsetof(ts_sized_head, proto) == offsetof(ts_obj_common, proto) &&
               offsetof(ts_sized_head, TS_OBJ_SHAPE_FIELD) == offsetof(ts_obj_head, TS_OBJ_SHAPE_FIELD) &&
               offsetof(ts_sized_head, kw) == offsetof(ts_obj_head, kw) &&
               offsetof(ts_obj_common, TS_OBJ_SHAPE_FIELD) == offsetof(ts_obj_head, TS_OBJ_SHAPE_FIELD) &&
               offsetof(ts_obj_common, kw) == offsetof(ts_obj_head, kw),
               "the prefixes share the header (and its class word), the shape word, the per-kind word and the prototype");
/* A compact class instance's prefix (8 bytes): the header alone, its class word at bytes 4-7; its shape is its
   state bits (no shape word: ts_shape_word builds one with the hidden class NONE), its site the header's ordinal
   (csite), its extent its class's struct size (the registry). Arrays, Maps and Sets keep the 16-byte prefix
   (ts_obj_head). Its default prototype
   is looked up by `cls` and any rare own dynamic properties or custom prototype
   live in the compact extension side table (guarded by TS_SHAPE_HAS_EXT_BIT). */
typedef struct __attribute__((aligned(8))) ts_compact_head {
  ts_gc_header h;
} ts_compact_head;
/* (aligned: a class of int32 fields alone would otherwise make a 4-aligned stack instance, docs/cell_header_design.md,
   "Alignment and cache lines") */
_Static_assert(sizeof(ts_compact_head) == 8 && _Alignof(ts_compact_head) == 8,
               "a compact class instance's prefix is 8 bytes, 8-byte aligned");
_Static_assert(sizeof(ts_obj_head) == 16, "every other object kind's prefix starts with 16 bytes");
/* every generated class struct: 8-byte aligned and sized, its 8-byte fields at multiples of 8 */
#define TS_CLASS_LAYOUT_ASSERT(T) _Static_assert(_Alignof(T) == 8 && sizeof(T) % 8 == 0, #T ": a class struct is 8-byte aligned and sized")
/* An object's property map. Any object: obj_map, which for a sidecar object
   without a sidecar yet answers the shared empty map (read-only memory: a
   write through it faults; writers take obj_map_w). Only kinds whose map
   stays in place can use obj_map_plain. Arrays can be shaped and still
   keep their map in a sidecar. */
extern const ts_propmap g_ts_empty_propmap;
TS_RT_PATH_ATTR(TS_RT_NORETURN) void ts_abort_msg(const char* m);
TS_RT_PATH_ATTR(TS_RT_SLOW_CALL) ts_propmap* ts_obj_sidecar_map_slow(const ts_object* o);
TS_RT_PATH_ATTR(TS_RT_SLOW_CALL) tsv ts_obj_compact_proto_slow(const ts_object* o);
#if TS_ISO_MODE
TS_RT_PATH_ATTR(TS_RT_SLOW_CALL) tsv ts_obj_default_proto_slow(const ts_object* o);
#endif
static inline int ts_obj_is_compact(const ts_object* o){ return (ts_shape_compact(o)) != 0; }
static inline int ts_obj_has_ext(const ts_object* o){ return (ts_shape_ext(o)) != 0; }
static inline tsv ts_obj_proto(const ts_object* o){
  if (TS_RT_UNLIKELY(ts_shape_compact(o))) return ts_obj_compact_proto_slow(o);
  tsv p = o->proto;
#if TS_ISO_MODE
  if (TS_RT_UNLIKELY(p == TS_UNDEFINED)) return ts_obj_default_proto_slow(o);
#endif
  return p;
}
static inline ts_propmap* obj_map(const ts_object* o){
  if (TS_RT_UNLIKELY(o->h.flags & TS_HDR_SIDECAR)) return ts_obj_sidecar_map_slow(o);
  return (ts_propmap*)&o->map;
}
#if defined(__SANITIZE_ADDRESS__) || defined(TSAOT_RT_STATS)
#define TS_RT_CHECK_PLAIN_MAP 1
#elif defined(__has_feature)   /* (clang's: GCC's preprocessor refuses the call even behind a defined()) */
#if __has_feature(address_sanitizer)
#define TS_RT_CHECK_PLAIN_MAP 1
#endif
#endif
static inline ts_propmap* obj_map_plain(const ts_object* o){
#if defined(TS_RT_CHECK_PLAIN_MAP)
  if (o->h.flags & TS_HDR_SIDECAR) ts_abort_msg("obj_map_plain on an object whose map is in its sidecar");
#endif
  return (ts_propmap*)&o->map;
}
static inline uint32_t ts_obj_shape_id(const ts_object* o){ return ts_shape_id(o); }
static inline uint32_t ts_obj_integrity(const ts_object* o){ return ts_shape_integrity(o); }
/* The same of an object the path has found to have a shape word of its own, read from that word (the plain
   stores have loaded it for their probe: H3's `state` would be one more load there). */
static inline uint32_t ts_obj_integrity_plain(const ts_object* o){ return ts_shape_integrity_plain(o); }
/* A typed direct store's test of its receiver (docs/published_graphs_design.md,
   "Enforcement"): the frozen bit of the shape word, read from the tagged
   value the store untags anyway. Sealed and non-extensible instances keep
   their declared fields writable, as in JS. */
#define TS_OBJ_FROZEN_BIT 0x20000000u
static inline int ts_store_frozen(tsv v){ return (ts_shape_frozen(((const ts_object*)ts_obj_ptr(v)))) != 0; }
/* The same of a private field, which Object.freeze does not close: only what another heap may read refuses it. */
static inline int ts_store_frozen_private(tsv v){ return ts_store_frozen(v) && (((const ts_object*)ts_obj_ptr(v))->h.flags & TS_HDR_PUBLISHED) != 0; }
static inline void ts_obj_set_shape(ts_object* o, uint32_t shape){
  ts_shape_set_id(o, shape);
}
static inline void ts_obj_add_integrity(ts_object* o, uint32_t flags){
  ts_shape_set_bits(o, (flags & 7u) << 29);
}
/* In-object value slots (docs/object_model_v2_design.md, slice A3): a plain
   object allocated with inline capacity keeps its first inline_cap property
   values right after the header; the external vector holds the rest. */
#define TS_INLINE_SLOTS_DEFAULT 4u
#define TS_INLINE_SLOTS_MAX 255u
static inline tsv* ts_obj_inline_vals(ts_object* o){ return (tsv*)((char*)o + sizeof(ts_object)); }
static inline tsv* ts_obj_slot_ptr(ts_object* o, uint32_t slot){
  uint32_t ic = (o->h.flags & TS_HDR_SIDECAR) ? 0u : ts_kw_cap(&o->h);
  return slot < ic ? &ts_obj_inline_vals(o)[slot] : &((tsv*)obj_map(o)->props)[slot - ic];
}
static inline tsv* ts_obj_slot_ptr_plain(ts_object* o, uint32_t slot){
  uint32_t ic = ts_kw_cap(&o->h);
  return slot < ic ? &ts_obj_inline_vals(o)[slot] : &((tsv*)obj_map_plain(o)->props)[slot - ic];
}
/* A sized class instance (registered struct storage after the header) versus
   a plain object whose cell is the header plus its inline slots: the
   TS_HDR_SIZED flag, set only on objects (docs/cell_header_design.md). */
static inline int ts_obj_is_sized(const ts_object* o){
  return (o->h.flags & TS_HDR_SIZED) != 0;
}
/* A sized instance's struct bytes, the ts_object header included: its
   extent words after the header (inline_cap low, hdr_spare high). Exact,
   as the allocation's size was: layouts and the location cache compare it. */
TS_RT_PATH_ATTR(TS_RT_SLOW_CALL) size_t ts_compact_instance_bytes(const ts_object* o);
static inline size_t ts_obj_sized_bytes(const ts_object* o){
  if (ts_obj_is_compact_instance(o)) return ts_compact_instance_bytes(o);
  return sizeof(ts_sized_head) + sizeof(tsv) * ((size_t)ts_kw_cap(&o->h) | (size_t)ts_kw_spare(&o->h) << 8);
}
/* The extent the two header bytes can describe: 65,535 words after the
   class instance's prefix (module records are the largest classes: 2,428
   fields in the TypeScript compiler). A struct size below the prefix, off
   the word grid or past the extent aborts with a message, never truncates. */
#define TS_SIZED_EXTENT_MAX 65535u
__attribute__((noreturn)) void ts_sized_extent_abort(size_t bytes);
static inline size_t ts_sized_extent_words(size_t bytes){
  if (TS_RT_UNLIKELY(bytes < sizeof(ts_sized_head) || (bytes - sizeof(ts_sized_head)) % sizeof(tsv) != 0 ||
                     (bytes - sizeof(ts_sized_head)) / sizeof(tsv) > TS_SIZED_EXTENT_MAX))
    ts_sized_extent_abort(bytes);
  return (bytes - sizeof(ts_sized_head)) / sizeof(tsv);
}
static inline size_t ts_compact_extent_words(size_t bytes){
  if (TS_RT_UNLIKELY(bytes < sizeof(ts_compact_head) || (bytes - sizeof(ts_compact_head)) % sizeof(tsv) != 0 ||
                     (bytes - sizeof(ts_compact_head)) / sizeof(tsv) > TS_SIZED_EXTENT_MAX))
    ts_sized_extent_abort(bytes);
  return (bytes - sizeof(ts_compact_head)) / sizeof(tsv);
}
/* A class instance's header (heap, stack and stack-check instances alike):
   its map is in its sidecar (TS_HDR_SIDECAR; the prefix has no room for one
   in place), and a sized one carries TS_HDR_SIZED and the extent. A
   header-only instance (a class without struct fields) has no extent and
   is not sized, as it was when the allocation size decided. One of the
   writers of inline_cap and hdr_spare the header gate admits
   (tests/header_bytes_gate.sh). */
/* A plain object's header: its in-object value slots (inline_cap). */
static inline void gc_hdr_init_plain(ts_gc_header* h, uint32_t slots){ ts_kw_set_cap(h, (uint8_t)slots); }
static inline void ts_hdr_init_sized(ts_gc_header* h, size_t bytes){
  size_t words = ts_sized_extent_words(bytes);
  ts_kw_set_cap(h, (uint8_t)words);
  ts_kw_set_spare(h, (uint8_t)(words >> 8));
  h->flags |= (uint8_t)(words ? TS_HDR_SIDECAR | TS_HDR_SIZED : TS_HDR_SIDECAR);
}
static inline void ts_hdr_init_compact(ts_gc_header* h, size_t bytes){
  size_t words = ts_compact_extent_words(bytes);
  h->flags |= (uint8_t)(words ? TS_HDR_SIDECAR | TS_HDR_SIZED : TS_HDR_SIDECAR);
}
/* A typed class-field access (a struct offset) must take ts_get / ts_set for a
   receiver without the sized-instance layout: a Proxy, a plain object relinked
   behind a class prototype, a borrowed method's `this`. g_typed_slow, raised
   where such a receiver can arise, gates the test so a program that never does
   any of that keeps one predictable branch (docs/foreign_receivers_design.md). */
#if !TS_ISO_MODE
extern int g_typed_slow;
#endif
/* g_typed_slow's bits (docs/closed_receivers_design.md, slice 2): ANY, a
   foreign receiver may reach any typed access (a Proxy, a relink, a
   converted instance), which then tests it; THIS, a class method may run
   with a foreign `this` (one was read as a value or borrowed), which the
   method's entry tests, raising ANY when one arrives. */
#define TS_TYPED_SLOW_ANY 1
#define TS_TYPED_SLOW_THIS 2
TS_RT_PATH_ATTR(TS_RT_COLD_CALL) void ts_foreign_this_seen(void);
void ts_class_prototype_seen(void);
/* Set by a program the exporter proved to have closed receivers
   (docs/closed_receivers_design.md): its typed accesses do not test
   g_typed_slow, so raising it there stops the program instead. */
#if !TS_ISO_MODE
extern int g_closed_receivers;
#endif
/* Conservative roots (docs/conservative_roots_design.md): the generated main
   sets it when its functions keep no GC frames; the collectors then scan the
   native stack for references, validated against the allocation bitmap. */
extern int g_conservative_roots;
void ts_gc_set_conservative_roots(int on);   /* the flag, every young allocation's bit from then on */
int ts_gc_debug_alloc_bit(tsv v);      /* the allocation bit of a cell (tests) */
int ts_gc_debug_cell_gen(tsv v);       /* a cell header's generation (tests) */
extern uintptr_t g_gc_debug_watch;    /* tests: the conservative scan reports the word naming this cell */
static inline int ts_typed_slow(tsv v){
  return !ts_is_obj(v) || !ts_obj_is_sized((const ts_object*)ts_obj_ptr(v));
}
/* A receiver outside the class interval [lo, lo + span) of a typed access
   (the class index words of the access's class and its subclasses): not a
   sized instance of them as allocated and never relinked. Once g_typed_slow
   is up, typed accesses test this instead of the layout alone, so a sized
   instance of another class (a borrowed or grafted method's `this`) takes
   the generic path too. */
/* A checking build's assertion (the analyzer's TSAOT_PROOF_CHECK=1, emit_proof_checks): a parameter typed with
   a class, or a method's `this`, is undefined, null or an instance whose class word is in the class's
   interval. Anything else is what the generated code would read through the class's layout: the place and the
   two classes on stderr, then an abort (TSAOT_PROOF_CHECK=report in the environment: once a place, and on). */
void ts_proof_check_class(tsv v, uint32_t lo, uint32_t span, const char* fn, int param, const char* cls);
/* A word that the generated code reads as a number untested (the analyzer's TSAOT_NUMBER_CHECK=1). */
double ts_proof_number_failed(tsv v, const char* place);
static inline double ts_proof_number(tsv v, const char* place){ return ts_is_num(v) ? ts_to_num(v) : ts_proof_number_failed(v, place); }
/* The same build's assertion of an array fact (emit_c.rs, "Array fields"): what a field's read or a call
   handed over is an array (level 2), or an array, undefined or null (level 1). */
void ts_proof_check_array(tsv v, int level, const char* fn, int local);
/* Parameter object / unfrozen / typed-array proofs (TSAOT_PROOF_CHECK=1). */
void ts_proof_check_object(tsv v, const char* fn, int param);
void ts_proof_check_unfrozen(tsv v, const char* fn, int param);
void ts_proof_check_ta(tsv v, int fact, const char* fn, int local);
static inline int ts_typed_outside(tsv v, uint32_t lo, uint32_t span){
  return !ts_is_obj(v) || (uint32_t)(ts_obj_cls(((const ts_object*)ts_obj_ptr(v))) - lo) >= span;
}
/* A borrowed method's `this` that is not an instance of the class its `this.m()` was resolved from
   (docs/foreign_receivers_design.md, "Direct calls on a borrowed `this`"): a class without struct fields has plain
   objects for instances, so its test is the prototype, then the chain (a subclass's instance). */
TS_RT_PATH_ATTR(TS_RT_COLD_CALL) int ts_this_outside_proto_slow(tsv v, tsv proto);
static inline int ts_this_outside_proto(tsv v, tsv proto){
  if (TS_RT_LIKELY(ts_is_obj(v) && ts_obj_proto((const ts_object*)ts_obj_ptr(v)) == proto)) return 0;
  return ts_this_outside_proto_slow(v, proto);
}
/* A class method read as a value (not called): it may run with any `this`
   from here on (docs/closed_receivers_design.md, slice 2). In line: a site
   in a loop costs a load and a branch once the flag is up. */
TS_RT_PATH_ATTR(TS_RT_COLD_CALL) void ts_note_method_escape_slow(void);
static inline void ts_note_method_escape(void){
  if (TS_RT_UNLIKELY(!(g_typed_slow & TS_TYPED_SLOW_THIS))) ts_note_method_escape_slow();
}

enum {
  TS_STR_FLAG_ASCII = 1u << 0,
  TS_STR_FLAG_STATIC = 1u << 1,
  TS_STR_FLAG_VIEW = 1u << 2,
  TS_STR_FLAG_HASHED = 1u << 3,
  TS_STR_FLAG_UTF16 = 1u << 4,
  /* a flat (non-view) string's `offset` holds its UTF-8 byte length (the
     host's Buffer.byteLength; a source text is measured a few times) */
  TS_STR_FLAG_UTF8LEN = 1u << 6,
  /* a flat (non-view) string's `offset` holds its interned property-key id: a string used as a
     dynamic key (`children[part]`, `params[name] = v`) is interned once (exclusive with UTF8LEN) */
  TS_STR_FLAG_KEY = 1u << 7,
  /* Internal-only storage owner for appendable prefix views. A BUFFER value
     must never be returned as a JavaScript string; public values are VIEW
     cells whose parent points at this contiguous storage. */
  TS_STR_FLAG_BUFFER = 1u << 5,
  /* Flat strings produced by 1st / 2nd concatenation: a 3rd chained concat on
     the left operand promotes to a growable BUFFER so `s += piece` loops stay
     O(N), while one-shot, two-shot, and forked concats stay compact flat cells. */
  TS_STR_FLAG_CONCAT1 = 1u << 8,
  TS_STR_FLAG_CONCAT2 = 1u << 9
};

typedef struct ts_string {
  ts_gc_header h;
  uint32_t len, hash, flags;
  uint32_t offset;  /* VIEW's UTF-16 code-unit offset, or a flat string's cached key or byte length */
  tsv parent;       /* VIEW refers directly to a flat string or a builder buffer */
  char data[];
} ts_string;
_Static_assert(sizeof(ts_string) == 32 && offsetof(ts_string, data) == 32,
               "string cells pack offset before parent with no padding");

typedef struct ts_strview {
  const char* data;
  uint32_t len;     /* JS length: UTF-16 code units */
  uint32_t hash;
  uint32_t flags;
  /* For an immediate short string data==NULL. The first four native-order
     bytes live here and an optional fifth byte uses hash's low byte (HASHED is
     clear). This fills the struct's former alignment padding, keeping
     sizeof(ts_strview)==24 on 64-bit hosts and avoiding a hot-call ABI change. */
  uint32_t immediate;
} ts_strview;
#if UINTPTR_MAX == UINT64_MAX
typedef char ts_strview_hot_abi_must_stay_24_bytes[
  sizeof(ts_strview) == 24 ? 1 : -1
];
#endif

static inline const char* ts_str_view_data(const ts_strview* v,
                                           char scratch[TS_SHORTSTR_MAX]){
  if (v->data) return v->data;
  uint32_t first = v->len < 4u ? v->len : 4u;
  memcpy(scratch, &v->immediate, first);
  if (v->len > 4u) scratch[4] = (char)(v->hash & 0xffu);
  return scratch;
}
static inline uint32_t ts_str_unit_size_flags(uint32_t flags){
  return (flags & TS_STR_FLAG_UTF16) ? 2u : 1u;
}
static inline uint32_t ts_str_storage_len_flags(uint32_t flags, uint32_t len){
  return len * ts_str_unit_size_flags(flags);
}
static inline uint16_t ts_str_cu_at_contiguous(ts_strview v, uint32_t i){
  if (v.flags & TS_STR_FLAG_UTF16){
    uint16_t cu;
    memcpy(&cu, v.data + ((size_t)i * 2u), sizeof(cu));
    return cu;
  }
  return (uint16_t)(unsigned char)v.data[i];
}
static inline uint16_t ts_str_cu_at_view(ts_strview v, uint32_t i){
  if (TS_RT_UNLIKELY(!v.data)){
    if (i < 4u) return (uint16_t)((const unsigned char*)&v.immediate)[i];
    return (uint16_t)(v.hash & 0xffu);
  }
  return ts_str_cu_at_contiguous(v, i);
}
/* An immediate short string's bytes copied into `buf` (TS_SHORTSTR_MAX bytes)
   and the view re-pointed at them as one-byte storage, so the contiguous
   paths (memchr, memcmp) apply; any other view is returned as is. */
static inline ts_strview ts_strview_materialize(ts_strview v, char* buf){
  if (v.data || !v.len) return v;
  memcpy(buf, &v.immediate, 4); buf[4] = (char)v.hash;   /* bytes 0-3 in the immediate, byte 4 in hash */
  v.data = buf; v.flags = TS_STR_FLAG_ASCII; v.hash = 0;
  return v;
}
/* An immediate short string's bytes into one-byte storage: they are its value's low bytes (two
   overlapping word stores, no unit loop). */
static inline void ts_short_str_put(char* d, tsv v){
  uint32_t len = ts_short_str_len(v);
  uint64_t bits = (uint64_t)v;
  if (len >= 4u){
    uint32_t lo = (uint32_t)bits, hi = (uint32_t)(bits >> ((len - 4u) * 8u));
    memcpy(d, &lo, 4); memcpy(d + len - 4u, &hi, 4);
  } else if (len){
    d[0] = (char)bits; d[len - 1u] = (char)(bits >> ((len - 1u) * 8u)); d[len >> 1] = (char)(bits >> ((len >> 1) * 8u));
  }
}
static inline void ts_str_cu_set(char* data, uint32_t flags, uint32_t i, uint16_t cu){
  if (flags & TS_STR_FLAG_UTF16){
    memcpy(data + ((size_t)i * 2u), &cu, sizeof(cu));
  } else {
    data[i] = (char)(cu & 0xffu);
  }
}
static inline int ts_str_same_storage_width(ts_strview a, ts_strview b){
  return ((a.flags ^ b.flags) & TS_STR_FLAG_UTF16) == 0;
}
static inline int ts_str_unit_eq_at(ts_strview xs, uint32_t xi, ts_strview ns, uint32_t ni){
  if (xs.data && ns.data && ts_str_same_storage_width(xs, ns)){
    uint32_t w = ts_str_unit_size_flags(xs.flags);
    return memcmp(xs.data + (size_t)xi * w, ns.data + (size_t)ni * w, w) == 0;
  }
  return ts_str_cu_at_view(xs, xi) == ts_str_cu_at_view(ns, ni);
}
/* A needle's units in the haystack's storage width, into `buf` (at least
   2 * TS_STR_NEEDLE_MAX bytes): a one-byte needle widened for a two-byte
   haystack, a two-byte needle narrowed for a one-byte one (impossible when a
   unit is beyond 0xFF: `*found` is 0 and the search is a miss). A needle that
   is too long or has no data pointer is returned as is. */
#define TS_STR_NEEDLE_MAX 32u
static inline ts_strview ts_strview_rewiden(ts_strview ns, ts_strview xs, char* buf, int* found){
  *found = 1;
  if (!ns.data || !xs.data || ts_str_same_storage_width(xs, ns) || ns.len > TS_STR_NEEDLE_MAX) return ns;
  if (xs.flags & TS_STR_FLAG_UTF16){
    for (uint32_t i = 0; i < ns.len; i++){ uint16_t cu = (uint16_t)(unsigned char)ns.data[i]; memcpy(buf + (size_t)i * 2u, &cu, 2); }
    ns.data = buf; ns.flags |= TS_STR_FLAG_UTF16;
    return ns;
  }
  for (uint32_t i = 0; i < ns.len; i++){
    uint16_t cu; memcpy(&cu, ns.data + (size_t)i * 2u, 2);
    if (cu > 0xFFu){ *found = 0; return ns; }
    buf[i] = (char)(unsigned char)cu;
  }
  ns.data = buf; ns.flags &= ~TS_STR_FLAG_UTF16;
  return ns;
}
/* Short byte-slice equality in line (up to 16 bytes via overlapping word loads,
   falling back to memcmp for longer slices; avoids memcmp call overhead on short
   identifiers and needles). */
static inline int ts_str_bytes_eq(const char* a, const char* b, size_t n){
  if (n > 16u) return memcmp(a, b, n) == 0;
  if (n >= 8u){ uint64_t x, y, u, v; memcpy(&x, a, 8); memcpy(&y, b, 8); memcpy(&u, a + n - 8u, 8); memcpy(&v, b + n - 8u, 8); return ((x ^ y) | (u ^ v)) == 0u; }
  if (n >= 4u){ uint32_t x, y, u, v; memcpy(&x, a, 4); memcpy(&y, b, 4); memcpy(&u, a + n - 4u, 4); memcpy(&v, b + n - 4u, 4); return ((x ^ y) | (u ^ v)) == 0u; }
  if (n >= 2u){ uint16_t x, y, u, v; memcpy(&x, a, 2); memcpy(&y, b, 2); memcpy(&u, a + n - 2u, 2); memcpy(&v, b + n - 2u, 2); return ((x ^ y) | (u ^ v)) == 0u; }
  return n == 0u || a[0] == b[0];
}
/* Compare an immediate short string's ASCII bytes (len 0..5) against one-byte storage `p`. */
static inline int ts_short_str_eq_bytes(tsv ss, const char* p, uint32_t len){
  uint64_t bits = (uint64_t)ss;
  if (len >= 4u){
    uint32_t a, b;
    memcpy(&a, p, 4); memcpy(&b, p + len - 4u, 4);
    uint32_t lo = (uint32_t)bits, hi = (uint32_t)(bits >> ((len - 4u) * 8u));
    return ((a ^ lo) | (b ^ hi)) == 0u;
  }
  if (len >= 2u){
    uint16_t a, b;
    memcpy(&a, p, 2); memcpy(&b, p + len - 2u, 2);
    uint16_t lo = (uint16_t)bits, hi = (uint16_t)(bits >> ((len - 2u) * 8u));
    return ((a ^ lo) | (b ^ hi)) == 0u;
  }
  return len == 0u || (uint8_t)p[0] == (uint8_t)bits;
}
static inline int ts_str_region_eq(ts_strview xs, uint32_t xi, ts_strview ns, uint32_t ni, uint32_t len){
  if (TS_RT_UNLIKELY(len == 0)) return 1;
  if (xs.data && ns.data){
    if (ts_str_same_storage_width(xs, ns)){
      uint32_t w = ts_str_unit_size_flags(xs.flags);
      return ts_str_bytes_eq(xs.data + (size_t)xi * w, ns.data + (size_t)ni * w, (size_t)len * w);
    }
    /* one side two-byte, the other one-byte (a two-byte source text against
       an interned identifier): the wide unit against the byte, in line */
    const char* wide = (xs.flags & TS_STR_FLAG_UTF16) ? xs.data + (size_t)xi * 2u : ns.data + (size_t)ni * 2u;
    const unsigned char* narrow = (const unsigned char*)((xs.flags & TS_STR_FLAG_UTF16) ? ns.data + ni : xs.data + xi);
    uint32_t k = 0;
    for (; k + 4u <= len; k += 4u){
      uint64_t w, n4;
      uint16_t tmp[4] = { narrow[k], narrow[k + 1u], narrow[k + 2u], narrow[k + 3u] };
      memcpy(&w, wide + (size_t)k * 2u, 8);
      memcpy(&n4, tmp, 8);
      if (w != n4) return 0;
    }
    for (; k < len; k++){
      uint16_t cu; memcpy(&cu, wide + (size_t)k * 2u, 2);
      if (cu != narrow[k]) return 0;
    }
    return 1;
  }
  if (xs.data && !ns.data && !(xs.flags & TS_STR_FLAG_UTF16)){
    char nbuf[TS_SHORTSTR_MAX];
    ns = ts_strview_materialize(ns, nbuf);
    return ts_str_bytes_eq(xs.data + xi, ns.data + ni, len);
  }
  if (ns.data && !xs.data && !(ns.flags & TS_STR_FLAG_UTF16)){
    char xbuf[TS_SHORTSTR_MAX];
    xs = ts_strview_materialize(xs, xbuf);
    return ts_str_bytes_eq(xs.data + xi, ns.data + ni, len);
  }
  for (uint32_t k=0;k<len;k++){
    if (ts_str_cu_at_view(xs, xi + k) != ts_str_cu_at_view(ns, ni + k)) return 0;
  }
  return 1;
}
static inline long long ts_str_find_unit_view(ts_strview xs, uint16_t wanted, uint32_t pos, uint32_t len){
  if (pos > xs.len) return -1;
  if (len > xs.len - pos) len = xs.len - pos;
  if (xs.data && !(xs.flags & TS_STR_FLAG_UTF16) && wanted <= 0xffu){
    const char* hit = memchr(xs.data + pos, (int)wanted, len);
    return hit ? (long long)(hit - xs.data) : -1;
  }
  if (xs.data){
    if (xs.flags & TS_STR_FLAG_UTF16){
      const char* p = xs.data;
      for (uint32_t i=pos;i<pos+len;i++){
        uint16_t cu; memcpy(&cu, p + (size_t)i * 2u, 2);
        if (cu == wanted) return (long long)i;
      }
      return -1;
    }
    for (uint32_t i=pos;i<pos+len;i++)
      if ((unsigned char)xs.data[i] == wanted) return (long long)i;
    return -1;
  }
  for (uint32_t i=pos;i<pos+len;i++) if (ts_str_cu_at_view(xs, i) == wanted) return (long long)i;
  return -1;
}
static inline int ts_str_contains_unit(ts_strview xs, uint16_t wanted){
  return ts_str_find_unit_view(xs, wanted, 0, xs.len) >= 0;
}

static inline ts_string* ts_str_ptr_typed(tsv s){
  return (ts_string*)ts_ptr(s);
}
static inline ts_string* ts_str_ptr(tsv s){
  return ts_is_heap_str(s) ? (ts_string*)ts_ptr(s) : NULL;
}
/* Keep flat and short strings visible to generated C. The runtime resolves
   a view's offset against its storage owner. */
ts_strview ts_str_view_typed_slow(tsv s);
/* A value typed string that is none at run time (`xs[i].length` past the end, a `get()!` that missed):
   the type's claim is checked where the test is free, the typed reads' short-or-heap dispatch, so
   the read is the TypeError V8 throws and not a fault. */
TS_RT_NORETURN void ts_throw_receiver(tsv s);
TS_RT_NORETURN void ts_throw_length_receiver(tsv s);
static inline tsv ts_recv_coercible(tsv s){
  if (TS_RT_UNLIKELY(s == TS_UNDEFINED || s == TS_NULL)) ts_throw_receiver(s);
  return s;
}
static inline ts_strview ts_str_view_typed(tsv s){
  if (TS_RT_UNLIKELY(!ts_is_heap_str(s))){
    if (TS_RT_UNLIKELY(!ts_is_short_str(s))) ts_throw_receiver(s);
    uint32_t len = ts_short_str_len(s);
    ts_strview v = { NULL, len, len > 4u ? ts_short_str_byte(s, 4) : 0,
                     TS_STR_FLAG_ASCII, 0 };
    char* bytes = (char*)&v.immediate;
    for (uint32_t i=0;i<len && i<4u;i++) bytes[i] = (char)ts_short_str_byte(s, i);
    return v;
  }
  ts_string* x = ts_str_ptr_typed(s);
  if (TS_RT_UNLIKELY(x->flags & TS_STR_FLAG_VIEW))
    return ts_str_view_typed_slow(s);
#if TS_ISO_MODE
  ts_strview v = { x->data, x->len, __atomic_load_n(&x->hash, __ATOMIC_RELAXED), x->flags, 0 };
#else
  ts_strview v = { x->data, x->len, x->hash, x->flags, 0 };
#endif
  return v;
}
static inline int ts_str_view(tsv s, ts_strview* out){
  if (!ts_is_str(s)) return 0;
  *out = ts_str_view_typed(s);
  return 1;
}
static inline const char* ts_str_data_typed(tsv s){
  return ts_is_heap_str(s) ? ts_str_view_typed(s).data : NULL;
}
uint32_t ts_str_switch_hash(tsv v, uint32_t none);
static inline uint32_t ts_str_hash_typed(tsv s){
  return ts_is_short_str(s) ? 0 : ts_str_view_typed(s).hash;
}
static inline uint32_t ts_str_flags_typed(tsv s){
  return ts_str_view_typed(s).flags;
}

static inline uint32_t ts_str_len_fast(tsv s){
  if (TS_RT_UNLIKELY(!ts_is_str(s))) return 0;
  return TS_RT_UNLIKELY(ts_is_short_str(s))
    ? ts_short_str_len(s)
    : ts_str_ptr_typed(s)->len;
}
static inline uint32_t ts_str_len_typed(tsv s){
  if (TS_RT_LIKELY(ts_is_heap_str(s))) return ts_str_ptr_typed(s)->len;
  if (TS_RT_LIKELY(ts_is_short_str(s))) return ts_short_str_len(s);
  ts_throw_length_receiver(s);
}
static inline long long ts_i64_decimal_len_nonneg(long long x){
  if (x < 10LL) return 1;
  if (x < 100LL) return 2;
  if (x < 1000LL) return 3;
  if (x < 10000LL) return 4;
  if (x < 100000LL) return 5;
  if (x < 1000000LL) return 6;
  if (x < 10000000LL) return 7;
  if (x < 100000000LL) return 8;
  if (x < 1000000000LL) return 9;
  if (x < 10000000000LL) return 10;
  if (x < 100000000000LL) return 11;
  if (x < 1000000000000LL) return 12;
  if (x < 10000000000000LL) return 13;
  if (x < 100000000000000LL) return 14;
  if (x < 1000000000000000LL) return 15;
  if (x < 10000000000000000LL) return 16;
  if (x < 100000000000000000LL) return 17;
  if (x < 1000000000000000000LL) return 18;
  return 19;
}
static inline double ts_str_charcodeat_fast(tsv s, double idx){
  if (!ts_is_str(s)) return NAN;
  ts_strview x = ts_str_view_typed(s);
  if (isnan(idx)) idx = 0;
  if (!x.len || idx <= -1 || idx >= (double)x.len) return NAN;
  long i = (long)idx;
  return (double)ts_str_cu_at_view(x, (uint32_t)i);
}
/* charCodeAt on a receiver that is not a string: an object's `charCodeAt`
   called, or the TypeError V8 throws (ts_rt.c). */
double ts_str_charcodeat_dynamic(tsv recv, double idx);
/* A Map or Set method on a receiver that is not that collection: the object's
   own method called, or the TypeError V8 throws (ts_rt.c). */
tsv ts_collection_method_dynamic(tsv recv, const char* name, tsv* args, int nargs);
/* The method value of a dynamic call on a sized class instance, through the
   method cache by class word (ts_rt.c); other receivers through the two
   cached reads. */
tsv ts_method_lookup_sized(tsv recv, ts_key fkey, ts_key mkey, ts_prop_ic* field_ic, ts_prop_ic* proto_ic);
/* A dynamic call site's cache of its method (docs/pic_sized_inline_design.md,
   "The dynamic call's method in a per-site cache"): the receiver's class
   word and either the prototype holding the method, that holder's shape word
   and the slot, or (kind TS_MSIC_FIELD; docs/regexp_vm_design.md "R8") the
   byte offset of the receiver's own struct field that holds the function
   (hono's `router.match`, a field each instance reassigns). A prototype hit
   needs the same class word (an unrelinked instance of one layout, of a class
   with no field of the method's name: the fill checks that), the same holder
   shape (a deleted or redefined method changes it; a replaced one keeps it,
   and the slot is re-read), no relinked prototype anywhere and no sidecar on
   the instance (an own property could shadow), and a function in the slot (an
   accessor takes the lookup). A field hit needs the same class word (the
   layout, so the offset; an instance that abandons its layout clears the
   word) and a function in the slot: nothing in the sidecar shadows a struct
   field, and a field becomes neither read-only nor an accessor. */
#if !TS_ISO_MODE
extern int g_class_relinked;
extern uint32_t g_class_relink_epoch;
#endif
/* The relink epoch (ts_set_proto_user): every relink of an object that may be a prototype moves it,
   so a cache entry derived from a class's chain holds only for the epoch it was filled in. It
   saturates at TS_RELINK_EPOCH_EXHAUSTED, where nothing is filled any more. */
#define TS_RELINK_EPOCH_EXHAUSTED 0xFFFFFFFFu
#define TS_MSIC_FIELD 1u
#define TS_MSIC_DYN 2u
/* The site's entry: the class word, then by kind the struct field's offset (FIELD), the index of an
   own dynamic property under `key` in the instance's sidecar (DYN, as hono's router assigns its
   matcher to `this.match`), or the prototype holding the method with its shape word and slot (0;
   valid in its relink epoch). The generated sites initialize the first five members. */
typedef struct { uint32_t cls; uint32_t holder_shape; uint32_t slot; uint32_t kind; tsv holder; uint32_t epoch; ts_key key; } ts_method_site_ic;
tsv ts_method_lookup_sized_fill(tsv recv, ts_key fkey, ts_key mkey, ts_prop_ic* field_ic, ts_prop_ic* proto_ic, ts_method_site_ic* sic);
/* The site's cached method for `recv` (1, in *out), or 0. */
TS_RT_ALWAYS_INLINE int ts_method_site_hit(tsv recv, const ts_method_site_ic* sic, tsv* out){
  if (TS_TOP16(recv) == TS_SEL_OBJECT){
    const ts_sized_head* o = (const ts_sized_head*)ts_obj_ptr(recv);
    if (ts_obj_cls(o) == sic->cls && sic->cls != 0u && ts_obj_is_sized((const ts_object*)o)){
      tsv v;
      if (sic->kind == TS_MSIC_FIELD){
        memcpy(&v, (const char*)o + sic->slot, sizeof v);
      } else if (sic->kind == TS_MSIC_DYN){
        const ts_propmap* d = obj_map((const ts_object*)o);
        if (sic->slot >= d->len) return 0;
        const ts_prop* pr = &d->props[sic->slot];
        if (pr->key != sic->key || (pr->flags & TS_PROP_ACCESSOR)) return 0;
        v = pr->val;
      } else if (sic->epoch == g_class_relink_epoch && !(ts_shape_ext(o))){
        const ts_object* hd = (const ts_object*)ts_obj_ptr(sic->holder);
        if (ts_shape_word(hd) != sic->holder_shape) return 0;
        v = *ts_obj_slot_ptr((ts_object*)hd, sic->slot);
      } else return 0;
      if (ts_is_func(v)){ *out = v; return 1; }
    }
  }
  return 0;
}
TS_RT_ALWAYS_INLINE tsv ts_method_lookup_sized_ic(tsv recv, ts_key fkey, ts_key mkey, ts_prop_ic* field_ic, ts_prop_ic* proto_ic, ts_method_site_ic* sic){
  tsv v;
  if (ts_method_site_hit(recv, sic, &v)) return v;
  return ts_method_lookup_sized_fill(recv, fkey, mkey, field_ic, proto_ic, sic);
}
static inline double ts_str_charcodeat_general(tsv s, double idx){
  if (TS_RT_UNLIKELY(!ts_is_str(s))) return ts_str_charcodeat_dynamic(s, idx);
  ts_strview x = ts_str_view_typed(s);
  if (isnan(idx)) idx = 0;
  if (!x.len || idx <= -1 || idx >= (double)x.len) return NAN;
  long i = (long)idx;
  return (double)ts_str_cu_at_view(x, (uint32_t)i);
}
/* Scanner loops call this per code unit. The flat one-byte heap string with an
   in-range index is a few instructions, small enough for the O1 cost model;
   NaN, negative, out-of-range, short, view and UTF-16 cases take the general
   path (a NaN index fails both range tests and is handled there). */
TS_RT_ALWAYS_INLINE double ts_str_charcodeat_typed(tsv s, double idx){
  if (TS_RT_LIKELY(ts_is_heap_str(s))){
    const ts_string* x = ts_str_ptr_typed(s);
    if (TS_RT_LIKELY(idx >= 0 && idx < (double)x->len)){
      uint32_t u = (uint32_t)idx;
      uint32_t fl = x->flags & (TS_STR_FLAG_VIEW | TS_STR_FLAG_UTF16);
      if (TS_RT_LIKELY(fl == 0)) return (double)(unsigned char)x->data[u];
      /* a flat two-byte string (a source text with one character beyond
         Latin-1 is one): the unit in line as well */
      if (fl == TS_STR_FLAG_UTF16){
        uint16_t cu; memcpy(&cu, x->data + (size_t)u * 2u, 2); return (double)cu;
      }
      if (TS_RT_LIKELY(ts_is_heap_str(x->parent))){
        const ts_string* p = ts_str_ptr_typed(x->parent);
        uint32_t off = x->offset + u;
        if (TS_RT_LIKELY(!(p->flags & TS_STR_FLAG_UTF16))) return (double)(unsigned char)p->data[off];
        uint16_t cu; memcpy(&cu, p->data + (size_t)off * 2u, 2); return (double)cu;
      }
    }
  } else if (TS_RT_LIKELY(ts_is_short_str(s))){
    uint32_t len = ts_short_str_len(s);
    if (TS_RT_LIKELY(idx >= 0 && idx < (double)len)) return (double)ts_short_str_byte(s, (uint32_t)idx);
  }
  return ts_str_charcodeat_general(s, idx);
}
static inline long long ts_str_charcodeat_i64_general(tsv s, long long i){
  if (TS_RT_UNLIKELY(!ts_is_str(s))) return (long long)ts_to_int32(ts_str_charcodeat_dynamic(s, (double)i));
  ts_strview x = ts_str_view_typed(s);
  if (i < 0 || i >= (long long)x.len) return 0;
  return (long long)ts_str_cu_at_view(x, (uint32_t)i);
}
static inline long long ts_str_charcodeat_i64_typed(tsv s, long long i){
  if (TS_RT_LIKELY(ts_is_heap_str(s))){
    const ts_string* x = ts_str_ptr_typed(s);
    if (TS_RT_LIKELY((unsigned long long)i < (unsigned long long)x->len)){
      uint32_t u = (uint32_t)i;
      uint32_t fl = x->flags & (TS_STR_FLAG_VIEW | TS_STR_FLAG_UTF16);
      if (TS_RT_LIKELY(fl == 0)) return (long long)(unsigned char)x->data[u];
      if (TS_RT_UNLIKELY(fl == TS_STR_FLAG_UTF16)){
        uint16_t cu; memcpy(&cu, x->data + (size_t)u * 2u, 2); return (long long)cu;
      }
      if (TS_RT_LIKELY(ts_is_heap_str(x->parent))){
        const ts_string* p = ts_str_ptr_typed(x->parent);
        uint32_t off = x->offset + u;
        if (TS_RT_LIKELY(!(p->flags & TS_STR_FLAG_UTF16))) return (long long)(unsigned char)p->data[off];
        uint16_t cu; memcpy(&cu, p->data + (size_t)off * 2u, 2); return (long long)cu;
      }
    }
    return 0;
  } else if (TS_RT_LIKELY(ts_is_short_str(s))){
    uint32_t len = ts_short_str_len(s);
    return TS_RT_LIKELY((unsigned long long)i < (unsigned long long)len) ? (long long)ts_short_str_byte(s, (uint32_t)i) : 0;
  }
  return ts_str_charcodeat_i64_general(s, i);
}
/* Pure charCodeAt fast paths for frameless entries: never call out or write heap state. */
TS_RT_ALWAYS_INLINE int ts_str_charcodeat_pure_try(tsv s, double idx, double* out){
  if (TS_RT_LIKELY(ts_is_heap_str(s))){
    const ts_string* x = ts_str_ptr_typed(s);
    if (TS_RT_LIKELY(idx >= 0 && idx < (double)x->len)){
      uint32_t u = (uint32_t)idx;
      uint32_t fl = x->flags & (TS_STR_FLAG_VIEW | TS_STR_FLAG_UTF16);
      if (TS_RT_LIKELY(fl == 0)){ *out = (double)(unsigned char)x->data[u]; return 1; }
      if (fl == TS_STR_FLAG_UTF16){ uint16_t cu; memcpy(&cu, x->data + (size_t)u * 2u, 2); *out = (double)cu; return 1; }
      if (TS_RT_LIKELY(ts_is_heap_str(x->parent))){
        const ts_string* p = ts_str_ptr_typed(x->parent);
        uint32_t off = x->offset + u;
        if (TS_RT_LIKELY(!(p->flags & TS_STR_FLAG_UTF16))){ *out = (double)(unsigned char)p->data[off]; return 1; }
        uint16_t cu; memcpy(&cu, p->data + (size_t)off * 2u, 2); *out = (double)cu; return 1;
      }
      return 0;
    }
    if (idx <= -1.0 || idx >= (double)x->len){ *out = NAN; return 1; }
    return 0;
  } else if (ts_is_short_str(s)){
    uint32_t len = ts_short_str_len(s);
    if (TS_RT_LIKELY(idx >= 0 && idx < (double)len)){ *out = (double)ts_short_str_byte(s, (uint32_t)idx); return 1; }
    if (idx <= -1.0 || idx >= (double)len){ *out = NAN; return 1; }
    return 0;
  }
  return 0;
}
TS_RT_ALWAYS_INLINE int ts_str_charcodeat_i64_pure_try(tsv s, long long i, long long* out){
  if (TS_RT_LIKELY(ts_is_heap_str(s))){
    const ts_string* x = ts_str_ptr_typed(s);
    if (TS_RT_LIKELY((unsigned long long)i < (unsigned long long)x->len)){
      uint32_t u = (uint32_t)i;
      uint32_t fl = x->flags & (TS_STR_FLAG_VIEW | TS_STR_FLAG_UTF16);
      if (TS_RT_LIKELY(fl == 0)){ *out = (long long)(unsigned char)x->data[u]; return 1; }
      if (TS_RT_UNLIKELY(fl == TS_STR_FLAG_UTF16)){ uint16_t cu; memcpy(&cu, x->data + (size_t)u * 2u, 2); *out = (long long)cu; return 1; }
      if (TS_RT_LIKELY(ts_is_heap_str(x->parent))){
        const ts_string* p = ts_str_ptr_typed(x->parent);
        uint32_t off = x->offset + u;
        if (TS_RT_LIKELY(!(p->flags & TS_STR_FLAG_UTF16))){ *out = (long long)(unsigned char)p->data[off]; return 1; }
        uint16_t cu; memcpy(&cu, p->data + (size_t)off * 2u, 2); *out = (long long)cu; return 1;
      }
      return 0;
    }
    *out = 0;
    return 1;
  } else if (TS_RT_LIKELY(ts_is_short_str(s))){
    uint32_t len = ts_short_str_len(s);
    *out = TS_RT_LIKELY((unsigned long long)i < (unsigned long long)len) ? (long long)ts_short_str_byte(s, (uint32_t)i) : 0;
    return 1;
  }
  return 0;
}
static inline long long ts_str_slice_charcodeat_i64_typed(tsv s, long long start, long long len, long long i){
  if (i < 0 || i >= len) return 0;
  return ts_str_charcodeat_i64_typed(s, start + i);
}
static inline long long ts_str_slice_charcodeat_fast_i64_typed(tsv s, long long start, long long len, long long i, int fast){
  if (fast && (uint64_t)i < (uint64_t)len){
    ts_strview x = ts_str_view_typed(s);
    return (long long)ts_str_cu_at_view(x, (uint32_t)(start + i));
  }
  return ts_str_slice_charcodeat_i64_typed(s, start, len, i);
}
static inline double ts_str_slice_charcodeat_typed(tsv s, long long start, long long len, double idx){
  if (isnan(idx)) idx = 0;
  if (!len || idx <= -1 || idx >= (double)len) return NAN;
  ts_strview x = ts_str_view_typed(s);
  return (double)ts_str_cu_at_view(x, (uint32_t)(start + (long long)idx));
}
/* ToIntegerOrInfinity of an index argument as a 64-bit integer: NaN is 0, a magnitude past 2^53
   saturates (a cast of either is undefined, and the two targets differ). */
static inline long long ts_index_ll(double d){
  if (TS_RT_LIKELY(d > -9007199254740992.0 && d < 9007199254740992.0)) return (long long)d;
  return d != d ? 0 : (d < 0 ? -9007199254740992LL : 9007199254740992LL);
}
/* General multi-code-unit and mixed-width scanning is an out-of-line worker.
   The allocation-free one-byte/single-unit case stays in the header because it
   collapses to memchr at generated call sites. */
long long ts_str_find_forward_view_slow(ts_strview xs, ts_strview ns, long long start);
static inline long long ts_str_find_forward_view(ts_strview xs, ts_strview ns, long long start){
  if (TS_RT_UNLIKELY(start < 0)) start = 0;
  if (TS_RT_UNLIKELY(ns.len == 0)) return start > (long long)xs.len ? (long long)xs.len : start;
  if (TS_RT_UNLIKELY(ns.len > xs.len) || TS_RT_UNLIKELY(start > (long long)xs.len - (long long)ns.len)) return -1;
  /* a one-unit needle in one-byte storage, or an immediate (`s.indexOf(",")`: a short literal has
     no data pointer, its first unit is the low byte of `immediate`): one memchr over a one-byte text */
  if (ns.len == 1 && xs.data && !((xs.flags | ns.flags) & TS_STR_FLAG_UTF16)){
    char c = ns.data ? ns.data[0] : (char)((const unsigned char*)&ns.immediate)[0];
    const char* hit = memchr(xs.data + start, c, xs.len - (uint32_t)start);
    return hit ? (long long)(hit - xs.data) : -1;
  }
  return ts_str_find_forward_view_slow(xs, ns, start);
}
long long ts_str_find_backward_view_slow(ts_strview xs, ts_strview ns, long long start);
static inline long long ts_str_find_backward_view(ts_strview xs, ts_strview ns, long long start){
  long long maxstart = (long long)xs.len - (long long)ns.len;
  if (ns.len == 0){
    if (start < 0) return 0;
    return start > (long long)xs.len ? (long long)xs.len : start;
  }
  if (ns.len > xs.len) return -1;
  if (start > maxstart) start = maxstart;
  if (start < 0) return -1;
  return ts_str_find_backward_view_slow(xs, ns, start);
}
double ts_str_search_coerce(tsv s, tsv needle, double from, int has_from, int last);   /* a receiver or a needle that is not a string */
static inline double ts_str_indexof_fast(tsv s, tsv needle, double from, int has_from){
  if (TS_RT_UNLIKELY(!ts_is_str(s)) || TS_RT_UNLIKELY(!ts_is_str(needle))) return ts_str_search_coerce(s, needle, from, has_from, 0);
  ts_strview xs = ts_str_view_typed(s), ns = ts_str_view_typed(needle);
  long long start = has_from ? ts_index_ll(from) : 0;
  return (double)ts_str_find_forward_view(xs, ns, start);
}
/* NaN (an explicit undefined among them) is the end of the string, unlike every other position
   argument; a negative position is 0: the needle can still match at the start. */
static inline double ts_str_lastindexof_fast(tsv s, tsv needle, double from, int has_from){
  if (!ts_is_str(s) || !ts_is_str(needle)) return ts_str_search_coerce(s, needle, from, has_from, 1);
  ts_strview xs = ts_str_view_typed(s), ns = ts_str_view_typed(needle);
  long long start = has_from && from == from ? ts_index_ll(from) : (long long)xs.len - (long long)ns.len;
  if (start < 0) start = 0;
  return (double)ts_str_find_backward_view(xs, ns, start);
}
long long ts_str_replace_literal_metric3(tsv s, tsv pat, tsv rep, tsv needle,
                                         long long char_idx, int all);
long long ts_str_split_join_metric3(tsv s, tsv sep, tsv join_sep,
                                    long long part_index);

/* A JS array uses contiguous storage plus an internal hole sentinel.  The
   sentinel keeps sparse-array presence distinct from an explicit `undefined`
   without adding a side allocation/bitmap to the common dense case. */
#if defined(TSAOT_COMPACT_ARRAYS) && !TSAOT_COMPACT_ARRAYS
#define TS_ARRAY_INLINE_CAP 4u
#else
#define TS_ARRAY_INLINE_CAP 2u
#endif
typedef struct ts_array {
  /* compact prefix (16B): default proto is Array.prototype; rare own props/custom proto live in compact_ext.
     o.h.inline_cap holds `front` (shift() consumed prefix before data, 0..255).
     o.h.hdr_spare holds packed flags:
       bits 0..1: sparse state (0=dense, 1=sparse side table in inline_data[0], 2=TS_ARRAY_DICT)
       bit  2:    TS_ARRAY_LENGTH_READONLY
       bit  3:    TS_ARRAY_DIRTY_ALL (scan all elements on minor GC)
     When dense and external (data != inline_data), inline_data[0] holds the exact minor-GC dirty
     card range [first, end) packed as two uint32_t words (64 elements/card, zero overflow). */
  ts_obj_head o;
  tsv* data; uint32_t len, cap;   /* element fast path */
  tsv inline_data[TS_ARRAY_INLINE_CAP];             /* avoids a second malloc for small arrays */
} ts_array;
#if TS_ARRAY_INLINE_CAP == 2u
_Static_assert(sizeof(ts_array) == 48, "small arrays fit the 48-byte cell class");
#endif

/* A fresh array uses the 16-byte compact prefix; named properties (if ever added)
   still use shapes via the compact extension table. */
static inline void ts_array_init_header(ts_array* a){
  a->o.h.flags |= TS_HDR_SIDECAR;
  ts_shape_store(&a->o, TS_SHAPE_COMPACT_BIT | TS_SHAPE_EMPTY);
}
#define TS_ARRAY_HOLE TS_BOX(TS_SEL_SHORTSTR, 0x4152484Fu)
static inline int array_is_hole(tsv v){ return v == TS_ARRAY_HOLE; }

/* Compact literals extend the trailing element storage inside the same cell. */
static inline size_t ts_array_cell_bytes(uint32_t n){
  return sizeof(ts_array) + (n > TS_ARRAY_INLINE_CAP ? (size_t)(n - TS_ARRAY_INLINE_CAP) * sizeof(tsv) : 0u);
}
static inline tsv* ts_array_cell_elements(ts_array* a){
  return (tsv*)((char*)a + offsetof(ts_array, inline_data));
}

static inline int ts_is_indexed_array_fast(tsv v){
  return TS_RT_LIKELY(ts_is_obj(v)) && TS_RT_LIKELY(((ts_gc_header*)ts_obj_ptr(v))->kind == TS_KIND_ARRAY);
}
/* A dictionary array (`sparse` == TS_ARRAY_DICT, docs/dictionary_arrays_design.md): an element with an accessor or
   an attribute of its own, or a read-only length, moved every element to the property map under its index key. cap is
   0, as for a sparse array, so every inline path leaves for the runtime, and as_arr answers NULL: the methods take the
   receiver as they take a Proxy. `len` stays the length. */
#define TS_ARRAY_SPARSE_MASK     0x03u
#define TS_ARRAY_DICT            2u
#define TS_ARRAY_LENGTH_READONLY 0x04u
#define TS_ARRAY_DIRTY_ALL       0x08u
static inline uint8_t ts_array_sparse(const ts_array* a){ return (uint8_t)(ts_kw_spare(&a->o.h) & TS_ARRAY_SPARSE_MASK); }
static inline void ts_array_set_sparse(ts_array* a, uint8_t s){
  ts_kw_set_spare(&a->o.h, (uint8_t)((ts_kw_spare(&a->o.h) & ~TS_ARRAY_SPARSE_MASK) | (s & TS_ARRAY_SPARSE_MASK)));
}
static inline int ts_array_length_readonly(const ts_array* a){ return (ts_kw_spare(&a->o.h) & TS_ARRAY_LENGTH_READONLY) != 0; }
static inline void ts_array_set_length_readonly(ts_array* a){ ts_kw_or_spare(&a->o.h, TS_ARRAY_LENGTH_READONLY); }
static inline uint8_t ts_array_front(const ts_array* a){ return ts_kw_cap(&a->o.h); }
static inline void ts_array_set_front(ts_array* a, uint8_t f){ ts_kw_set_cap(&a->o.h, f); }
static inline void ts_array_dirty_all(ts_array* a){ ts_kw_or_spare(&a->o.h, TS_ARRAY_DIRTY_ALL); }
static inline void ts_array_dirty_clear(ts_array* a){
  ts_kw_and_spare(&a->o.h, (uint8_t)~TS_ARRAY_DIRTY_ALL);
  if (!ts_array_sparse(a) && a->data != a->inline_data) a->inline_data[0] = 0;
}
static inline int ts_is_plain_array(tsv v){
  return TS_RT_LIKELY(ts_is_indexed_array_fast(v)) && TS_RT_LIKELY(ts_array_sparse((ts_array*)ts_obj_ptr(v)) != TS_ARRAY_DICT);
}
static inline int ts_array_is_empty(tsv v){ return ts_is_plain_array(v) && ((ts_array*)ts_obj_ptr(v))->len == 0; }
/* Typed arrays (docs/typed_arrays_design.md): a buffer owns bytes outside the
   heap; a view points into them and keeps the buffer alive. */
enum { TS_TA_INT8, TS_TA_UINT8, TS_TA_UINT8C, TS_TA_INT16, TS_TA_UINT16, TS_TA_INT32,
       TS_TA_UINT32, TS_TA_FLOAT32, TS_TA_FLOAT64,
       /* elements that are no doubles: the typed fast paths never see these two, only the runtime's */
       TS_TA_BIGINT64, TS_TA_BIGUINT64,
       /* no typed path either */
       TS_TA_FLOAT16, TS_TA_COUNT };
typedef struct ts_arraybuffer {
  ts_sized_head o;
  uint8_t* bytes;
  uint32_t byte_length;
  uint8_t shared;
  uint8_t resizable;        /* made with maxByteLength: `bytes` holds that many, it never moves */
  uint8_t detached;
  uint8_t mapped;           /* `bytes` are pages of their own (a large buffer), unmapped when it goes */
  uint32_t max_byte_length;
} ts_arraybuffer;
_Static_assert(sizeof(ts_arraybuffer) == sizeof(ts_sized_head) + 24, "an ArrayBuffer's flags fill the word before its maximum");
typedef struct ts_typedarray {
  ts_sized_head o;
  uint8_t* data;            /* bytes + byte_offset of the buffer */
  uint32_t length, byte_offset;
  uint8_t elem;             /* TS_TA_* */
  /* `length` is the live one for every reader: a resize or a detach rewrites it in each view of the
     buffer, so an element access has one bound to test (docs/resizable_buffers_design.md) */
  uint8_t tracking;         /* the length follows the buffer */
  uint8_t out_of_bounds;    /* length 0 until the buffer covers the view again; a detached buffer's for good */
  uint32_t fixed_length;
  tsv buffer;
} ts_typedarray;
_Static_assert(sizeof(ts_arraybuffer) <= 64, "ArrayBuffer cells fit the 64-byte cell class");
_Static_assert(sizeof(ts_typedarray) <= 64, "TypedArray cells fit the 64-byte cell class");
static inline int ts_is_typed_array(tsv v){
  return TS_RT_LIKELY(ts_is_obj(v)) && ((ts_gc_header*)ts_obj_ptr(v))->kind == TS_KIND_TYPEDARRAY;
}
/* One test for both kinds (they are adjacent). */
static inline int ts_kind_is_buffer_or_view(uint8_t kind){
  return (uint8_t)(kind - TS_KIND_ARRAYBUFFER) <= (uint8_t)(TS_KIND_TYPEDARRAY - TS_KIND_ARRAYBUFFER);
}
static inline int ts_is_array_buffer(tsv v){
  return ts_is_obj(v) && ((ts_gc_header*)ts_obj_ptr(v))->kind == TS_KIND_ARRAYBUFFER;
}
tsv  ts_new_typed_array(int elem, tsv* args, int n);
tsv  ts_new_shared_array_buffer(uint32_t n);   /* a store in shared memory */
/* Workers by fork (docs/fork_workers_design.md; node:worker_threads in
   docs/node_compat_design.md): a child runs `entry` with its workerData
   (`shared`: into a region the parent maps, docs/published_graphs_design.md);
   a worker's handlers (a message, its uncaught exception, its exit code),
   terminate() and ref/unref; the child's postMessage. */
int  ts_worker_start(tsv entry, tsv data, int shared);   /* the worker's id; the child never returns */
int  ts_worker_start_limits(tsv entry, tsv data, int shared, uint32_t young_mb);   /* with its young budget in MiB (0: the default) */
void ts_workers_start_together(int n, tsv* entries, tsv* datas, const int* shared, const uint32_t* young_mb, int* ids);   /* n workers through one fork of the caller */
void ts_worker_set_start(tsv fn);              /* the child calls fn(entry, data, id) instead of entry(data) */
void ts_worker_on_message(int id, tsv fn);
void ts_worker_on_error(int id, tsv fn);
void ts_worker_on_exit(int id, tsv fn);
void ts_worker_kill(int id);
void ts_worker_ref(int id, int on);
int  ts_worker_is_worker(void);
int  ts_worker_thread_id(void);
tsv  ts_worker_data(void);
void ts_worker_post(tsv value);
/* Frames from the parent to a worker (docs/published_graphs_design.md): the
   parent posts to a live worker; the worker registers its parentPort's
   message listener and closes the port when it is done (the loop then ends
   with the rest of its work). */
void ts_worker_send(int id, tsv value);
void ts_worker_on_parent_message(tsv fn);
void ts_worker_parent_close(void);
tsv  ts_message_roundtrip(tsv v);              /* the codec on one value (tests) */
tsv  ts_new_array_buffer(tsv length, int shared);
tsv  ts_typed_array_from(int elem, tsv src, tsv mapfn, tsv this_arg);
tsv  ts_typed_array_of(int elem, tsv* items, int n);
int  ts_array_buffer_is_view(tsv v);
tsv  ts_typed_array_proto(int elem);
tsv  ts_array_buffer_proto(int shared);
void ts_typed_array_globals(void);
tsv  ts_atomics_load(tsv ta, tsv index);
tsv  ts_atomics_store(tsv ta, tsv index, tsv value);
tsv  ts_atomics_rmw(int op, tsv ta, tsv index, tsv value);
tsv  ts_atomics_compare_exchange(tsv ta, tsv index, tsv expected, tsv replacement);
tsv  ts_atomics_is_lock_free(tsv n);
tsv  ts_atomics_wait(tsv ta, tsv index, tsv value, tsv timeout);
tsv  ts_atomics_notify(tsv ta, tsv index, tsv count);
tsv  ts_atomics_pause(tsv n);
tsv  ts_text_encoder_new(void);
tsv  ts_text_decoder_new(tsv label, tsv options);
tsv  ts_text_encoder_proto(void);
tsv  ts_text_decoder_proto(void);
tsv  ts_ta_get(tsv v, uint32_t i);
void ts_ta_set(tsv v, uint32_t i, tsv x);
static inline int ts_is_array_fast(tsv v){
  return ts_is_indexed_array_fast(v);
}
/* `x.length` of a value the compiler only knows to be a string, an array or a
   function (GenericLen): a string or a plain array in line, the rest (a
   function's arity, a proxy's get trap) out of line. */
TS_RT_COLD_CALL double ts_length_slow(tsv v);
static inline double ts_length(tsv v){
  if (ts_is_str(v)) return (double)ts_str_len_typed(v);
  if (ts_is_indexed_array_fast(v)) return (double)((ts_array*)ts_obj_ptr(v))->len;
  return ts_length_slow(v);
}
TS_RT_COLD_CALL uint32_t ts_array_len_foreign(tsv v);   /* a Proxy's length through its trap, an array-like's own; anything else throws */
static inline uint32_t ts_array_len_fast(tsv arr){
#ifdef TSAOT_MEASURE_ARRAY_TRUST
  return ((ts_array*)ts_obj_ptr(arr))->len;
#else
  return TS_RT_LIKELY(ts_is_indexed_array_fast(arr)) ? ((ts_array*)ts_obj_ptr(arr))->len : ts_array_len_foreign(arr);
#endif
}
/* Array.isArray: an array, or a Proxy whose target is one (ECMA-262 IsArray). */
TS_RT_COLD_CALL int ts_array_is_array_slow(tsv v);
static inline int ts_array_is_array(tsv v){
  if (ts_is_indexed_array_fast(v)) return 1;
  return TS_RT_UNLIKELY(g_has_proxies_any) ? ts_array_is_array_slow(v) : 0;
}
/* A BigInt value (docs/bigint_design.md): OBJECT-tagged as a Symbol is, immutable. `0n` is false, so a
   truthiness test looks at an object's kind in a program that can make one (TS_PROGRAM_BIGINT, set by the
   emitter); any other pays nothing. */
/* `cls` and `shape`: never written, zero as gc_alloc leaves them (ts_obj_common: generated code reads the two words before
   it knows the cell's kind). The first limb stood there, so `1n instanceof A` was true. */
typedef struct ts_bigint { ts_gc_header h; uint32_t shape, kw_zero; uint32_t len, neg; uint64_t limb[]; } ts_bigint;
_Static_assert(TS_CELL_ZERO_WORDS(ts_bigint), "a BigInt answers the class and shape words with zero");
static inline int ts_is_bigint(tsv v){ return ts_is_obj(v) && ((ts_gc_header*)ts_obj_ptr(v))->kind == TS_KIND_BIGINT; }
/* a primitive in a cell: what the tests for an object must leave out */
static inline int ts_is_prim_cell(tsv v){
  if (!ts_is_obj(v)) return 0;
  uint8_t k = ((ts_gc_header*)ts_obj_ptr(v))->kind;
  return k == TS_KIND_SYMBOL || k == TS_KIND_BIGINT;
}
#if !TS_ISO_MODE
extern int g_has_bigint;
#endif
tsv    ts_bigint_literal(const char* text);
tsv    ts_bigint_call(tsv* a, int n);
tsv    ts_bigint_as_int_n(tsv* a, int n);
tsv    ts_bigint_as_uint_n(tsv* a, int n);
tsv    ts_bigint_to_string(tsv v, int radix);
tsv    ts_bigint_proto(void);
void   ts_bigint_ctor_link(tsv ctor);
tsv    ts_bigint_negate(tsv v);
TS_RT_PATH_ATTR(TS_RT_SLOW_CALL) int    ts_bigint_eq(tsv a, tsv b);
int    ts_bigint_relational(tsv a, tsv b);
int    ts_bigint_loose_eq(tsv big, tsv other);
uint32_t ts_bigint_hash(tsv v);
double ts_bigint_to_double(tsv v);
tsv    ts_to_bigint(tsv v);
uint64_t ts_bigint_to_u64(tsv v);
tsv    ts_bigint_from_i64(int64_t i);
tsv    ts_bigint_from_u64(uint64_t u);
tsv    ts_numeric_op(int op, tsv a, tsv b);
tsv    ts_numeric_unary(int op, tsv v);
tsv    ts_number_of(tsv v);   /* Number(v) */
#ifndef TSAOT_TYPED_TRUTHY
#define TSAOT_TYPED_TRUTHY 1
#endif
TS_RT_ALWAYS_INLINE int ts_truthy_fast(tsv v){
  if (ts_is_num(v)){ double d=ts_to_num(v); return d!=0 && !(d!=d); }
  uint16_t t = TS_TOP16(v);
#ifdef TS_PROGRAM_BIGINT
  if (t == TS_SEL_OBJECT) return !((!TSAOT_TYPED_TRUTHY || TS_RT_UNLIKELY(g_has_bigint_any)) && ((ts_gc_header*)ts_obj_ptr(v))->kind == TS_KIND_BIGINT && ((ts_bigint*)ts_obj_ptr(v))->len == 0);
  if (t == TS_SEL_FUNC) return 1;
#else
  if (t == TS_SEL_OBJECT || t == TS_SEL_FUNC) return 1;
#endif
  if (t == TS_SEL_BOOL) return (int)(v&1);
  if (t == TS_SEL_UNDEF || t == TS_SEL_NULL) return 0;
  /* a string by its length, in line: a call here, taken or not, is a frame for the function around it */
  if (t == TS_SEL_STRING) return ts_str_ptr_typed(v)->len != 0;
  if (t == TS_SEL_SHORTSTR) return ts_short_str_len(v) != 0;
  return 1;   /* a symbol: every other value is one of the above (ts_truthy's order) */
}
static inline int ts_is_nullish_fast(tsv v){ return ts_is_null(v) || ts_is_undef(v); }
/* The truthiness of a value whose type is an object's, string or boolean. The type may not be true (`const b: boolean = row.flag`
   with a 1 in it): what is none of the type's values is asked what it is, out of line. (0n is a cell: only a program that has
   BigInts reads the kind of an object here.) */
TS_RT_PATH_ATTR(TS_RT_SLOW_CALL) int ts_truthy_other(tsv v);
static inline int ts_truthy_ref(tsv v){
  if (ts_object_like(v)){   /* (one shift with the next test: the selectors stand in pairs) */
#ifdef TS_PROGRAM_BIGINT
    if (TS_RT_UNLIKELY(g_has_bigint_any) && ts_is_obj(v) && ts_is_prim_cell(v)) return ts_truthy_other(v);
#endif
    return 1;
  }
  return TS_RT_LIKELY(ts_is_nullish_fast(v)) ? 0 : ts_truthy_other(v);
}
static inline int ts_truthy_str(tsv v){
  if (ts_is_short_str(v)) return ts_short_str_len(v) != 0;
  if (ts_is_heap_str(v)) return ts_str_ptr_typed(v)->len != 0;
  return TS_RT_LIKELY(ts_is_nullish_fast(v)) ? 0 : ts_truthy_other(v);
}
static inline int ts_truthy_bool(tsv v){
  if (v & 1u) return 1;   /* (true; no false value's word is odd: a number's is not, nor the empty string's) */
  return TS_RT_LIKELY(ts_is_bool_or_nullish(v)) ? 0 : ts_truthy_other(v);
}
/* `typeof x === "lit"` as a tag test (the emitter fuses the compare); each
   predicate mirrors ts_typeof's classification order exactly. */
#if TSAOT_COLD_PATHS
static inline int ts_is_symbol(tsv v){ return ts_is_obj(v) && ((ts_gc_header*)ts_obj_ptr(v))->kind == TS_KIND_SYMBOL; }
#else
int ts_is_symbol(tsv v);
#endif
static inline int ts_typeof_is_number(tsv v){ return ts_is_num(v); }
static inline int ts_typeof_is_string(tsv v){ return !ts_is_num(v) && ts_is_str(v); }
static inline int ts_typeof_is_boolean(tsv v){ return !ts_is_num(v) && !ts_is_str(v) && ts_is_bool(v); }
static inline int ts_typeof_is_undefined(tsv v){ return !ts_is_num(v) && !ts_is_str(v) && !ts_is_bool(v) && ts_is_undef(v); }
static inline int ts_typeof_is_function(tsv v){ return !ts_is_num(v) && !ts_is_str(v) && !ts_is_bool(v) && !ts_is_undef(v) && (ts_is_func(v) || ts_is_callable_proxy(v)); }
static inline int ts_typeof_is_symbol(tsv v){ return !ts_is_num(v) && !ts_is_str(v) && !ts_is_bool(v) && !ts_is_undef(v) && !ts_is_func(v) && ts_is_symbol(v); }
static inline int ts_typeof_is_object(tsv v){ return !ts_is_num(v) && !ts_is_str(v) && !ts_is_bool(v) && !ts_is_undef(v) && !ts_is_func(v) && !ts_is_prim_cell(v) && !ts_is_callable_proxy(v); }
static inline int ts_is_undefined_fast(tsv v){ return ts_is_undef(v); }

/* JS Map: parallel key/value arrays preserving insertion order, plus a side
   hash index (P2a). The dense arrays stay the GC-scanned ground truth; deleted
   entries become internal HOLE sentinels (tombs counts them, live size =
   len - tombs) and are compacted away past a threshold. The index maps hash
   slots to dense positions and holds no tsv, so the collector ignores it.
   Small maps (few live entries) skip the index and probe linearly. */
typedef struct ts_map {
  ts_obj_head o;   /* compact prefix (16B): default proto is Map/WeakMap.prototype */
  tsv* keys;           /* single contiguous buffer: keys[cap], vals[cap], hashes[cap] */
  uint32_t* index;     /* when !is_direct: hash slots (0=empty, 1=tombstone, else dense idx+2
                          under mask and hash bits above it); when is_direct: direct[key] =
                          dense idx + 1, 0 absent (docs/map_direct_index_design.md) */
  uint32_t len, cap;
  uint32_t index_cap;  /* power-of-2 slot count of index/direct (0 = linear mode) */
  uint32_t tombs;      /* HOLE entries in keys/vals below len */
  uint32_t bloom;      /* 32-bit 2-bit bloom filter for linear-mode misses */
  /* Minor-GC dirty-card span as for arrays. */
  uint16_t gc_dirty_first, gc_dirty_end;
  uint8_t weak;        /* WeakMap: keys are weak and values are ephemerons */
  uint8_t is_direct;   /* 1 when `index` holds the direct small-integer lookup table */
  uint8_t gc_dirty_all;
  uint8_t no_direct;   /* 1 once a non-small-integer key is present (skips map_direct_eligible scans) */
  uint8_t has_iter_order; /* 0=never observed, 1=observed (implicit order 1+i), 2=entry in isolate mapset_iter table */
} ts_map;
enum { TS_MAP_ITER_NONE = 0u, TS_MAP_ITER_OBS = 1u, TS_MAP_ITER_TABLE = 2u };
_Static_assert(sizeof(ts_map) == 64, "Map cells fit the 64-byte cell class");
static inline tsv* ts_map_vals(const ts_map* m){ return m->keys + m->cap; }
static inline uint32_t* ts_map_hashes(const ts_map* m){ return (uint32_t*)(m->keys + (size_t)m->cap * 2u); }

/* A RegExp (docs/regexp_vm_design.md): the compiled program of runtime/regexp (a reference,
   released by the sweep through the adapter's hook), the pattern source, the flag mask
   (RX_F_* / TSAOT_REGEXP_FLAG_*); `lastIndex` is an own data property in the named-property map. */
typedef struct rx_program rx_program;
typedef struct ts_regexp {
  ts_obj_common o;
  rx_program* prog;
  tsv source;
  uint32_t flags;
  uint32_t ncaps;      /* 2 * (capturing groups + 1): the capture slots an exec fills */
} ts_regexp;

/* JS Set: insertion-ordered element array, SameValueZero membership; same
   dense + side-index scheme as ts_map. `o.h.hdr_spare` carries the weak and
   iter-order state bits (`TS_SET_WEAK_BIT` / `TS_SET_ITER_BIT` / `TS_SET_ITER_TABLE_BIT`). */
enum { TS_SET_WEAK_BIT = 1u, TS_SET_ITER_BIT = 2u, TS_SET_ITER_TABLE_BIT = 4u };
typedef struct ts_set_t {
  ts_obj_head o;   /* compact prefix (16B): default proto is Set/WeakSet.prototype */
  tsv* elems;          /* single contiguous buffer: elems[cap], hashes[cap] */
  union {
    uint32_t* index;   /* active when index_cap != 0: slot words as in ts_map */
    uint32_t bloom;    /* active when index_cap == 0: 32-bit 2-bit bloom filter for linear misses */
  };
  uint32_t len, cap;
  uint32_t index_cap;
  uint32_t tombs;
} ts_set_t;
_Static_assert(sizeof(ts_set_t) == 48, "Set cells fit the 48-byte cell class");
static inline uint32_t* ts_set_hashes(const ts_set_t* s){ return (uint32_t*)(s->elems + s->cap); }
static inline int ts_set_is_weak(const ts_set_t* s){ return (ts_kw_spare(&s->o.h) & TS_SET_WEAK_BIT) != 0; }
static inline void ts_set_set_weak(ts_set_t* s){ ts_kw_or_spare(&s->o.h, TS_SET_WEAK_BIT); }
static inline int ts_set_has_iter(const ts_set_t* s){ return (ts_kw_spare(&s->o.h) & TS_SET_ITER_BIT) != 0; }
static inline void ts_set_set_iter(ts_set_t* s){ ts_kw_or_spare(&s->o.h, TS_SET_ITER_BIT); }
static inline int ts_set_has_iter_table(const ts_set_t* s){ return (ts_kw_spare(&s->o.h) & TS_SET_ITER_TABLE_BIT) != 0; }
static inline void ts_set_set_iter_table(ts_set_t* s){ ts_kw_or_spare(&s->o.h, (TS_SET_ITER_BIT | TS_SET_ITER_TABLE_BIT)); }
int ts_mapset_has_explicit_order(const ts_gc_header* h);

/* a closure: code pointer + captured environment (array of cells) */
typedef struct ts_func {
  ts_sized_head o;   /* proto + sidecar named-prop map (TS_HDR_SIDECAR) */
  void* code;            /* function pointer (cast by the emitted call site) */
  tsv* env; uint32_t envlen;
  uint8_t takes_this;    /* 1 if the callee reads args[0] as `this` (methods,
                            functions written with a `this` param, bound fns) */
  uint8_t constructable; /* 1 iff `new fn()` may construct (ES5 [[Construct]]):
                            set by ts_set_fn_prototype, i.e. exactly the functions
                            the exporter marks FN_HAS_PROTOTYPE (declarations and
                            function expressions; not arrows/methods/async/
                            generators/builtins). Stays 1 even if fn.prototype is
                            later reassigned to a non-object (JS keeps the function
                            a constructor; construction falls back to
                            Object.prototype). Known gap: a bound function is
                            constructable in V8 but not marked here. */
  uint8_t ctor_pending : 1;  /* 1 while the fresh prototype's own `constructor`
                            data property has not been materialized yet. The
                            runtime defines it on the first observation of
                            fn.prototype (get, construct, descriptor). Occupies
                            former padding, so the cell layout is unchanged. */
  /* 1 while the own `prototype` holds undefined (`fn.prototype = undefined`): prototype_prop's TS_UNDEFINED
     otherwise means the function has none. Same byte as ctor_pending. */
  uint8_t proto_undef : 1;
  uint8_t proto_readonly : 1;   /* `prototype` was defined not writable */
  uint8_t proto_lazy : 1; /* 1 while the function owns a `.prototype` whose
                            object has not been created yet (prototype_prop is
                            still TS_UNDEFINED). Created, together with its
                            `constructor`, on the same first observation. */
  /* 1 once `name` / `length` stopped being the metadata's virtual own
     properties: deleted, or turned into an own entry by a definition
     (docs/function_own_properties_design.md). Same byte as proto_lazy. */
  uint8_t name_gone : 1;
  uint8_t length_gone : 1;
  /* 1: a runtime constructor (an Error kind's value, a derived class over a runtime base):
     `new fn(...)` calls the code with the arguments alone and takes the object it returns;
     no instance is allocated for it (ts_construct). */
  uint8_t native_ctor : 1;
  /* 1 once the program gave a class value a [[Prototype]] (Object.setPrototypeOf): it is `o.proto` then, and
     no longer the base class the prototypes' chain says (ts_get_proto) */
  uint8_t user_proto : 1;
  /* 1: the constructor of a dynamic class (docs/dynamic_classes_design.md): `new` leaves new.target and
     the active function for its entry; its `prototype` is read only. */
  uint8_t dyn_class : 1;
  /* 1: a generator function: `prototype` is the one its generators get (docs/generator_functions_design.md) */
  uint8_t gen_fn : 1;
  /* 1: a class value whose `o.proto` is its own static container (the class declares statics): its own
     static members are the container's properties, so the [[Prototype]] a program gives it goes behind
     them, on the container (ts_set_proto_user, ts_get_proto). Set by the generated code (ts_class_own_statics). */
  uint8_t own_statics : 1;
  /* For a CLASS VALUE (a class used as a runtime value, `const K = C`): the
     class id PLUS ONE (0 = ordinary function/closure, not a constructor). `new K()`
     reads this via ts_construct. code holds the constructor cfunc; env holds the
     captured cells (function-local captures threaded as ctor leading params). */
  uint32_t class_id;
  /* JS first-class metadata, set when a function is boxed as a VALUE:
     `fn.length` (arity) and `fn.name`. name is a static C string (0 = ""). */
  uint16_t arity;
  /* 1: the code reads its captured cells from g_ts_cur_env (environment
     ABI, production emitter). 0: the legacy merged convention, where ts_call
     prepends env to the argument array (runtime thunks, frozen emitter). */
  uint8_t env_abi;
  /* Plain-function constructor (`new fn()`): learned in-object slot count for
     its instances (0 = not constructed yet); grows with the largest instance. */
  uint8_t inst_slots;
  const char* name;
  /* JS own "prototype" data property for constructable functions/classes.
     TS_UNDEFINED means this function has no own prototype property (arrows,
     methods, builtins, Function.prototype itself). */
  tsv prototype_prop;
} ts_func;
_Static_assert(sizeof(ts_func) == 80, "Function cells fit the 80-byte cell class");

/* runtime API */
tsv  ts_new_object(void);
tsv  ts_new_object_pretenured(void);
/* plain object with `slots` in-object value slots (object literal sites). */
tsv  ts_new_object_n(uint32_t slots);
tsv  ts_new_object_n_pretenured(uint32_t slots);
tsv  ts_new_proto(void);   /* a plain object used as a class prototype */
tsv  ts_new_proto_pretenured(void);
tsv  ts_object_proto(void);
void ts_install_object_proto(tsv proto);
void ts_global_this_init(void);
tsv  ts_global_this(void);
tsv  ts_global_get(const char* name);
tsv ts_global_get_ref(const char* name);
void ts_global_assign_ref(const char* name, tsv val);
void ts_global_set(const char* name, tsv val);              /* a built-in: not enumerable, as V8's */
void ts_global_set_enumerable(const char* name, tsv val);   /* a host global Node makes enumerable (fetch) */
void ts_global_var_decl(const char* name);
void ts_set_cstr(tsv obj, const char* name, tsv val);
void ts_set_tostring_key(ts_key key);
void ts_set_valueof_key(ts_key key);
void ts_set_tojson_key(ts_key key);
tsv  ts_to_primitive(tsv v, int string_hint);

tsv  ts_objproto_toString(tsv* args, int n);
tsv  ts_objproto_tostring_call(tsv v);
tsv  ts_objproto_valueOf(tsv* args, int n);
tsv  ts_objproto_toLocaleString(tsv* args, int n);
tsv  ts_objproto_hasOwnProperty(tsv* args, int n);
tsv  ts_objproto_isPrototypeOf(tsv* args, int n);
tsv  ts_objproto_propertyIsEnumerable(tsv* args, int n);
tsv  ts_get_proto(tsv obj);            /* Object.getPrototypeOf: returns proto or null */
tsv  ts_set_proto(tsv obj, tsv proto); /* Object.setPrototypeOf: relinks proto, returns obj */
tsv  ts_set_proto_user(tsv obj, tsv proto); /* Object/Reflect.setPrototypeOf: may raise g_typed_slow */
tsv  ts_class_own_statics(tsv class_value);  /* the class value's o.proto is its own static container (own_statics) */
/* Built-in Error family: shared prototype objects + instance constructor so that
   `new Error()` / thrown errors are `instanceof Error` and inherit `name`.
   kind: 0=Error 1=TypeError 2=RangeError 3=SyntaxError 4=ReferenceError
   5=EvalError 6=URIError 7=AggregateError. */
void ts_setup_error_protos(void);
tsv  ts_error_proto(int kind);
tsv  ts_new_error(int kind, tsv msg);
/* `new E(...args)` with the message, the options' cause and AggregateError's errors (ES2022), and
   the same steps on an instance a subclass's `super(...args)` made */
tsv  ts_new_error_args(int kind, tsv* args, int n);
void ts_error_init(tsv e, int kind, tsv* args, int n);
void ts_error_init_array(tsv e, int kind, tsv arr);
/* first-class callable function values (methods and closures alike) */
typedef tsv (*ts_code)(tsv*, int);
/* Negative parent IDs encode Object.prototype (-1), Error prototypes (-2 - kind),
   and compiler-internal prototypes that need no setup (INT32_MIN). */
typedef struct {
  uint32_t class_id;
  int32_t parent;
} ts_proto_class_desc;
enum { TS_PROTO_THIS = 1, TS_PROTO_GETTER = 4, TS_PROTO_SETTER = 8 };
typedef struct {
  uint32_t class_id, func_id;
  ts_code code;
  ts_key method_key, prop_key;
  const char* prop_name;
  uint32_t prop_len;
  uint8_t flags;
} ts_proto_method_desc;
void ts_setup_prototypes_table(tsv* class_proto, tsv object_proto, int set_cls_proto,
                               const ts_proto_class_desc* classes, uint32_t nclasses,
                               const ts_proto_method_desc* methods, uint32_t nmethods,
                               const uint32_t* fn_arity, const char* const* fn_name, const uint8_t* fn_kind);
void ts_object_proto_register(ts_key method_key, const char* name, ts_code fn);
/* unified object model: Array.prototype setup (populated by emitted setup which
   knows the per-program method-name ids). */
tsv  ts_array_proto(void);
void ts_array_proto_init(void);
void ts_array_proto_register(ts_key method_key, const char* name, ts_code fn);
/* Promise.prototype setup (then/catch/finally as first-class method values). */
tsv  ts_promise_proto(void);
void ts_promise_proto_init(void);
void ts_promise_proto_register(ts_key method_key, const char* name, ts_code fn);
tsv ts_promiseproto_then(tsv* a, int n);
tsv ts_promiseproto_catch(tsv* a, int n);
tsv ts_promiseproto_finally(tsv* a, int n);
/* Map.prototype / Set.prototype setup (followon to U-5). */
tsv  ts_map_proto(void);
tsv  ts_set_proto_obj(void);
tsv  ts_weakmap_proto(void);
tsv  ts_weakset_proto_obj(void);
tsv  ts_headers_proto(void);
tsv  ts_abort_controller_proto(void);
tsv  ts_abort_signal_proto(void);
void ts_map_proto_init(void);
void ts_set_proto_init(void);
void ts_weakmap_proto_init(void);
void ts_weakset_proto_init(void);
void ts_headers_proto_init(void);
void ts_abort_controller_proto_init(void);
void ts_abort_signal_proto_init(void);
void ts_map_proto_register(ts_key method_key, const char* name, ts_code fn);
void ts_set_proto_register(ts_key method_key, const char* name, ts_code fn);
void ts_weakmap_proto_register(ts_key method_key, const char* name, ts_code fn);
void ts_weakset_proto_register(ts_key method_key, const char* name, ts_code fn);
void ts_headers_proto_register(ts_key method_key, const char* name, ts_code fn);
/* Function.prototype setup (call/apply/bind). */
tsv  ts_function_proto(void);
void ts_function_proto_init(void);
void ts_function_proto_register(ts_key method_key, const char* name, ts_code fn);
/* The thunk behind a bound function (ts_rt.c ts_funcproto_bind): its cell's env is [target,
   thisArg, partial...]; a dynamic call site's known-callee guard recognizes it and, with no
   partial arguments, calls the target's direct entry with the bound this (emit_c.rs). */
tsv  ts_bound_thunk(tsv* args, int n);
tsv  ts_make_fn_t(ts_code code, tsv* env, uint32_t envlen, int takes_this);
tsv  ts_make_fn_t_pretenured(ts_code code, tsv* env, uint32_t envlen, int takes_this);
tsv ts_funcproto_call(tsv* args, int n);
tsv ts_funcproto_apply(tsv* args, int n);
tsv ts_funcproto_bind(tsv* args, int n);
tsv ts_funcproto_toString(tsv* args, int n);
tsv ts_numproto_toLocaleString(tsv* args, int n);
/* String.prototype setup (any-typed string method dispatch). */
tsv  ts_string_proto(void);
void ts_string_proto_init(void);
void ts_string_proto_register(ts_key method_key, const char* name, ts_code fn);
/* RegExp.prototype setup. The prototype itself lives in the core runtime, but
   generated RegExp method wrappers live in emitted C so no-RegExp programs do not
   reference the optional QuickJS adapter. */
tsv  ts_regexp_proto(void);
tsv  ts_object_group_by(tsv* a, int n);
tsv  ts_map_group_by(tsv* a, int n);
tsv  ts_new_array_buffer_options(tsv length, tsv options, int shared);
void ts_track_buffer_views(void);   /* the program can detach a buffer: every view is registered with it */
tsv  ts_iterator_proto(void);
void ts_iterator_global(void);
tsv  ts_symbol_proto(void);
tsv  ts_date_proto(void);
void ts_date_ctor_link(tsv ctor);   /* Date.prototype and its `constructor` */
tsv  ts_date_link(tsv o);           /* a fresh object is a Date */
tsv  ts_date_utc_value(tsv* a, int n);
void ts_symbol_ctor_link(tsv ctor);   /* Symbol.prototype and its `constructor` */
tsv  ts_regexpproto_toString(tsv* a, int n);
void ts_regexp_proto_init(void);
void ts_regexp_proto_register(ts_key method_key, const char* name, ts_code fn);
int  ts_regexp_is_object(tsv re);
/* a fresh TS_KIND_REGEXP cell (prototype RegExp.prototype), its fields set by the adapter */
tsv  ts_regexp_alloc(void);
/* the `lastIndex` slot of a RegExp: the first entry of its map, defined at creation and never
   deleted (non-configurable); NULL when it is not a plain data property (an accessor defined
   over it), or, for a write, not writable: the generic paths then apply */
tsv* ts_regexp_last_index_slot(tsv re, int for_write);
/* the generated code's typed `re.lastIndex` read and write (regexp.getLastIndex / setLastIndex) */
tsv ts_regexp_last_index_read(tsv re);
tsv ts_regexp_last_index_write(tsv re, tsv v);
/* the adapter's entry points the core runtime calls when the program links RegExps
   (runtime/regexp/ts_regexp_adapter.c installs them): toString, the String methods with a
   RegExp argument, a RegExp from a string pattern, the program's release on sweep */
/* A program with customized matchers (docs/well_known_symbols_design.md): the string methods take their
   argument's method at the well-known symbol. Set at startup; the typed paths are not in such a program. */
#if !TS_ISO_MODE
extern int g_regexp_protocol;
#endif
/* A program whose array results can have a constructor of their own: lib/node/web/species.ts is compiled in. */
extern int g_species;
typedef struct ts_regexp_hooks {
  tsv (*to_string)(tsv re);
  tsv (*replace)(tsv s, tsv re, tsv replacement, int all);
  tsv (*split)(tsv s, tsv re, tsv limit);
  tsv (*match)(tsv s, tsv re);
  tsv (*match_all)(tsv s, tsv re);
  double (*search)(tsv s, tsv re);
  tsv (*from_string)(tsv pattern, tsv flags);
  void (*release)(rx_program* p);
  tsv (*escape)(tsv v);
  void (*iso_cleanup)(void* rx_state);
} ts_regexp_hooks;
void ts_regexp_hooks_install(const ts_regexp_hooks* h);
#if TS_ISO_MODE
void ts_register_fn_table(const ts_code* tab, uint32_t len);
#endif
/* register a static cell holding a tsv as a permanent root (idempotent through *rooted) */
void ts_gc_root_static(tsv* slot, int* rooted);
/* a string from UTF-16 code units */
tsv   ts_string_from_code_units(const uint16_t* units, uint32_t len);
tsv ts_strproto_toUpperCase(tsv* a, int n);
tsv ts_strproto_toLowerCase(tsv* a, int n);
tsv ts_strproto_toLocaleUpperCase(tsv* a, int n);
tsv ts_strproto_toLocaleLowerCase(tsv* a, int n);
tsv ts_strproto_slice(tsv* a, int n);
tsv ts_strproto_indexOf(tsv* a, int n);
tsv ts_strproto_lastIndexOf(tsv* a, int n);
tsv ts_strproto_includes(tsv* a, int n);
tsv ts_strproto_startsWith(tsv* a, int n);
tsv ts_strproto_endsWith(tsv* a, int n);
tsv ts_strproto_charAt(tsv* a, int n);
tsv ts_strproto_charCodeAt(tsv* a, int n);
tsv ts_strproto_codePointAt(tsv* a, int n);
tsv ts_strproto_localeCompare(tsv* a, int n);
double ts_str_locale_compare(tsv a, tsv b);
tsv ts_strproto_substring(tsv* a, int n);
tsv ts_strproto_substr(tsv* a, int n);
tsv ts_strproto_toString(tsv* a, int n);
tsv ts_strproto_valueOf(tsv* a, int n);
tsv ts_strproto_at(tsv* a, int n);
tsv ts_strproto_isWellFormed(tsv* a, int n);
tsv ts_strproto_toWellFormed(tsv* a, int n);
tsv ts_strproto_concat(tsv* a, int n);
tsv ts_strproto_repeat(tsv* a, int n);
tsv ts_strproto_trim(tsv* a, int n);
tsv ts_strproto_trimStart(tsv* a, int n);
tsv ts_strproto_trimEnd(tsv* a, int n);
tsv ts_strproto_trimLeft(tsv* a, int n);
tsv ts_strproto_trimRight(tsv* a, int n);
tsv ts_strproto_split(tsv* a, int n);
tsv ts_strproto_padStart(tsv* a, int n);
tsv ts_strproto_padEnd(tsv* a, int n);
tsv ts_strproto_replace(tsv* a, int n);
tsv ts_strproto_replaceAll(tsv* a, int n);
tsv ts_strproto_match(tsv* a, int n);
tsv ts_strproto_matchAll(tsv* a, int n);
tsv ts_strproto_search(tsv* a, int n);
/* Number.prototype setup (any-typed number method dispatch). */
tsv  ts_number_proto(void);
void ts_number_proto_init(void);
void ts_number_proto_register(ts_key method_key, const char* name, ts_code fn);
tsv ts_numproto_toFixed(tsv* a, int n);
tsv ts_numproto_toString(tsv* a, int n);
tsv ts_numproto_toPrecision(tsv* a, int n);
tsv ts_numproto_toExponential(tsv* a, int n);
tsv ts_numproto_valueOf(tsv* a, int n);
/* Boolean.prototype setup (any-typed boolean method dispatch). */
tsv  ts_boolean_proto(void);
void ts_boolean_proto_init(void);
void ts_boolean_proto_register(ts_key method_key, const char* name, ts_code fn);
tsv ts_boolproto_toString(tsv* a, int n);
tsv ts_boolproto_valueOf(tsv* a, int n);
tsv ts_mapproto_set(tsv* a, int n); tsv ts_mapproto_get(tsv* a, int n);
tsv ts_mapproto_has(tsv* a, int n); tsv ts_mapproto_delete(tsv* a, int n);
tsv ts_mapproto_clear(tsv* a, int n); tsv ts_mapproto_keys(tsv* a, int n);
tsv ts_mapproto_values(tsv* a, int n); tsv ts_mapproto_forEach(tsv* a, int n);
tsv ts_mapproto_entries(tsv* a, int n);
tsv ts_setproto_add(tsv* a, int n); tsv ts_setproto_has(tsv* a, int n);
tsv ts_setproto_delete(tsv* a, int n); tsv ts_setproto_clear(tsv* a, int n);
tsv ts_setproto_keys(tsv* a, int n); tsv ts_setproto_values(tsv* a, int n);
tsv ts_setproto_entries(tsv* a, int n); tsv ts_setproto_forEach(tsv* a, int n);
tsv ts_weakmapproto_set(tsv* a, int n); tsv ts_weakmapproto_get(tsv* a, int n);
tsv ts_weakmapproto_has(tsv* a, int n); tsv ts_weakmapproto_delete(tsv* a, int n);
tsv ts_weaksetproto_add(tsv* a, int n); tsv ts_weaksetproto_has(tsv* a, int n);
tsv ts_weaksetproto_delete(tsv* a, int n);
tsv ts_headersproto_get(tsv* a, int n); tsv ts_headersproto_has(tsv* a, int n);
tsv ts_headersproto_keys(tsv* a, int n); tsv ts_headersproto_values(tsv* a, int n);
tsv ts_headersproto_entries(tsv* a, int n); tsv ts_headersproto_append(tsv* a, int n);
tsv ts_headersproto_set(tsv* a, int n); tsv ts_headersproto_delete(tsv* a, int n);
/* Array.prototype method wrappers (ts_code signature, this = args[0]). */
tsv ts_arrproto_join(tsv* args, int n);
tsv ts_arrproto_toString(tsv* args, int n);
tsv ts_arrproto_toLocaleString(tsv* args, int n);
double ts_for_in_stamp(void);
int ts_for_in_live(tsv obj, tsv key, double stamp);
tsv ts_arrproto_indexOf(tsv* args, int n);
tsv ts_arrproto_includes(tsv* args, int n);
tsv ts_arrproto_lastIndexOf(tsv* args, int n);
tsv ts_arrproto_slice(tsv* args, int n);
tsv ts_arrproto_concat(tsv* args, int n);
tsv ts_arrproto_join_pop(tsv* args, int n);
tsv ts_arrproto_pop(tsv* args, int n);
tsv ts_arrproto_push(tsv* args, int n);
tsv ts_arrproto_shift(tsv* args, int n);
tsv ts_arrproto_unshift(tsv* args, int n);
tsv ts_arrproto_reverse(tsv* args, int n);
tsv ts_arrproto_at(tsv* args, int n);
tsv ts_arrproto_fill(tsv* args, int n);
tsv ts_arrproto_flat(tsv* args, int n);
tsv ts_arrproto_sort(tsv* args, int n);
tsv ts_arrproto_map(tsv* args, int n);
tsv ts_arrproto_filter(tsv* args, int n);
tsv ts_arrproto_forEach(tsv* args, int n);
tsv ts_arrproto_reduce(tsv* args, int n);
tsv ts_arrproto_splice(tsv* args, int n);
tsv ts_arrproto_reduceRight(tsv* args, int n);
tsv ts_arrproto_copyWithin(tsv* args, int n);
tsv ts_arrproto_find(tsv* args, int n);
tsv ts_arrproto_findIndex(tsv* args, int n);
tsv ts_arrproto_findLast(tsv* args, int n);
tsv ts_arrproto_toSorted(tsv* args, int n);
tsv ts_arrproto_toReversed(tsv* args, int n);
tsv ts_arrproto_with(tsv* args, int n);
tsv ts_arrproto_toSpliced(tsv* args, int n);
tsv ts_arrproto_findLastIndex(tsv* args, int n);
tsv ts_arrproto_some(tsv* args, int n);
tsv ts_arrproto_every(tsv* args, int n);
tsv ts_arrproto_flatMap(tsv* args, int n);
tsv ts_arrproto_values(tsv* args, int n);
tsv ts_arrproto_keys(tsv* args, int n);
tsv ts_arrproto_entries(tsv* args, int n);
tsv ts_array_iter_new(tsv source, int kind);
tsv ts_array_iter_typed(tsv arr, int kind);
double ts_array_push_foreign(tsv arr, const tsv* args, int n);
double ts_array_unshift_foreign(tsv arr, const tsv* args, int n);
tsv ts_method_dynamic(tsv recv, const char* name, const tsv* args, int nargs);
tsv ts_to_string_template(tsv v);
/* The array a typed `for..of` walks: the array itself, tested in line (every such loop asks
   once at its entry, and the answer is nearly always the receiver); another iterable is drained
   through its protocol into an array (ts_rt.c). */
TS_RT_COLD_CALL tsv ts_forof_array_source_slow(tsv v);
static inline tsv ts_forof_array_source(tsv v){
  if (TS_RT_LIKELY(ts_is_indexed_array_fast(v))) return v;
  return ts_forof_array_source_slow(v);
}
/* The array that an array pattern of n elements reads by index (-1: it has a rest element). */
TS_RT_PATH_ATTR(TS_RT_SLOW_CALL) tsv ts_pattern_array_slow(tsv v, int n);
static inline tsv ts_pattern_array(tsv v, int n){
  return TS_RT_LIKELY(ts_is_indexed_array_fast(v)) ? v : ts_pattern_array_slow(v, n);
}
tsv ts_mapset_cursor_source(tsv coll, int is_map);

tsv  ts_make_fn(ts_code code, tsv* env, uint32_t envlen); /* boxed callable; env may be NULL */
tsv  ts_call(tsv fn, tsv* args, int nargs);               /* invoke a callable value */
tsv  ts_call_value(tsv fn, tsv* args, int nargs);         /* value/callback call (injects undefined this if takes_this) */
tsv  ts_call_method(tsv fn, tsv* args, int nargs);        /* method dispatch (args[0]=this); drops receiver if callee lacks takes_this */
/* The dynamic method call with the method value in hand (a function, as the
   caller tested): a class method takes its receiver as the first argument and
   carries no environment, so its generic entry is called directly; a bound or
   environment-carrying function and a proxy take the runtime's call
   (docs/pic_sized_inline_design.md, "The dynamic call itself in line"). */
TS_RT_ALWAYS_INLINE tsv ts_call_method_inline(tsv fn, tsv* args, int nargs){
  if (TS_RT_LIKELY(ts_is_func(fn))){
    const ts_func* f = (const ts_func*)ts_ptr(fn);
    if (TS_RT_LIKELY(f->takes_this && !f->envlen)) return ((ts_code)f->code)(args, nargs);
  }
  return ts_call_method(fn, args, nargs);
}
/* a function value (the method-call fallback tests it on every dynamic call) */
static inline int ts_is_callable(tsv v){ return TS_RT_LIKELY(ts_is_func(v)) || ts_is_callable_proxy(v); }
tsv  ts_new_sized(size_t size);
tsv  ts_new_sized_pretenured(size_t size);
/* Allocation-site pretenuring (docs/site_pretenuring_design.md): a generated
   class allocation names its site (the IR site + 1, 1..TS_ALLOC_SITE_MAX)
   and hands over the prototype, which the runtime stores with the barrier
   an old cell needs. */
#define TS_ALLOC_SITE_MAX 65535u
tsv  ts_new_sized_site(size_t size, uint32_t site, tsv proto);
/* arrays (contiguous storage with an internal sparse-hole sentinel) */
tsv  ts_new_array(uint32_t len);    /* length-len sparse array (all slots holes) */
tsv  ts_new_array_compact(uint32_t len);   /* the same with the elements in the cell (one allocation; above four, within the small cells) */
/* An array literal's array (the emitter's fused `[a, b, c]`; docs/regexp_vm_design.md "R8"):
   allocated at its length and filled from vals, the cell holding up to TS_ARRAY_COMPACT_MAX
   elements; the site form takes the allocation site's tenure decision and notes the site. */
tsv  ts_new_array_lit(uint32_t n, const tsv* vals);
tsv  ts_new_array_lit_pretenured(uint32_t n, const tsv* vals);
tsv  ts_new_array_lit_site(uint32_t n, const tsv* vals, uint32_t site);
/* The same for up to four elements, passed in registers with TS_ARRAY_HOLE for the slots past n
   (the cell's four inline slots are stored straight, no loop and no stack array). */
tsv  ts_new_array_lit4(uint32_t n, tsv a, tsv b, tsv c, tsv d);
tsv  ts_new_array_lit4_pretenured(uint32_t n, tsv a, tsv b, tsv c, tsv d);
tsv  ts_new_array_lit4_site(uint32_t n, tsv a, tsv b, tsv c, tsv d, uint32_t site);
/* ---- The young allocation in line (docs/alloc_fast_path_design.md, "In the generated code") ----
   A size class as the runtime keeps it: the current run [ptr, end); for the young families the
   limit of the fast allocation (the run's end, or where the class's grant of the collection
   budget runs out; the debug modes keep it at ptr), and the runtime's bookkeeping of the cells
   handed out (ts_rt.c gc_pclass). The generated code bumps ptr below limit; everything else is the
   runtime's. */
typedef struct ts_gc_pclass { char* ptr; char* end; uint32_t head; uint32_t scan; char* limit; char* acc; size_t pend; size_t allow; uint32_t full; uint32_t scan_prev; } ts_gc_pclass;
#if !TS_ISO_MODE
extern ts_gc_pclass g_cclass[];           /* the young runs, zeroed when a class takes them */
extern ts_gc_pclass g_cclass_old[];       /* the tenured runs, zeroed when a class takes them */
extern ts_gc_pclass g_cclass_sized[];     /* the young class instances' runs, not zeroed */
extern ts_gc_pclass g_cclass_old_sized[]; /* the tenured class instances' runs, not zeroed */
extern int g_pretenure_ctors;
#endif
/* An allocation site's pretenuring state (docs/site_pretenuring_design.md). */
typedef struct ts_alloc_site {
  uint32_t allocs;   /* young: cells allocated in the open window; tenured: old cells since the last digest */
  uint32_t counted;  /* young: the window's cells that survived; tenured: old cells a full collection found dead */
  uint8_t state;     /* TS_SITE_YOUNG, TS_SITE_TENURED, TS_SITE_NEVER */
  uint8_t touched;   /* listed for the next digest */
  uint16_t pad;
#ifdef TSAOT_RT_STATS
  uint64_t total;    /* every cell the site allocated, young or old (the statistics build's top-sites table) */
#endif
} ts_alloc_site;
#ifdef TSAOT_RT_STATS
#define TS_SITE_STAT_TOTAL(s) ((s)->total++)
#else
#define TS_SITE_STAT_TOTAL(s) ((void)0)
#endif
enum { TS_SITE_YOUNG = 0, TS_SITE_TENURED = 1, TS_SITE_NEVER = 2 };
#if !TS_ISO_MODE
extern ts_alloc_site g_alloc_sites[];
extern tsv g_array_proto_v;    /* Array.prototype; null before the setup */
extern tsv g_object_proto_v;   /* Object.prototype; null before the setup */
extern tsv g_function_proto_v; /* Rooted Function.prototype, shared by runtime and generated code in every TS_ISO_MODE. */
#endif
/* Small size-class mapping (<= 512 B): 8-byte steps from 16..128 B (classes 0..14),
   16-byte steps from 144..256 B (classes 15..22), 32-byte steps from 288..512 B
   (classes 23..30). Constant-folds when `size` is constant. */
static inline size_t ts_gc_small_csz(size_t size){
  if (TS_RT_UNLIKELY(size <= 16u)) return 16u;
  if (TS_RT_LIKELY(size <= 128u)) return (size + 7u) & ~(size_t)7u;
  if (size <= 256u) return (size + 15u) & ~(size_t)15u;
  return (size + 31u) & ~(size_t)31u;
}
static inline unsigned ts_gc_small_cls(size_t size){
  if (TS_RT_UNLIKELY(size <= 16u)) return 0u;
  if (TS_RT_LIKELY(size <= 128u)) return (unsigned)(((size + 7u) >> 3) - 2u);
  if (size <= 256u) return (unsigned)(14u + ((size - 128u + 15u) >> 4));
  return (unsigned)(22u + ((size - 256u + 31u) >> 5));
}
/* A class instance at a site: the unzeroed run's bump, the header word (the kind, the young
   generation, the sidecar and sized flags, the site, the extent) and the prefix; the generated
   code then writes the class index and every field. A tenured site, a class without struct
   fields (its instance is a plain object), an exhausted run or budget: ts_new_sized_site. */
TS_RT_ALWAYS_INLINE tsv ts_new_sized_site_in(size_t size, uint32_t site, tsv proto){
  if (size > sizeof(ts_sized_head) && size <= 512u && (size - sizeof(ts_sized_head)) % sizeof(tsv) == 0){
    size_t csz = ts_gc_small_csz(size);
    ts_gc_pclass* c = &g_cclass_sized[ts_gc_small_cls(size)];
    char* p = c->ptr;
    ts_alloc_site* as = g_alloc_sites;
    if (TS_RT_LIKELY((uintptr_t)p + csz <= (uintptr_t)c->limit && (!as || as[site].state != TS_SITE_TENURED))){
      c->ptr = p + csz;
      ts_sized_head* sh = (ts_sized_head*)p;
      sh->h.kind = TS_KIND_OBJECT; ts_hdr_init_state(&sh->h, TS_GEN_YOUNG); sh->h.flags = 0; ts_kw_set_site(&sh->h, (uint16_t)site);
      ts_hdr_init_sized(&sh->h, size);   /* the flags and the extent (constants here) */
      sh->proto = proto; ts_obj_set_cls(sh, 0); ts_shape_store(sh, TS_SHAPE_NONE); sh->dyn = NULL;
      if (as){ ts_alloc_site* s = &as[site]; s->allocs++; TS_SITE_STAT_TOTAL(s); }
      return ts_obj(sh);
    }
  }
  tsv r = ts_new_sized_site(size, site, proto);
  if (!ts_is_obj(r)) __builtin_unreachable();   /* an object either way: the typed accesses after it fold their receiver test */
  return r;
}
tsv  ts_new_compact(size_t size, uint32_t cls_word, tsv proto);
tsv  ts_new_compact_pretenured(size_t size, uint32_t cls_word, tsv proto);
tsv  ts_new_compact_site(size_t size, uint32_t site, uint32_t cls_word, uint32_t ord);
tsv  ts_new_compact_proto_site(size_t size, uint32_t site, uint32_t cls_word, uint32_t ord, tsv proto);
void ts_compact_set_proto_init(tsv obj, tsv proto);
/* A generated compact class allocation (16-byte ts_compact_head): bump-pointer
   inline for both young and tenured sites without proto or dyn stores, setting
   cls_word and TS_SHAPE_COMPACT_BIT in place. When !g_tenured_inline or in debug
   modes, g_cclass_old_sized's limit equals ptr so tenured sites fall back cleanly. */
TS_RT_ALWAYS_INLINE tsv ts_new_compact_site_in(size_t size, uint32_t site, uint32_t cls_word, uint32_t ord){
  if (size > sizeof(ts_compact_head) && size <= 512u && (size - sizeof(ts_compact_head)) % sizeof(tsv) == 0 && cls_word != 0u){
    size_t csz = ts_gc_small_csz(size);
    unsigned cls = ts_gc_small_cls(size);
    ts_alloc_site* as = g_alloc_sites;
    int old = TS_RT_LIKELY(as) && TS_RT_LIKELY(site) && TS_RT_UNLIKELY(as[site].state == TS_SITE_TENURED);
    ts_gc_pclass* c = TS_RT_UNLIKELY(old) ? &g_cclass_old_sized[cls]
                          : &g_cclass_sized[cls];
    char* p = c->ptr;
    if (TS_RT_LIKELY((uintptr_t)p + csz <= (uintptr_t)c->limit)){
      c->ptr = p + csz;
      ts_compact_head* ch = (ts_compact_head*)p;
      ch->h.kind = TS_KIND_OBJECT; ts_hdr_init_state(&ch->h, (uint8_t)old); ch->h.flags = 0;
      ts_compact_set_site(&ch->h, (uint16_t)site, ord);
      ts_hdr_init_compact(&ch->h, size);
      ts_obj_set_cls(ch, cls_word); ts_shape_store(ch, TS_SHAPE_COMPACT_BIT);
      if (TS_RT_LIKELY(as) && TS_RT_LIKELY(site)){ ts_alloc_site* s = &as[site]; s->allocs++; TS_SITE_STAT_TOTAL(s); }
      return ts_obj(ch);
    }
  }
  tsv r = ts_new_compact_site(size, site, cls_word, ord);
  if (!ts_is_obj(r)) __builtin_unreachable();
  return r;
}
/* Static pretenured compact class allocation (16-byte ts_compact_head): bumps inline
   from g_cclass_old_sized when g_pretenure_ctors is active, or g_cclass_sized otherwise. */
static inline tsv ts_new_compact_pretenured_in(size_t size, uint32_t cls_word){
  if (size > sizeof(ts_compact_head) && size <= 512u && (size - sizeof(ts_compact_head)) % sizeof(tsv) == 0 && cls_word != 0u){
    size_t csz = ts_gc_small_csz(size);
    unsigned cls = ts_gc_small_cls(size);
    int old = g_pretenure_ctors != 0;
    ts_gc_pclass* c = old ? &g_cclass_old_sized[cls]
                          : &g_cclass_sized[cls];
    char* p = c->ptr;
    if (TS_RT_LIKELY((uintptr_t)p + csz <= (uintptr_t)c->limit)){
      c->ptr = p + csz;
      ts_compact_head* ch = (ts_compact_head*)p;
      ch->h.kind = TS_KIND_OBJECT; ts_hdr_init_state(&ch->h, (uint8_t)old); ch->h.flags = 0;
      ts_compact_set_site(&ch->h, 0, 0);
      ts_hdr_init_compact(&ch->h, size);
      ts_obj_set_cls(ch, cls_word); ts_shape_store(ch, TS_SHAPE_COMPACT_BIT);
      return ts_obj(ch);
    }
  }
  tsv r = ts_new_compact_pretenured(size, cls_word, TS_UNDEFINED);
  if (!ts_is_obj(r)) __builtin_unreachable();
  return r;
}
/* An array literal of up to four elements at a site: the zeroed run's bump (the fields not
   written here are zero), the header, the prototype and the literal's inline elements. Tenured
   sites bump from g_cclass_old directly when no initial element is a young heap cell needing a
   remembered-set entry (n == 0 constant-folds to zero element checks). */
TS_RT_ALWAYS_INLINE tsv ts_new_array_lit4_site_in(uint32_t n, tsv a, tsv b, tsv c, tsv d, uint32_t site){
  uint32_t cap = n <= TS_ARRAY_INLINE_CAP ? TS_ARRAY_INLINE_CAP : (n <= 4u ? n : 4u);
  size_t raw = ts_array_cell_bytes(cap);
  size_t csz = ts_gc_small_csz(raw);
  unsigned cls = ts_gc_small_cls(raw);
  ts_alloc_site* as = g_alloc_sites;
  int old = TS_RT_LIKELY(as) && TS_RT_LIKELY(site) && TS_RT_UNLIKELY(as[site].state == TS_SITE_TENURED);
  ts_gc_pclass* cl = TS_RT_UNLIKELY(old) ? &g_cclass_old[cls] : &g_cclass[cls];
  char* p = cl->ptr;
  if (TS_RT_LIKELY((uintptr_t)p + csz <= (uintptr_t)cl->limit)){
    if (TS_RT_UNLIKELY(old && n > 0u)){
      if ((n >= 1u && ts_is_heap_ref(a) && ts_payload(a) && ts_hdr_barrier_young((const ts_gc_header*)(uintptr_t)ts_payload(a))) ||
          (n >= 2u && ts_is_heap_ref(b) && ts_payload(b) && ts_hdr_barrier_young((const ts_gc_header*)(uintptr_t)ts_payload(b))) ||
          (n >= 3u && ts_is_heap_ref(c) && ts_payload(c) && ts_hdr_barrier_young((const ts_gc_header*)(uintptr_t)ts_payload(c))) ||
          (n >= 4u && ts_is_heap_ref(d) && ts_payload(d) && ts_hdr_barrier_young((const ts_gc_header*)(uintptr_t)ts_payload(d))))
        goto slow;
    }
    cl->ptr = p + csz;
    ts_array* arr = (ts_array*)p;
    arr->o.h.kind = TS_KIND_ARRAY; ts_hdr_init_state(&arr->o.h, (uint8_t)old); ts_kw_set_site(&arr->o.h, (uint16_t)site);
    ts_array_init_header(arr);
    arr->len = n; arr->cap = cap;
    arr->data = ts_array_cell_elements(arr);
    arr->data[0] = a; arr->data[1] = b;
    if (cap >= 3u) arr->data[2] = n >= 3u ? c : TS_ARRAY_HOLE;
    if (cap >= 4u) arr->data[3] = n >= 4u ? d : TS_ARRAY_HOLE;
    if (TS_RT_LIKELY(as) && TS_RT_LIKELY(site)){ ts_alloc_site* s = &as[site]; s->allocs++; TS_SITE_STAT_TOTAL(s); }
    return ts_obj(arr);
  }
slow:;
  tsv r = ts_new_array_lit4_site(n, a, b, c, d, site);
  if (!ts_is_obj(r)) __builtin_unreachable();
  return r;
}
/* The same for more than four elements, the cell holding them (n a constant of the site; a cell
   over 256 bytes is the runtime's call). */
TS_RT_ALWAYS_INLINE tsv ts_new_array_lit_site_in(uint32_t n, const tsv* vals, uint32_t site){
  size_t size = ts_array_cell_bytes(n);
  if (n > TS_ARRAY_INLINE_CAP && size <= 512u){
    size_t csz = ts_gc_small_csz(size);
    ts_gc_pclass* cl = &g_cclass[ts_gc_small_cls(size)];
    char* p = cl->ptr;
    ts_alloc_site* as = g_alloc_sites;
    if (TS_RT_LIKELY((uintptr_t)p + csz <= (uintptr_t)cl->limit && (!as || as[site].state != TS_SITE_TENURED))){
      cl->ptr = p + csz;
      ts_array* arr = (ts_array*)p;
      arr->o.h.kind = TS_KIND_ARRAY; ts_kw_set_site(&arr->o.h, (uint16_t)site);
      ts_array_init_header(arr);
      arr->len = n; arr->cap = n; arr->data = ts_array_cell_elements(arr);
      for (uint32_t i = 0; i < n; i++) arr->data[i] = vals[i];
      if (as){ ts_alloc_site* s = &as[site]; s->allocs++; TS_SITE_STAT_TOTAL(s); }
      return ts_obj(arr);
    }
  }
  tsv r = ts_new_array_lit_site(n, vals, site);
  if (!ts_is_obj(r)) __builtin_unreachable();
  return r;
}
tsv  ts_new_uint16_array(tsv input);
tsv  ts_new_array_pretenured(uint32_t len);
tsv  ts_array_get(tsv arr, uint32_t i);
/* Object literal / constructor layouts (docs/object_layout_design.md): the
   static property sequence of a site, resolved to its shape at first use. */
typedef struct ts_lit_layout { uint32_t shape; uint32_t n; const ts_key* keys;
  const uint8_t* kinds;   /* per key, 1 for an int32 slot (docs/record_int_fields_design.md); NULL: all boxed */
} ts_lit_layout;
/* a literal's integer field: the int32 into its integer slot in line; a larger integer, or an
   object the fallback path made with boxed slots, through the out-of-line store */
TS_RT_PATH_ATTR(TS_RT_COLD_CALL) void ts_lit_store_int_slow(tsv obj, uint32_t i, long long v);
tsv ts_new_object_layout(ts_lit_layout* layout);
tsv ts_new_object_layout_pretenured(ts_lit_layout* layout);
/* The site forms of the generated object, literal and array allocations
   (docs/site_pretenuring_design.md, slice 2). */
tsv ts_new_object_site(uint32_t site);
tsv ts_new_object_n_site(uint32_t slots, uint32_t site);
tsv ts_new_object_layout_site(ts_lit_layout* layout, uint32_t site);
tsv ts_new_array_site(uint32_t len, uint32_t site);
/* Give a fresh empty object the layout in one step; 1 when its slots now
   follow the layout (store by slot), 0 when the object was not empty. */
int ts_obj_adopt_layout(tsv obj, ts_lit_layout* layout);
/* The same for a fresh array (the regexp result arrays: `index`, `input`, `groups`, `indices`):
   its named properties take the layout's shape and value slots in one step, so each is one
   ts_lit_store; 1 when the slots follow the layout, 0 when the array already has named
   properties, the layout has more than four keys or the shape table is exhausted. */
int ts_array_adopt_layout(tsv arr, ts_lit_layout* layout);
/* The same with the layout's values stored at once (ts_rt.c). */
int ts_array_adopt_layout_vals(tsv arr, ts_lit_layout* layout, const tsv* vals);
void ts_array_set(tsv arr, uint32_t i, tsv v);
void ts_array_push(tsv arr, tsv v);
void ts_array_push_hole(tsv arr);
int  ts_array_has_index(tsv arr, uint32_t i);
uint32_t ts_array_len(tsv arr);

/* stdlib: String methods */
tsv ts_str_toupper(tsv s);
tsv ts_str_tolower(tsv s);
tsv ts_str_slice(tsv s, double start, double end, int has_end);
tsv  ts_str_slice_units(tsv s, uint32_t start, uint32_t len);   /* a range known to lie in s (the regexp captures) */
tsv ts_str_substring(tsv s, double start, double end, int has_end);
tsv ts_str_substr(tsv s, tsv start, tsv length);
tsv ts_str_value(tsv s);
tsv ts_str_tostring_typed(tsv s);   /* a typed `.toString()`: a non-string receiver's own method */
tsv ts_str_valueof_typed(tsv s);
double ts_str_indexof(tsv s, tsv needle, double from, int has_from);
double ts_str_lastindexof(tsv s, tsv needle, double from, int has_from);
tsv ts_number_to_fixed(tsv numv, double digits);
tsv ts_number_to_string_radix(tsv numv, double radix);
tsv ts_number_to_precision(tsv numv, double prec);
/* Number.prototype.toFixed / toString / toPrecision with the spec's argument
   conversion and RangeErrors: _d takes a number argument, _v any value
   (undefined is the default). */
tsv ts_number_to_fixed_d(tsv numv, double digits);
tsv ts_number_to_fixed_v(tsv numv, tsv digits);
tsv ts_number_to_string_radix_d(tsv numv, double radix);
tsv ts_number_to_string_radix_v(tsv numv, tsv radix);
tsv ts_number_to_precision_d(tsv numv, double prec);
tsv ts_number_to_precision_v(tsv numv, tsv prec);
tsv ts_number_to_exponential_d(tsv numv, double digits);
tsv ts_number_to_exponential_v(tsv numv, tsv digits);
int ts_str_includes(tsv s, tsv needle, double pos, int has_pos);
tsv ts_str_charat(tsv s, double idx);
tsv ts_str_codepointat(tsv s, double idx);
double ts_str_charcodeat(tsv s, double idx);
tsv ts_str_concat(tsv a, tsv b);
int ts_str_case_ascii(tsv s, int upper, tsv* out);
tsv ts_str_repeat(tsv s, double count);
tsv ts_str_trim(tsv s);
tsv ts_str_split(tsv s, tsv sep, tsv limit);
/* stdlib: Array methods */
tsv ts_array_map(tsv arr, tsv cb);
tsv ts_array_filter(tsv arr, tsv cb);
tsv ts_array_foreach(tsv arr, tsv cb);
tsv ts_array_reduce(tsv arr, tsv cb, tsv init, int has_init);
tsv ts_array_reduce_right(tsv arr, tsv cb, tsv init, int has_init);
tsv ts_array_splice(tsv arr, double start, double dc, int has_dc, tsv items);
tsv  ts_array_splice_drop(tsv arr, double start, double dc, int has_dc, tsv items);   /* result discarded: returns undefined */
tsv  ts_array_splice_insert1(tsv arr, double start, tsv item);                          /* splice(start, 0, item), result discarded */
tsv ts_array_new_length(double n);
tsv ts_array_construct1(tsv v);
tsv ts_array_of(tsv* args, int n);
tsv ts_array_copy_within(tsv arr, double target, double start, double end, int has_end);
double ts_array_indexof(tsv arr, tsv v, double from, int has_from);
int ts_array_includes(tsv arr, tsv v, double from, int has_from);
tsv ts_array_slice(tsv arr, double start, double end, int has_end);
/* ES2023 change-by-copy: return a NEW array, leaving the receiver unchanged. */
tsv ts_array_tosorted(tsv arr, tsv cb);
tsv ts_array_toreversed(tsv arr);
tsv ts_array_with(tsv arr, double idx, tsv val);
tsv ts_array_tospliced(tsv arr, double start, double dc, int has_dc, tsv items);
tsv ts_array_concat(tsv x, tsv y);
tsv ts_array_join(tsv arr, tsv sep);
tsv ts_array_pop(tsv arr);
TS_RT_PATH_ATTR(TS_RT_NORETURN) tsv ts_unsupported_builtin(const char* name);

/* Math (libm-backed; single-arg ones are emitted inline by codegen) */
double ts_math_round(double x);
double ts_math_sign(double x);
double ts_math_trunc(double x);
double ts_math_max2(double a, double b);
double ts_math_min2(double a, double b);
double ts_math_cbrt(double x);
/* Math's transcendental functions as V8 computes them (runtime/ts_ieee754.c, a C
   translation of V8's fdlibm port; ts_m_pow is V8's wrapper over the platform's pow).
   The generated code calls these where it called libm (TSAOT_IEEE754_MATH). */
double ts_m_acos(double x); double ts_m_acosh(double x); double ts_m_asin(double x);
double ts_m_asinh(double x); double ts_m_atan(double x); double ts_m_atan2(double y, double x);
double ts_m_atanh(double x); double ts_m_cbrt(double x); double ts_m_cos(double x);
double ts_m_cosh(double x); double ts_m_exp(double x); double ts_m_expm1(double x);
double ts_m_log(double x); double ts_m_log1p(double x); double ts_m_log2(double x);
double ts_m_log10(double x); double ts_m_pow(double x, double y); double ts_m_sin(double x);
double ts_m_sinh(double x); double ts_m_tan(double x); double ts_m_tanh(double x);
double ts_math_clz32(double x);
double ts_math_imul(double a, double b);
double ts_math_f16round(double x);
double ts_math_log2(double x);
double ts_math_log10(double x);
double ts_math_hypot2(double a, double b);
double ts_math_max_arr(tsv arr);
double ts_math_min_arr(tsv arr);
double ts_math_hypot_arr(tsv arr);
double ts_math_max_args(const tsv* a, int n);
double ts_math_min_args(const tsv* a, int n);
double ts_math_hypot_args(const tsv* a, int n);
double ts_math_random(void);
/* Number */
int    ts_number_is_integer(tsv v);
int    ts_number_is_finite(tsv v);
int    ts_number_is_nan(tsv v);
int    ts_number_is_safe_integer(tsv v);
TS_RT_COLD_CALL double ts_number_coerce_slow(tsv v);
/* JS ToNumber. The number case is the overwhelmingly common one at emitted
   sites; strings, objects and the remaining primitives convert out of line. */
static inline double ts_number_coerce(tsv v){
  return TS_RT_LIKELY(ts_is_num(v)) ? ts_to_num(v) : ts_number_coerce_slow(v);
}
double ts_parse_float(tsv v);
double ts_parse_int(tsv v, double radix);
double ts_parse_int_v(tsv v, tsv radix);   /* ToString, then ToInt32(radix) */
tsv    ts_number_tofixed(double x, double digits);
/* Date */
tsv    ts_date_now_ms(void);
double ts_date_from_components(double y,double mo,double d,double h,double mi,double s,double mil);
double ts_date_component(double ms, int which);
double ts_date_value_ms(tsv v);          /* new Date(value): a Date, an ISO or toString-shaped string, else ToNumber */
tsv ts_error_ctor_value(int kind);     /* an Error kind as a constructor value (one per kind) */
/* dynamic classes (docs/dynamic_classes_design.md) */
tsv ts_dyn_class(tsv fn, tsv base, int has_base);   /* wires F and its prototype, answers the prototype */
tsv ts_dyn_enter(const char* name);
tsv ts_dyn_active(void);
tsv ts_dyn_this(tsv new_target);
tsv ts_dyn_this_check(tsv self);
tsv ts_dyn_super(tsv active, tsv new_target, tsv args);
void ts_dyn_bind_check(tsv self);
tsv ts_dyn_result(tsv v, tsv self, int derived);
void ts_fn_mark_native_ctor(tsv fn);
TS_RT_NORETURN void ts_throw_reference_error_msg(const char* msg);
tsv ts_builtin_fn_value(ts_code code, int takes_this);   /* one function value per built-in */
int ts_native_new_take(void);   /* a built-in constructor's value: was this call a `new`? */
tsv ts_ctor_date(tsv* a, int n);
tsv ts_regexp_ctor_value(ts_code adapter);
tsv ts_ctor_collection(int kind, tsv* a, int n);
double ts_date_parse_value(tsv v);        /* Date.parse */
double ts_date_utc(double y, double mo, double d, double h, double mi, double s, double ms);   /* Date.UTC */
tsv ts_date_to_utc_string(double ms);
tsv    ts_date_to_iso(double ms);
tsv    ts_date_to_json(double ms);
tsv    ts_date_to_locale_time(double ms, tsv locales, tsv options);

/* Array: additional methods */
tsv    ts_array_find(tsv arr, tsv cb);
double ts_array_findindex(tsv arr, tsv cb);
tsv    ts_array_findlast(tsv arr, tsv cb);
double ts_array_findlastindex(tsv arr, tsv cb);
double ts_array_flat_depth(tsv depth);   /* undefined is 1, as an absent depth */
tsv    ts_array_flat(tsv arr, double depth);
double ts_array_touch_length(tsv arr);
void   ts_iterator_close_quietly(tsv it);
tsv    ts_array_slice_method(tsv arr, double start, double end, int has_end);   /* `arr.slice()`: ts_array_slice is also the runtime's own copy */
tsv    ts_array_flatmap(tsv arr, tsv cb);
tsv    ts_string_from_char_code(tsv* args, int n);
tsv    ts_string_from_code_point(tsv* args, int n);
tsv    ts_array_of(tsv* args, int n);
int    ts_array_some(tsv arr, tsv cb);
int    ts_array_every(tsv arr, tsv cb);
double ts_array_lastindexof(tsv arr, tsv v, double from, int has_from);
tsv    ts_array_at(tsv arr, double idx);
tsv    ts_array_reverse(tsv arr);
tsv    ts_array_shift(tsv arr);
double ts_array_unshift(tsv arr, tsv v);
tsv    ts_array_fill(tsv arr, tsv v, double start, double end, int has_start, int has_end);
tsv    ts_array_sort(tsv arr, tsv cb);
/* String: additional methods */
int    ts_str_startswith_slow(tsv s, tsv pre, double pos, int has_pos);
int    ts_str_endswith(tsv s, tsv suf, double endpos, int has_endpos);
TS_RT_ALWAYS_INLINE int ts_str_startswith_i64_pure_try(tsv s, tsv pre, long long pos, int* out){
  if (TS_RT_LIKELY(ts_is_heap_str(s))){
    const ts_string* x = ts_str_ptr_typed(s);
    uint32_t xfl = x->flags & (TS_STR_FLAG_VIEW | TS_STR_FLAG_UTF16);
    if (TS_RT_UNLIKELY(xfl & TS_STR_FLAG_VIEW)) return 0;
    uint32_t xlen = x->len;
    uint32_t start = pos <= 0 ? 0u : (TS_RT_UNLIKELY((uint64_t)pos > xlen) ? xlen : (uint32_t)pos);
    uint32_t rem = xlen - start;
    if (TS_RT_LIKELY(xfl == 0)){
      if (ts_is_short_str(pre)){
        uint32_t plen = ts_short_str_len(pre);
        *out = plen <= rem && (TS_RT_UNLIKELY(plen == 0) || ts_short_str_eq_bytes(pre, x->data + start, plen));
        return 1;
      }
      if (TS_RT_LIKELY(ts_is_heap_str(pre))){
        const ts_string* p = ts_str_ptr_typed(pre);
        uint32_t plen = p->len;
        const char* pd;
        if (TS_RT_LIKELY(!(p->flags & (TS_STR_FLAG_VIEW | TS_STR_FLAG_UTF16)))){
          pd = p->data;
        } else if (!(p->flags & TS_STR_FLAG_UTF16) && ts_is_heap_str(p->parent)){
          const ts_string* par = ts_str_ptr_typed(p->parent);
          if (TS_RT_LIKELY(!(par->flags & (TS_STR_FLAG_VIEW | TS_STR_FLAG_UTF16)))) pd = par->data + p->offset;
          else return 0;
        } else return 0;
        if (TS_RT_UNLIKELY(plen > rem)){ *out = 0; return 1; }
        *out = TS_RT_UNLIKELY(plen == 0) || (plen <= 16u ? ts_str_bytes_eq(x->data + start, pd, plen) : memcmp(x->data + start, pd, plen) == 0);
        return 1;
      }
      return 0;
    }
    /* Flat UTF-16 receiver (e.g. a large source file with a few non-ASCII comment characters). */
    const char* xd = x->data + (size_t)start * 2u;
    if (ts_is_short_str(pre)){
      uint32_t plen = ts_short_str_len(pre);
      if (plen > rem){ *out = 0; return 1; }
      uint64_t pv = ts_payload(pre);
      for (uint32_t k = 0; k < plen; k++){
        uint16_t cu; memcpy(&cu, xd + (size_t)k * 2u, 2);
        if (cu != (uint16_t)((pv >> (k * 8u)) & 0xFFu)){ *out = 0; return 1; }
      }
      *out = 1; return 1;
    }
    if (TS_RT_LIKELY(ts_is_heap_str(pre))){
      const ts_string* p = ts_str_ptr_typed(pre);
      uint32_t plen = p->len;
      if (plen > rem){ *out = 0; return 1; }
      if (plen == 0){ *out = 1; return 1; }
      uint32_t pfl = p->flags & (TS_STR_FLAG_VIEW | TS_STR_FLAG_UTF16);
      if (pfl == TS_STR_FLAG_UTF16){
        *out = (plen <= 8u ? ts_str_bytes_eq(xd, p->data, plen * 2u) : memcmp(xd, p->data, (size_t)plen * 2u) == 0);
        return 1;
      }
      if (pfl == 0){
        for (uint32_t k = 0; k < plen; k++){
          uint16_t cu; memcpy(&cu, xd + (size_t)k * 2u, 2);
          if (cu != (uint8_t)p->data[k]){ *out = 0; return 1; }
        }
        *out = 1; return 1;
      }
      if ((pfl & TS_STR_FLAG_VIEW) && ts_is_heap_str(p->parent)){
        const ts_string* par = ts_str_ptr_typed(p->parent);
        uint32_t parfl = par->flags & (TS_STR_FLAG_VIEW | TS_STR_FLAG_UTF16);
        if (parfl == TS_STR_FLAG_UTF16){
          const char* pd = par->data + (size_t)p->offset * 2u;
          *out = (plen <= 8u ? ts_str_bytes_eq(xd, pd, plen * 2u) : memcmp(xd, pd, (size_t)plen * 2u) == 0);
          return 1;
        }
        if (parfl == 0){
          const char* pd = par->data + p->offset;
          for (uint32_t k = 0; k < plen; k++){
            uint16_t cu; memcpy(&cu, xd + (size_t)k * 2u, 2);
            if (cu != (uint8_t)pd[k]){ *out = 0; return 1; }
          }
          *out = 1; return 1;
        }
      }
      return 0;
    }
    return 0;
  }
  if (ts_is_short_str(s) && ts_is_short_str(pre)){
    uint32_t xlen = ts_short_str_len(s);
    uint32_t start = pos <= 0 ? 0u : ((uint64_t)pos > xlen ? xlen : (uint32_t)pos);
    uint32_t plen = ts_short_str_len(pre);
    if (plen > xlen - start){ *out = 0; return 1; }
    if (plen == 0){ *out = 1; return 1; }
    uint64_t mask = (1ULL << (plen * 8u)) - 1ULL;
    *out = (((ts_payload(s) >> (start * 8u)) ^ ts_payload(pre)) & mask) == 0ULL;
    return 1;
  }
  return 0;
}
static inline int ts_str_startswith_i64(tsv s, tsv pre, long long pos){
  int out;
  if (TS_RT_LIKELY(ts_str_startswith_i64_pure_try(s, pre, pos, &out))) return out;
  return ts_str_startswith_slow(s, pre, (double)pos, 1);
}
static inline int ts_str_startswith(tsv s, tsv pre, double pos, int has_pos){
  if (!has_pos) return ts_str_startswith_i64(s, pre, 0);
  if (TS_RT_LIKELY(pos >= 0.0 && pos <= 2147483647.0))
    return ts_str_startswith_i64(s, pre, (long long)pos);
  return ts_str_startswith_slow(s, pre, pos, 1);
}
tsv    ts_str_padstart(tsv s, double target, tsv pad);
tsv    ts_str_padend(tsv s, double target, tsv pad);
tsv    ts_str_trimstart(tsv s);
tsv    ts_str_trimend(tsv s);
tsv    ts_str_at(tsv s, double idx);
int    ts_str_is_well_formed(tsv s);
tsv    ts_str_to_well_formed(tsv s);
tsv    ts_str_replace(tsv s, tsv pat, tsv rep, int all);
void   ts_array_push_all(tsv dst, tsv src);
tsv    ts_array_from(tsv src);
tsv    ts_array_from_mapped(tsv src, tsv fn);
int    ts_has_prop(tsv obj, ts_key key);
int    ts_is_nullish(tsv v);
int    ts_is_undefined(tsv v);
void   ts_object_copy_props(tsv dst, tsv src);
int    ts_delete_prop(tsv obj, ts_key key);
int    ts_delete_prop_strict(tsv obj, ts_key key);
tsv    ts_delete_dynamic_strict(tsv obj, tsv key, const uint32_t* method_pairs, uint32_t count);
tsv    ts_reflect_delete_dynamic(tsv obj, tsv key, const uint32_t* method_pairs, uint32_t count);
void   ts_delete_method_twin(tsv obj, ts_key method);
int    ts_has_prop_dyn(tsv obj, tsv keyv);
int    ts_has_own(tsv obj, ts_key key);
int    ts_has_own_dyn(tsv obj, tsv keyv);
int    ts_has_own_called(tsv obj, tsv keyv);   /* `obj.hasOwnProperty(key)`, where the program's text defines no method so */
tsv    ts_object_rest(tsv src, const uint32_t* excl, int nexcl);
tsv    ts_object_rest_keys(tsv src, const tsv* keys, int n);
tsv    ts_get_dyn(tsv obj, tsv keyv);
tsv    ts_get_checked(tsv obj, ts_key key);
tsv    ts_get_dyn_checked(tsv obj, tsv keyv);
tsv    ts_get_pic_checked(tsv obj, ts_key key, ts_prop_ic* ic);
tsv    ts_get_dyn_pic_checked(tsv obj, tsv keyv, ts_prop_ic* ic);
void   ts_set_dyn(tsv obj, tsv keyv, tsv v);
void   ts_set_pic(tsv obj, ts_key key, tsv v, ts_prop_ic* ic);
void   ts_set_dyn_pic(tsv obj, tsv keyv, tsv v, ts_prop_ic* ic);
/* Reflect.* wrappers (return booleans where the spec does). */
tsv    ts_reflect_has(tsv t, tsv k);
tsv    ts_reflect_set(tsv t, tsv k, tsv v);
tsv    ts_reflect_get_recv(tsv t, tsv k, tsv receiver);
tsv    ts_reflect_set_recv(tsv t, tsv k, tsv v, tsv receiver);
/* `super.x = v`: Set on the parent chain with `this` the receiver; a refusal is a TypeError */
tsv    ts_super_set(tsv proto, tsv k, tsv v, tsv receiver);
/* `x as number` from what is not known to be one: a cast that lies is a TypeError, not a NaN later */
TS_RT_NORETURN void   ts_throw_bad_number_cast(tsv v);
static inline tsv ts_cast_number(tsv v){
  if (TS_RT_UNLIKELY(!ts_is_num(v) && !ts_is_null(v) && !ts_is_undef(v))) ts_throw_bad_number_cast(v);
  return v;
}
/* an argument that a call the compiler does not resolve gives for a parameter typed number */
TS_RT_PATH_ATTR(TS_RT_SLOW_CALL) double ts_arg_num_slow(tsv v, const char* fn, int index);
static inline double ts_arg_num(tsv v, const char* fn, int index){
  return TS_RT_LIKELY(ts_is_num(v)) ? ts_to_num(v) : ts_arg_num_slow(v, fn, index);
}
/* one that is an index: `[1, 2][null]` is no element, where null is 0 in a sum */
TS_RT_PATH_ATTR(TS_RT_SLOW_CALL) double ts_arg_index_slow(tsv v, const char* fn, int index);
static inline double ts_arg_index(tsv v, const char* fn, int index){
  return TS_RT_LIKELY(ts_is_num(v)) ? ts_to_num(v) : ts_arg_index_slow(v, fn, index);
}
/* a plain object's property typed number, in a program that stores an `any` by a computed key (docs/absent_numbers_design.md) */
TS_RT_PATH_ATTR(TS_RT_SLOW_CALL) void ts_check_loaded_number(tsv v, uint32_t key);
static inline tsv ts_loaded_number(tsv v, uint32_t key){
  if (TS_RT_UNLIKELY(!ts_is_num(v))) ts_check_loaded_number(v, key);
  return v;
}
static inline double ts_loaded_double(tsv v, uint32_t key){
  double d = ts_to_num(v);
  if (TS_RT_UNLIKELY(d != d)) ts_check_loaded_number(v, key);
  return d;
}
/* a number that an object of the library has (`byteLength`, `lastIndex`, a function's `length`): a value of another kind behind the type
   has none */
TS_RT_PATH_ATTR(TS_RT_SLOW_CALL) void ts_check_builtin_number(tsv v, uint32_t key);
static inline double ts_builtin_double(tsv v, uint32_t key){
  double d = ts_to_num(v);
  if (TS_RT_UNLIKELY(d != d)) ts_check_builtin_number(v, key);
  return d;
}
/* a value of type any in a place typed number, in a program too large to follow it there (docs/absent_numbers_design.md) */
TS_RT_PATH_ATTR(TS_RT_SLOW_CALL) void ts_check_any_number(tsv v, const char* place);
static inline tsv ts_any_number(tsv v, const char* place){
  if (TS_RT_UNLIKELY(!ts_is_num(v))) ts_check_any_number(v, place);
  return v;
}
static inline double ts_cast_to_num(tsv v){ return TS_RT_UNLIKELY(ts_is_null(v)) ? 0.0 : ts_to_num(v); }
/* a property of data out of JSON, typed number, flowing into a number slot: nothing else fits there */
TS_RT_NORETURN void   ts_throw_foreign_number(tsv v, const char* name);
static inline tsv ts_cast_foreign_number(tsv v, const char* name){
  if (TS_RT_UNLIKELY(!ts_is_num(v) && !ts_is_undef(v))) ts_throw_foreign_number(v, name);
  return v;
}
tsv    ts_cast_number_array(tsv v);   /* `JSON.parse(s) as number[]`: every element is a number */
/* the member of a call is read before its arguments run: a nullish receiver throws first */
TS_RT_NORETURN void   ts_throw_method_receiver(tsv v, const char* name);
static inline tsv ts_method_receiver(tsv v, const char* name){
  if (TS_RT_UNLIKELY(ts_is_null(v) || ts_is_undef(v))) ts_throw_method_receiver(v, name);
  return v;
}
tsv    ts_reflect_delete(tsv t, tsv k);
tsv    ts_reflect_set_proto(tsv t, tsv p);
tsv    ts_reflect_define_property(tsv t, tsv k, tsv d);
tsv    ts_reflect_prevent_extensions(tsv t);
tsv    ts_reflect_own_keys(tsv t);
tsv    ts_arguments_object(tsv arr);
void   ts_register_string_ctor(tsv string);
void   ts_define_function_poison(void);
void   ts_define_builtin_tags(void);
tsv    ts_object_get_prototype_of(tsv v);
tsv    ts_object_set_prototype_of(tsv v, tsv p);
void   ts_define_proto_accessor(void);
void   ts_json_extras(tsv json);
tsv    ts_reflect_get(tsv t, tsv k);
tsv    ts_reflect_get_proto(tsv t);
tsv    ts_reflect_own_desc(tsv t, tsv k);
tsv    ts_reflect_is_extensible(tsv t);
tsv    ts_reflect_apply(tsv fn, tsv thisArg, tsv argsArray);
tsv    ts_reflect_construct(tsv fn, tsv argsArray);
tsv    ts_reflect_construct_target(tsv fn, tsv argsArray, tsv target);
int    ts_has_prop_in(tsv obj, ts_key key);

/* field-id <-> name table (seeded at startup by emitted FIELD_NAMES) */
void        ts_init_fields(const char* const* names, const uint32_t* lens, uint32_t count);
const char* ts_field_name(uint32_t id);
uint32_t    ts_field_name_len(uint32_t id);
uint32_t    ts_intern_field(const char* name, uint32_t len);
/* Object static methods */
tsv ts_object_keys(tsv obj);
tsv ts_object_for_in_keys(tsv obj);
tsv ts_object_get_own_property_names(tsv obj);
tsv ts_object_get_own_property_symbols(tsv obj);
tsv ts_object_freeze(tsv v);
tsv ts_to_object(tsv v);
tsv ts_property_key_value(tsv v);
tsv ts_fn_key_name(tsv key);
/* `how`: "read" or "write" of a field, otherwise what the receiver of a method or an accessor must be (for the error). */
void ts_private_check(tsv obj, ts_key key, const char* how);
#if TSAOT_COLD_PATHS
TS_RT_COLD_CALL void ts_private_check_cold(tsv obj, ts_key key, const char* how);
#else
#define ts_private_check_cold ts_private_check
#endif
void ts_private_add(tsv obj, ts_key key, const char* cls);
/* `#x in obj`, which throws for an obj that is none; with no name (a built-in of the library) the answer is no. */
int ts_private_has(tsv obj, ts_key key, const char* name);
tsv ts_private_eval_suffix(void);
void ts_private_check_dyn(tsv obj, tsv keyv, const char* how);
void ts_private_add_dyn(tsv obj, tsv keyv, const char* cls);
int ts_private_has_dyn(tsv obj, tsv keyv, const char* name);
tsv ts_fn_name_from_key(tsv fn, tsv key, const char* prefix);
tsv ts_new_target_of(tsv self);
tsv ts_take_new_target(ts_code code);
tsv ts_leave_new_target(tsv ctorv);
tsv ts_import_meta(uint32_t module, tsv path);
void ts_register_primitive_ctors(tsv object, tsv number, tsv boolean);
void ts_register_symbol_ctor(tsv symbol);
void ts_define_has_instance(void);
void ts_generators_patched(void);   /* the program changes the methods of its generators' prototypes */
tsv ts_object_freeze_unseen(tsv v);
tsv ts_object_is_frozen(tsv v);
/* A typed direct store on a frozen class instance: the strict-mode TypeError
   (`Cannot assign to read only property 'x' of object '#<C>'`). */
TS_RT_NORETURN void ts_throw_frozen_field(tsv obj, ts_key key);
/* The program's class names by class id (NULL for an anonymous class), for
   messages and `console.log` prefixes of instances whose class value the
   program never observed (the prototype's `constructor` is realized lazily). */
void ts_register_class_names(const char* const* tab, uint32_t n);
void ts_register_never_frozen_classes(const uint8_t* tab, uint32_t n);
/* garnet:shared (docs/published_graphs_design.md): a deep freeze of the graph
   reachable from v (its argument returned), and whether a value is a primitive
   or a cell a publish reached. */
tsv ts_publish(tsv v);
int ts_is_published(tsv v);
tsv ts_object_create(tsv proto);
tsv ts_object_create_value(tsv proto);
tsv ts_object_seal(tsv v);
tsv ts_object_prevent_extensions(tsv v);
tsv ts_object_is_sealed(tsv v);
tsv ts_object_is_extensible(tsv v);
tsv ts_object_values(tsv obj);
tsv ts_object_entries(tsv obj);
tsv ts_object_assign(tsv* args, int n);
tsv ts_construct_result(tsv inst, tsv ret);  /* new operator step 4 */
tsv ts_object_from_entries(tsv entries);
/* JSON */
tsv ts_json_stringify(tsv v);
tsv ts_json_stringify_indent(tsv v, tsv space);
tsv ts_json_stringify_replacer(tsv v, tsv replacer, tsv space);
double ts_json_stringify_len(tsv v);
double ts_json_stringify_indent_len(tsv v, tsv space);
double ts_json_num_len(double d);
double ts_json_string_len(tsv v);
/* INT64_MAX rounds up to 2^63 as a Number. Test the range before casting.
   Larger values need shortest-decimal formatting even if they fit in i64. */
static inline int ts_fits_decimal_i64(double d){
  return TS_RT_LIKELY(d < 9e15) && TS_RT_LIKELY(d > -9e15) && TS_RT_LIKELY(d == (double)(long long)d);
}
static inline double ts_json_num_len_fast(double d) {
  if (d!=d || d==1.0/0.0 || d==-1.0/0.0) return 4.0;
  if (ts_fits_decimal_i64(d)) {
    long long x = (long long)d;
    if (x >= 0 && x < 1000000LL) {
      if (x < 10) return 1.0;
      if (x < 100) return 2.0;
      if (x < 1000) return 3.0;
      if (x < 10000) return 4.0;
      if (x < 100000) return 5.0;
      return 6.0;
    }
    int n = x < 0 ? 1 : 0;
    unsigned long long u = x < 0 ? (unsigned long long)(-x) : (unsigned long long)x;
    do { n++; u /= 10u; } while (u != 0);
    return (double)n;
  }
  return ts_json_num_len(d);
}
double ts_json_string_len_fast(tsv v);
tsv ts_json_parse(tsv text);
tsv ts_json_parse_reviver(tsv text, tsv reviver);
typedef struct {
  tjson_value** roots;
  uint32_t len;
  uint32_t cap;
} ts_json_dom_scope;
void ts_json_dom_scope_track(ts_json_dom_scope* scope, tjson_value* root);
void ts_json_dom_scope_free(ts_json_dom_scope* scope);
tjson_value* ts_json_dom_parse(tsv text);
tjson_value* ts_json_dom_get(tjson_value* obj, uint32_t key);
tjson_value* ts_json_dom_get_dyn(tjson_value* obj, tsv key);
tjson_value* ts_json_dom_index(tjson_value* arr, double index);
double ts_json_dom_length(tjson_value* value);
tsv ts_json_dom_length_value(tjson_value* value);
double ts_json_dom_number(tjson_value* value);
tsv ts_json_dom_add(tjson_value* lhs, tjson_value* rhs);
tsv ts_json_dom_add_left(tjson_value* lhs, tsv rhs);
tsv ts_json_dom_add_right(tsv lhs, tjson_value* rhs);
tsv ts_json_dom_to_tsv(tjson_value* value);
tsv ts_json_dom_stringify(tjson_value* value);
double ts_json_dom_stringify_len(tjson_value* value);

/* ---- Map ---- */
tsv      ts_new_map(void);
int      ts_is_map(tsv v);
tsv      ts_map_set(tsv m, tsv k, tsv v); /* returns the map (chainable) */
tsv      ts_map_set_num(tsv m, double d, tsv v);
tsv      ts_map_set_str(tsv m, tsv k, tsv v);
tsv      ts_map_set_ref(tsv m, tsv k, tsv v);
tsv      ts_map_get(tsv m, tsv k);        /* value or undefined */
int      ts_map_has(tsv m, tsv k);
int      ts_map_delete(tsv m, tsv k);     /* 1 if existed */
void     ts_map_clear(tsv m);
double   ts_map_size(tsv m);
tsv      ts_array_entries(tsv arr);
tsv      ts_array_keys_arr(tsv arr);
tsv      ts_array_values_arr(tsv arr);
tsv      ts_map_keys(tsv m);              /* iterable iterator of keys */
tsv      ts_map_entries(tsv m);           /* iterable iterator of pairs */
tsv      ts_map_iterator(tsv m, int kind); /* 0 keys, 1 values, 2 entries */
tsv      ts_map_values(tsv m);            /* iterable iterator of values */
void     ts_map_foreach(tsv m, tsv cb);   /* cb(value, key) */
/* ---- Set ---- */
tsv      ts_new_set(void);
int      ts_is_set(tsv v);
tsv      ts_set_add(tsv s, tsv v);        /* returns the set (chainable) */
tsv      ts_set_add_num(tsv s, double d);
tsv      ts_set_add_str(tsv s, tsv v);
tsv      ts_set_add_ref(tsv s, tsv v);
tsv      ts_set_seed(tsv s, tsv iterable);/* new Set(iterable) */
tsv      ts_map_seed(tsv m, tsv iterable);/* new Map(iterable) */
int      ts_set_has(tsv s, tsv v);
int      ts_set_delete(tsv s, tsv v);
void     ts_set_clear(tsv s);
double   ts_set_size(tsv s);
tsv      ts_set_keys(tsv s);              /* iterable iterator of elements */
tsv      ts_set_values(tsv s);            /* iterable iterator of elements */
tsv      ts_set_entries(tsv s);           /* iterable iterator of pairs */
void     ts_set_foreach(tsv s, tsv cb);   /* cb(value, value) */
/* ---- WeakMap / WeakSet ----
   WeakMap values use ephemeron semantics: a reachable key retains its value,
   while the value never retains its own key. Weak containers are intentionally
   non-iterable and expose no size/clear operation. Objects, functions, and
   non-registered Symbols are valid keys; Symbol.for identities are rejected. */
tsv      ts_new_weakmap(void);
int      ts_is_weakmap(tsv v);
tsv      ts_weakmap_set(tsv m, tsv k, tsv v);
tsv      ts_weakmap_get(tsv m, tsv k);
int      ts_weakmap_has(tsv m, tsv k);
int      ts_weakmap_delete(tsv m, tsv k);
tsv      ts_weakmap_seed(tsv m, tsv iterable);
tsv      ts_new_weakset(void);
int      ts_is_weakset(tsv v);
tsv      ts_weakset_add(tsv s, tsv v);
int      ts_weakset_has(tsv s, tsv v);
int      ts_weakset_delete(tsv s, tsv v);
tsv      ts_weakset_seed(tsv s, tsv iterable);
int  ts_is_array(tsv v);            /* OBJECT-tagged value whose kind is ARRAY */
tsv  ts_get(tsv obj, ts_key key);
/* own/inherited data property (field key) shadows; else the inherited prototype
   METHOD (method key). For instance Object.prototype-method values (o.toString). */
tsv  ts_get_method_value(tsv recv, uint32_t field_key, uint32_t method_key);
void ts_set(tsv obj, ts_key key, tsv val);
/* The failing side of a typed field access's guard (a receiver that is not the struct its type names): the
   generic read and store, called so that the function around the access keeps its registers. */
TS_RT_COLD_CALL tsv  ts_get_checked_cold(tsv obj, ts_key key);
/* What another class's object holds where the class of the type has a number (a number or undefined) or an integer (one that a
   long long holds): a TypeError that names the property where it is something else. */
TS_RT_COLD_CALL tsv  ts_get_outside_number(tsv obj, ts_key key);
TS_RT_COLD_CALL tsv  ts_get_outside_integer(tsv obj, ts_key key);
TS_RT_COLD_CALL tsv  ts_get_cold(tsv obj, ts_key key);
TS_RT_COLD_CALL void ts_set_cold(tsv obj, ts_key key, tsv val);
/* The failing side where the receiver can only be an instance, undefined or null: the root of a stable
   hierarchy, a position the program's flows let no other value be typed as (the exporter's class_extract.ts,
   pass 3). What reaches it reads or writes a property of undefined or null, which throws; a value that is
   neither came by a flow the analysis did not see, and throws too ("a value typed as an instance of a class is
   not an object"). They do not return, which is what they are for: the C compiler then knows the receiver for
   an object in everything the test dominates, and a function's later accesses of the same receiver test nothing
   (docs/receiver_proofs_design.md). */
TS_RT_NORETURN tsv  ts_get_no_object(tsv obj, ts_key key);
TS_RT_NORETURN void ts_set_no_object(tsv obj, ts_key key, tsv val);
/* A call resolved by its receiver's class, a getter or a setter of one (`recv.m()`), whose receiver is no
   object: undefined and null throw as V8 does at the member's read, before any call ("Cannot read properties
   of undefined (reading 'm')", "Cannot set properties of undefined (setting 'x')" for a setter). */
TS_RT_NORETURN void ts_method_of_no_object(tsv recv, const char* name, int setter);
/* Symbol support (symbol_design.md). */
tsv  ts_symbol_new(tsv description);          /* Symbol(desc): fresh unique symbol */
tsv  ts_symbol_description(tsv sym);          /* sym.description (string or undefined) */
ts_key ts_symbol_key(tsv sym);                /* property-key for obj[sym] */
void ts_set_symkey(tsv obj, tsv sym, tsv val);/* obj[sym] = val (no stringify) */
tsv  ts_get_symkey(tsv obj, tsv sym);         /* obj[sym] */
tsv  ts_wksym(uint32_t id);                   /* well-known symbol singleton (Symbol.iterator=0..) */
tsv  ts_symbol_for(tsv key);                  /* Symbol.for(key): registry singleton */
tsv  ts_symbol_key_for(tsv sym);              /* Symbol.keyFor(sym): registered key or undefined */
tsv  ts_symbol_tostring(tsv sym);             /* sym.toString() -> "Symbol(desc)" */
void ts_define_accessor(tsv obj, ts_key key, tsv getter, tsv setter, int g_this, int s_this);
void ts_define_accessor_attr(tsv obj, ts_key key, tsv getter, tsv setter, int g_this, int s_this, int e, int c);
void ts_define_accessor_dyn(tsv obj, tsv keyv, tsv getter, tsv setter, int g_this, int s_this, int e, int c);
void ts_define_accessor_symkey(tsv obj, tsv sym, tsv getter, tsv setter, int g_this, int s_this, int e, int c);
/* Object.defineProperty data form with explicit attributes (e/w/c = enumerable/
   writable/configurable). e=w=c=1 behaves like an ordinary property. */
void ts_define_data(tsv obj, ts_key key, tsv value, int e, int w, int c);
void ts_define_data_dyn(tsv obj, tsv keyv, tsv value, int e, int w, int c);
void ts_define_data_desc(tsv obj, tsv keyv, tsv value, int e, int w, int c, unsigned present);
void ts_define_accessor_desc(tsv obj, tsv keyv, tsv getter, tsv setter, int g_this, int s_this, int e, int c, unsigned present);
/* Object.getOwnPropertyDescriptor(obj,key) -> descriptor object or undefined. */
tsv ts_get_own_property_descriptor(tsv obj, tsv keyv);
/* Object.getOwnPropertyDescriptors(obj) -> {key: descriptor, ...}. */
tsv ts_get_own_property_descriptors(tsv obj);
/* Object.defineProperty(obj, key, descriptor) — runtime descriptor inspection
   (used for non-literal descriptors). value+get/set together throws TypeError. */
void ts_define_property(tsv obj, tsv keyv, tsv desc);
/* Object.defineProperties(obj, descs) — runtime form (non-literal descriptor map). */
void ts_define_properties(tsv obj, tsv descs);
tsv  ts_new_string(const char* s, uint32_t len);
/* Host boundary: malloc-owned UTF-8 bytes, replacing lone surrogates. */
char* ts_string_utf8_copy(tsv s, uint32_t* out_len);
uint32_t* ts_string_codepoints_copy(tsv v, uint32_t* out_len);
tsv  ts_string_from_codepoints(const uint32_t* cps, uint32_t len);
tsv  ts_add(tsv a, tsv b);            /* JS '+' (number add or string concat) */
/* `a + b` where the number is what the program goes on with (`total += o.x + o.y`): two numbers are added in line,
   without the box between the sum and its use. *sum is the value itself, for a use of it after this one. */
TS_RT_ALWAYS_INLINE double ts_add_number(tsv a, tsv b, tsv* sum){
  double d = ts_to_num(a) + ts_to_num(b);
  if (TS_RT_LIKELY(d == d)){
    *sum = ts_num_nonnan(d);
    return d;
  }
  *sum = ts_add(a, b);
  return ts_to_num(*sum);
}
/* The word of what is no number reads as a NaN, and a NaN goes through the addition: one test of the sum says
   that both are numbers. */
/* A local held as a double beside its value, which counts when the double is a NaN. */
static inline tsv ts_number_first(double n, tsv v){ return n == n ? ts_num_nonnan(n) : v; }
TS_RT_ALWAYS_INLINE tsv ts_add_any(tsv a, tsv b){
  double d = ts_to_num(a) + ts_to_num(b);
  return TS_RT_LIKELY(d == d) ? ts_num_nonnan(d) : ts_add(a, b);
}
tsv ts_str_add_i64(tsv a, int64_t b);
tsv ts_i64_add_str(int64_t a, tsv b);
tsv  ts_str_concat_many(tsv* args, int n);
tsv  ts_str_template(tsv* parts, int n);   /* a template's pieces: strings and deferred number substitutions */
/* JS `===`. Identical bits are equal unless NaN; distinct bits can only be
   equal for two numbers (+0/-0) or two strings, which compare out of line. */
int  ts_strict_eq_slow(tsv a, tsv b);
/* Identity of two heap references: a cell has one reference (its address),
   so two references name one cell exactly when their bits are equal. */
static inline int ts_same_cell(tsv a, tsv b){ return a == b; }
int ts_strict_eq_str(tsv a, tsv b);   /* two strings: the lengths first, then the content */
/* Bounded fast path (always inline: a generated function compares hundreds
   of times, and the compiler's inliner gave up on the larger body): same
   bits, two numbers, then object identity (the checker's common case: types,
   symbols, nodes), then two strings out of line. */
TS_RT_ALWAYS_INLINE int ts_strict_eq(tsv a, tsv b){
  if (a == b) return !(ts_is_num(a) && ts_to_num(a) != ts_to_num(a));
  if (ts_is_num(a) || ts_is_num(b)) return ts_is_num(a) && ts_is_num(b) && ts_to_num(a) == ts_to_num(b);
  if (ts_is_obj(a) || ts_is_func(a)){
#ifdef TS_PROGRAM_BIGINT
    if (TS_RT_COLD_BRANCH(g_has_bigint_any && ts_is_obj(a) && ts_is_obj(b)))
      return ts_is_bigint(a) && ts_is_bigint(b) && ts_bigint_eq(a, b);
#endif
    return 0;
  }
  if (ts_is_str(a) && ts_is_str(b)) return ts_strict_eq_str(a, b);
  return 0;
}
/* `a === b` where both are typed as numbers and either can be undefined (docs/absent_numbers_design.md): two numbers first,
   and what is left is undefined, equal to itself (or what a cast hid). */
TS_RT_ALWAYS_INLINE int ts_number_eq(tsv a, tsv b){
  if (TS_RT_LIKELY(ts_is_num(a) && ts_is_num(b))) return ts_to_num(a) == ts_to_num(b);
  return a == b || (!ts_is_num(a) && !ts_is_num(b) && ts_strict_eq_slow(a, b));
}
/* `x === n` with n an unboxed number: only a number can be equal, and two
   numbers are strictly equal exactly when their doubles are (NaN differs from
   everything, -0 equals +0), so the boxed side's tag and payload answer in
   line with no boxing of n. */
TS_RT_ALWAYS_INLINE int ts_eq_num(tsv x, double n){
  return TS_RT_LIKELY(ts_is_num(x)) && ts_to_num(x) == n;
}
/* True when two heap strings are proven unequal by their cached 32-bit hashes.
   In TS_ISO_MODE, published strings cache non-zero hashes atomically without
   setting TS_STR_FLAG_HASHED (which is non-atomic), so checking non-zero atomic
   hash works for both published and private strings. */
static inline int ts_str_hash_ne(const ts_string* a, const ts_string* b){
#if TS_ISO_MODE
  uint32_t ha = __atomic_load_n(&a->hash, __ATOMIC_RELAXED);
  uint32_t hb = __atomic_load_n(&b->hash, __ATOMIC_RELAXED);
  return ha != 0u && hb != 0u && ha != hb;
#else
  return ((a->flags & b->flags & TS_STR_FLAG_HASHED) != 0u) && a->hash != b->hash;
#endif
}
/* `x === "literal"` (a static string of `len` code units): only a string of
   that length can be equal, so other kinds and lengths answer in line and
   only an equal length compares the content (string switch chains test a
   value against dozens of labels). */
TS_RT_ALWAYS_INLINE int ts_eq_strlit(tsv x, tsv lit, uint32_t len){
  if (x == lit) return 1;
#if TSAOT_TYPED_TRUTHY
  if (len == 0) {
    if (ts_is_heap_str(x)) return ts_str_ptr_typed(x)->len == 0;
    return !ts_is_short_str(lit) && ts_is_short_str(x) && ts_short_str_len(x) == 0;
  }
  if (ts_is_heap_str(x)) {
    const ts_string* s = ts_str_ptr_typed(x);
    if (s->len != len) return 0;
    if (!ts_is_short_str(lit) && ts_str_hash_ne(s, ts_str_ptr_typed(lit))) return 0;
    return ts_strict_eq_str(x, lit);
  }
  return len <= TS_SHORTSTR_MAX && !ts_is_short_str(lit) && ts_is_short_str(x) &&
         ts_short_str_len(x) == len && ts_strict_eq_str(x, lit);
#else
  if (ts_is_heap_str(x)) return ts_str_ptr_typed(x)->len == len && ts_strict_eq_str(x, lit);
  if (ts_is_short_str(x)) return ts_short_str_len(x) == len && ts_strict_eq_str(x, lit);
  return 0;
#endif
}
TS_RT_ALWAYS_INLINE int ts_eq_str_pure_try(tsv a, tsv b, int* out){
  if (a == b){ *out = 1; return 1; }
  if (ts_is_short_str(a) && ts_is_short_str(b)){ *out = 0; return 1; }
  if (ts_is_heap_str(a) && ts_is_heap_str(b)){
    const ts_string* x = ts_str_ptr_typed(a);
    const ts_string* y = ts_str_ptr_typed(b);
    if (x->len != y->len){ *out = 0; return 1; }
    if (ts_str_hash_ne(x, y)){ *out = 0; return 1; }
    return 0;
  }
  if (TS_RT_UNLIKELY(!ts_is_str(a)) || TS_RT_UNLIKELY(!ts_is_str(b))){ *out = 0; return 1; }
  uint32_t la = ts_is_short_str(a) ? ts_short_str_len(a) : ts_str_ptr_typed(a)->len;
  uint32_t lb = ts_is_short_str(b) ? ts_short_str_len(b) : ts_str_ptr_typed(b)->len;
  if (la != lb){ *out = 0; return 1; }
  return 0;
}
TS_RT_ALWAYS_INLINE int ts_eq_strlit_pure_try(tsv x, tsv lit, uint32_t len, int* out){
  if (x == lit){ *out = 1; return 1; }
  if (ts_is_heap_str(x)){
    const ts_string* s = ts_str_ptr_typed(x);
    if (s->len != len){ *out = 0; return 1; }
    if (len == 0){ *out = 1; return 1; }
    if (!ts_is_short_str(lit) && ts_str_hash_ne(s, ts_str_ptr_typed(lit))){ *out = 0; return 1; }
    return 0;
  }
  if (TS_RT_LIKELY(ts_is_short_str(x))){
    if (ts_is_short_str(lit) || ts_short_str_len(x) != len){ *out = 0; return 1; }
    if (len == 0){ *out = 1; return 1; }
    return 0;
  }
  *out = 0; return 1;
}
TS_RT_ALWAYS_INLINE int ts_eq_str(tsv a, tsv b){
  if (a == b) return 1;
  if (ts_is_short_str(a) && ts_is_short_str(b)) return 0;
  if (ts_is_heap_str(a) && ts_is_heap_str(b)) {
    const ts_string* x = ts_str_ptr_typed(a);
    const ts_string* y = ts_str_ptr_typed(b);
    if (x->len != y->len) return 0;
    if (ts_str_hash_ne(x, y)) return 0;
    return ts_strict_eq_str(a, b);
  }
  return TS_RT_LIKELY(ts_is_str(a)) && TS_RT_LIKELY(ts_is_str(b)) && ts_strict_eq_str(a, b);
}
TS_RT_PATH_ATTR(TS_RT_SLOW_CALL) int  ts_relational_slow(tsv a, tsv b, int op);
/* `<` `<=` `>` `>=` on boxed operands (op 0:< 1:<= 2:> 3:>=): two numbers in
   line (NaN compares false), anything else out of line. */
static inline int ts_relational(tsv a, tsv b, int op){
  if (TS_RT_LIKELY(ts_is_num(a) && ts_is_num(b))){
    double na = ts_to_num(a), nb = ts_to_num(b);
    switch (op){ case 0: return na < nb; case 1: return na <= nb; case 2: return na > nb; default: return na >= nb; }
  }
  return ts_relational_slow(a, b, op);
}
int  ts_loose_eq(tsv a, tsv b);            /* == (returns 1/0) */
int  ts_object_is(tsv a, tsv b);          /* Object.is SameValue */
tsv  ts_to_string_v(tsv v);
tsv  ts_typeof(tsv v);
TS_RT_PATH_ATTR(TS_RT_NORETURN) tsv  ts_dynamic_method_unsupported(void); /* traps: truly-unknown callee */
TS_RT_NORETURN void ts_dynamic_method_missing(uint32_t name_field); /* throws TypeError: <name> is not a function */
TS_RT_NORETURN void ts_check_method_recv_slow(tsv recv, uint32_t name_field);   /* the TypeError of a null/undefined receiver */
/* Reading `recv.method` off null or undefined is a property-read TypeError, thrown before any call:
   the test in line at the head of every dynamic method call, the throw out of line. */
static inline void ts_check_method_recv(tsv recv, uint32_t name_field){
  if (TS_RT_UNLIKELY(ts_is_null(recv) || ts_is_undef(recv))) ts_check_method_recv_slow(recv, name_field);
}
/* Cold fallback for a guarded vtable call when the receiver is outside the class interval,
   has own extension properties shadowing the method, or a prototype was relinked. */
tsv ts_vtable_fallback_call(tsv* a, int argc, uint32_t field_key, uint32_t method_key, uint32_t name_field);
/* A member that the receiver's class resolved, of a receiver that is no instance of the class: found by name, as V8 finds
   it. `ts_outside_result`: what the class's own member is known to give (a fact level of ts_class_field, or a number (64),
   an integer (65)) is asked for of this one. */
__attribute__((cold)) tsv ts_outside_call(tsv* a, int argc, uint32_t field_key, uint32_t method_key, const char* name);
__attribute__((cold)) tsv ts_outside_get(tsv recv, const char* name);
__attribute__((cold)) tsv ts_outside_set(tsv recv, const char* name, tsv v);
__attribute__((cold)) tsv ts_outside_result(tsv v, int level, const char* name);
TS_RT_NORETURN void ts_throw_not_a_function(const char* name); /* throws TypeError: <name>/value is not a function */
/* What a value typed as a Date holds for its time: nothing where it is none, and then it has no method of a Date's either. */
static inline double ts_date_time(tsv held, const char* method){
  if (TS_RT_UNLIKELY(!ts_is_num(held))) ts_throw_not_a_function(method);
  return ts_to_num(held);
}
/* diagnostic per-site allocation counters (TSAOT_SITE_STATS=1 builds only) */
void ts_site_note(uint32_t site, uint32_t func);
void ts_site_stats_init(const char** fn_names, uint32_t nfn);
int ts_has_atexit_hooks(void);
void ts_print(tsv v);                 /* console.log of one value */
void ts_console_log(tsv* args, int n); /* console.log/.info/.debug (stdout) */
void ts_console_err(tsv* args, int n); /* console.warn/.error (stderr) */
void ts_console_dir(tsv v);            /* console.dir: structural inspection */
tsv ts_read_stdin(void);               /* host I/O: ALL of stdin as a string (self-hosting) */
int ts_instanceof(tsv obj, tsv target_proto);
#if TSAOT_COLD_PATHS
TS_RT_COLD_CALL int ts_instanceof_cold(tsv obj, tsv target_proto);
#else
#define ts_instanceof_cold ts_instanceof
#endif
tsv ts_instanceof_hook(tsv klass, tsv obj);
tsv ts_instanceof_dyn(tsv obj, tsv ctorv);  /* x instanceof <runtime constructor value> */

/* class field descriptor: lets the inspector render typed class instances. */
/* The descriptor carries the physical layout, including the unpacked int32
   representation used by TSAOT_PACK_STRUCTS=0. */
enum {
  TS_FIELD_BOXED, TS_FIELD_DOUBLE, TS_FIELD_INT32, TS_FIELD_INTEGER,
  TS_FIELD_COMPACT,   /* a compact reference (ts_cref) */
  TS_FIELD_WIDE_INT32,
  TS_FIELD_NUMBER     /* a double that can be undefined (ts_slot_value) */
};
/* `fact`: what the compiler proved of the field from the program's stores and now reads without a test
   (emit_c.rs `field_fact_level`): TS_FIELD_FACT_ARRAY_OR_NULLISH, an array, undefined or null;
   TS_FIELD_FACT_ARRAY, an array; TS_FIELD_FACT_OBJECT, a value with the object selector (`ts_is_obj`);
   TS_FIELD_FACT_OBJECT_OR_UNDEFINED, that or undefined; a typed array's levels below. A store the proof does
   not see keeps it (struct_field_set: by key, and a wide body's, which the emitter routes there): another
   value is a TypeError that names the field. 0 for a field nothing is proved of. */
enum {
  TS_FIELD_FACT_ARRAY_OR_NULLISH = 1,
  TS_FIELD_FACT_ARRAY = 2,
  TS_FIELD_FACT_OBJECT = 3,
  TS_FIELD_FACT_OBJECT_OR_UNDEFINED = 4,
  TS_FIELD_FACT_TA_BASE = 16,         /* 16 + elem (0..8): always TypedArray<elem> */
  TS_FIELD_FACT_TA_NULLISH_BASE = 32  /* 32 + elem (0..8): TypedArray<elem> | null | undefined */
};
typedef struct { uint32_t name_id; size_t offset; int numeric; int fact; } ts_class_field;
static inline size_t ts_class_field_width(int kind){
  if (kind == TS_FIELD_INT32 || kind == TS_FIELD_COMPACT) return sizeof(int32_t);
  return sizeof(tsv);
}
TS_RT_ALWAYS_INLINE tsv ts_class_field_read(const void* at, int kind){
  if (TS_RT_LIKELY(kind == TS_FIELD_BOXED)){ tsv v; memcpy(&v, at, sizeof v); return v; }
  if (kind == TS_FIELD_COMPACT){ ts_cref c; memcpy(&c, at, sizeof c); return ts_cref_load(c); }
  if (kind == TS_FIELD_INT32){ int32_t i; memcpy(&i, at, sizeof i); return ts_num_nonnan((double)i); }
  if (kind == TS_FIELD_DOUBLE){ double d; memcpy(&d, at, sizeof d); return ts_num(d); }
  if (kind == TS_FIELD_NUMBER){ double d; memcpy(&d, at, sizeof d); return ts_slot_value(d); }
  long long n; memcpy(&n, at, sizeof n); return ts_num_nonnan((double)n);
}
TS_RT_PATH_ATTR(TS_RT_NORETURN) void ts_throw_int32_field(double d);
TS_RT_NORETURN void ts_throw_int_field_key(double d, uint32_t key);   /* names the field */
/* The value stored into an integer slot: an exact int32, or a TypeError (the
   field's type says an enum member; a program storing 1.5 through a cast is
   refused, never truncated silently). */
static inline long long ts_int32_field_value(double d){
  long long i = (long long)d;
  if (TS_RT_UNLIKELY((double)i != d || i != (long long)(int32_t)i)) ts_throw_int32_field(d);
  return i;
}
static inline int32_t ts_int32_i64_field_value_k(long long x, uint32_t key){
  if (TS_RT_UNLIKELY(x != (long long)(int32_t)x)) ts_throw_int_field_key((double)x, key);
  return (int32_t)x;
}
TS_RT_PATH_ATTR(TS_RT_SLOW_CALL) double ts_number_field_value_slow(tsv v, uint32_t key);
static inline double ts_number_field_value(tsv v, uint32_t key){
  return TS_RT_LIKELY(ts_is_num(v)) ? ts_to_num(v) : ts_number_field_value_slow(v, key);
}
static inline int32_t ts_int32_field_value_k(double d, uint32_t key){
  if (TS_RT_UNLIKELY(!(d >= INT32_MIN && d <= INT32_MAX))) ts_throw_int_field_key(d, key);
  int32_t i = (int32_t)d;
  if (TS_RT_UNLIKELY((double)i != d)) ts_throw_int_field_key(d, key);
  return i;
}
/* The value stored into a store-proven integer slot (kind 3): an integer in
   the safe range, or a TypeError (every static store of the field was proven
   integral; a dynamic store of a fraction is refused loudly). */
static inline long long ts_int_field_value_k(double d, uint32_t key){
  if (TS_RT_UNLIKELY(!(d >= -9007199254740992.0 && d <= 9007199254740992.0))) ts_throw_int_field_key(d, key);
  long long i = (long long)d;
  if (TS_RT_UNLIKELY((double)i != d)) ts_throw_int_field_key(d, key);
  return i;
}
/* An integer parameter at a generic entry (docs/param_facts_design.md). A parameter is an integer where every
   call the compiler sees gives it one, within the bounds those calls give it; the generic entry is what the
   other calls enter (through a value, by a computed key, by a reflection), with any value. ts_param_i64_fits:
   whether the value is such an integer (not a fraction, not outside the bounds, not -0), so that the entry goes on
   to the body compiled for it, and enters the function's wide entry otherwise. ts_param_i64 is the same test where
   there is no wide entry to enter, which by the analysis no call reaches with another value: a TypeError that
   names the function, never a value cut silently. */
static inline int ts_param_i64_fits(tsv v, long long lo, long long hi, int nonzero){
  if (TS_RT_UNLIKELY(!ts_is_num(v))) return 0;
  double d = ts_to_num(v);
  if (TS_RT_UNLIKELY(!(d >= -9007199254740992.0 && d <= 9007199254740992.0))) return 0;
  long long i = (long long)d;
  return (double)i == d && i >= lo && i <= hi && !(i == 0 && (nonzero || signbit(d)));
}
TS_RT_NORETURN void ts_throw_param_fact(tsv v, const char* fn, int index);
static inline long long ts_param_i64(tsv v, long long lo, long long hi, int nonzero, const char* fn, int index){
  if (TS_RT_LIKELY(ts_is_num(v))){
    double d = ts_to_num(v);
    if (TS_RT_LIKELY(d >= -9007199254740992.0 && d <= 9007199254740992.0)){
      long long i = (long long)d;
      if (TS_RT_LIKELY((double)i == d && i >= lo && i <= hi && !(i == 0 && (nonzero || signbit(d))))) return i;
    }
  }
  ts_throw_param_fact(v, fn, index);
}
void ts_register_class(tsv proto, ts_class_field* fields, int nfields);
/* Class VALUE support (`const K = C; new K()`): register a class's instance size
   and prototype by class id, box a class as a callable value, and construct an
   instance from a class value at runtime. */
void ts_register_class_meta(uint32_t class_id, size_t size, tsv proto, ts_class_field* fields, int nfields);
void ts_register_class_meta_compact(uint32_t class_id, size_t size, tsv proto, ts_class_field* fields, int nfields);
tsv  ts_make_class_value(uint32_t class_id, ts_code ctor, tsv* env, uint32_t envlen);
/* The class index words by class id (the generated CLASS_INDEX_TAB). */
void ts_register_class_indices(const uint32_t* tab, uint32_t n);
/* Raised when the program relinks a prototype so that a class interval may no
   longer describe a chain: the class prototypes on some chain change (a
   class prototype's relink that only puts built-in prototypes behind a root
   class, as the String wrapper's library class does, keeps it down). */
#if !TS_ISO_MODE
extern int g_class_relinked;
#endif
tsv  ts_make_class_value_once(uint32_t class_id, ts_code ctor, tsv* env, uint32_t envlen);
TS_RT_NORETURN void ts_throw_uninitialized(const char* name);
TS_RT_NORETURN void ts_throw_not_defined(const char* name);   /* V8's "X is not defined" ReferenceError */
tsv  ts_construct(tsv ctorv, tsv* args, int n);
void ts_class_refuse_call(tsv fv, uint32_t class_id, ts_code refused);
TS_RT_NORETURN void ts_throw_class_call(const char* name);
/* guarded direct construction (ts_rt.c): the predicted constructor's code,
   the instance before the direct body call, the result after it */
int ts_construct_same_code(tsv ctorv, tsv fval);
tsv ts_construct_begin(tsv ctorv);
tsv  ts_construct_begin_n(tsv ctorv, uint32_t min_slots);
/* Runtime inline caches for the runtime's own reads of hidden fields (the
   iterator objects' source/position, a generator's `__coro`, a RegExp's
   internals): one shape word and slot per site, filled from the own-property
   lookup; any other receiver takes ts_get / ts_set (docs/runtime_field_caches_design.md). */
typedef struct { uint32_t shape; uint32_t slot; } ts_rt_ic;
tsv  ts_get_ic(tsv obj, ts_key key, ts_rt_ic* ic);
void ts_set_ic(tsv obj, ts_key key, tsv v, ts_rt_ic* ic);
/* Cursor-driven for..of over Map/Set (docs/map_cursor_forof_design.md). */
double ts_map_cursor_next(tsv coll, double last, double prev);
double ts_map_cursor_order(tsv coll, double idx);
tsv  ts_map_cursor_key(tsv coll, double idx);
tsv  ts_map_cursor_val(tsv coll, double idx);
tsv  ts_map_cursor_pair(tsv coll, double idx);
tsv ts_construct_end(tsv ctorv, tsv inst, tsv result);
/* Set a boxed function value's first-class metadata (`fn.length` / `fn.name`). */
void ts_set_fn_meta(tsv fn, uint32_t arity, const char* name);
void ts_set_fn_prototype(tsv fn, tsv proto);
/* Environment register of the closure ABI: a caller stores the callee's
   captured-cell buffer here immediately before the call; the callee prologue
   reads its leading cells from it before anything else runs. */
#if !TS_ISO_MODE
extern tsv* g_ts_cur_env;
#endif
/* Closure constructors for code compiled with the environment ABI. */
tsv  ts_make_closure_t(ts_code code, tsv* env, uint32_t envlen, int takes_this);
tsv  ts_make_closure_t_pretenured(ts_code code, tsv* env, uint32_t envlen, int takes_this);
/* A function object on the C stack (an allocation site the escape analysis
   proved never leaves its frame): the fields ts_make_fn_impl/ts_make_closure_t
   set, on a non-heap cell whose environment is the caller's array. */
void ts_init_fn_stack(ts_func* f, ts_code code, tsv* env, uint32_t envlen, int takes_this);
enum {
  TS_CLOSURE_TAKES_THIS = 1, TS_CLOSURE_ENV_ABI = 2,
  TS_CLOSURE_LAZY_PROTO = 4, TS_CLOSURE_PRETENURED = 8
};
/* Both constructors start with a zeroed function cell. */
static inline void ts_init_closure_meta(ts_func* f, uint8_t flags, uint16_t arity, const char* name){
  f->takes_this = !!(flags & TS_CLOSURE_TAKES_THIS);
  f->env_abi = !!(flags & TS_CLOSURE_ENV_ABI);
  f->constructable = f->proto_lazy = !!(flags & TS_CLOSURE_LAZY_PROTO);
  f->arity = arity;
  f->name = name;
}
TS_RT_ALWAYS_INLINE void ts_init_fn_stack_full(ts_func* f, ts_code code, tsv* env, uint32_t envlen,
                                               uint8_t flags, uint16_t arity, const char* name){
  memset(f, 0, sizeof(*f));
  f->o.h.kind = TS_KIND_FUNC;
  ts_hdr_init_state(&f->o.h, TS_GEN_NONHEAP);
  f->o.h.flags = TS_HDR_SIDECAR;
  f->o.proto = g_function_proto_v;
  f->code = (void*)code;
  f->prototype_prop = TS_UNDEFINED;
  f->env = envlen ? env : NULL;
  f->envlen = envlen;
  ts_init_closure_meta(f, flags, arity, name);
}
tsv ts_make_closure_full(ts_code code, tsv* env, uint32_t envlen,
                         uint8_t flags, uint16_t arity, const char* name);
tsv  ts_make_class_value_cells(uint32_t class_id, ts_code ctor, tsv* env, uint32_t envlen);
tsv  ts_make_class_value_cells_once(uint32_t class_id, ts_code ctor, tsv* env, uint32_t envlen);
/* Give fn an own `.prototype` without allocating it: the fresh object (and its
   `constructor`) is created on first observation. Preferred emitted form. */
void ts_set_fn_prototype_lazy(tsv fn);
void ts_gc_collect(void);             /* full mark/sweep over the dynamic heap */
void ts_gc_collect_young(void);       /* minor collection of young objects */
void ts_arena_begin(void);            /* garnet:arena (docs/arena_design.md): what is allocated until ts_arena_end is kept untraced */
void ts_arena_end(void);
int  ts_gc_debug_cell_live(tsv v);    /* tests: does v still name an allocated cell? */
void ts_gc_debug_log_young(void);    /* tests: log every young cell (for the probe) */
void ts_gc_root(tsv* slot);           /* register a root (stack slot address) */
/* Generated non-coroutine functions batch their boxed locals into one shadow
   frame. The slots immediately follow this header in the generated stack
   struct and are fully initialized before the frame is linked. */
typedef struct ts_frame_hdr {
  struct ts_frame_hdr* prev;
  uint32_t count;
} ts_frame_hdr;
#if !TS_ISO_MODE
extern ts_frame_hdr* g_ts_frame_top;
#endif
#ifdef TSAOT_RT_STATS
extern unsigned long long g_ts_frame_push_count;
#define TS_RT_STAT_FRAME_PUSH() (g_ts_frame_push_count++)
#else
#define TS_RT_STAT_FRAME_PUSH() ((void)0)
#endif
static inline void ts_frame_push(ts_frame_hdr* frame, uint32_t count){
  frame->prev = g_ts_frame_top;
  frame->count = count;
  g_ts_frame_top = frame;
  TS_RT_STAT_FRAME_PUSH();
}
static inline void ts_frame_pop(ts_frame_hdr* frame){
  g_ts_frame_top = frame->prev;
}
static inline tsv* ts_frame_slots(ts_frame_hdr* frame){
  return (tsv*)(frame + 1);
}
void ts_frame_restore(ts_frame_hdr* frame);
/* The generational barrier reads header bytes: only an old owner taking a
   young value is remembered. A stack cell's header says NONHEAP, so a stack
   owner (scanned as a root) and a stack value (never young) fail the tests;
   most stores go to young owners, so the owner is tested first. */
static inline void ts_write_barrier(tsv owner, tsv value){
  if (!ts_is_heap_ref(value)) return;
  if (TS_RT_UNLIKELY(!ts_is_heap_ref(owner))) return;
  uint64_t op = ts_payload(owner), vp = ts_payload(value);
  if (TS_RT_UNLIKELY(!op) || TS_RT_UNLIKELY(!vp)) return;
  ts_gc_header* oh = (ts_gc_header*)(uintptr_t)op;
  if (!ts_hdr_is_old(oh) || !ts_hdr_barrier_young((const ts_gc_header*)(uintptr_t)vp)) return;
  ts_gc_remember(oh);
}
/* The barrier for a store into a cell the store already untagged (a typed
   class field store: `((ClassN*)ts_ptr(obj))->f = v`): the owner's
   generation first, one byte, since most owners are young and a stack cell
   is NONHEAP; only an old owner looks at the value. */
static inline void ts_write_barrier_hdr(ts_gc_header* oh, tsv value){
  if (TS_RT_LIKELY(!ts_hdr_is_old(oh))) return;
  /* a remembered class instance is scanned whole at the next young collection, whatever the value */
  if ((oh->flags & (TS_HDR_REMEMBERED | TS_HDR_SIZED)) == (TS_HDR_REMEMBERED | TS_HDR_SIZED)) return;
  if (!ts_is_heap_ref(value)) return;
  uint64_t vp = ts_payload(value);
  if (!vp) return;
  if (!ts_hdr_barrier_young((const ts_gc_header*)(uintptr_t)vp)) return;
  ts_gc_remember(oh);
}
/* The barrier for a write whose slot is known (docs/remembered_slots_design.md):
   an old plain object remembers a dirty card range in its header's spare
   byte, so the next minor collection scans only those cards. `p` points at
   the written slot of a SHAPED object (in-object or overflow value). A sized
   instance's header bytes hold its extent, not slots: it is remembered
   whole (docs/cell_header_design.md). */
TS_RT_SLOW_CALL void ts_gc_remember_slot(ts_gc_header* h, uint32_t slot);
#ifndef TSAOT_NONHEAP_BARRIER
#define TSAOT_NONHEAP_BARRIER 1
#endif
TS_RT_SLOW_CALL void ts_write_barrier_at_slow(ts_gc_header* oh, tsv* p);
/* Shared with the inline rollback path. The default calls this only after
   the owner and value generation checks have established an old-to-young edge. */
static inline void ts_write_barrier_at(ts_gc_header* oh, tsv* p){
  if (oh->kind == TS_KIND_OBJECT && !(oh->flags & (TS_HDR_SIZED | TS_HDR_SIDECAR))){
    ts_object* o = (ts_object*)oh;
    tsv* iv = ts_obj_inline_vals(o);
    uint32_t slot = (p >= iv && p < iv + ts_kw_cap(oh))
      ? (uint32_t)(p - iv)
      : (uint32_t)(p - (tsv*)obj_map_plain(o)->props) + ts_kw_cap(oh);
    /* remembered with the slot's card in its dirty range (hdr_spare: first card << 4 | end, 0xFF
       every slot): the next young collection scans the slot whatever the value */
    uint32_t r = ts_kw_spare(oh), card = slot >> 3;
    if ((oh->flags & TS_HDR_REMEMBERED) && r && (r == 0xFFu || (card >= (r >> 4) && card < (r & 0xFu)))) return;
    ts_gc_remember_slot(oh, slot);
  } else {
    if ((oh->flags & (TS_HDR_REMEMBERED | TS_HDR_SIZED)) == (TS_HDR_REMEMBERED | TS_HDR_SIZED)) return;   /* scanned whole */
    ts_gc_remember(oh);
  }
}
static inline void ts_write_barrier_ptr(tsv owner, tsv* p, tsv value){
  /* the callers store into a slot of `owner`, an object they probed: its
     generation first (a stack cell is NONHEAP), the value only for an old one */
  ts_gc_header* oh = (ts_gc_header*)ts_obj_ptr(owner);
  if (TS_RT_LIKELY(!ts_hdr_is_old(oh))) return;
  if (!ts_is_heap_ref(value)) return;
  uint64_t vp = ts_payload(value);
  if (!vp) return;
  if (!ts_hdr_barrier_young((const ts_gc_header*)(uintptr_t)vp)) return;
  if (TSAOT_NONHEAP_BARRIER) ts_write_barrier_at_slow(oh, p);
  else ts_write_barrier_at(oh, p);
}
/* Ordinary shape hits keep their compact cache and original guard sequence.
   Sized receivers use a separate bounded location table in ts_rt.c.
   Unsized dictionary receivers validate a cached own slot out of line.
   Their shape is always zero, so struct precedence and registry changes cannot
   invalidate an ordinary shape hit. */
/* Inline probe for a shaped receiver: returns the value slot and the
   property's attribute flags (from the entry on a shape hit, from the shape
   tables on the slot/key fallback). Dictionary receivers never hit inline. */
TS_RT_ALWAYS_INLINE tsv* ts_prop_ic_probe_fixed_inline(
    tsv obj, ts_key key, ts_prop_ic* ic, uint8_t* flags){
  if (TS_RT_COLD_BRANCH(!ic || ic->megamorphic || TS_TOP16(obj) != TS_SEL_OBJECT)) return NULL;
  ts_object* o = (ts_object*)ts_obj_ptr(obj);
  uint32_t sid = ts_obj_shape_id(o);
  if (TS_RT_COLD_BRANCH(o->h.kind != TS_KIND_OBJECT || (o->h.flags & TS_HDR_SIDECAR) || sid == TS_SHAPE_NONE)) return NULL;   /* plain in-place shaped objects */
  /* Entry 0 first: its shape (the monomorphic case), then its slot validated
     against this shape's key vector. The compiler's reads are mostly
     shape-polymorphic with the key at one slot (61% of hits measured in
     Session 350), so that validation is the second test, not the last. */
  {
    ts_prop_ic_entry* e0 = &ic->entries[0];
    if (e0->shape == ts_shape_word(o)){
      *flags = (uint8_t)(e0->slot >> TS_PIC_FLAGS_SHIFT);
      TS_RT_STAT_SLOT(o, e0->slot & TS_PIC_SLOT_MASK);
      TS_RT_STAT_PIC_ENTRY(0);
      return ts_obj_slot_ptr_plain(o, e0->slot & TS_PIC_SLOT_MASK);
    }
    uint32_t slot0 = e0->slot & TS_PIC_SLOT_MASK;
    if (e0->shape != TS_SHAPE_NONE && slot0 < obj_map_plain(o)->len && g_ts_shape_keys[sid][slot0] == key){
      *flags = g_ts_shape_flags[sid][slot0];
      TS_RT_STAT_PIC_KEYVAL();
      return ts_obj_slot_ptr_plain(o, slot0);
    }
  }
#if defined(__clang__)
#pragma clang loop unroll(disable)
#elif defined(__GNUC__)
#pragma GCC unroll 1
#endif
  for (uint32_t i = 1; i < TS_PROP_IC_SIZE; i++){
    ts_prop_ic_entry* e = &ic->entries[i];
    if (e->shape == ts_shape_word(o)){
      *flags = (uint8_t)(e->slot >> TS_PIC_FLAGS_SHIFT);
      TS_RT_STAT_SLOT(o, e->slot & TS_PIC_SLOT_MASK);
      TS_RT_STAT_PIC_ENTRY(i);
      return ts_obj_slot_ptr_plain(o, e->slot & TS_PIC_SLOT_MASK);
    }
  }
  /* Shape-polymorphic sites (one key read across many constructor-initialized
     layouts, e.g. `node.kind`) usually keep the key at one slot. Validate the
     remembered slot against the shape's key vector instead of leaving the
     inline path; this is the same check the out-of-line own probe performs. */
#if defined(__clang__)
#pragma clang loop unroll(disable)
#elif defined(__GNUC__)
#pragma GCC unroll 1
#endif
  for (uint32_t i = 1; i < TS_PROP_IC_SIZE; i++){
    ts_prop_ic_entry* e = &ic->entries[i];
    uint32_t slot = e->slot & TS_PIC_SLOT_MASK;
    if (e->shape != TS_SHAPE_NONE && slot < obj_map_plain(o)->len && g_ts_shape_keys[sid][slot] == key){
      *flags = g_ts_shape_flags[sid][slot];
      TS_RT_STAT_PIC_KEYVAL();
      return ts_obj_slot_ptr_plain(o, slot);
    }
  }
  return NULL;
}
/* The read of a constant key at a site (docs/property_pic_design.md, "The read in line"): 1 and the value when
   the receiver is a plain shaped object and the site knows, or finds out from what it knows, where the key is.
   In this order:
   - the entry where the receiver's shape word says (ts_prop_ic_index): one compare for a site of up to four layouts;
   - the key at that entry's slot in the receiver's own layout: layouts that agree on the slot, the most
     of a compiler's reads. The probe table's row for the shape answers it in one load: the row holds a plain data
     property's key, an integer slot's tagged key and nothing for an accessor, so a match needs no flags, and none
     for the layouts without properties of their own (the dictionary's and the empty one's rows match no key). The
     slot is taken modulo the row: a match there is the key's place too;
   - out of line, the program's table by shape and key and the site's other slots; what is found takes its entry. */
static inline tsv ts_int_slot_box(tsv w);
#define TS_PIC_NO_SLOT 0xFFFFFFFFu
TS_RT_PATH_ATTR(TS_RT_SLOW_CALL) uint32_t ts_prop_ic_slot_of_key(ts_prop_ic* ic, ts_object* o, ts_key key);
TS_RT_ALWAYS_INLINE int ts_prop_ic_read_inline(tsv obj, ts_key key, ts_prop_ic* ic, tsv* out){
  if (TS_RT_COLD_BRANCH(!ic || TS_TOP16(obj) != TS_SEL_OBJECT)) return 0;
  ts_object* o = (ts_object*)ts_obj_ptr(obj);
  if (TS_RT_COLD_BRANCH(!ts_hdr_is_plain_object(&o->h))) return 0;
  uint32_t w = ts_shape_word_plain(o), sid = w & TS_SHAPE_MAX, sw, slot;
  uint64_t e = ts_prop_ic_load(ic, w);
  sw = (uint32_t)(e >> 32);
  if ((uint32_t)e == w){ TS_RT_STAT_PIC_ENTRY(ts_prop_ic_at(w, ic->factor)); goto entry; }
  slot = sw & (TS_STATIC_SLOT_LIMIT - 1u);
  if (g_ts_probe_rkeys[(size_t)sid * TS_STATIC_SLOT_LIMIT + slot] == key){ TS_RT_STAT_PIC_KEYVAL(); goto plain; }
  sw = ts_prop_ic_slot_of_key(ic, o, key);
  if (sw == TS_PIC_NO_SLOT) return 0;
entry:
  slot = sw & TS_PIC_SLOT_MASK;
  if (TS_RT_COLD_BRANCH(!(sw & TS_PIC_READ_BIT))){
    if (!(sw & ((uint32_t)TS_PROP_INT32 << TS_PIC_FLAGS_SHIFT))) return 0;   /* an accessor; an object without a hidden class */
    *out = ts_int_slot_box(*ts_obj_slot_ptr_plain(o, slot));
    goto hit;
  }
plain:
  TS_RT_STAT_SLOT(o, slot);
  *out = *ts_obj_slot_ptr_plain(o, slot);
hit:
  TS_RT_STAT_PIC_GET_CALL(); TS_RT_STAT_PIC_GET_HIT(); TS_RT_STAT_INLINE_KEY(g_ts_key_inline_get, key);
  return 1;
}
/* Several constant keys of one receiver, read with nothing between them (docs/property_pic_design.md, "Several reads of
   one object"). The group's cache is a site's (ts_prop_ic, its entries placed the same way), an entry's slot word the
   slots of up to four keys, a byte each, for a layout that has all of them as plain data below slot 128; the top bit
   says that it is one. 1 and the slots, or 0: the reads are made one by one. */
#define TS_PROP_GROUP_BIT 0x80000000u
TS_RT_PATH_ATTR(TS_RT_SLOW_CALL) uint32_t ts_prop_group_learn(ts_prop_ic* ic, const ts_object* o, const ts_key* keys, uint32_t n);
TS_RT_ALWAYS_INLINE int ts_prop_group_find(tsv obj, const ts_key* keys, uint32_t n, ts_prop_ic* ic, uint32_t* slots){
  if (TS_RT_COLD_BRANCH(TS_TOP16(obj) != TS_SEL_OBJECT)) return 0;
  const ts_object* o = (const ts_object*)ts_obj_ptr(obj);
  if (TS_RT_COLD_BRANCH(!ts_hdr_is_plain_object(&o->h))) return 0;
  uint32_t w = ts_shape_word_plain(o);
  uint64_t e = ts_prop_ic_load(ic, w);
  *slots = (uint32_t)(e >> 32);
  if (TS_RT_HOT_BRANCH((uint32_t)e == w && (*slots & TS_PROP_GROUP_BIT))) return 1;
  if (ic->megamorphic) return 0;   /* given up: the layouts it knows are answered above */
  *slots = ts_prop_group_learn(ic, o, keys, n);
  return *slots != 0;
}
TS_RT_ALWAYS_INLINE tsv ts_prop_group_read(tsv obj, uint32_t slots, uint32_t i){
  return *ts_obj_slot_ptr_plain((ts_object*)ts_obj_ptr(obj), slots >> 8u * i & 0x7Fu);
}
/* The per-site entry of a sized class instance's struct field, when the
   receiver is a sized instance of the class the entry was filled from: the
   entry, or NULL (the out-of-line read or write fills one on its struct
   path; a relinked instance never matches). Probed at the head of the
   out-of-line read and write, not in line: the inline functions stay as they
   are, so a typed program's thousands of plain-object sites pay nothing. */
TS_RT_ALWAYS_INLINE const ts_prop_ic_entry* ts_prop_ic_probe_sized_inline(
    const ts_object* o, ts_key key, const ts_prop_ic* ic){
  if (!(ic->absent_depth & TS_PIC_SIZED_FLAG) || !ts_obj_is_sized(o)) return NULL;
  uint32_t w = ts_obj_cls(o) | TS_PIC_SIZED_TAG;
#if defined(__clang__)
#pragma clang loop unroll(disable)
#elif defined(__GNUC__)
#pragma GCC unroll 1
#endif
  for (uint32_t i = 0; i < TS_PROP_IC_SIZE; i++){
    const ts_prop_ic_entry* e = &ic->entries[i];
    if (e->shape == w && ic->keys[i] == key) return e;
  }
  return NULL;
}
/* The registry's field cache by class word (ts_rt.c class_field_lookup; the
   hash is prop_key_hash's), read in line at a megamorphic class-typed site
   (docs/pic_sized_inline_design.md, "The megamorphic site in line"): a site
   over many classes holds no useful entry of its own, and this table holds
   one slot per class and key for the run. An entry is valid for the layout
   epoch it was filled in. */
typedef struct { uint32_t cls; ts_key key; uint32_t epoch; uint32_t offset; int found, numeric; } ts_class_word_cache_entry;
#define TS_CLASS_WORD_CACHE_SIZE 1024u
#if !TS_ISO_MODE
extern ts_class_word_cache_entry g_class_word_cache[TS_CLASS_WORD_CACHE_SIZE];
extern uint32_t g_ts_class_layout_epoch;
#endif
TS_RT_ALWAYS_INLINE uint32_t ts_prop_key_hash(ts_key key){
  uint32_t x = key;
  x ^= x >> 16;
  x *= 0x7feb352du;
  x ^= x >> 15;
  x *= 0x846ca68bu;
  return x ^ (x >> 16);
}
/* The table's valid entry for a sized receiver's class word and a key, found
   or not (a negative entry says the class has no such field), or NULL when
   the table holds none (or the receiver is not a plain sized instance). */
TS_RT_ALWAYS_INLINE const ts_class_word_cache_entry* ts_class_word_cache_entry_for(const ts_object* o, ts_key key){
  if (!ts_obj_is_sized(o)) return NULL;
  uint32_t w = ts_obj_cls(o);
  if (w == 0u || (w & TS_CLS_RELINKED) || w == TS_CLS_PROTO) return NULL;
  const ts_class_word_cache_entry* e = &g_class_word_cache[((w * 0x9E3779B1u) ^ ts_prop_key_hash(key)) & (TS_CLASS_WORD_CACHE_SIZE - 1u)];
  if (e->cls != w || e->key != key || e->epoch != g_ts_class_layout_epoch) return NULL;
  return e;
}
TS_RT_ALWAYS_INLINE const ts_class_word_cache_entry* ts_class_word_cache_probe(const ts_object* o, ts_key key){
  const ts_class_word_cache_entry* e = ts_class_word_cache_entry_for(o, key);
  return (e && e->found) ? e : NULL;
}
/* A field access whose receiver the program types as a class instance while
   its class dispatches dynamically (docs/pic_sized_inline_design.md, "At a
   class-typed site"): such a receiver is never a shaped object, so the sized
   probe runs in line and the shaped probe not at all; a miss takes the
   cached read or write (which fills the entry on its struct path). A
   megamorphic site reads the registry's cache by class word instead. */
TS_RT_ALWAYS_INLINE int ts_get_sized_pic_try(tsv obj, ts_key key, const ts_prop_ic* ic, tsv* out){
  if (!ic || TS_TOP16(obj) != TS_SEL_OBJECT) return 0;
  const ts_object* o = (const ts_object*)ts_obj_ptr(obj);
  if (ic->megamorphic){
    const ts_class_word_cache_entry* c = ts_class_word_cache_probe(o, key);
    if (!c) return 0;
    const char* at = (const char*)o + c->offset;
    *out = ts_class_field_read(at, c->numeric);
    return 1;
  }
  const ts_prop_ic_entry* e = ts_prop_ic_probe_sized_inline(o, key, ic);
  if (!e) return 0;
  const char* at = (const char*)o + (e->slot & TS_PIC_SLOT_MASK);
  uint32_t kind = e->slot >> TS_PIC_FLAGS_SHIFT;
  TS_RT_STAT_PIC_GET_CALL(); TS_RT_STAT_PIC_GET_HIT();
  *out = ts_class_field_read(at, kind);
  return 1;
}
TS_RT_ALWAYS_INLINE tsv ts_get_sized_pic_inline(tsv obj, ts_key key, ts_prop_ic* ic){
  tsv v;
  if (ts_get_sized_pic_try(obj, key, ic, &v)) return v;
  return ts_get_pic_checked(obj, key, ic);
}
TS_RT_ALWAYS_INLINE tsv ts_get_sized_pic_inline_lazy(tsv obj, ts_key key, ts_prop_ic* ic, ts_frame_hdr* frame, uint32_t nslots){
  tsv v;
  if (ts_get_sized_pic_try(obj, key, ic, &v)) return v;
  ts_frame_push(frame, nslots);
  tsv r = ts_get_pic_checked(obj, key, ic);
  ts_frame_pop(frame);
  return r;
}
static inline void ts_sized_field_barrier(ts_object* o, tsv obj, tsv value){
  if (TSAOT_NONHEAP_BARRIER) ts_write_barrier_hdr(&o->h, value);
  else ts_write_barrier(obj, value);
}
TS_RT_ALWAYS_INLINE int ts_set_sized_pic_try(tsv obj, ts_key key, tsv value, ts_prop_ic* ic){
  if (!ic || TS_TOP16(obj) != TS_SEL_OBJECT) return 0;
  ts_object* o = (ts_object*)ts_obj_ptr(obj);
  if (ic->megamorphic){
    const ts_class_word_cache_entry* c = ts_class_word_cache_probe(o, key);
    if (!c || ts_obj_integrity(o) != 0u) return 0;
    char* at = (char*)o + c->offset;
    /* (`found` is 1 for a field nothing is proved of: a field with a fact takes the store that checks) */
    if (c->numeric == 0 && c->found == 1){ memcpy(at, &value, sizeof value); ts_sized_field_barrier(o, obj, value); return 1; }
    if (c->numeric == 1 && ts_is_num(value)){ double d = ts_to_num(value); memcpy(at, &d, sizeof d); return 1; }
    return 0;
  }
  const ts_prop_ic_entry* e = ts_prop_ic_probe_sized_inline(o, key, ic);
  if (!e || ts_obj_integrity(o) != 0u) return 0;
  char* at = (char*)o + (e->slot & TS_PIC_SLOT_MASK);
  uint32_t kind = e->slot >> TS_PIC_FLAGS_SHIFT;
  if (kind == 0){ TS_RT_STAT_PIC_SET_CALL(); TS_RT_STAT_PIC_SET_HIT(); memcpy(at, &value, sizeof value); ts_sized_field_barrier(o, obj, value); return 1; }
  if (kind == 1 && ts_is_num(value)){ TS_RT_STAT_PIC_SET_CALL(); TS_RT_STAT_PIC_SET_HIT(); double d = ts_to_num(value); memcpy(at, &d, sizeof d); return 1; }
  return 0;
}
TS_RT_ALWAYS_INLINE void ts_set_sized_pic_inline(tsv obj, ts_key key, tsv value, ts_prop_ic* ic){
  if (!ts_set_sized_pic_try(obj, key, value, ic)) ts_set_pic(obj, key, value, ic);
}
TS_RT_ALWAYS_INLINE void ts_set_sized_pic_inline_lazy(tsv obj, ts_key key, tsv value, ts_prop_ic* ic, ts_frame_hdr* frame, uint32_t nslots){
  if (ts_set_sized_pic_try(obj, key, value, ic)) return;
  ts_frame_push(frame, nslots);
  ts_set_pic(obj, key, value, ic);
  ts_frame_pop(frame);
}
/* Integer slots (docs/record_int_fields_design.md): a shaped object's slot whose
   attribute flags carry TS_PROP_INT32 holds a small integer, the int32 under
   the selector TS_SEL_INT32 (no reference: the collector's scan passes it by).
   Every creation of such a slot writes the whole word (ts_int_slot_word(0)) and
   a store of anything but an int32 boxes the slot before its shape moves on
   (ts_rt.c obj_generalize_slot), so the high half is the selector from the
   slot's creation to its end and a store writes the low half alone
   (docs/unmasked_pointers_design.md, section 5). The static-slot
   probe vectors tag such a slot's key with TS_PROBE_INT_TAG: a read the emitter
   types as an integer matches it in one compare, a boxed read boxes it in line,
   and the generic paths box through the slot readers (ts_rt.c obj_val_read). */
#define TS_PROBE_INT_TAG 0x80000000u
static inline tsv ts_int_slot_box(tsv w){ return ts_num_nonnan((double)(int32_t)(uint32_t)w); }
static inline int32_t ts_int_slot_value(tsv w){ return (int32_t)(uint32_t)w; }
static inline tsv ts_int_slot_word(int32_t i){ return TS_BOX(TS_SEL_INT32, (uint32_t)i); }
/* a store into an integer slot: its low half (a 4-byte store; the selector above it stays) */
#define ts_int_slot_store(p, i) do { int32_t ts_isv_ = (int32_t)(i); memcpy((void*)(p), &ts_isv_, 4); } while (0)
/* An object literal of a layout at a site (docs/alloc_fast_path_design.md, "In the generated
   code"): the zeroed run's bump (the fields not written here are zero), the header, the
   prototype, the layout's shape and the slots (an integer slot's zero, undefined); n and kinds are
   the layout's, constants of the site. A layout not resolved yet (its first allocation) or not
   shaped, a tenured site, an exhausted run or budget: ts_new_object_layout_site. */
TS_RT_ALWAYS_INLINE tsv ts_new_object_layout_site_in(ts_lit_layout* L, uint32_t n, const uint8_t* kinds, uint32_t site){
  size_t size = sizeof(ts_object) + sizeof(tsv) * (size_t)n;
  if (size <= 512u){
#if TS_ISO_MODE
    uint32_t sh = __atomic_load_n(&L->shape, __ATOMIC_ACQUIRE);
#else
    uint32_t sh = L->shape;
#endif
    size_t csz = ts_gc_small_csz(size);
    ts_gc_pclass* c = &g_cclass[ts_gc_small_cls(size)];
    char* p = c->ptr;
    ts_alloc_site* as = g_alloc_sites;
    if (TS_RT_LIKELY(sh - 1u < TS_SHAPE_MAX && (uintptr_t)p + csz <= (uintptr_t)c->limit && (!as || as[site].state != TS_SITE_TENURED))){
      c->ptr = p + csz;
      ts_object* o = (ts_object*)p;
      o->h.kind = TS_KIND_OBJECT; ts_kw_set_site(&o->h, (uint16_t)site); gc_hdr_init_plain(&o->h, n);
      o->proto = g_object_proto_v; ts_shape_store(o, sh); obj_map_plain(o)->len = n;
      tsv* slots = (tsv*)(p + sizeof(ts_object));
      /* relaxed atomic stores: a plain fill loop became a memset_pattern16 call at every site
         (90 calls in vue's binary for three or four slots); these unroll to n stores */
      for (uint32_t i = 0; i < n; i++)
        __atomic_store_n(&slots[i], (kinds && kinds[i]) ? ts_int_slot_word(0) : TS_UNDEFINED, __ATOMIC_RELAXED);
      if (as){ ts_alloc_site* s = &as[site]; s->allocs++; TS_SITE_STAT_TOTAL(s); }
      return ts_obj(o);
    }
  }
  tsv r = ts_new_object_layout_site(L, site);
  if (!ts_is_obj(r)) __builtin_unreachable();
  return r;
}
/* an int32 the slot holds exactly: a number that is an integer in range, not -0 */
static inline int ts_int32_exact(tsv v, int32_t* out){
  if (!ts_is_num(v)) return 0;
  double d = ts_to_num(v);
  if (!(d >= -2147483648.0 && d <= 2147483647.0)) return 0;
  int32_t i = (int32_t)d;
  if ((double)i != d) return 0;
  if (i == 0 && ts_num_sign(v)) return 0;
  *out = i;
  return 1;
}
static inline void ts_instance_of_evaluation(tsv inst){
  ts_object* o = (ts_object*)ts_obj_ptr(inst);
  tsv p = ts_obj_proto(o);
  if (ts_is_obj(p) && TS_RT_UNLIKELY(((ts_object*)ts_obj_ptr(p))->h.flags & TS_HDR_LATER_EVAL)) ts_obj_or_cls(o, TS_CLS_RELINKED);
}
TS_RT_ALWAYS_INLINE tsv ts_get_pic_checked_inline(
    tsv obj, ts_key key, ts_prop_ic* ic){
  tsv v;
  if (TS_RT_HOT_BRANCH(ts_prop_ic_read_inline(obj, key, ic, &v))) return v;
  return ts_get_pic_checked(obj, key, ic);
}
/* The method of a dynamic call whose receiver the program does not type as a
   class (an interface, `any`; docs/regexp_vm_design.md "R8"): the plain-object
   probe of the own key in line as before (an object literal's method); a
   sized receiver (a class instance) then takes the site's cache and the lookup
   out of line (ts_method_lookup_dyn_fill), every other receiver the two cached
   reads as before (a dictionary-mode object literal such as tsc-ts's checker
   pays the sized test alone: an extra call there cost 0.2% of its
   instructions). The lookup's answers are those of the two cached reads. */
tsv ts_method_lookup_dyn_fill(tsv recv, ts_key fkey, ts_key mkey, ts_prop_ic* field_ic, ts_prop_ic* proto_ic, ts_method_site_ic* sic);
/* The method of a receiver whose property of that name, `mv`, is no function: none when the property is nearer than the method. */
tsv ts_method_behind_field(tsv recv, tsv mv, ts_key fkey, ts_key mkey, ts_prop_ic* proto_ic);
TS_RT_ALWAYS_INLINE tsv ts_method_behind(tsv recv, tsv mv, ts_key fkey, ts_key mkey, ts_prop_ic* proto_ic){
  if (TS_RT_UNLIKELY(mv != TS_UNDEFINED || (TS_TOP16(recv) == TS_SEL_OBJECT && ts_obj_has_ext((const ts_object*)ts_obj_ptr(recv)))))
    return ts_method_behind_field(recv, mv, fkey, mkey, proto_ic);
  return ts_get_pic_checked_inline(recv, mkey, proto_ic);
}
TS_RT_ALWAYS_INLINE tsv ts_method_lookup_dyn_ic(tsv recv, ts_key fkey, ts_key mkey, ts_prop_ic* field_ic, ts_prop_ic* proto_ic, ts_method_site_ic* sic){
  tsv v;
  if (ts_prop_ic_read_inline(recv, fkey, field_ic, &v)) return v;   /* (an own property, a function or not: the prototype's method is behind it) */
  if (TS_TOP16(recv) == TS_SEL_OBJECT && ts_obj_is_sized((const ts_object*)ts_obj_ptr(recv)))
    return ts_method_lookup_dyn_fill(recv, fkey, mkey, field_ic, proto_ic, sic);
  tsv mv = ts_get_pic_checked(recv, fkey, field_ic);
  return ts_is_callable(mv) ? mv : ts_method_behind(recv, mv, fkey, mkey, proto_ic);
}
#ifndef TSAOT_PIC_STORE_FAST
#define TSAOT_PIC_STORE_FAST 1
#endif
#if TSAOT_PIC_STORE_FAST
/* The store of a constant key at a site: the read's steps (ts_prop_ic_read_inline) over the rows that hold plain
   writable data alone. */
TS_RT_ALWAYS_INLINE int ts_set_pic_try(tsv obj, ts_key key, tsv value, ts_prop_ic* ic){
  if (TS_RT_COLD_BRANCH(!ic || TS_TOP16(obj) != TS_SEL_OBJECT)) return 0;
  ts_object* o = (ts_object*)ts_obj_ptr(obj);
  if (TS_RT_COLD_BRANCH(!ts_hdr_is_plain_object(&o->h))) return 0;
  uint32_t w = ts_shape_word_plain(o), sid = w & TS_SHAPE_MAX, sw, slot;
  if (w & TS_OBJ_FROZEN_BIT) return 0;
  uint64_t e = ts_prop_ic_load(ic, w);
  sw = (uint32_t)(e >> 32);
  if ((uint32_t)e == w){ TS_RT_STAT_PIC_ENTRY(ts_prop_ic_at(w, ic->factor)); goto entry; }
  slot = sw & (TS_STATIC_SLOT_LIMIT - 1u);
  if (g_ts_probe_wkeys[(size_t)sid * TS_STATIC_SLOT_LIMIT + slot] == key){ TS_RT_STAT_PIC_KEYVAL(); goto plain; }
  sw = ts_prop_ic_slot_of_key(ic, o, key);
  if (sw == TS_PIC_NO_SLOT) return 0;
entry:
  if (TS_RT_COLD_BRANCH(!(sw & TS_PIC_STORE_BIT))) return 0;
  slot = sw & TS_PIC_SLOT_MASK;
plain:;
  TS_RT_STAT_SLOT(o, slot);
  TS_RT_STAT_PIC_SET_CALL(); TS_RT_STAT_PIC_SET_HIT(); TS_RT_STAT_INLINE_KEY(g_ts_key_inline_set, key);
  tsv* p = ts_obj_slot_ptr_plain(o, slot);
  *p = value;
  ts_write_barrier_ptr(obj, p, value);
  return 1;
}
#else
TS_RT_ALWAYS_INLINE int ts_set_pic_try(tsv obj, ts_key key, tsv value, ts_prop_ic* ic){
  uint8_t flags = 0;
  tsv* p = ts_prop_ic_probe_fixed_inline(obj, key, ic, &flags);
  if (p && !(flags & TS_PROP_ACCESSOR) && (flags & TS_PROP_WRITABLE)){
    ts_object* o = (ts_object*)ts_obj_ptr(obj);
    if (!(ts_obj_integrity_plain(o) & 1u)){
      if (!(flags & TS_PROP_INT32)){
        TS_RT_STAT_PIC_SET_CALL(); TS_RT_STAT_PIC_SET_HIT(); TS_RT_STAT_INLINE_KEY(g_ts_key_inline_set, key);
        *p = value; ts_write_barrier_ptr(obj, p, value); return 1;
      }
      int32_t _iv;
      if (ts_int32_exact(value, &_iv)){ TS_RT_STAT_PIC_SET_CALL(); TS_RT_STAT_PIC_SET_HIT(); ts_int_slot_store(p, _iv); return 1; }
    }
  }
  return 0;
}
#endif
TS_RT_ALWAYS_INLINE void ts_set_pic_inline(
    tsv obj, ts_key key, tsv value, ts_prop_ic* ic){
  if (ts_set_pic_try(obj, key, value, ic)) return;
  ts_set_pic(obj, key, value, ic);
}
/* The inline read and write of a site whose receiver's static type admits a class instance (an
   interface a class implements, a union, a class without a stable hint: `sized` on the IR's
   LoadField and StoreField, docs/pic_sized_inline_design.md "The interface-typed site"): the
   plain-object probe first, then the sized-receiver entries the out-of-line path filled for the
   site, so a class instance read through its interface (vue's `activeSub.depsTail`, a Subscriber)
   pays no call. The plain sites keep the functions above: the sized try on every inline miss cost
   the typed compiler 1.3% of its instructions. */
TS_RT_ALWAYS_INLINE tsv ts_get_pic_checked_inline_sized(
    tsv obj, ts_key key, ts_prop_ic* ic){
  tsv v;
  if (TS_RT_HOT_BRANCH(ts_prop_ic_read_inline(obj, key, ic, &v))) return v;
  { tsv _sv; if (ts_get_sized_pic_try(obj, key, ic, &_sv)) return _sv; }
  return ts_get_pic_checked(obj, key, ic);
}
TS_RT_ALWAYS_INLINE void ts_set_pic_inline_sized(
    tsv obj, ts_key key, tsv value, ts_prop_ic* ic){
  if (ts_set_pic_try(obj, key, value, ic)) return;
  if (ts_set_sized_pic_try(obj, key, value, ic)) return;
  ts_set_pic(obj, key, value, ic);
}
TS_RT_ALWAYS_INLINE tsv ts_get_pic_checked_inline_sized_lazy(
    tsv obj, ts_key key, ts_prop_ic* ic, ts_frame_hdr* frame, uint32_t nslots){
  tsv v;
  if (TS_RT_HOT_BRANCH(ts_prop_ic_read_inline(obj, key, ic, &v))) return v;
  { tsv _sv; if (ts_get_sized_pic_try(obj, key, ic, &_sv)) return _sv; }
  ts_frame_push(frame, nslots);
  tsv r = ts_get_pic_checked(obj, key, ic);
  ts_frame_pop(frame);
  return r;
}
TS_RT_ALWAYS_INLINE void ts_set_pic_inline_sized_lazy(
    tsv obj, ts_key key, tsv value, ts_prop_ic* ic, ts_frame_hdr* frame, uint32_t nslots){
  if (ts_set_pic_try(obj, key, value, ic)) return;
  if (ts_set_sized_pic_try(obj, key, value, ic)) return;
  ts_frame_push(frame, nslots);
  ts_set_pic(obj, key, value, ic);
  ts_frame_pop(frame);
}
/* Store property `i` of a layout object (shaped: value slot; dictionary
   fallback: entry in insertion order). In line: an in-object slot of a shaped
   object that is not old (a literal just made in the young space, a stack
   cell), which needs no barrier; the rest out of line (ts_lit_store_slow). The
   call was 1% of vue's samples. */
TS_RT_PATH_ATTR(TS_RT_SLOW_CALL) void ts_lit_store_slow(tsv obj, uint32_t i, tsv v);
TS_RT_ALWAYS_INLINE void ts_lit_store(tsv obj, uint32_t i, tsv v){
  ts_object* o = (ts_object*)ts_obj_ptr(obj);
  if (TS_RT_LIKELY(!ts_hdr_is_old(&o->h) && i < ts_kw_cap(&o->h) && ts_obj_shape_id(o) != TS_SHAPE_NONE)){
    ts_obj_inline_vals(o)[i] = v;
    return;
  }
  ts_lit_store_slow(obj, i, v);
}
/* the same when the object is known to be in the layout's shape (the allocation's shape
   compared once, or a constructor's adopted layout): the range test and the store */
static inline void ts_lit_store_int_direct(tsv obj, uint32_t i, long long v){
  if (TS_RT_LIKELY(v >= INT32_MIN && v <= INT32_MAX)){ ts_int_slot_store(ts_obj_slot_ptr_plain((ts_object*)ts_obj_ptr(obj), i), (int32_t)v); return; }
  ts_lit_store_int_slow(obj, i, v);
}
static inline void ts_lit_store_int(tsv obj, uint32_t i, long long v){
  ts_object* o = (ts_object*)ts_obj_ptr(obj);
  uint32_t sid = ts_obj_shape_id(o);
  if (TS_RT_HOT_BRANCH(sid != TS_SHAPE_NONE && !(o->h.flags & TS_HDR_SIDECAR) && (g_ts_shape_flags[sid][i] & TS_PROP_INT32) && v >= INT32_MIN && v <= INT32_MAX)){
    ts_int_slot_store(ts_obj_slot_ptr_plain(o, i), (int32_t)v);
    return;
  }
  ts_lit_store_int_slow(obj, i, v);
}
/* Lazily linked root frames (docs/lazy_frames_design.md): a generated
   function whose body cannot reach a collection except through these slow
   paths keeps its root frame unlinked and links it only around them. The
   frame's slots are fully initialized before any of these can run. */
TS_RT_ALWAYS_INLINE tsv ts_get_pic_checked_inline_lazy(
    tsv obj, ts_key key, ts_prop_ic* ic, ts_frame_hdr* frame, uint32_t nslots){
  tsv v;
  if (TS_RT_HOT_BRANCH(ts_prop_ic_read_inline(obj, key, ic, &v))) return v;
  ts_frame_push(frame, nslots);
  tsv r = ts_get_pic_checked(obj, key, ic);
  ts_frame_pop(frame);
  return r;
}
TS_RT_ALWAYS_INLINE void ts_set_pic_inline_lazy(
    tsv obj, ts_key key, tsv value, ts_prop_ic* ic, ts_frame_hdr* frame, uint32_t nslots){
  if (ts_set_pic_try(obj, key, value, ic)) return;
  ts_frame_push(frame, nslots);
  ts_set_pic(obj, key, value, ic);
  ts_frame_pop(frame);
}
#if !TSAOT_PIC_STORE_FAST
/* Static-slot probes (docs/static_slots_design.md): the exporter predicted
   that `key` sits at in-object slot `slot` (below TS_STATIC_SLOT_LIMIT) on
   this receiver's type; the shape's padded key vector confirms it and the
   attribute byte must be plain data (`mask`/`want`: no accessor for a read,
   writable and no accessor for a write). NULL leaves the decision to the
   out-of-line path: any other receiver, a dictionary or sized instance (shape
   0), an accessor or read-only slot. */
TS_RT_ALWAYS_INLINE tsv* ts_static_slot_probe(tsv obj, ts_key key, uint32_t slot, uint8_t mask, uint8_t want, const ts_prop_ic* ic){
  if (TS_TOP16(obj) != TS_SEL_OBJECT) return NULL;
  ts_object* o = (ts_object*)ts_obj_ptr(obj);
  if (o->h.kind != TS_KIND_OBJECT || (o->h.flags & TS_HDR_SIDECAR)) return NULL;
  uint32_t sid = ts_obj_shape_id(o);
  /* `want` is a constant: plain writable data for a write, no accessor for a read */
  const ts_key* ks = (want ? g_ts_probe_wkeys : g_ts_probe_rkeys) + (size_t)sid * TS_STATIC_SLOT_LIMIT;
  if (ks[slot] != key){
    /* The slot the site learned from its first miss (the out-of-line path
       fills the cache): a receiver family the prediction did not cover. */
    slot = ic->entries[0].slot & TS_PIC_SLOT_MASK;
    if (slot >= TS_STATIC_SLOT_LIMIT || ks[slot] != key) return NULL;
    TS_RT_STAT_STATIC(learned);
  }
  (void)mask;
  /* The key is at `slot` (so slot < len): in-object, or in the external value
     vector when the object outgrew its in-object capacity (the cold branch). */
  return ts_obj_slot_ptr_plain(o, slot);
}
/* Two predicted slots (constructor layouts that disagree after a gap). */
TS_RT_ALWAYS_INLINE tsv* ts_static_slot_probe2(tsv obj, ts_key key, uint32_t s1, uint32_t s2, uint8_t mask, uint8_t want, const ts_prop_ic* ic){
  if (TS_TOP16(obj) != TS_SEL_OBJECT) return NULL;
  ts_object* o = (ts_object*)ts_obj_ptr(obj);
  if (o->h.kind != TS_KIND_OBJECT || (o->h.flags & TS_HDR_SIDECAR)) return NULL;
  uint32_t sid = ts_obj_shape_id(o);
  /* `want` is a constant: plain writable data for a write, no accessor for a read */
  const ts_key* ks = (want ? g_ts_probe_wkeys : g_ts_probe_rkeys) + (size_t)sid * TS_STATIC_SLOT_LIMIT;
  uint32_t slot = ks[s1] == key ? s1 : ks[s2] == key ? s2 : TS_STATIC_SLOT_LIMIT;
  if (slot == TS_STATIC_SLOT_LIMIT){
    slot = ic->entries[0].slot & TS_PIC_SLOT_MASK;
    if (slot >= TS_STATIC_SLOT_LIMIT || ks[slot] != key) return NULL;
    TS_RT_STAT_STATIC(learned);
  }
  (void)mask;
  /* The key is at `slot` (so slot < len): in-object, or in the external value
     vector when the object outgrew its in-object capacity (the cold branch). */
  return ts_obj_slot_ptr_plain(o, slot);
}
/* Three predicted slots (producers that disagree, e.g. `objectFlags` of the
   compiler's object, union and intrinsic types). */
TS_RT_ALWAYS_INLINE tsv* ts_static_slot_probe3(tsv obj, ts_key key, uint32_t s1, uint32_t s2, uint32_t s3, uint8_t mask, uint8_t want, const ts_prop_ic* ic){
  if (TS_TOP16(obj) != TS_SEL_OBJECT) return NULL;
  ts_object* o = (ts_object*)ts_obj_ptr(obj);
  if (o->h.kind != TS_KIND_OBJECT || (o->h.flags & TS_HDR_SIDECAR)) return NULL;
  uint32_t sid = ts_obj_shape_id(o);
  /* `want` is a constant: plain writable data for a write, no accessor for a read */
  const ts_key* ks = (want ? g_ts_probe_wkeys : g_ts_probe_rkeys) + (size_t)sid * TS_STATIC_SLOT_LIMIT;
  uint32_t slot = ks[s1] == key ? s1 : ks[s2] == key ? s2 : ks[s3] == key ? s3 : TS_STATIC_SLOT_LIMIT;
  if (slot == TS_STATIC_SLOT_LIMIT){
    slot = ic->entries[0].slot & TS_PIC_SLOT_MASK;
    if (slot >= TS_STATIC_SLOT_LIMIT || ks[slot] != key) return NULL;
    TS_RT_STAT_STATIC(learned);
  }
  (void)mask;
  /* The key is at `slot` (so slot < len): in-object, or in the external value
     vector when the object outgrew its in-object capacity (the cold branch). */
  return ts_obj_slot_ptr_plain(o, slot);
}
#else
/* Missing predictions are TS_STATIC_SLOT_LIMIT, a constant at every call site.
   Test the ordinary keys before branching to the integer representation. */
TS_RT_ALWAYS_INLINE int ts_static_read_slots(tsv obj, ts_key key, uint32_t s1, uint32_t s2, uint32_t s3,
                                             const ts_prop_ic* ic, tsv* out){
  if (TS_RT_UNLIKELY(TS_TOP16(obj) != TS_SEL_OBJECT)) return 0;
  ts_object* o = (ts_object*)ts_obj_ptr(obj);
  if (TS_RT_UNLIKELY(o->h.kind != TS_KIND_OBJECT || (o->h.flags & TS_HDR_SIDECAR))) return 0;
  const ts_key* keys = g_ts_probe_rkeys + (size_t)ts_obj_shape_id(o) * TS_STATIC_SLOT_LIMIT;
  uint32_t slot;
  ts_key int_key = key | TS_PROBE_INT_TAG;
  int integer = 0;
  if (TS_RT_LIKELY(keys[s1] == key)) slot = s1;
  else if (TS_RT_LIKELY(keys[s2] == key)) slot = s2;
  else if (s3 < TS_STATIC_SLOT_LIMIT && TS_RT_LIKELY(keys[s3] == key)) slot = s3;
  else if (keys[s1] == int_key){ slot = s1; integer = 1; }
  else if (keys[s2] == int_key){ slot = s2; integer = 1; }
  else if (s3 < TS_STATIC_SLOT_LIMIT && keys[s3] == int_key){ slot = s3; integer = 1; }
  else {
    slot = ic->entries[0].slot & TS_PIC_SLOT_MASK;
    if (slot >= TS_STATIC_SLOT_LIMIT) return 0;
    integer = keys[slot] == int_key;
    if (keys[slot] != key && !integer) return 0;
    TS_RT_STAT_STATIC(learned);
  }
  tsv word = *ts_obj_slot_ptr_plain(o, slot);
  *out = TS_RT_UNLIKELY(integer) ? ts_int_slot_box(word) : word;
  TS_RT_STAT_STATIC(get_hit);
  return 1;
}

TS_RT_ALWAYS_INLINE int ts_static_write_slots(tsv obj, ts_key key, uint32_t s1, uint32_t s2, uint32_t s3,
                                              tsv value, const ts_prop_ic* ic){
  if (TS_RT_UNLIKELY(TS_TOP16(obj) != TS_SEL_OBJECT)) return 0;
  ts_object* o = (ts_object*)ts_obj_ptr(obj);
  uint32_t shape = ts_shape_word(o);
  if (TS_RT_UNLIKELY(o->h.kind != TS_KIND_OBJECT || (o->h.flags & TS_HDR_SIDECAR) || (shape & TS_OBJ_FROZEN_BIT))) return 0;
  const ts_key* keys = g_ts_probe_wkeys + (size_t)(shape & TS_SHAPE_MAX) * TS_STATIC_SLOT_LIMIT;
  uint32_t slot;
  if (TS_RT_LIKELY(keys[s1] == key)) slot = s1;
  else if (s2 < TS_STATIC_SLOT_LIMIT && TS_RT_LIKELY(keys[s2] == key)) slot = s2;
  else if (s3 < TS_STATIC_SLOT_LIMIT && TS_RT_LIKELY(keys[s3] == key)) slot = s3;
  else {
    slot = ic->entries[0].slot & TS_PIC_SLOT_MASK;
    if (slot >= TS_STATIC_SLOT_LIMIT || keys[slot] != key) return 0;
    TS_RT_STAT_STATIC(learned);
  }
  tsv* p = ts_obj_slot_ptr_plain(o, slot);
  *p = value;
  ts_write_barrier_ptr(obj, p, value);
  TS_RT_STAT_STATIC(set_hit);
  return 1;
}
#endif

/* A proven integer can update either representation without a write barrier.
   Out-of-range values generalize integer slots through the normal PIC store. */
static inline int ts_static_store_integer_at(ts_object* o, uint32_t slot, ts_key entry, ts_key key, long long value){
  if (TS_RT_LIKELY(entry == (key | TS_PROBE_INT_TAG) && value >= INT32_MIN && value <= INT32_MAX)){
    ts_int_slot_store(ts_obj_slot_ptr_plain(o, slot), (int32_t)value);
  } else if (entry == key){
    *ts_obj_slot_ptr_plain(o, slot) = ts_num_nonnan((double)value);
  } else return 0;
  return 1;
}
TS_RT_ALWAYS_INLINE int ts_set_static_int_try(tsv obj, ts_key key, uint32_t slot, long long value, const ts_prop_ic* ic){
  if (TS_RT_LIKELY(TS_TOP16(obj) == TS_SEL_OBJECT)){
    ts_object* o = (ts_object*)ts_obj_ptr(obj);
    uint32_t shape = ts_shape_word(o);
    if (TS_RT_LIKELY(o->h.kind == TS_KIND_OBJECT && !(o->h.flags & TS_HDR_SIDECAR) && !(shape & TS_OBJ_FROZEN_BIT))){
      const ts_key* keys = g_ts_probe_wkeys + (size_t)(shape & TS_SHAPE_MAX) * TS_STATIC_SLOT_LIMIT;
      if (ts_static_store_integer_at(o, slot, keys[slot], key, value)){
        TS_RT_STAT_STATIC(set_hit); return 1;
      }
      uint32_t learned = ic->entries[0].slot & TS_PIC_SLOT_MASK;
      if (learned < TS_STATIC_SLOT_LIMIT && ts_static_store_integer_at(o, learned, keys[learned], key, value)){
        TS_RT_STAT_STATIC(learned); TS_RT_STAT_STATIC(set_hit); return 1;
      }
    }
  }
  TS_RT_STAT_STATIC(set_miss); TS_RT_STAT_STATIC_MISS_KEY(g_ts_key_static_set_miss, key);
  return 0;
}
TS_RT_ALWAYS_INLINE void ts_set_static_int_inline(tsv obj, ts_key key, uint32_t slot, long long value, ts_prop_ic* ic){
  if (!ts_set_static_int_try(obj, key, slot, value, ic)) ts_set_pic(obj, key, ts_num_nonnan((double)value), ic);
}
TS_RT_ALWAYS_INLINE void ts_set_static_int_inline_lazy(tsv obj, ts_key key, uint32_t slot, long long value, ts_prop_ic* ic,
                                                       ts_frame_hdr* frame, uint32_t nslots){
  if (ts_set_static_int_try(obj, key, slot, value, ic)) return;
  ts_frame_push(frame, nslots);
  ts_set_pic(obj, key, ts_num_nonnan((double)value), ic);
  ts_frame_pop(frame);
}
/* The single-slot static reads (docs/static_slots_design.md) with the integer slots of
   docs/record_int_fields_design.md: the boxed hit is the first test (a program without
   integer slots pays the old sequence), an integer slot's word is boxed in line. */
TS_RT_ALWAYS_INLINE tsv ts_get_static_inline(tsv obj, ts_key key, uint32_t slot, ts_prop_ic* ic){
  if (TS_RT_LIKELY(TS_TOP16(obj) == TS_SEL_OBJECT)){
    ts_object* o = (ts_object*)ts_obj_ptr(obj);
    if (TS_RT_LIKELY(o->h.kind == TS_KIND_OBJECT && !(o->h.flags & TS_HDR_SIDECAR))){
      const ts_key* ks = g_ts_probe_rkeys + (size_t)ts_obj_shape_id(o) * TS_STATIC_SLOT_LIMIT;
      ts_key e = ks[slot];
      if (TS_RT_LIKELY(e == key)){ TS_RT_STAT_STATIC(get_hit); return *ts_obj_slot_ptr_plain(o, slot); }
      if (e == (key | TS_PROBE_INT_TAG)){ TS_RT_STAT_STATIC(get_hit); return ts_int_slot_box(*ts_obj_slot_ptr_plain(o, slot)); }
      uint32_t ls = ic->entries[0].slot & TS_PIC_SLOT_MASK;   /* the slot the site learned from its first miss */
      if (ls < TS_STATIC_SLOT_LIMIT){
        e = ks[ls];
        if (e == key){ TS_RT_STAT_STATIC(learned); TS_RT_STAT_STATIC(get_hit); return *ts_obj_slot_ptr_plain(o, ls); }
        if (e == (key | TS_PROBE_INT_TAG)){ TS_RT_STAT_STATIC(learned); TS_RT_STAT_STATIC(get_hit); return ts_int_slot_box(*ts_obj_slot_ptr_plain(o, ls)); }
      }
    }
  }
  TS_RT_STAT_STATIC(get_miss); TS_RT_STAT_STATIC_MISS_KEY(g_ts_key_static_get_miss, key); TS_RT_STAT_STATIC_MISS_SLOT(obj, key);
  return ts_get_pic_checked(obj, key, ic);
}
TS_RT_ALWAYS_INLINE int ts_get_static2_try(tsv obj, ts_key key, uint32_t s1, uint32_t s2, ts_prop_ic* ic, tsv* out){
#if TSAOT_PIC_STORE_FAST
  if (ts_static_read_slots(obj, key, s1, s2, TS_STATIC_SLOT_LIMIT, ic, out)) return 1;
#else
  tsv* p = ts_static_slot_probe2(obj, key, s1, s2, TS_PROP_ACCESSOR, 0, ic);
  if (p){ TS_RT_STAT_STATIC(get_hit); *out = *p; return 1; }
  { tsv* q = ts_static_slot_probe2(obj, key | TS_PROBE_INT_TAG, s1, s2, TS_PROP_ACCESSOR, 0, ic);
    if (q){ TS_RT_STAT_STATIC(get_hit); *out = ts_int_slot_box(*q); return 1; } }
#endif
  TS_RT_STAT_STATIC(get_miss); TS_RT_STAT_STATIC_MISS_KEY(g_ts_key_static_get_miss, key); TS_RT_STAT_STATIC_MISS_SLOT(obj, key);
  return 0;
}
TS_RT_ALWAYS_INLINE tsv ts_get_static2_inline(tsv obj, ts_key key, uint32_t s1, uint32_t s2, ts_prop_ic* ic){
  tsv value;
  if (ts_get_static2_try(obj, key, s1, s2, ic, &value)) return value;
  return ts_get_pic_checked(obj, key, ic);
}
TS_RT_ALWAYS_INLINE int ts_get_static3_try(tsv obj, ts_key key, uint32_t s1, uint32_t s2, uint32_t s3, ts_prop_ic* ic, tsv* out){
#if TSAOT_PIC_STORE_FAST
  if (ts_static_read_slots(obj, key, s1, s2, s3, ic, out)) return 1;
#else
  tsv* p = ts_static_slot_probe3(obj, key, s1, s2, s3, TS_PROP_ACCESSOR, 0, ic);
  if (p){ TS_RT_STAT_STATIC(get_hit); *out = *p; return 1; }
  { tsv* q = ts_static_slot_probe3(obj, key | TS_PROBE_INT_TAG, s1, s2, s3, TS_PROP_ACCESSOR, 0, ic);
    if (q){ TS_RT_STAT_STATIC(get_hit); *out = ts_int_slot_box(*q); return 1; } }
#endif
  TS_RT_STAT_STATIC(get_miss); TS_RT_STAT_STATIC_MISS_KEY(g_ts_key_static_get_miss, key); TS_RT_STAT_STATIC_MISS_SLOT(obj, key);
  return 0;
}
TS_RT_ALWAYS_INLINE tsv ts_get_static3_inline(tsv obj, ts_key key, uint32_t s1, uint32_t s2, uint32_t s3, ts_prop_ic* ic){
  tsv value;
  if (ts_get_static3_try(obj, key, s1, s2, s3, ic, &value)) return value;
  return ts_get_pic_checked(obj, key, ic);
}
TS_RT_ALWAYS_INLINE int ts_set_static_try(tsv obj, ts_key key, uint32_t slot, tsv value, ts_prop_ic* ic){
#if TSAOT_PIC_STORE_FAST
  if (ts_static_write_slots(obj, key, slot, TS_STATIC_SLOT_LIMIT, TS_STATIC_SLOT_LIMIT, value, ic)) return 1;
#else
  tsv* p = ts_static_slot_probe(obj, key, slot, TS_PROP_ACCESSOR | TS_PROP_WRITABLE, TS_PROP_WRITABLE, ic);
  if (p && !(ts_obj_integrity_plain((ts_object*)ts_obj_ptr(obj)) & 1u)){
    TS_RT_STAT_STATIC(set_hit);
    *p = value; ts_write_barrier_ptr(obj, p, value); return 1;
  }
  { tsv* q = ts_static_slot_probe(obj, key | TS_PROBE_INT_TAG, slot, TS_PROP_ACCESSOR | TS_PROP_WRITABLE, TS_PROP_WRITABLE, ic); int32_t _iv;
    if (q && !(ts_obj_integrity_plain((ts_object*)ts_obj_ptr(obj)) & 1u) && ts_int32_exact(value, &_iv)){ TS_RT_STAT_STATIC(set_hit); ts_int_slot_store(q, _iv); return 1; } }
#endif
  TS_RT_STAT_STATIC(set_miss); TS_RT_STAT_STATIC_MISS_KEY(g_ts_key_static_set_miss, key);
  return 0;
}
TS_RT_ALWAYS_INLINE void ts_set_static_inline(tsv obj, ts_key key, uint32_t slot, tsv value, ts_prop_ic* ic){
  if (ts_set_static_try(obj, key, slot, value, ic)) return;
  ts_set_pic(obj, key, value, ic);
}
TS_RT_ALWAYS_INLINE int ts_set_static2_try(tsv obj, ts_key key, uint32_t s1, uint32_t s2, tsv value, ts_prop_ic* ic){
#if TSAOT_PIC_STORE_FAST
  if (ts_static_write_slots(obj, key, s1, s2, TS_STATIC_SLOT_LIMIT, value, ic)) return 1;
#else
  tsv* p = ts_static_slot_probe2(obj, key, s1, s2, TS_PROP_ACCESSOR | TS_PROP_WRITABLE, TS_PROP_WRITABLE, ic);
  if (p && !(ts_obj_integrity_plain((ts_object*)ts_obj_ptr(obj)) & 1u)){
    TS_RT_STAT_STATIC(set_hit);
    *p = value; ts_write_barrier_ptr(obj, p, value); return 1;
  }
  { tsv* q = ts_static_slot_probe2(obj, key | TS_PROBE_INT_TAG, s1, s2, TS_PROP_ACCESSOR | TS_PROP_WRITABLE, TS_PROP_WRITABLE, ic); int32_t _iv;
    if (q && !(ts_obj_integrity_plain((ts_object*)ts_obj_ptr(obj)) & 1u) && ts_int32_exact(value, &_iv)){ TS_RT_STAT_STATIC(set_hit); ts_int_slot_store(q, _iv); return 1; } }
#endif
  TS_RT_STAT_STATIC(set_miss); TS_RT_STAT_STATIC_MISS_KEY(g_ts_key_static_set_miss, key);
  return 0;
}
TS_RT_ALWAYS_INLINE void ts_set_static2_inline(tsv obj, ts_key key, uint32_t s1, uint32_t s2, tsv value, ts_prop_ic* ic){
  if (ts_set_static2_try(obj, key, s1, s2, value, ic)) return;
  ts_set_pic(obj, key, value, ic);
}
TS_RT_ALWAYS_INLINE int ts_set_static3_try(tsv obj, ts_key key, uint32_t s1, uint32_t s2, uint32_t s3, tsv value, ts_prop_ic* ic){
#if TSAOT_PIC_STORE_FAST
  if (ts_static_write_slots(obj, key, s1, s2, s3, value, ic)) return 1;
#else
  tsv* p = ts_static_slot_probe3(obj, key, s1, s2, s3, TS_PROP_ACCESSOR | TS_PROP_WRITABLE, TS_PROP_WRITABLE, ic);
  if (p && !(ts_obj_integrity_plain((ts_object*)ts_obj_ptr(obj)) & 1u)){
    TS_RT_STAT_STATIC(set_hit);
    *p = value; ts_write_barrier_ptr(obj, p, value); return 1;
  }
  { tsv* q = ts_static_slot_probe3(obj, key | TS_PROBE_INT_TAG, s1, s2, s3, TS_PROP_ACCESSOR | TS_PROP_WRITABLE, TS_PROP_WRITABLE, ic); int32_t _iv;
    if (q && !(ts_obj_integrity_plain((ts_object*)ts_obj_ptr(obj)) & 1u) && ts_int32_exact(value, &_iv)){ TS_RT_STAT_STATIC(set_hit); ts_int_slot_store(q, _iv); return 1; } }
#endif
  TS_RT_STAT_STATIC(set_miss); TS_RT_STAT_STATIC_MISS_KEY(g_ts_key_static_set_miss, key);
  return 0;
}
TS_RT_ALWAYS_INLINE void ts_set_static3_inline(tsv obj, ts_key key, uint32_t s1, uint32_t s2, uint32_t s3, tsv value, ts_prop_ic* ic){
  if (ts_set_static3_try(obj, key, s1, s2, s3, value, ic)) return;
  ts_set_pic(obj, key, value, ic);
}
/* Lazily linked frames: the slow path may allocate or throw. */
TS_RT_ALWAYS_INLINE tsv ts_get_static_inline_lazy(tsv obj, ts_key key, uint32_t slot, ts_prop_ic* ic, ts_frame_hdr* frame, uint32_t nslots){
  if (TS_RT_LIKELY(TS_TOP16(obj) == TS_SEL_OBJECT)){
    ts_object* o = (ts_object*)ts_obj_ptr(obj);
    if (TS_RT_LIKELY(o->h.kind == TS_KIND_OBJECT && !(o->h.flags & TS_HDR_SIDECAR))){
      const ts_key* ks = g_ts_probe_rkeys + (size_t)ts_obj_shape_id(o) * TS_STATIC_SLOT_LIMIT;
      ts_key e = ks[slot];
      if (TS_RT_LIKELY(e == key)){ TS_RT_STAT_STATIC(get_hit); return *ts_obj_slot_ptr_plain(o, slot); }
      if (e == (key | TS_PROBE_INT_TAG)){ TS_RT_STAT_STATIC(get_hit); return ts_int_slot_box(*ts_obj_slot_ptr_plain(o, slot)); }
      uint32_t ls = ic->entries[0].slot & TS_PIC_SLOT_MASK;   /* the slot the site learned from its first miss */
      if (ls < TS_STATIC_SLOT_LIMIT){
        e = ks[ls];
        if (e == key){ TS_RT_STAT_STATIC(learned); TS_RT_STAT_STATIC(get_hit); return *ts_obj_slot_ptr_plain(o, ls); }
        if (e == (key | TS_PROBE_INT_TAG)){ TS_RT_STAT_STATIC(learned); TS_RT_STAT_STATIC(get_hit); return ts_int_slot_box(*ts_obj_slot_ptr_plain(o, ls)); }
      }
    }
  }
  TS_RT_STAT_STATIC(get_miss); TS_RT_STAT_STATIC_MISS_KEY(g_ts_key_static_get_miss, key); TS_RT_STAT_STATIC_MISS_SLOT(obj, key);
  ts_frame_push(frame, nslots);
  tsv r = ts_get_pic_checked(obj, key, ic);
  ts_frame_pop(frame);
  return r;
}
TS_RT_ALWAYS_INLINE tsv ts_get_static2_inline_lazy(tsv obj, ts_key key, uint32_t s1, uint32_t s2, ts_prop_ic* ic, ts_frame_hdr* frame, uint32_t nslots){
  tsv value;
  if (ts_get_static2_try(obj, key, s1, s2, ic, &value)) return value;
  ts_frame_push(frame, nslots);
  tsv r = ts_get_pic_checked(obj, key, ic);
  ts_frame_pop(frame);
  return r;
}
TS_RT_ALWAYS_INLINE tsv ts_get_static3_inline_lazy(tsv obj, ts_key key, uint32_t s1, uint32_t s2, uint32_t s3, ts_prop_ic* ic, ts_frame_hdr* frame, uint32_t nslots){
  tsv value;
  if (ts_get_static3_try(obj, key, s1, s2, s3, ic, &value)) return value;
  ts_frame_push(frame, nslots);
  tsv r = ts_get_pic_checked(obj, key, ic);
  ts_frame_pop(frame);
  return r;
}
/* The reads the emitter types as integers (docs/record_int_fields_design.md): an integer
   slot's word, a boxed slot converted (an int32 use through ToInt32; an integer local by
   truncation, as set_val does), else the out-of-line read converted. */
TS_RT_ALWAYS_INLINE int32_t ts_get_static_int32_inline(tsv obj, ts_key key, uint32_t slot, ts_prop_ic* ic){
  if (TS_RT_LIKELY(TS_TOP16(obj) == TS_SEL_OBJECT)){
    ts_object* o = (ts_object*)ts_obj_ptr(obj);
    if (TS_RT_LIKELY(o->h.kind == TS_KIND_OBJECT && !(o->h.flags & TS_HDR_SIDECAR))){
      const ts_key* ks = g_ts_probe_rkeys + (size_t)ts_obj_shape_id(o) * TS_STATIC_SLOT_LIMIT;
      ts_key e = ks[slot];
      if (TS_RT_LIKELY(e == (key | TS_PROBE_INT_TAG))){ TS_RT_STAT_STATIC(get_hit); return ts_int_slot_value(*ts_obj_slot_ptr_plain(o, slot)); }
      if (e == key){ TS_RT_STAT_STATIC(get_hit); return ts_to_int32(ts_to_num(*ts_obj_slot_ptr_plain(o, slot))); }
      uint32_t ls = ic->entries[0].slot & TS_PIC_SLOT_MASK;   /* the slot the site learned from its first miss */
      if (ls < TS_STATIC_SLOT_LIMIT){
        e = ks[ls];
        if (TS_RT_LIKELY(e == (key | TS_PROBE_INT_TAG))){ TS_RT_STAT_STATIC(learned); TS_RT_STAT_STATIC(get_hit); return ts_int_slot_value(*ts_obj_slot_ptr_plain(o, ls)); }
        if (e == key){ TS_RT_STAT_STATIC(learned); TS_RT_STAT_STATIC(get_hit); return ts_to_int32(ts_to_num(*ts_obj_slot_ptr_plain(o, ls))); }
      }
    }
  }
  TS_RT_STAT_STATIC(get_miss); TS_RT_STAT_STATIC_MISS_KEY(g_ts_key_static_get_miss, key); TS_RT_STAT_STATIC_MISS_SLOT(obj, key);
  return ts_to_int32(ts_to_num(ts_get_pic_checked(obj, key, ic)));
}
TS_RT_ALWAYS_INLINE int32_t ts_get_static_int32_inline_lazy(tsv obj, ts_key key, uint32_t slot, ts_prop_ic* ic, ts_frame_hdr* frame, uint32_t nslots){
  if (TS_RT_LIKELY(TS_TOP16(obj) == TS_SEL_OBJECT)){
    ts_object* o = (ts_object*)ts_obj_ptr(obj);
    if (TS_RT_LIKELY(o->h.kind == TS_KIND_OBJECT && !(o->h.flags & TS_HDR_SIDECAR))){
      const ts_key* ks = g_ts_probe_rkeys + (size_t)ts_obj_shape_id(o) * TS_STATIC_SLOT_LIMIT;
      ts_key e = ks[slot];
      if (TS_RT_LIKELY(e == (key | TS_PROBE_INT_TAG))){ TS_RT_STAT_STATIC(get_hit); return ts_int_slot_value(*ts_obj_slot_ptr_plain(o, slot)); }
      if (e == key){ TS_RT_STAT_STATIC(get_hit); return ts_to_int32(ts_to_num(*ts_obj_slot_ptr_plain(o, slot))); }
      uint32_t ls = ic->entries[0].slot & TS_PIC_SLOT_MASK;   /* the slot the site learned from its first miss */
      if (ls < TS_STATIC_SLOT_LIMIT){
        e = ks[ls];
        if (TS_RT_LIKELY(e == (key | TS_PROBE_INT_TAG))){ TS_RT_STAT_STATIC(learned); TS_RT_STAT_STATIC(get_hit); return ts_int_slot_value(*ts_obj_slot_ptr_plain(o, ls)); }
        if (e == key){ TS_RT_STAT_STATIC(learned); TS_RT_STAT_STATIC(get_hit); return ts_to_int32(ts_to_num(*ts_obj_slot_ptr_plain(o, ls))); }
      }
    }
  }
  TS_RT_STAT_STATIC(get_miss); TS_RT_STAT_STATIC_MISS_KEY(g_ts_key_static_get_miss, key); TS_RT_STAT_STATIC_MISS_SLOT(obj, key);
  ts_frame_push(frame, nslots);
  tsv r = ts_get_pic_checked(obj, key, ic);
  ts_frame_pop(frame);
  return ts_to_int32(ts_to_num(r));
}
TS_RT_ALWAYS_INLINE long long ts_get_static_int64_inline(tsv obj, ts_key key, uint32_t slot, ts_prop_ic* ic){
  if (TS_RT_LIKELY(TS_TOP16(obj) == TS_SEL_OBJECT)){
    ts_object* o = (ts_object*)ts_obj_ptr(obj);
    if (TS_RT_LIKELY(o->h.kind == TS_KIND_OBJECT && !(o->h.flags & TS_HDR_SIDECAR))){
      const ts_key* ks = g_ts_probe_rkeys + (size_t)ts_obj_shape_id(o) * TS_STATIC_SLOT_LIMIT;
      ts_key e = ks[slot];
      if (TS_RT_LIKELY(e == (key | TS_PROBE_INT_TAG))){ TS_RT_STAT_STATIC(get_hit); return (long long)ts_int_slot_value(*ts_obj_slot_ptr_plain(o, slot)); }
      if (e == key){ TS_RT_STAT_STATIC(get_hit); return (long long)ts_to_num(*ts_obj_slot_ptr_plain(o, slot)); }
      uint32_t ls = ic->entries[0].slot & TS_PIC_SLOT_MASK;   /* the slot the site learned from its first miss */
      if (ls < TS_STATIC_SLOT_LIMIT){
        e = ks[ls];
        if (TS_RT_LIKELY(e == (key | TS_PROBE_INT_TAG))){ TS_RT_STAT_STATIC(learned); TS_RT_STAT_STATIC(get_hit); return (long long)ts_int_slot_value(*ts_obj_slot_ptr_plain(o, ls)); }
        if (e == key){ TS_RT_STAT_STATIC(learned); TS_RT_STAT_STATIC(get_hit); return (long long)ts_to_num(*ts_obj_slot_ptr_plain(o, ls)); }
      }
    }
  }
  TS_RT_STAT_STATIC(get_miss); TS_RT_STAT_STATIC_MISS_KEY(g_ts_key_static_get_miss, key); TS_RT_STAT_STATIC_MISS_SLOT(obj, key);
  return (long long)ts_to_num(ts_get_pic_checked(obj, key, ic));
}
TS_RT_ALWAYS_INLINE long long ts_get_static_int64_inline_lazy(tsv obj, ts_key key, uint32_t slot, ts_prop_ic* ic, ts_frame_hdr* frame, uint32_t nslots){
  if (TS_RT_LIKELY(TS_TOP16(obj) == TS_SEL_OBJECT)){
    ts_object* o = (ts_object*)ts_obj_ptr(obj);
    if (TS_RT_LIKELY(o->h.kind == TS_KIND_OBJECT && !(o->h.flags & TS_HDR_SIDECAR))){
      const ts_key* ks = g_ts_probe_rkeys + (size_t)ts_obj_shape_id(o) * TS_STATIC_SLOT_LIMIT;
      ts_key e = ks[slot];
      if (TS_RT_LIKELY(e == (key | TS_PROBE_INT_TAG))){ TS_RT_STAT_STATIC(get_hit); return (long long)ts_int_slot_value(*ts_obj_slot_ptr_plain(o, slot)); }
      if (e == key){ TS_RT_STAT_STATIC(get_hit); return (long long)ts_to_num(*ts_obj_slot_ptr_plain(o, slot)); }
      uint32_t ls = ic->entries[0].slot & TS_PIC_SLOT_MASK;   /* the slot the site learned from its first miss */
      if (ls < TS_STATIC_SLOT_LIMIT){
        e = ks[ls];
        if (TS_RT_LIKELY(e == (key | TS_PROBE_INT_TAG))){ TS_RT_STAT_STATIC(learned); TS_RT_STAT_STATIC(get_hit); return (long long)ts_int_slot_value(*ts_obj_slot_ptr_plain(o, ls)); }
        if (e == key){ TS_RT_STAT_STATIC(learned); TS_RT_STAT_STATIC(get_hit); return (long long)ts_to_num(*ts_obj_slot_ptr_plain(o, ls)); }
      }
    }
  }
  TS_RT_STAT_STATIC(get_miss); TS_RT_STAT_STATIC_MISS_KEY(g_ts_key_static_get_miss, key); TS_RT_STAT_STATIC_MISS_SLOT(obj, key);
  ts_frame_push(frame, nslots);
  tsv r = ts_get_pic_checked(obj, key, ic);
  ts_frame_pop(frame);
  return (long long)ts_to_num(r);
}
TS_RT_ALWAYS_INLINE void ts_set_static_inline_lazy(tsv obj, ts_key key, uint32_t slot, tsv value, ts_prop_ic* ic, ts_frame_hdr* frame, uint32_t nslots){
  if (ts_set_static_try(obj, key, slot, value, ic)) return;
  ts_frame_push(frame, nslots);
  ts_set_pic(obj, key, value, ic);
  ts_frame_pop(frame);
}
TS_RT_ALWAYS_INLINE void ts_set_static2_inline_lazy(tsv obj, ts_key key, uint32_t s1, uint32_t s2, tsv value, ts_prop_ic* ic, ts_frame_hdr* frame, uint32_t nslots){
  if (ts_set_static2_try(obj, key, s1, s2, value, ic)) return;
  ts_frame_push(frame, nslots);
  ts_set_pic(obj, key, value, ic);
  ts_frame_pop(frame);
}
TS_RT_ALWAYS_INLINE void ts_set_static3_inline_lazy(tsv obj, ts_key key, uint32_t s1, uint32_t s2, uint32_t s3, tsv value, ts_prop_ic* ic, ts_frame_hdr* frame, uint32_t nslots){
  if (ts_set_static3_try(obj, key, s1, s2, s3, value, ic)) return;
  ts_frame_push(frame, nslots);
  ts_set_pic(obj, key, value, ic);
  ts_frame_pop(frame);
}
/* Number keys of element access (docs/array_index_keys_design.md): an array
   index is an integer in [0, 2^32 - 1); the key paths below take the element
   path for an index and the dynamic property path for any other number. */
#define TS_ARRAY_INDEX_LIMIT 4294967295ull
static inline int ts_num_array_index(double d, uint32_t* out){
  if (TS_RT_LIKELY(d >= 0.0) && TS_RT_LIKELY(d < 4294967295.0)){ uint32_t i = (uint32_t)d; if (TS_RT_LIKELY((double)i == d)){ *out = i; return 1; } }
  return 0;
}
TS_RT_SLOW_CALL tsv ts_array_get_key_i64(tsv arr, int64_t i);
TS_RT_SLOW_CALL tsv ts_array_get_key_f64(tsv arr, double d);
TS_RT_PATH_ATTR(TS_RT_SLOW_CALL) void ts_array_set_key_i64(tsv arr, int64_t i, tsv v);
TS_RT_PATH_ATTR(TS_RT_SLOW_CALL) void ts_array_set_key_f64(tsv arr, double d, tsv v);
/* Elements and length of a view in line (TA2, docs/typed_arrays_design.md),
   for a receiver whose static type is a view of element type `elem` (a
   constant at every site, so the switches fold). A view of that type with
   the index in range reads or writes the element; for anything else the try
   functions return 0 and the caller takes the generic element entry. The
   bytes move through memcpy: views of different element types alias one
   buffer. */
static inline ts_typedarray* ts_ta_as(tsv v, int elem){
  if (TS_RT_UNLIKELY(!ts_is_obj(v))) return NULL;
  ts_typedarray* t = (ts_typedarray*)ts_obj_ptr(v);
  return TS_RT_LIKELY(t->o.h.kind == TS_KIND_TYPEDARRAY) && TS_RT_LIKELY(t->elem == (uint8_t)elem) ? t : NULL;
}
static inline uint8_t ts_ta_clamp_u8(double d){
  if (!(d > 0)) return 0;           /* NaN, -0, negatives */
  if (d >= 255) return 255;
  double f = floor(d), r = d - f;
  uint32_t u = (uint32_t)f;
  if (r > 0.5 || (r == 0.5 && (u & 1u))) u++;   /* round half to even */
  return (uint8_t)u;
}
uint16_t ts_double_to_f16_bits(double x);
double ts_f16_bits_to_double(uint16_t h);
TS_RT_ALWAYS_INLINE double ts_ta_elem_load(const uint8_t* data, uint32_t i, int elem){
  switch (elem){
    case TS_TA_FLOAT16: { uint16_t x; memcpy(&x, data + (size_t)i * 2u, 2); return ts_f16_bits_to_double(x); }
    case TS_TA_INT8: return (double)((const int8_t*)data)[i];
    case TS_TA_UINT8: case TS_TA_UINT8C: return (double)data[i];
    case TS_TA_INT16: { int16_t x; memcpy(&x, data + (size_t)i * 2u, 2); return (double)x; }
    case TS_TA_UINT16: { uint16_t x; memcpy(&x, data + (size_t)i * 2u, 2); return (double)x; }
    case TS_TA_INT32: { int32_t x; memcpy(&x, data + (size_t)i * 4u, 4); return (double)x; }
    case TS_TA_UINT32: { uint32_t x; memcpy(&x, data + (size_t)i * 4u, 4); return (double)x; }
    case TS_TA_FLOAT32: { float x; memcpy(&x, data + (size_t)i * 4u, 4); return (double)x; }
    default: { double x; memcpy(&x, data + (size_t)i * 8u, 8); return x; }
  }
}
/* The element conversions: ToInt8 .. ToUint32 by ToInt32's bits, Uint8Clamped
   by rounding half to even, Float32 by rounding. */
TS_RT_ALWAYS_INLINE void ts_ta_elem_store(uint8_t* data, uint32_t i, double d, int elem){
  switch (elem){
    case TS_TA_FLOAT16: { uint16_t x = ts_double_to_f16_bits(d); memcpy(data + (size_t)i * 2u, &x, 2); break; }
    case TS_TA_INT8: case TS_TA_UINT8: data[i] = (uint8_t)(uint32_t)ts_to_int32(d); break;
    case TS_TA_UINT8C: data[i] = ts_ta_clamp_u8(d); break;
    case TS_TA_INT16: case TS_TA_UINT16: { uint16_t x = (uint16_t)(uint32_t)ts_to_int32(d); memcpy(data + (size_t)i * 2u, &x, 2); break; }
    case TS_TA_INT32: case TS_TA_UINT32: { int32_t x = ts_to_int32(d); memcpy(data + (size_t)i * 4u, &x, 4); break; }
    case TS_TA_FLOAT32: { float x = (float)d; memcpy(data + (size_t)i * 4u, &x, 4); break; }
    default: memcpy(data + (size_t)i * 8u, &d, 8); break;
  }
}
/* The element accesses of a versioned typed-array loop (docs/typed_array_loops_design.md):
   typed loads and stores the vectorizer takes (the memcpy forms above stay calls at its
   point and never vectorize). A view's data is element-aligned (the buffer's bytes are
   malloc-aligned and a view's byteOffset is a multiple of the element size), and the
   element types may alias (two views of one buffer read the same bytes as different
   types in one function). */
typedef int8_t ts_i8_alias __attribute__((__may_alias__));
typedef uint8_t ts_u8_alias __attribute__((__may_alias__));
typedef int16_t ts_i16_alias __attribute__((__may_alias__));
typedef uint16_t ts_u16_alias __attribute__((__may_alias__));
typedef int32_t ts_i32_alias __attribute__((__may_alias__));
typedef uint32_t ts_u32_alias __attribute__((__may_alias__));
typedef float ts_f32_alias __attribute__((__may_alias__));
typedef double ts_f64_alias __attribute__((__may_alias__));
/* The bound and the index offsets of a versioned typed-array loop (emit_ta_prefix_loop):
   a double bound runs the prefix below ceil(bound) (0 for NaN or a non-positive bound);
   an offset local becomes an unsigned index offset, 0xFFFFFFFF when it is not an
   integer in [0, 2^32), and the prefix then runs no iteration (the general loop takes
   over with the full semantics). */
static inline uint32_t ts_ta_bound_u32(double b){
  if (!(b > 0)) return 0u;
  if (b >= 4294967295.0) return 4294967295u;
  return (uint32_t)ceil(b);
}
static inline uint32_t ts_ta_off_f64(double d){
  return (d >= 0 && d < 4294967296.0 && d == (double)(uint32_t)d) ? (uint32_t)d : 0xFFFFFFFFu;
}
static inline uint32_t ts_ta_off_i64(long long v){
  return (v >= 0 && v <= 4294967295LL) ? (uint32_t)v : 0xFFFFFFFFu;
}
static inline uint32_t ts_ta_off_add(uint32_t o, uint32_t k){
  return (o == 0xFFFFFFFFu || o > 0xFFFFFFFEu - k) ? 0xFFFFFFFFu : o + k;
}
TS_RT_ALWAYS_INLINE double ts_ta_elem_load_v(const uint8_t* data, uint32_t i, int elem){
  switch (elem){
    case TS_TA_INT8: return (double)((const ts_i8_alias*)data)[i];
    case TS_TA_UINT8: case TS_TA_UINT8C: return (double)((const ts_u8_alias*)data)[i];
    case TS_TA_INT16: return (double)((const ts_i16_alias*)data)[i];
    case TS_TA_UINT16: return (double)((const ts_u16_alias*)data)[i];
    case TS_TA_INT32: return (double)((const ts_i32_alias*)data)[i];
    case TS_TA_UINT32: return (double)((const ts_u32_alias*)data)[i];
    case TS_TA_FLOAT32: return (double)((const ts_f32_alias*)data)[i];
    default: return ((const ts_f64_alias*)data)[i];
  }
}
TS_RT_ALWAYS_INLINE int32_t ts_ta_elem_load_i32_v(const uint8_t* data, uint32_t i, int elem){
  switch (elem){
    case TS_TA_INT8: return (int32_t)((const ts_i8_alias*)data)[i];
    case TS_TA_UINT8: case TS_TA_UINT8C: return (int32_t)((const ts_u8_alias*)data)[i];
    case TS_TA_INT16: return (int32_t)((const ts_i16_alias*)data)[i];
    case TS_TA_UINT16: return (int32_t)((const ts_u16_alias*)data)[i];
    case TS_TA_INT32: return ((const ts_i32_alias*)data)[i];
    default: return (int32_t)((const ts_u32_alias*)data)[i];   /* Uint32 wraps, as ToInt32 does */
  }
}
/* Exact integer value of an integer TypedArray element (Int8..Uint32) as int64_t, without
   double conversion or Uint32 sign-wrapping. */
TS_RT_ALWAYS_INLINE long long ts_ta_elem_load_i64_v(const uint8_t* data, uint32_t i, int elem){
  switch (elem){
    case TS_TA_INT8: return (long long)((const ts_i8_alias*)data)[i];
    case TS_TA_UINT8: case TS_TA_UINT8C: return (long long)((const ts_u8_alias*)data)[i];
    case TS_TA_INT16: return (long long)((const ts_i16_alias*)data)[i];
    case TS_TA_UINT16: return (long long)((const ts_u16_alias*)data)[i];
    case TS_TA_INT32: return (long long)((const ts_i32_alias*)data)[i];
    default: return (long long)((const ts_u32_alias*)data)[i];
  }
}
TS_RT_ALWAYS_INLINE void ts_ta_elem_store_v(uint8_t* data, uint32_t i, double d, int elem){
  switch (elem){
    case TS_TA_INT8: case TS_TA_UINT8: ((ts_u8_alias*)data)[i] = (uint8_t)(uint32_t)ts_to_int32(d); break;
    case TS_TA_UINT8C: ((ts_u8_alias*)data)[i] = ts_ta_clamp_u8(d); break;
    case TS_TA_INT16: case TS_TA_UINT16: ((ts_u16_alias*)data)[i] = (uint16_t)(uint32_t)ts_to_int32(d); break;
    case TS_TA_INT32: case TS_TA_UINT32: ((ts_u32_alias*)data)[i] = (uint32_t)ts_to_int32(d); break;
    case TS_TA_FLOAT32: ((ts_f32_alias*)data)[i] = (float)d; break;
    default: ((ts_f64_alias*)data)[i] = d; break;
  }
}
TS_RT_ALWAYS_INLINE void ts_ta_elem_store_i64_v(uint8_t* data, uint32_t i, long long v, int elem){
  switch (elem){
    case TS_TA_INT8: case TS_TA_UINT8: ((ts_u8_alias*)data)[i] = (uint8_t)(uint32_t)v; break;
    case TS_TA_UINT8C: ((ts_u8_alias*)data)[i] = v < 0 ? 0u : (v > 255 ? 255u : (uint8_t)v); break;
    case TS_TA_INT16: case TS_TA_UINT16: ((ts_u16_alias*)data)[i] = (uint16_t)(uint32_t)v; break;
    case TS_TA_INT32: case TS_TA_UINT32: ((ts_u32_alias*)data)[i] = (uint32_t)v; break;
    case TS_TA_FLOAT32: ((ts_f32_alias*)data)[i] = (float)v; break;
    default: ((ts_f64_alias*)data)[i] = (double)v; break;
  }
}
/* An integer value into an element: the narrowing cast of its low bits (an
   int32 local already holds ToInt32 of its value; a wider integer wraps as
   ToInt32 does), Uint8Clamped clamped, the float kinds converted. */
TS_RT_ALWAYS_INLINE void ts_ta_elem_store_i64(uint8_t* data, uint32_t i, long long v, int elem){
  switch (elem){
    case TS_TA_INT8: case TS_TA_UINT8: data[i] = (uint8_t)(uint32_t)v; break;
    case TS_TA_UINT8C: data[i] = v < 0 ? 0u : (v > 255 ? 255u : (uint8_t)v); break;
    case TS_TA_INT16: case TS_TA_UINT16: { uint16_t x = (uint16_t)(uint32_t)v; memcpy(data + (size_t)i * 2u, &x, 2); break; }
    case TS_TA_INT32: case TS_TA_UINT32: { uint32_t x = (uint32_t)v; memcpy(data + (size_t)i * 4u, &x, 4); break; }
    case TS_TA_FLOAT32: { float x = (float)v; memcpy(data + (size_t)i * 4u, &x, 4); break; }
    default: { double x = (double)v; memcpy(data + (size_t)i * 8u, &x, 8); break; }
  }
}
TS_RT_ALWAYS_INLINE int ts_ta_try_load_i(tsv v, int64_t i, int elem, double* out){
  ts_typedarray* t = ts_ta_as(v, elem);
  if (TS_RT_LIKELY(t && (uint64_t)i < t->length)){ *out = ts_ta_elem_load(t->data, (uint32_t)i, elem); return 1; }
  return 0;
}
TS_RT_ALWAYS_INLINE int ts_ta_try_load_f(tsv v, double d, int elem, double* out){
  uint32_t i;
  return TS_RT_LIKELY(ts_num_array_index(d, &i)) && TS_RT_LIKELY(ts_ta_try_load_i(v, (int64_t)i, elem, out));
}
/* An integer element as ToInt32 of its value (Uint32 wraps), for a destination
   that holds ToInt32 anyway: no double in between. Integer kinds only. */
TS_RT_ALWAYS_INLINE int32_t ts_ta_elem_load_i32(const uint8_t* data, uint32_t i, int elem){
  switch (elem){
    case TS_TA_INT8: return (int32_t)((const int8_t*)data)[i];
    case TS_TA_UINT8: case TS_TA_UINT8C: return (int32_t)data[i];
    case TS_TA_INT16: { int16_t x; memcpy(&x, data + (size_t)i * 2u, 2); return (int32_t)x; }
    case TS_TA_UINT16: { uint16_t x; memcpy(&x, data + (size_t)i * 2u, 2); return (int32_t)x; }
    case TS_TA_INT32: { int32_t x; memcpy(&x, data + (size_t)i * 4u, 4); return x; }
    default: { uint32_t x; memcpy(&x, data + (size_t)i * 4u, 4); return (int32_t)x; }
  }
}
TS_RT_ALWAYS_INLINE long long ts_ta_elem_load_i64(const uint8_t* data, uint32_t i, int elem){
  switch (elem){
    case TS_TA_INT8: return (long long)((const int8_t*)data)[i];
    case TS_TA_UINT8: case TS_TA_UINT8C: return (long long)data[i];
    case TS_TA_INT16: { int16_t x; memcpy(&x, data + (size_t)i * 2u, 2); return (long long)x; }
    case TS_TA_UINT16: { uint16_t x; memcpy(&x, data + (size_t)i * 2u, 2); return (long long)x; }
    case TS_TA_INT32: { int32_t x; memcpy(&x, data + (size_t)i * 4u, 4); return (long long)x; }
    default: { uint32_t x; memcpy(&x, data + (size_t)i * 4u, 4); return (long long)x; }
  }
}
TS_RT_ALWAYS_INLINE int ts_ta_try_load_i32(tsv v, int64_t i, int elem, int32_t* out){
  ts_typedarray* t = ts_ta_as(v, elem);
  if (TS_RT_LIKELY(t && (uint64_t)i < t->length)){ *out = ts_ta_elem_load_i32(t->data, (uint32_t)i, elem); return 1; }
  return 0;
}
TS_RT_ALWAYS_INLINE int ts_ta_try_store_i(tsv v, int64_t i, double x, int elem){
  ts_typedarray* t = ts_ta_as(v, elem);
  if (TS_RT_LIKELY(t && (uint64_t)i < t->length)){ ts_ta_elem_store(t->data, (uint32_t)i, x, elem); return 1; }
  return 0;
}
TS_RT_ALWAYS_INLINE int ts_ta_try_store_f(tsv v, double d, double x, int elem){
  uint32_t i;
  return TS_RT_LIKELY(ts_num_array_index(d, &i)) && TS_RT_LIKELY(ts_ta_try_store_i(v, (int64_t)i, x, elem));
}
/* `view.length`: any view without own properties (an own `length` would
   shadow the accessor). */
/* ---- Map and Set number keys (docs/map_entries_design.md) ----
   The hash of a number key, consistent with SameValueZero: +0 and -0 one
   value, every NaN one value. A small integer's double has a zero low word,
   so the high word is folded onto it first; then one multiply, whose high
   half mixes every bit of the fold into the bits that choose the slot and
   into the tag bits above them. It replaced MurmurHash3's fmix64 (two
   multiplies, about twice the instructions and the latency in front of the
   index load of every lookup by number): the probe lengths of the index are
   equal or shorter on ids, strided integers, negatives, fractions and
   timestamps, and 14% longer on n + 0.5 alone (Session 367, the simulation
   in docs/map_direct_index_design.md). The map code and the inline lookups
   below share it. */
#define TS_MAPSET_NEG_ZERO TS_NUM_NEG_ZERO_WORD
TS_RT_ALWAYS_INLINE uint32_t sv0_hash_num_d(double d){
  uint64_t bits;
  if (TS_RT_UNLIKELY(d == 0)) d = 0;                            /* -0 -> +0 */
  if (TS_RT_UNLIKELY(d != d)) bits = 0x7FF8000000000000ull;     /* canonical NaN */
  else memcpy(&bits, &d, sizeof bits);
  bits ^= bits >> 32; bits *= 0x9E3779B97F4A7C15ull;
  return (uint32_t)(bits >> 32);
}
TS_RT_ALWAYS_INLINE uint32_t sv0_hash_num(tsv k){ return sv0_hash_num_d(ts_to_num(k)); }
/* Map.get / Map.has with a number key from an unboxed local (the checker's
   id-keyed caches, 10 M of a compile's 16 M lookups): the indexed map's probe
   in line, the key found by its very bits (a stored number key is canonical:
   +0, one NaN), or absent at an empty slot. Anything else, a receiver that is
   not a Map, a map still in linear mode, a slot whose key is an equal number
   with other bits, takes the general entry. The general entry alone was 7% of
   a compile's samples at about 25 cycles a call. */
/* The hash a collection asks for: an immediate's bytes folded in line (exact
   match with strhash_view and emit_c.rs::c_strhash_units), a hashed heap
   string's cached hash, and the general entry (which computes and caches) for
   the rest. */
TS_RT_ALWAYS_INLINE uint32_t ts_str_hash_short_inline(tsv s){
  uint32_t len = ts_short_str_len(s);
  uint32_t h0 = 0x811c9dc5u, h1 = 0x9e3779b9u;
  uint32_t raw = (uint32_t)s;
  if (len >= 4u){
    uint32_t w0 = (raw & 0x000000ffu) | ((raw & 0x0000ff00u) << 8);
    uint32_t w1 = ((raw >> 16) & 0x000000ffu) | ((raw >> 8) & 0x00ff0000u);
    h0 = (h0 ^ w0) * 0x85ebca6bu;
    h1 = (h1 ^ w1) * 0xc2b2ae35u;
    if (len == 5u){
      uint32_t b4 = (uint32_t)((s >> 32) & 0xffu);
      h1 = (h1 ^ b4) * 0xc2b2ae35u;
    }
  } else {
    if (len >= 2u){
      uint32_t w0 = (raw & 0x000000ffu) | ((raw & 0x0000ff00u) << 8);
      h0 = (h0 ^ w0) * 0x85ebca6bu;
      if (len == 3u) h1 = (h1 ^ ((raw >> 16) & 0xffu)) * 0xc2b2ae35u;
    } else if (len == 1u){
      h1 = (h1 ^ (raw & 0xffu)) * 0xc2b2ae35u;
    }
  }
  uint32_t h = (h0 ^ ((h1 << 13) | (h1 >> 19))) ^ len;
  h ^= h >> 16;
  h *= 0x85ebca6bu;
  h ^= h >> 13;
  return h;
}
TS_RT_ALWAYS_INLINE int ts_str_hash_pure_try(tsv s, uint32_t* out){
  if (ts_is_short_str(s)){ *out = ts_str_hash_short_inline(s); return 1; }
  const ts_string* x = ts_str_ptr_typed(s);
#if TS_ISO_MODE
  uint32_t ch = __atomic_load_n(&x->hash, __ATOMIC_RELAXED);
  if (TS_RT_LIKELY(ch != 0u)){ *out = ch; return 1; }
  return 0;
#else
  if (TS_RT_LIKELY(x->flags & TS_STR_FLAG_HASHED)){ *out = x->hash; return 1; }
  return 0;
#endif
}
uint32_t ts_str_hash_cached(tsv s);
TS_RT_ALWAYS_INLINE uint32_t ts_str_hash_fast(tsv s){
  if (ts_is_short_str(s)) return ts_str_hash_short_inline(s);
  const ts_string* x = ts_str_ptr_typed(s);
#if TS_ISO_MODE
  uint32_t ch = __atomic_load_n(&x->hash, __ATOMIC_RELAXED);
  if (TS_RT_LIKELY(ch != 0u)) return ch;
  if (TS_RT_UNLIKELY(x->flags & TS_STR_FLAG_HASHED)) return 0u;
#else
  if (TS_RT_LIKELY(x->flags & TS_STR_FLAG_HASHED)) return x->hash;
#endif
  return ts_str_hash_cached(s);
}
/* A reference key's hash: the cell's address (cells never move), the high
   half of the product mixing every address bit into the index bits; the same
   value the runtime's sv0_hash gives a heap reference. */
TS_RT_ALWAYS_INLINE uint32_t ts_ref_hash(tsv k){
  uint64_t x = (ts_payload(k) >> 3) * 0x9E3779B97F4A7C15ull;
  return (uint32_t)(x >> 32);
}
/* The candidate whose hash bits match but whose bits differ: SameValueZero,
   with flat strings by memcmp (ts_rt.c). */
int ts_mapset_key_eq_slow(tsv key, tsv k);
static inline int ts_mapset_key_eq_fast(tsv key, tsv k){
  if (key == k) return 1;
  if (TS_RT_LIKELY(ts_is_heap_str(key) && ts_is_heap_str(k))){
    const ts_string* a = ts_str_ptr_typed(key);
    const ts_string* b = ts_str_ptr_typed(k);
    if (TS_RT_UNLIKELY(a->len != b->len)) return 0;
    if (TS_RT_LIKELY(!((a->flags | b->flags) & (TS_STR_FLAG_VIEW | TS_STR_FLAG_UTF16)))){
      if (TS_RT_UNLIKELY(ts_str_hash_ne(a, b))) return 0;
      return memcmp(a->data, b->data, a->len) == 0;
    }
  }
  return ts_mapset_key_eq_slow(key, k);
}
/* The probe of an indexed collection's slot table for a key hashed to h, the
   shared loop of the typed probes below: *out = the dense index or -1. The
   receiver's index and keys are the caller's (a Map's or a Set's). */
TS_RT_ALWAYS_INLINE void ts_mapset_probe_inline(const uint32_t* index, uint32_t index_cap, const tsv* keys, tsv k, uint32_t h, int identity_only, long* out){
  uint32_t mask = index_cap - 1u, slot = h & mask;
  for (;;){
    uint32_t w = index[slot];
    if (w == 0u){ *out = -1; return; }
    if (TS_RT_LIKELY(w != 1u) && ((w ^ h) & ~mask) == 0u){
      uint32_t di = (w & mask) - 2u;
      tsv key = keys[di];
      if (key == k || (!identity_only && TS_RT_LIKELY(ts_mapset_key_eq_fast(key, k)))){ *out = (long)di; return; }
    }
    slot = (slot + 1u) & mask;
  }
}
/* 32-bit 2-bit bloom mask for linear-mode Map/Set fast-miss rejection (len < 8). */
static inline uint32_t ts_mapset_bloom32(uint32_t h){
  return (1u << (h & 31u)) | (1u << ((h >> 5) & 31u));
}
/* Deleted-slot sentinel in Map/Set dense arrays (a short-string tag pattern
   distinct from any real string, including ""). */
#define TS_MAPSET_HOLE TS_BOX(TS_SEL_SHORTSTR, 0x484F4C45u)
/* Map.get / Map.has with a key the program types as a string: the indexed
   map's probe in line with the string hash, and for linear maps (len < 8)
   empty, bloom-filter, and hash-filtered scan in line; only a non-Map or
   non-string key takes the general entry. */
TS_RT_ALWAYS_INLINE int ts_map_probe_str(tsv mv, tsv k, long* out){
  if (TS_RT_UNLIKELY(!ts_is_obj(mv))) return 0;
  ts_map* m = (ts_map*)ts_obj_ptr(mv);
  if (TS_RT_UNLIKELY(m->o.h.kind != TS_KIND_MAP || m->weak)) return 0;
  if (TS_RT_UNLIKELY(!ts_is_str(k))) return 0;
  if (TS_RT_UNLIKELY(m->is_direct) || TS_RT_UNLIKELY(!m->len)){ *out = -1; return 1; }
  uint32_t h = ts_str_hash_fast(k);
  if (m->index){
    ts_mapset_probe_inline(m->index, m->index_cap, m->keys, k, h, 0, out);
    return 1;
  }
  uint32_t b = ts_mapset_bloom32(h);
  if ((m->bloom & b) != b){ *out = -1; return 1; }
  const tsv* keys = m->keys;
  const uint32_t* hashes = ts_map_hashes(m);
  for (uint32_t i = 0, n = m->len; i < n; i++){
    tsv key = keys[i];
    if (key == k || (hashes[i] == h && key != TS_MAPSET_HOLE && ts_mapset_key_eq_fast(key, k))){ *out = (long)i; return 1; }
  }
  *out = -1; return 1;
}
/* The same with a key the program types as an object, array or function: an
   identity probe (SameValueZero on references is identity). A key that is not
   a heap reference (null, undefined, a primitive behind the type) takes the
   general entry. */
TS_RT_ALWAYS_INLINE int ts_map_probe_ref(tsv mv, tsv k, long* out){
  if (TS_RT_UNLIKELY(!ts_is_obj(mv))) return 0;
  ts_map* m = (ts_map*)ts_obj_ptr(mv);
  if (TS_RT_UNLIKELY(m->o.h.kind != TS_KIND_MAP || m->weak)) return 0;
  if (TS_RT_UNLIKELY(!(ts_is_obj(k) || ts_is_func(k)))) return 0;
  /* A BigInt has the object selector and is a key by its value (`{}` and a type parameter bounded by it
     admit one): the general entry. Before the index and the filter, which are probed by the cell's
     address: the test stood after the linear scan only, so an equal BigInt in another cell was absent
     from an indexed map and from a small one whose filter did not happen to hold its address bits. */
  if (TS_RT_UNLIKELY(g_has_bigint_any) && ts_is_bigint(k)) return 0;
  if (TS_RT_UNLIKELY(m->is_direct) || TS_RT_UNLIKELY(!m->len)){ *out = -1; return 1; }
  if (m->index){
    ts_mapset_probe_inline(m->index, m->index_cap, m->keys, k, ts_ref_hash(k), 1, out);
    return 1;
  }
  uint32_t b = ts_mapset_bloom32(ts_ref_hash(k));
  if ((m->bloom & b) != b){ *out = -1; return 1; }
  for (uint32_t i = 0, n = m->len; i < n; i++){
    if (m->keys[i] == k){ *out = (long)i; return 1; }
  }
  *out = -1; return 1;
}
TS_RT_ALWAYS_INLINE tsv ts_map_get_str(tsv mv, tsv k){
  long i;
  if (TS_RT_LIKELY(ts_map_probe_str(mv, k, &i))){ TS_RT_STAT_MAPPROBE(i >= 0 ? 5 : 6); return i >= 0 ? ts_map_vals((ts_map*)ts_obj_ptr(mv))[i] : TS_UNDEFINED; }
  TS_RT_STAT_MAPPROBE(7);
  return ts_map_get(mv, k);
}
TS_RT_ALWAYS_INLINE int ts_map_has_str(tsv mv, tsv k){
  long i;
  if (TS_RT_LIKELY(ts_map_probe_str(mv, k, &i))){ TS_RT_STAT_MAPPROBE(i >= 0 ? 5 : 6); return i >= 0; }
  TS_RT_STAT_MAPPROBE(7);
  return ts_map_has(mv, k);
}
TS_RT_ALWAYS_INLINE tsv ts_map_get_ref(tsv mv, tsv k){
  long i;
  if (TS_RT_LIKELY(ts_map_probe_ref(mv, k, &i))){ TS_RT_STAT_MAPPROBE(i >= 0 ? 8 : 9); return i >= 0 ? ts_map_vals((ts_map*)ts_obj_ptr(mv))[i] : TS_UNDEFINED; }
  TS_RT_STAT_MAPPROBE(10);
  return ts_map_get(mv, k);
}
TS_RT_ALWAYS_INLINE int ts_map_has_ref(tsv mv, tsv k){
  long i;
  if (TS_RT_LIKELY(ts_map_probe_ref(mv, k, &i))){ TS_RT_STAT_MAPPROBE(i >= 0 ? 8 : 9); return i >= 0; }
  TS_RT_STAT_MAPPROBE(10);
  return ts_map_has(mv, k);
}
/* WeakMap.get / WeakMap.has with an object or function key (vue's targetMap and proxy maps on
   every reactive read): the indexed weak map's identity probe in line, as a Map's by reference;
   anything else (not a WeakMap, a map still linear, a symbol key) takes the general entry. */
TS_RT_ALWAYS_INLINE int ts_weakmap_probe_ref(tsv mv, tsv k, long* out){
  if (TS_RT_UNLIKELY(!ts_is_obj(mv) || !(ts_is_obj(k) || ts_is_func(k)))) return 0;
  ts_map* m = (ts_map*)ts_obj_ptr(mv);
  if (TS_RT_UNLIKELY(m->o.h.kind != TS_KIND_MAP || !m->weak || !m->index)) return 0;
  ts_mapset_probe_inline(m->index, m->index_cap, m->keys, k, ts_ref_hash(k), 1, out);
  return 1;
}
TS_RT_ALWAYS_INLINE tsv ts_weakmap_get_ref(tsv mv, tsv k){
  long i;
  if (TS_RT_LIKELY(ts_weakmap_probe_ref(mv, k, &i))) return i >= 0 ? ts_map_vals((ts_map*)ts_obj_ptr(mv))[i] : TS_UNDEFINED;
  return ts_weakmap_get(mv, k);
}
TS_RT_ALWAYS_INLINE int ts_weakmap_has_ref(tsv mv, tsv k){
  long i;
  if (TS_RT_LIKELY(ts_weakmap_probe_ref(mv, k, &i))) return i >= 0;
  return ts_weakmap_has(mv, k);
}
/* Set.has with a key the program types as a string or as a reference: the
   indexed set's probe in line, and linear-mode empty/bloom misses in line. */
TS_RT_ALWAYS_INLINE int ts_set_probe_str(tsv sv, tsv k, long* out){
  if (TS_RT_UNLIKELY(!ts_is_obj(sv))) return 0;
  ts_set_t* s = (ts_set_t*)ts_obj_ptr(sv);
  if (TS_RT_UNLIKELY(s->o.h.kind != TS_KIND_SET || ts_set_is_weak(s))) return 0;
  if (TS_RT_UNLIKELY(!ts_is_str(k))) return 0;
  if (TS_RT_UNLIKELY(!s->len)){ *out = -1; return 1; }
  uint32_t h = ts_str_hash_fast(k);
  if (s->index_cap){
    ts_mapset_probe_inline(s->index, s->index_cap, s->elems, k, h, 0, out);
    return 1;
  }
  uint32_t b = ts_mapset_bloom32(h);
  if ((s->bloom & b) != b){ *out = -1; return 1; }
  const tsv* elems = s->elems;
  const uint32_t* hashes = ts_set_hashes(s);
  for (uint32_t i = 0, n = s->len; i < n; i++){
    tsv key = elems[i];
    if (key == k || (hashes[i] == h && key != TS_MAPSET_HOLE && ts_mapset_key_eq_fast(key, k))){ *out = (long)i; return 1; }
  }
  *out = -1; return 1;
}
TS_RT_ALWAYS_INLINE int ts_set_probe_ref(tsv sv, tsv k, long* out){
  if (TS_RT_UNLIKELY(!ts_is_obj(sv))) return 0;
  ts_set_t* s = (ts_set_t*)ts_obj_ptr(sv);
  if (TS_RT_UNLIKELY(s->o.h.kind != TS_KIND_SET || ts_set_is_weak(s))) return 0;
  if (TS_RT_UNLIKELY(!(ts_is_obj(k) || ts_is_func(k)))) return 0;
  if (TS_RT_UNLIKELY(g_has_bigint_any) && ts_is_bigint(k)) return 0;   /* (a key by its value: ts_map_probe_ref) */
  if (s->index_cap){
    ts_mapset_probe_inline(s->index, s->index_cap, s->elems, k, ts_ref_hash(k), 1, out);
    return 1;
  }
  if (!s->len){ *out = -1; return 1; }
  uint32_t b = ts_mapset_bloom32(ts_ref_hash(k));
  if ((s->bloom & b) != b){ *out = -1; return 1; }
  for (uint32_t i = 0, n = s->len; i < n; i++){
    if (s->elems[i] == k){ *out = (long)i; return 1; }
  }
  *out = -1; return 1;
}
TS_RT_ALWAYS_INLINE int ts_set_has_str(tsv sv, tsv k){
  long i;
  if (TS_RT_LIKELY(ts_set_probe_str(sv, k, &i))){ TS_RT_STAT_MAPPROBE(i >= 0 ? 11 : 12); return i >= 0; }
  TS_RT_STAT_MAPPROBE(15);
  return ts_set_has(sv, k);
}
TS_RT_ALWAYS_INLINE int ts_set_has_ref(tsv sv, tsv k){
  long i;
  if (TS_RT_LIKELY(ts_set_probe_ref(sv, k, &i))){ TS_RT_STAT_MAPPROBE(i >= 0 ? 13 : 14); return i >= 0; }
  TS_RT_STAT_MAPPROBE(15);
  return ts_set_has(sv, k);
}
TS_RT_ALWAYS_INLINE int ts_map_probe_num(tsv mv, double d, long* out){
  if (TS_RT_UNLIKELY(!ts_is_obj(mv))) return 0;
  ts_map* m = (ts_map*)ts_obj_ptr(mv);
  if (TS_RT_UNLIKELY(m->o.h.kind != TS_KIND_MAP || m->weak)) return 0;
  if (m->is_direct){
    /* a map of small integer keys (node and symbol ids): the key's own value
       indexes it, and any other number is absent (docs/map_direct_index_design.md) */
    if (d >= 0.0 && d < 4294967296.0){
      uint32_t u = (uint32_t)d;
      if ((double)u == d && u < m->index_cap){ uint32_t di = m->index[u]; TS_RT_STAT_MAPPROBE(di ? 0 : 1); *out = di ? (long)(di - 1u) : -1; return 1; }
    }
    TS_RT_STAT_MAPPROBE(1); *out = -1; return 1;
  }
  if (TS_RT_UNLIKELY(!m->index)){
    if (TS_RT_UNLIKELY(!m->len)){ TS_RT_STAT_MAPPROBE(3); *out = -1; return 1; }
    uint32_t b = ts_mapset_bloom32(sv0_hash_num_d(d));
    if ((m->bloom & b) != b){ TS_RT_STAT_MAPPROBE(3); *out = -1; return 1; }
    if (TS_RT_UNLIKELY(d != d)) return 0;
    tsv k = ts_num(TS_RT_UNLIKELY(d == 0) ? 0.0 : d);
    for (uint32_t i = 0, n = m->len; i < n; i++){
      if (m->keys[i] == k){ TS_RT_STAT_MAPPROBE(2); *out = (long)i; return 1; }
    }
    TS_RT_STAT_MAPPROBE(3); *out = -1; return 1;
  }
  tsv k = ts_num(TS_RT_UNLIKELY(d == 0) ? 0.0 : d);
  uint32_t h = sv0_hash_num_d(d);
  uint32_t mask = m->index_cap - 1u, slot = h & mask;
  for (;;){
    uint32_t w = m->index[slot];
    if (w == 0u){ TS_RT_STAT_MAPPROBE(3); *out = -1; return 1; }
    if (TS_RT_LIKELY(w != 1u) && ((w ^ h) & ~mask) == 0u){
      uint32_t di = (w & mask) - 2u;
      if (TS_RT_LIKELY(m->keys[di] == k)){ TS_RT_STAT_MAPPROBE(2); *out = (long)di; return 1; }
      return 0;
    }
    slot = (slot + 1u) & mask;
  }
}
TS_RT_ALWAYS_INLINE tsv ts_map_get_num(tsv mv, double d){
  long i;
  if (TS_RT_LIKELY(ts_map_probe_num(mv, d, &i))) return i >= 0 ? ts_map_vals((ts_map*)ts_obj_ptr(mv))[i] : TS_UNDEFINED;
  TS_RT_STAT_MAPPROBE(4);
  return ts_map_get(mv, ts_num(d));
}
TS_RT_ALWAYS_INLINE int ts_map_has_num(tsv mv, double d){
  long i;
  if (TS_RT_LIKELY(ts_map_probe_num(mv, d, &i))) return i >= 0;
  TS_RT_STAT_MAPPROBE(4);
  return ts_map_has(mv, ts_num(d));
}
TS_RT_ALWAYS_INLINE int ts_set_probe_num(tsv sv, double d, long* out){
  if (TS_RT_UNLIKELY(!ts_is_obj(sv))) return 0;
  ts_set_t* s = (ts_set_t*)ts_obj_ptr(sv);
  if (TS_RT_UNLIKELY(s->o.h.kind != TS_KIND_SET || ts_set_is_weak(s))) return 0;
  if (TS_RT_UNLIKELY(!s->index_cap)){
    if (!s->len){ *out = -1; return 1; }
    uint32_t b = ts_mapset_bloom32(sv0_hash_num_d(d));
    if ((s->bloom & b) != b){ *out = -1; return 1; }
    if (TS_RT_UNLIKELY(d != d)) return 0;
    tsv k = ts_num(d == 0 ? 0.0 : d);
    for (uint32_t i = 0, n = s->len; i < n; i++){
      if (s->elems[i] == k){ *out = (long)i; return 1; }
    }
    *out = -1; return 1;
  }
  tsv k = ts_num(d == 0 ? 0.0 : d);
  uint32_t h = sv0_hash_num_d(d);
  uint32_t mask = s->index_cap - 1u, slot = h & mask;
  for (;;){
    uint32_t w = s->index[slot];
    if (w == 0u){ *out = -1; return 1; }
    if (TS_RT_LIKELY(w != 1u) && ((w ^ h) & ~mask) == 0u){
      uint32_t di = (w & mask) - 2u;
      if (s->elems[di] == k){ *out = (long)di; return 1; }
      return 0;
    }
    slot = (slot + 1u) & mask;
  }
}
TS_RT_ALWAYS_INLINE int ts_set_has_num(tsv sv, double d){
  long i;
  if (TS_RT_LIKELY(ts_set_probe_num(sv, d, &i))) return i >= 0;
  return ts_set_has(sv, ts_num(d));
}
/* Call-free Map/Set pure-try helpers for frameless entry splits: return 1 with *out set on
   fast paths (hit or definite miss), 0 to bail to __full without any external call. */
TS_RT_ALWAYS_INLINE int ts_map_probe_str_pure_try(tsv mv, tsv k, long* out){
  if (TS_RT_UNLIKELY(!ts_is_obj(mv))) return 0;
  ts_map* m = (ts_map*)ts_obj_ptr(mv);
  if (TS_RT_UNLIKELY(m->o.h.kind != TS_KIND_MAP || m->weak)) return 0;
  if (TS_RT_UNLIKELY(!ts_is_str(k))) return 0;
  if (TS_RT_UNLIKELY(m->is_direct) || !m->len){ *out = -1; return 1; }
  uint32_t h;
  if (TS_RT_UNLIKELY(!ts_str_hash_pure_try(k, &h))) return 0;
  if (m->index){
    uint32_t mask = m->index_cap - 1u, slot = h & mask;
    const uint32_t* idx = m->index;
    const tsv* keys = m->keys;
    for (;;){
      uint32_t w = idx[slot];
      if (w == 0u){ *out = -1; return 1; }
      if (TS_RT_LIKELY(w != 1u) && ((w ^ h) & ~mask) == 0u){
        uint32_t di = (w & mask) - 2u;
        tsv key = keys[di];
        if (TS_RT_LIKELY(key == k)){ *out = (long)di; return 1; }
        return 0;
      }
      slot = (slot + 1u) & mask;
    }
  }
  uint32_t b = ts_mapset_bloom32(h);
  if ((m->bloom & b) != b){ *out = -1; return 1; }
  const tsv* keys = m->keys;
  const uint32_t* hashes = ts_map_hashes(m);
  for (uint32_t i = 0, n = m->len; i < n; i++){
    tsv key = keys[i];
    if (key == k){ *out = (long)i; return 1; }
    if (TS_RT_UNLIKELY(hashes[i] == h && key != TS_MAPSET_HOLE)) return 0;
  }
  *out = -1; return 1;
}
TS_RT_ALWAYS_INLINE int ts_set_probe_str_pure_try(tsv sv, tsv k, long* out){
  if (TS_RT_UNLIKELY(!ts_is_obj(sv))) return 0;
  ts_set_t* s = (ts_set_t*)ts_obj_ptr(sv);
  if (TS_RT_UNLIKELY(s->o.h.kind != TS_KIND_SET || ts_set_is_weak(s))) return 0;
  if (TS_RT_UNLIKELY(!ts_is_str(k))) return 0;
  if (TS_RT_UNLIKELY(!s->len)){ *out = -1; return 1; }
  uint32_t h;
  if (TS_RT_UNLIKELY(!ts_str_hash_pure_try(k, &h))) return 0;
  if (s->index_cap){
    uint32_t mask = s->index_cap - 1u, slot = h & mask;
    const uint32_t* idx = s->index;
    const tsv* elems = s->elems;
    for (;;){
      uint32_t w = idx[slot];
      if (w == 0u){ *out = -1; return 1; }
      if (TS_RT_LIKELY(w != 1u) && ((w ^ h) & ~mask) == 0u){
        uint32_t di = (w & mask) - 2u;
        tsv key = elems[di];
        if (TS_RT_LIKELY(key == k)){ *out = (long)di; return 1; }
        return 0;
      }
      slot = (slot + 1u) & mask;
    }
  }
  uint32_t b = ts_mapset_bloom32(h);
  if ((s->bloom & b) != b){ *out = -1; return 1; }
  const tsv* elems = s->elems;
  const uint32_t* hashes = ts_set_hashes(s);
  for (uint32_t i = 0, n = s->len; i < n; i++){
    tsv key = elems[i];
    if (key == k){ *out = (long)i; return 1; }
    if (TS_RT_UNLIKELY(hashes[i] == h && key != TS_MAPSET_HOLE)) return 0;
  }
  *out = -1; return 1;
}
TS_RT_ALWAYS_INLINE int ts_map_get_str_pure_try(tsv mv, tsv k, tsv* out){
  long i;
  if (TS_RT_LIKELY(ts_map_probe_str_pure_try(mv, k, &i))){ *out = i >= 0 ? ts_map_vals((ts_map*)ts_obj_ptr(mv))[i] : TS_UNDEFINED; return 1; }
  return 0;
}
TS_RT_ALWAYS_INLINE int ts_map_has_str_pure_try(tsv mv, tsv k, int* out){
  long i;
  if (TS_RT_LIKELY(ts_map_probe_str_pure_try(mv, k, &i))){ *out = i >= 0; return 1; }
  return 0;
}
TS_RT_ALWAYS_INLINE int ts_map_get_ref_pure_try(tsv mv, tsv k, tsv* out){
  long i;
  if (TS_RT_LIKELY(ts_map_probe_ref(mv, k, &i))){ *out = i >= 0 ? ts_map_vals((ts_map*)ts_obj_ptr(mv))[i] : TS_UNDEFINED; return 1; }
  return 0;
}
TS_RT_ALWAYS_INLINE int ts_map_has_ref_pure_try(tsv mv, tsv k, int* out){
  long i;
  if (TS_RT_LIKELY(ts_map_probe_ref(mv, k, &i))){ *out = i >= 0; return 1; }
  return 0;
}
TS_RT_ALWAYS_INLINE int ts_map_get_num_pure_try(tsv mv, double d, tsv* out){
  long i;
  if (TS_RT_LIKELY(ts_map_probe_num(mv, d, &i))){ *out = i >= 0 ? ts_map_vals((ts_map*)ts_obj_ptr(mv))[i] : TS_UNDEFINED; return 1; }
  return 0;
}
TS_RT_ALWAYS_INLINE int ts_map_has_num_pure_try(tsv mv, double d, int* out){
  long i;
  if (TS_RT_LIKELY(ts_map_probe_num(mv, d, &i))){ *out = i >= 0; return 1; }
  return 0;
}
TS_RT_ALWAYS_INLINE int ts_set_has_str_pure_try(tsv sv, tsv k, int* out){
  long i;
  if (TS_RT_LIKELY(ts_set_probe_str_pure_try(sv, k, &i))){ *out = i >= 0; return 1; }
  return 0;
}
TS_RT_ALWAYS_INLINE int ts_set_has_ref_pure_try(tsv sv, tsv k, int* out){
  long i;
  if (TS_RT_LIKELY(ts_set_probe_ref(sv, k, &i))){ *out = i >= 0; return 1; }
  return 0;
}
TS_RT_ALWAYS_INLINE int ts_set_has_num_pure_try(tsv sv, double d, int* out){
  long i;
  if (TS_RT_LIKELY(ts_set_probe_num(sv, d, &i))){ *out = i >= 0; return 1; }
  return 0;
}
TS_RT_ALWAYS_INLINE int ts_map_size_pure_try(tsv mv, double* out){
  if (TS_RT_UNLIKELY(!ts_is_obj(mv))) return 0;
  ts_map* m = (ts_map*)ts_obj_ptr(mv);
  if (TS_RT_UNLIKELY(m->o.h.kind != TS_KIND_MAP || m->weak)) return 0;
  *out = (double)(m->len - m->tombs);
  return 1;
}
TS_RT_ALWAYS_INLINE int ts_set_size_pure_try(tsv sv, double* out){
  if (TS_RT_UNLIKELY(!ts_is_obj(sv))) return 0;
  ts_set_t* s = (ts_set_t*)ts_obj_ptr(sv);
  if (TS_RT_UNLIKELY(s->o.h.kind != TS_KIND_SET || ts_set_is_weak(s))) return 0;
  *out = (double)(s->len - s->tombs);
  return 1;
}
static inline int ts_ta_no_own_props(const ts_typedarray* t){
  return TS_RT_LIKELY(!t->o.dyn) || t->o.dyn->len == 0;
}
static inline int ts_ta_try_length_u32(tsv v, uint32_t* out){
  if (TS_RT_UNLIKELY(!ts_is_obj(v))) return 0;
  ts_typedarray* t = (ts_typedarray*)ts_obj_ptr(v);
  if (TS_RT_UNLIKELY(t->o.h.kind != TS_KIND_TYPEDARRAY) || TS_RT_UNLIKELY(!ts_ta_no_own_props(t))) return 0;
  *out = t->length;
  return 1;
}
TS_RT_ALWAYS_INLINE int ts_ta_try_length(tsv v, tsv* out){
  uint32_t len;
  if (!ts_ta_try_length_u32(v, &len)) return 0;
  *out = ts_num_nonnan((double)len);
  return 1;
}
/* Element read: the array path allocates nothing; a string receiver builds a
   one-character view, so it runs with the frame linked. */
TS_RT_ALWAYS_INLINE tsv ts_array_get_lazy(tsv arr, int64_t i, ts_frame_hdr* frame, uint32_t nslots){
  if (ts_is_indexed_array_fast(arr) && (uint64_t)i < TS_ARRAY_INDEX_LIMIT) return ts_array_get(arr, (uint32_t)i);
  ts_frame_push(frame, nslots);
  tsv r = ts_array_get_key_i64(arr, i);
  ts_frame_pop(frame);
  return r;
}
static inline tsv ts_array_get_lazy_f64(tsv arr, double d, ts_frame_hdr* frame, uint32_t nslots){
  uint32_t i;
  if (ts_num_array_index(d, &i) && ts_is_indexed_array_fast(arr)) return ts_array_get(arr, i);
  ts_frame_push(frame, nslots);
  tsv r = ts_array_get_key_f64(arr, d);
  ts_frame_pop(frame);
  return r;
}
/* Lazy frames with register homes (docs/lazy_frames_design.md, round 2): the
   fast path of each lazily linked slow path as a test that touches no frame,
   and the slow path as the linked call, out of line (ts_rt.c) so the caller
   needs neither the frame-top address nor a callee-saved register on its
   fast path and can stay a leaf there. The emitter keeps a lazy
   function's reference locals in C locals and fills the frame from them only
   before the linked call, reloading them after. */
TS_RT_ALWAYS_INLINE int ts_get_static_try(tsv obj, ts_key key, uint32_t slot, ts_prop_ic* ic, tsv* out){
  if (TS_RT_LIKELY(TS_TOP16(obj) == TS_SEL_OBJECT)){
    ts_object* o = (ts_object*)ts_obj_ptr(obj);
    if (TS_RT_LIKELY(o->h.kind == TS_KIND_OBJECT && !(o->h.flags & TS_HDR_SIDECAR))){
      const ts_key* ks = g_ts_probe_rkeys + (size_t)ts_obj_shape_id(o) * TS_STATIC_SLOT_LIMIT;
      ts_key e = ks[slot];
      if (TS_RT_LIKELY(e == key)){ TS_RT_STAT_STATIC(get_hit); *out = *ts_obj_slot_ptr_plain(o, slot); return 1; }
      if (e == (key | TS_PROBE_INT_TAG)){ TS_RT_STAT_STATIC(get_hit); *out = ts_int_slot_box(*ts_obj_slot_ptr_plain(o, slot)); return 1; }
      uint32_t ls = ic->entries[0].slot & TS_PIC_SLOT_MASK;   /* the slot the site learned from its first miss */
      if (ls < TS_STATIC_SLOT_LIMIT){
        e = ks[ls];
        if (e == key){ TS_RT_STAT_STATIC(learned); TS_RT_STAT_STATIC(get_hit); *out = *ts_obj_slot_ptr_plain(o, ls); return 1; }
        if (e == (key | TS_PROBE_INT_TAG)){ TS_RT_STAT_STATIC(learned); TS_RT_STAT_STATIC(get_hit); *out = ts_int_slot_box(*ts_obj_slot_ptr_plain(o, ls)); return 1; }
      }
    }
  }
  TS_RT_STAT_STATIC(get_miss); TS_RT_STAT_STATIC_MISS_KEY(g_ts_key_static_get_miss, key); TS_RT_STAT_STATIC_MISS_SLOT(obj, key);
  return 0;
}

TS_RT_ALWAYS_INLINE int ts_get_pic_try(tsv obj, ts_key key, ts_prop_ic* ic, tsv* out){
  return ts_prop_ic_read_inline(obj, key, ic, out);
}
tsv ts_get_linked(tsv obj, ts_key key, ts_prop_ic* ic, ts_frame_hdr* frame, uint32_t nslots);


void ts_set_linked(tsv obj, ts_key key, tsv value, ts_prop_ic* ic, ts_frame_hdr* frame, uint32_t nslots);
/* The hole marker of a sparse array element (never a user-visible value). */
/* TS_ARRAY_HOLE and array_is_hole are defined alongside ts_array above. */
/* The value of a captured binding before its declaration has run (never a user-visible value: docs/tdz_design.md). */
#define TS_TDZ_HOLE TS_BOX(TS_SEL_SHORTSTR, 0x54445A5Au)
/* A hole reads undefined, unless Array.prototype or Object.prototype was given an element (the library that tracks
   it, docs/array_protocol_design.md): the test is on the path of a hole only. */
#if !TS_ISO_MODE
extern int g_proto_elements;
#endif
TS_RT_COLD_CALL tsv ts_array_hole_read(tsv arr, int64_t i);
static inline tsv ts_array_hole_value(tsv arr, int64_t i){ return TS_RT_UNLIKELY(g_proto_elements_any) ? ts_array_hole_read(arr, i) : TS_UNDEFINED; }
/* Element read with the array case in line: a dense slot (below cap: every
   slot in [len, cap) is a hole) that is not a hole is the value, any other
   index of a dense array is undefined (ts_array_get agrees); a sparse array
   (cap 0) reads its side table out of line, as do strings and other
   receivers. */
/* Number keys (docs/array_index_keys_design.md): an array index is an
   integer in [0, 2^32 - 1); any other number is a property key (ToString:
   "-1", "1.5", "4294967295"). An integer key arrives as int64: the
   in-capacity test also rejects negative values and values past the last
   index, and past the capacity a dense array answers undefined only for an
   index. A double key is tested for an index first. The key paths take the
   element path for an index and the dynamic property path otherwise. */
static inline tsv ts_array_get_inline(tsv arr, int64_t i){
#ifdef TSAOT_MEASURE_ARRAY_TRUST
  /* a measurement, unsound: the receiver of an element read taken for an array (docs/receiver_proofs_design.md) */
  if (1){
#else
  if (TS_RT_LIKELY(ts_is_indexed_array_fast(arr))){
#endif
    ts_array* a = (ts_array*)ts_obj_ptr(arr);
    if (TS_RT_HOT_BRANCH((uint64_t)i < a->cap)){ tsv v = a->data[i]; return TS_RT_COLD_BRANCH(array_is_hole(v)) ? ts_array_hole_value(arr, i) : v; }
    if (TS_RT_HOT_BRANCH(!ts_array_sparse(a) && (uint64_t)i < TS_ARRAY_INDEX_LIMIT)) return ts_array_hole_value(arr, i);
  }
  return ts_array_get_key_i64(arr, i);
}
/* The same read of a value the compiler knows for an array (known_array_locals, emit_c.rs: the array a typed
   `for..of` walks, an array literal's local): no test of the receiver, which a loop's length and element reads
   made twice a round. A dictionary array (no capacity) and an index past the elements take the paths
   ts_array_get_inline gives them. */
static inline tsv ts_array_get_known(tsv arr, int64_t i){
  ts_array* a = (ts_array*)ts_obj_ptr(arr);
  if (TS_RT_HOT_BRANCH((uint64_t)i < a->cap)){ tsv v = a->data[i]; return TS_RT_COLD_BRANCH(array_is_hole(v)) ? ts_array_hole_value(arr, i) : v; }
  if (TS_RT_HOT_BRANCH(!ts_array_sparse(a) && (uint64_t)i < TS_ARRAY_INDEX_LIMIT)) return ts_array_hole_value(arr, i);
  return ts_array_get_key_i64(arr, i);
}
static inline uint32_t ts_array_len_known(tsv arr){ return ((ts_array*)ts_obj_ptr(arr))->len; }
static inline tsv ts_array_get_inline_f64(tsv arr, double d){
  uint32_t i;
  if (TS_RT_LIKELY(ts_num_array_index(d, &i))) return ts_array_get_inline(arr, (int64_t)i);
  return ts_array_get_key_f64(arr, d);
}
/* Element store with the dense in-capacity case in line: a plain array (no
   integrity bit: not frozen, sealed or non-extensible) with i below cap stores the slot, extends the length past holes as
   ts_array_set does, and remembers the array when it is old (the young-value
   test and the cards are out of line). Growth, sparse arrays, frozen arrays
   and other receivers (typed arrays among them) take ts_array_set. */
TS_RT_SLOW_CALL void ts_array_remember(ts_array* a, uint32_t index, tsv value);
/* An old array's store (the remembered-set barrier, docs/remembered_slots_design.md): nothing to do
   when the array is remembered and the slot's 64-element card is already dirty, since the next
   young collection scans the card whatever the value; otherwise the out-of-line half. */
#define TS_CONTAINER_CARD_SHIFT 6u
static inline void ts_array_remember_inline(ts_array* a, uint32_t u, tsv v){
  if (TS_RT_LIKELY(!ts_hdr_is_old(&a->o.h))) return;
  if (a->o.h.flags & TS_HDR_REMEMBERED){
    if (ts_kw_spare(&a->o.h) & TS_ARRAY_DIRTY_ALL) return;
    if (a->data != a->inline_data){
      uint32_t card = u >> TS_CONTAINER_CARD_SHIFT;
      uint64_t r = a->inline_data[0];
      uint32_t first = (uint32_t)r, end = (uint32_t)(r >> 32);
      if (card >= first && card < end) return;
    }
  }
  /* a value that is no young cell is nothing to remember (a number, undefined, an old cell): the test the
     out-of-line half starts with, made here, as a field's barrier makes it (ts_write_barrier_hdr). Most
     stores into an old array that reach this line are such: the call returned at once (1.1% of tsc-ts's
     check in the call and its return, Session 372). */
  if (!ts_is_heap_ref(v)) return;
  uint64_t vp = ts_payload(v);
  if (!vp || !ts_hdr_barrier_young((const ts_gc_header*)(uintptr_t)vp)) return;
  ts_array_remember(a, u, v);
}
static inline void ts_array_set_inline(tsv arr, int64_t i, tsv v){
  if (TS_RT_HOT_BRANCH(ts_is_indexed_array_fast(arr))){
    ts_array* a = (ts_array*)ts_obj_ptr(arr);
    if (TS_RT_LIKELY((uint64_t)i < a->cap && ts_obj_integrity((ts_object*)a) == 0u)){
      uint32_t u = (uint32_t)i;
      a->data[u] = v;
      if (TS_RT_UNLIKELY(u >= a->len)) a->len = u + 1u;
      ts_array_remember_inline(a, u, v);
      return;
    }
  }
  ts_array_set_key_i64(arr, i, v);
}
/* arr.push(v) with the dense in-capacity case in line: a plain array (not
   frozen) with room stores the slot at len and remembers the array when it is
   old; growth, frozen arrays and other receivers take ts_array_push, which has
   the complete semantics (a typed array or a non-array receiver is ignored
   there as before). */
static inline void ts_array_push_inline(tsv arr, tsv v){
  if (TS_RT_HOT_BRANCH(ts_is_indexed_array_fast(arr))){
    ts_array* a = (ts_array*)ts_obj_ptr(arr);
    uint32_t u = a->len;
    if (TS_RT_LIKELY(u < a->cap && ts_obj_integrity((ts_object*)a) == 0u)){
      a->data[u] = v;
      a->len = u + 1u;
      ts_array_remember_inline(a, u, v);
      return;
    }
  }
  ts_array_push(arr, v);
}
/* The store and the push of a value the compiler knows for an array (as ts_array_get_known). */
static inline void ts_array_set_known(tsv arr, int64_t i, tsv v){
  ts_array* a = (ts_array*)ts_obj_ptr(arr);
  if (TS_RT_LIKELY((uint64_t)i < a->cap && ts_obj_integrity((ts_object*)a) == 0u)){
    uint32_t u = (uint32_t)i;
    a->data[u] = v;
    if (TS_RT_UNLIKELY(u >= a->len)) a->len = u + 1u;
    ts_array_remember_inline(a, u, v);
    return;
  }
  ts_array_set_key_i64(arr, i, v);
}
static inline void ts_array_push_known(tsv arr, tsv v){
  ts_array* a = (ts_array*)ts_obj_ptr(arr);
  uint32_t u = a->len;
  if (TS_RT_LIKELY(u < a->cap && ts_obj_integrity((ts_object*)a) == 0u)){
    a->data[u] = v;
    a->len = u + 1u;
    ts_array_remember_inline(a, u, v);
    return;
  }
  ts_array_push(arr, v);
}
/* The accesses of a value the program's array fields make an array, undefined or null (emit_c.rs, "Array
   fields"): the object test, whose failing side does not return, and the known access. What fails the test
   is undefined or null, and the failing side does what the tested access does with it, which throws; for
   any other value, which the proof says cannot stand there, a TypeError of its own. */
TS_RT_NORETURN void ts_array_maybe_len_failed(tsv v);
TS_RT_NORETURN void ts_array_maybe_get_failed(tsv v, int64_t i);
TS_RT_NORETURN void ts_array_maybe_set_failed(tsv v, int64_t i, tsv x);
TS_RT_NORETURN void ts_array_maybe_push_failed(tsv v, tsv x);
static inline uint32_t ts_array_len_maybe(tsv arr){
  if (TS_RT_UNLIKELY(!ts_is_obj(arr))) ts_array_maybe_len_failed(arr);
  return ((ts_array*)ts_obj_ptr(arr))->len;
}
static inline tsv ts_array_get_maybe(tsv arr, int64_t i){
  if (TS_RT_UNLIKELY(!ts_is_obj(arr))) ts_array_maybe_get_failed(arr, i);
  return ts_array_get_known(arr, i);
}
static inline void ts_array_set_maybe(tsv arr, int64_t i, tsv v){
  if (TS_RT_UNLIKELY(!ts_is_obj(arr))) ts_array_maybe_set_failed(arr, i, v);
  ts_array_set_known(arr, i, v);
}
static inline void ts_array_push_maybe(tsv arr, tsv v){
  if (TS_RT_UNLIKELY(!ts_is_obj(arr))) ts_array_maybe_push_failed(arr, v);
  ts_array_push_known(arr, v);
}
/* `arr.length = n` in line where it only drops elements: a dense array that nothing protects (not frozen or
   sealed, no read-only length, no table) and a number that is an integer no greater than the length. The
   dropped slots become holes ([len, cap) holds holes). Returns 0 for anything else, which is the generic
   store's: another receiver, a longer length, a value to convert or to refuse. The store by name went
   through the property cache and missed it at every call (an array's `length` is no slot): a list emptied
   for its next use (`list.length = 0`) paid a hundred instructions for one store. */
static inline int ts_array_set_length_try(tsv arr, tsv val){
  if (TS_RT_LIKELY(ts_is_indexed_array_fast(arr)) && TS_RT_LIKELY(ts_is_num(val))){
    ts_array* a = (ts_array*)ts_obj_ptr(arr);
    double d = ts_to_num(val);
    uint32_t old = a->len;
    if (TS_RT_LIKELY(!(ts_kw_spare(&a->o.h) & (TS_ARRAY_SPARSE_MASK | TS_ARRAY_LENGTH_READONLY)) && ts_obj_integrity((ts_object*)a) == 0u
                     && d >= 0.0 && d <= (double)old)){
      uint32_t n = (uint32_t)d;
      if (TS_RT_LIKELY((double)n == d)){
        for (uint32_t i = n; i < old; i++) a->data[i] = TS_ARRAY_HOLE;
        a->len = n;
        return 1;
      }
    }
  }
  return 0;
}
static inline int ts_array_search_by_bits_fast(tsv v){
  /* Objects (excluding BigInts), functions, booleans, null: unique bit equality, never match a hole. */
  if (TS_RT_LIKELY(ts_is_obj(v))) return !(TS_RT_UNLIKELY(g_has_bigint_any) && ts_is_bigint(v));
  return ts_is_func(v) || ts_is_bool(v) || ts_is_null(v);
}
static inline int ts_array_includes_fast(tsv arr, tsv v){
  if (TS_RT_LIKELY(!g_proto_elements_any && ts_is_indexed_array_fast(arr) && ts_array_search_by_bits_fast(v))){
    const ts_array* a = (const ts_array*)ts_obj_ptr(arr);
    if (TS_RT_LIKELY(ts_array_sparse(a) == 0)){
      const tsv* d = a->data;
      uint32_t n = a->len;
      for (uint32_t i = 0; i < n; i++) if (d[i] == v) return 1;
      return 0;
    }
  }
  return ts_array_includes(arr, v, 0.0, 0);
}
static inline double ts_array_indexof_fast(tsv arr, tsv v){
  if (TS_RT_LIKELY(!g_proto_elements_any && ts_is_indexed_array_fast(arr) && ts_array_search_by_bits_fast(v))){
    const ts_array* a = (const ts_array*)ts_obj_ptr(arr);
    if (TS_RT_LIKELY(ts_array_sparse(a) == 0)){
      const tsv* d = a->data;
      uint32_t n = a->len;
      for (uint32_t i = 0; i < n; i++) if (TS_RT_UNLIKELY(d[i] == v)) return (double)i;
      return -1.0;
    }
  }
  return ts_array_indexof(arr, v, 0.0, 0);
}
static inline void ts_array_set_inline_f64(tsv arr, double d, tsv v){
  uint32_t i;
  if (TS_RT_LIKELY(ts_num_array_index(d, &i))){ ts_array_set_inline(arr, (int64_t)i, v); return; }
  ts_array_set_key_f64(arr, d, v);
}
/* for..of over a value its type does not classify (docs/array_iterators_design.md):
   ts_forof_open returns an array (walked by index here, in line) or an
   iterator; ts_forof_next returns the next element or TS_ITER_DONE (a marker
   no user value can be: selector 0xFFFE is internal, like the array hole). */
#define TS_ITER_DONE TS_BOX(TS_SEL_SHORTSTR, 0x444F4E45u)
/* ToPropertyKey of a key an assignment reads and writes through (`o[k] += v`, `o[k]++`): an object's conversion runs
   the program's code, so it is made once, at the read; a primitive's is left where it is. */
void ts_entry_result(tsv r);   /* the entry module's evaluation result (a top-level await's promise) */
tsv ts_property_key_value(tsv v);
tsv ts_property_key_once_slow(tsv base, tsv k);   /* the base's RequireObjectCoercible first: GetValue's ToObject */
static inline tsv ts_property_key_once(tsv base, tsv k){ return (ts_is_obj(k) && !ts_is_prim_cell(k)) || ts_is_func(k) ? ts_property_key_once_slow(base, k) : k; }
/* What a derived dynamic class's constructor answers for a `return` of a primitive other than undefined: the
   construction throws the TypeError once the constructor has completed (ts_construct), past its own catches. */
#define TS_DYN_BAD_RETURN TS_BOX(TS_SEL_SHORTSTR, 0x44524554u)
/* String accumulators (docs/string_accumulators_design.md): a private buffer
   string a local appends into; each function also accepts an ordinary string. */
tsv ts_sb_new(tsv init);
tsv ts_sb_append(tsv sb, tsv e);
tsv ts_sb_append_i64(tsv sb, int64_t e);
tsv ts_sb_append_range(tsv sb, tsv s, uint32_t start, uint32_t end);
double ts_sb_len(tsv sb);
tsv ts_sb_finish(tsv sb);
tsv ts_forof_open(tsv v);
tsv ts_forof_open_limit(tsv v, double limit);
tsv ts_iter_next_method(tsv iter, ts_key nmk);
tsv ts_iter_close(tsv iter, ts_key rmk);
tsv ts_iter_throw(tsv iter, ts_key tmk, tsv exc);
tsv ts_iter_get_method(tsv iter, const char* name, ts_key mk);
tsv ts_iter_invoke(tsv method, tsv iter, tsv arg);
void ts_iter_check_result(tsv r);
int ts_coro_resume_kind(tsv cv);
void ts_yield_element_refuse(tsv cv);
tsv ts_forof_next_slow(tsv it, tsv next_method);
tsv ts_forof_skip_slow(tsv it, tsv next_method);
/* An array needs no opening; the three tests of a pattern over one fold into one. */
#if !TS_ISO_MODE
extern int g_array_iter_patched;   /* Array.prototype[Symbol.iterator] replaced or deleted */
#endif
static inline int ts_forof_plain_array(tsv v){
  if (!ts_is_indexed_array_fast(v) || g_array_iter_patched_any) return 0;
  return !(ts_shape_ext(&(((const ts_array*)ts_obj_ptr(v))->o)));
}
static inline tsv ts_forof_open_inline(tsv v){ return ts_forof_plain_array(v) ? v : ts_forof_open(v); }
static inline tsv ts_forof_open_limit_inline(tsv v, double limit){ return ts_forof_plain_array(v) ? v : ts_forof_open_limit(v, limit); }
/* The next method of what ts_forof_open returned, read once per loop (GetIterator's record). */
static inline tsv ts_forof_method(tsv it, ts_key nmk){
  return ts_is_indexed_array_fast(it) ? TS_UNDEFINED : ts_iter_next_method(it, nmk);
}
static inline tsv ts_forof_next(tsv it, double idx, tsv next_method){
  if (ts_is_indexed_array_fast(it)){
    uint32_t i = (uint32_t)idx;
    if (i >= ((ts_array*)ts_obj_ptr(it))->len) return TS_ITER_DONE;
    return ts_array_get_inline(it, i);
  }
  return ts_forof_next_slow(it, next_method);
}
/* A pattern's elision: ts_forof_next without the element (undefined for "not done"). */
static inline tsv ts_forof_skip(tsv it, double idx, tsv next_method){
  if (ts_is_indexed_array_fast(it)) return (uint32_t)idx >= ((ts_array*)ts_obj_ptr(it))->len ? TS_ITER_DONE : TS_UNDEFINED;
  return ts_forof_skip_slow(it, next_method);
}
/* IteratorClose of a value an array pattern left open; an array has none to close. */
static inline tsv ts_forof_close(tsv it, ts_key rmk){
  return ts_is_indexed_array_fast(it) ? TS_UNDEFINED : ts_iter_close(it, rmk);
}
/* A `for..of` loop over such a value is on the runtime's list of open loops while it runs, unless it walks an array
   (docs/array_iterators_design.md "A loop left by a throw"): a throw that leaves it closes its iterator. */
tsv ts_forof_open_loop(tsv v, ts_key rmk);
tsv ts_forof_next_loop_slow(tsv it, tsv next_method);
tsv ts_forof_leave_loop(tsv it);
static inline tsv ts_forof_open_loop_inline(tsv v, ts_key rmk){ return ts_forof_plain_array(v) ? v : ts_forof_open_loop(v, rmk); }
static inline tsv ts_forof_next_loop(tsv it, double idx, tsv next_method){
  if (ts_is_indexed_array_fast(it)){
    uint32_t i = (uint32_t)idx;
    if (i >= ((ts_array*)ts_obj_ptr(it))->len) return TS_ITER_DONE;
    return ts_array_get_inline(it, i);
  }
  return ts_forof_next_loop_slow(it, next_method);
}
/* Behind the loop, with the element it had last (the done marker: the iterator ended, nothing is open), and before a jump
   that goes further, with undefined. */
static inline tsv ts_forof_leave(tsv it, tsv elem){
  return ts_is_indexed_array_fast(it) || elem == TS_ITER_DONE ? TS_UNDEFINED : ts_forof_leave_loop(it);
}
static inline int ts_array_get_inline_try(tsv arr, int64_t i, tsv* out){
  if (TS_RT_HOT_BRANCH(ts_is_indexed_array_fast(arr))){
    ts_array* a = (ts_array*)ts_obj_ptr(arr);
    if (TS_RT_HOT_BRANCH((uint64_t)i < a->cap)){ tsv v = a->data[i]; *out = TS_RT_COLD_BRANCH(array_is_hole(v)) ? ts_array_hole_value(arr, i) : v; return 1; }
    if (TS_RT_HOT_BRANCH(!ts_array_sparse(a) && (uint64_t)i < TS_ARRAY_INDEX_LIMIT)){ *out = ts_array_hole_value(arr, i); return 1; }
  }
  return 0;
}
/* Pure, call-free array element read for frameless entries: never walks prototype elements or allocates.
   Kept minimal (dense in-bounds non-hole fast path) so clang inlines it at every entry site without
   introducing a call that defeats framelessness. */
static inline int ts_array_get_pure_try(tsv arr, int64_t i, tsv* out){
  if (TS_RT_LIKELY(ts_is_indexed_array_fast(arr))){
    ts_array* a = (ts_array*)ts_obj_ptr(arr);
    if (TS_RT_LIKELY((uint64_t)i < a->cap)){
      tsv v = a->data[i];
      if (TS_RT_LIKELY(!array_is_hole(v))){ *out = v; return 1; }
    }
  }
  return 0;
}
static inline int ts_array_get_known_pure_try(tsv arr, int64_t i, tsv* out){
  ts_array* a = (ts_array*)ts_obj_ptr(arr);
  if (TS_RT_LIKELY((uint64_t)i < a->cap)){
    tsv v = a->data[i];
    if (TS_RT_LIKELY(!array_is_hole(v))){ *out = v; return 1; }
  }
  return 0;
}
static inline int ts_array_get_try(tsv arr, int64_t i, tsv* out){
  if (ts_is_indexed_array_fast(arr) && (uint64_t)i < TS_ARRAY_INDEX_LIMIT){ *out = ts_array_get(arr, (uint32_t)i); return 1; }
  return 0;
}
static inline int ts_array_get_inline_try_f64(tsv arr, double d, tsv* out){
  uint32_t i;
  return ts_num_array_index(d, &i) && ts_array_get_inline_try(arr, (int64_t)i, out);
}
static inline int ts_array_get_try_f64(tsv arr, double d, tsv* out){
  uint32_t i;
  return ts_num_array_index(d, &i) && ts_array_get_try(arr, (int64_t)i, out);
}
tsv ts_array_get_linked(tsv arr, int64_t i, ts_frame_hdr* frame, uint32_t nslots);
tsv ts_array_get_linked_f64(tsv arr, double d, ts_frame_hdr* frame, uint32_t nslots);
static inline tsv ts_array_get_inline_lazy(tsv arr, int64_t i, ts_frame_hdr* frame, uint32_t nslots){
  if (TS_RT_HOT_BRANCH(ts_is_indexed_array_fast(arr))){
    ts_array* a = (ts_array*)ts_obj_ptr(arr);
    if (TS_RT_HOT_BRANCH((uint64_t)i < a->cap)){ tsv v = a->data[i]; if (TS_RT_LIKELY(!array_is_hole(v) || !g_proto_elements_any)) return TS_RT_COLD_BRANCH(array_is_hole(v)) ? TS_UNDEFINED : v; }
    else if (TS_RT_HOT_BRANCH(!ts_array_sparse(a) && (uint64_t)i < TS_ARRAY_INDEX_LIMIT && !g_proto_elements_any)) return TS_UNDEFINED;
  }
  ts_frame_push(frame, nslots);
  tsv r = ts_array_get_key_i64(arr, i);
  ts_frame_pop(frame);
  return r;
}
static inline tsv ts_array_get_inline_lazy_f64(tsv arr, double d, ts_frame_hdr* frame, uint32_t nslots){
  uint32_t i;
  if (TS_RT_LIKELY(ts_num_array_index(d, &i))) return ts_array_get_inline_lazy(arr, (int64_t)i, frame, nslots);
  ts_frame_push(frame, nslots);
  tsv r = ts_array_get_key_f64(arr, d);
  ts_frame_pop(frame);
  return r;
}
/* The key id of a string value in line: a heap string that cached it (TS_STR_FLAG_KEY: a flat
   string's offset word, set by the out-of-line path on its first use as a key) or an immediate
   short string in the short-key table (ts_rt.c ts_key_from_value_slow fills it); 0 when the
   out-of-line path must intern. */
#define TS_SHORT_KEY_CACHE_LOG2 10u
struct ts_short_key_entry { tsv s; uint32_t key1; };
#if !TS_ISO_MODE
extern struct ts_short_key_entry g_ts_short_key_cache[1u << TS_SHORT_KEY_CACHE_LOG2];
#endif
TS_RT_ALWAYS_INLINE int ts_key_of_string_inline(tsv keyv, ts_key* out){
  if (ts_is_heap_str(keyv)){
    const ts_string* x = ts_str_ptr_typed(keyv);
    if (x->flags & TS_STR_FLAG_KEY){ *out = x->offset; return 1; }
    return 0;
  }
  if (ts_is_short_str(keyv)){
    const struct ts_short_key_entry* e = &g_ts_short_key_cache[(uint32_t)(((uint64_t)keyv * 0x9E3779B97F4A7C15ull) >> (64u - TS_SHORT_KEY_CACHE_LOG2))];
    if (e->s == keyv && e->key1){ *out = e->key1 - 1u; return 1; }
  }
  return 0;
}
/* The probe of a dynamic-key site (`obj[key]`, the key a value): an entry answers only for its own
   key and shape. The fixed probe above takes a shape match as the answer for the site's one key,
   which a site whose keys vary (hono's `matchers[method]`, a trie's `children[part]`) has not:
   entry 0 filled for one key would answer another key's read with its slot. */
TS_RT_ALWAYS_INLINE tsv* ts_prop_ic_probe_dyn_inline(tsv obj, ts_key key, ts_prop_ic* ic, uint8_t* flags){
  if (!ic || ic->megamorphic) return NULL;
  ts_object* o = (ts_object*)ts_obj_ptr(obj);
  if (o->h.kind != TS_KIND_OBJECT || (o->h.flags & TS_HDR_SIDECAR) || ts_obj_shape_id(o) == TS_SHAPE_NONE) return NULL;
  for (uint32_t i = 0; i < TS_PROP_IC_SIZE; i++){
    const ts_prop_ic_entry* e = &ic->entries[i];
    if (ic->keys[i] == key && e->shape == ts_shape_word(o)){ *flags = (uint8_t)(e->slot >> TS_PIC_FLAGS_SHIFT); return ts_obj_slot_ptr_plain(o, e->slot & TS_PIC_SLOT_MASK); }
  }
  return NULL;
}
/* obj[key] at a site with an inline cache: a megamorphic site reads without the caches; an object
   receiver with a string key whose id is at hand (a request's method or path: hono's
   `matchers[method]`) is the static-key inline read with the site's cache, as the out-of-line
   path would resolve it; the rest (numbers, symbols, strings to intern, primitives, null) out of
   line. */
TS_RT_ALWAYS_INLINE tsv ts_get_dyn_pic_checked_inline(
    tsv obj, tsv key, ts_prop_ic* ic){
  ts_key k;
  if (ic && ic->megamorphic){
    TS_RT_STAT_PIC_GET_CALL();
    /* the plain lookup at once for an object and a string key at hand (the route map's miss) */
    if (TS_TOP16(obj) == TS_SEL_OBJECT && ts_key_of_string_inline(key, &k)) return ts_get(obj, k);
    return ts_get_dyn_checked(obj, key);
  }
  if (TS_TOP16(obj) == TS_SEL_OBJECT && ts_key_of_string_inline(key, &k)){
    uint8_t flags = 0;
    tsv* p = ts_prop_ic_probe_dyn_inline(obj, k, ic, &flags);
    if (p && !(flags & TS_PROP_ACCESSOR)) return (flags & TS_PROP_INT32) ? ts_int_slot_box(*p) : *p;
    return ts_get_pic_checked(obj, k, ic);
  }
  return ts_get_dyn_pic_checked(obj, key, ic);
}
TS_RT_ALWAYS_INLINE void ts_set_dyn_pic_inline(
    tsv obj, tsv key, tsv value, ts_prop_ic* ic){
  if (ic && ic->megamorphic){
    TS_RT_STAT_PIC_SET_CALL();
    ts_set_dyn(obj, key, value);
    return;
  }
  ts_set_dyn_pic(obj, key, value, ic);
}
void ts_gc_unroot(int n);

#endif

/* exceptions (try/catch via setjmp/longjmp) */
typedef struct ts_handler {
  jmp_buf buf;
  int gc_root_len;
  ts_frame_hdr* frame_top;
  struct ts_handler* prev;
  void* extbuf;
  int open_loops;      /* the loops that were open when it was pushed (ts_forof_open_loop) */
  struct json_out* json_out;   /* the JSON texts that were being written then (json_write.c) */
#ifdef TSAOT_STACK_CHECK
  uint64_t sc_act; /* the activation that pushed it (docs/stack_check_design.md) */
#endif
} ts_handler;
#ifdef TSAOT_STACK_CHECK
/* Stack check: Stack objects in a quarantine, dead after their activation. */
typedef struct { uint64_t id, prev; } ts_sc_act;
ts_sc_act ts_sc_enter(void);
void ts_sc_leave(ts_sc_act* a);
void* ts_sc_alloc(size_t size, uint32_t site, const char* fn);
void* ts_sc_alloc_raw(size_t size, uint32_t site, const char* fn);
unsigned long long ts_sc_report_count(void);
#define TS_SC_ACTIVATION ts_sc_act _sc_act __attribute__((cleanup(ts_sc_leave))) = ts_sc_enter(); (void)_sc_act
#endif
int         ts_gc_root_depth(void);
void        ts_gc_set_root_depth(int n);
ts_handler* ts_eh_push(void);
void        ts_eh_push_coro(void* extbuf);
void        ts_eh_pop(void);
TS_RT_NORETURN void        ts_throw(tsv v);
TS_RT_NORETURN void        ts_throw_range_error_msg(const char* msg);
TS_RT_NORETURN void        ts_throw_type_error_msg(const char* msg);
TS_RT_NORETURN void ts_throw_incompatible(const char* method, tsv v);   /* "Method ... called on incompatible receiver ..." */
TS_RT_NORETURN void        ts_throw_eval_error_msg(const char* msg);
tsv         ts_arguments_array(const tsv* args, uint32_t n);
tsv         ts_callback_with_this(tsv cb, tsv thisArg); /* arr.forEach(fn, ctx): fn bound to ctx */
TS_RT_NORETURN void        ts_throw_syntax_error_msg(const char* msg);
tsv         ts_current_exception(void);
void        g_exception_set(tsv v);
int         ts_handlers_count(void);

/* Proxy: wraps a target + handler. It does NOT embed ts_obj_common — every
   property/call/construct operation is intercepted early in ts_get/ts_set/...
   and dispatched to the handler's traps. Its class and shape words stay zero
   (ts_obj_common's note). */
typedef struct ts_proxy {
  ts_gc_header h;
  uint32_t shape, kw_zero;
  tsv target;
  tsv handler;
  uint8_t revoked;
  tsv priv;
} ts_proxy;
_Static_assert(TS_CELL_ZERO_WORDS(ts_proxy), "a Proxy answers the class and shape words with zero");
tsv ts_proxy_new(tsv target, tsv handler);
tsv ts_proxy_revocable(tsv target, tsv handler);
tsv ts_proxy_ctor_value(void);
tsv ts_import_unknown(tsv spec);
tsv ts_import_bundled(tsv record, tsv options);
tsv ts_import_select(tsv spec, tsv options, tsv specs, tsv records);
tsv ts_import_source(tsv spec, tsv known, tsv dir);
tsv ts_class_static_key(tsv key);
tsv ts_mark_module_namespace(tsv obj);
tsv ts_import_register(tsv record, tsv ns, tsv init, tsv deps, tsv tla, tsv root);
tsv ts_import_start(tsv record);
tsv ts_import_evaluation(tsv record);
tsv ts_import_failed(tsv record, tsv message);
tsv ts_proxy_revoke_thunk(tsv* args, int n);
/* Promise + coroutine frame (async/await) */
typedef struct ts_promise {
  ts_obj_common o;           /* the common header: a promise takes properties as any object (Node's
                                promisified exec's `.child`, hono's css helper) and has Promise.prototype */
  int state;                 /* 0 pending, 1 fulfilled, 2 rejected */
  tsv value;
  tsv waiter0;               /* the first waiter, in the cell (most promises have one) */
  tsv* waiters;              /* the second and later: waiters[i - 1] is waiter i (malloc'd) */
  int nwait, capwait;        /* nwait counts waiter0 too; capwait is the array's */
  int comb_remaining;        /* Promise.all: inputs not yet fulfilled (0 otherwise) */
  int unhandled_slot;        /* its index + 1 in the unhandled-rejection list, 0 when not listed */
  tsv comb_results;          /* Promise.all: the results array (TS_UNDEFINED otherwise) */
} ts_promise;
typedef struct ts_asyncgen_req {
  tsv promise;
  tsv value;
  int kind;                  /* 0 next, 1 throw, 2 return */
  int value_awaited;         /* async-generator return argument was unwrapped */
  struct ts_asyncgen_req* next;
} ts_asyncgen_req;
enum {
  TS_GEN_SUSPENDED_START = 0,
  TS_GEN_SUSPENDED_YIELD = 1,
  TS_GEN_EXECUTING = 2,
  TS_GEN_COMPLETED = 3
};
#define TS_CORO_EH_INLINE 2   /* the in-frame handler and finally slots; deeper nesting grows them (ts_coro_eh_push_slot) */
typedef struct ts_coro {
  ts_gc_header h;
  uint32_t shape, kw_zero;   /* zero (ts_obj_common's note): a generator object is a program's value */
  int state;
  int rejected;
  tsv (*resume)(tsv);
  tsv result;                /* awaited value (async) / value sent into .next() (gen) */
  tsv ret;
  tsv async_ctx;             /* the asynchronous context captured when this continuation was registered on a promise (docs/async_context_design.md) */
  int ctx_captured;          /* async_ctx holds a capture for the next resume (one-shot): a resume nobody registered, a generator's next(), keeps the caller's context */
  size_t frame_size;         /* total bytes of the enclosing frame (for GC scan) */
  int nvals;                 /* tsv locals leading the frame, scanned precisely;
                                -1 = scan the frame conservatively (ts_coro_alloc_v) */
  tsv yielded;               /* generator: value produced by the current yield */
  int yield_raw;             /* generator: `yielded` is a yield*'s inner result object, handed on as it stands */
  tsv iter_result;           /* generator: the {value, done} the iteration drivers reuse (ts_iter_step_with) */
  int done;                  /* generator: 1 when the body has completed */
  int gen_status;            /* generator protocol lifecycle (TS_GEN_*) */
  int is_asyncgen;
  int ag_running;
  ts_asyncgen_req* ag_head;
  ts_asyncgen_req* ag_tail;
  /* The landing pads of a resume (the shared try buffer, the async catch-all) are jmp_bufs on the
     resume function's own stack, armed on every entry and popped before every suspension (emit_c
     emit_sm_resume_body); they had been two 192-byte fields of every frame (yaml's lexer creates a
     generator per delegated yield*: 13.6 M frames, 30 GB). */
  int eh_top;                /* number of active coroutine try handlers */
  int eh_capacity;
  int* eh_catch_state;        /* catch-label id per handler (innermost = top-1) */
  int* eh_gc_depth;           /* GC root depth snapshot per handler */
  int eh_catch_inline[TS_CORO_EH_INLINE];
  int eh_gc_inline[TS_CORO_EH_INLINE];
  int fin_capacity;
  int* fin_pending;           /* completion kind 0 normal/1 throw/2 return/3 break/4 continue */
  tsv* fin_exc;               /* saved exception (throw) or return value */
  int* fin_tgt;               /* target loop label id for break/continue */
  int fin_pending_inline[TS_CORO_EH_INLINE];
  tsv fin_exc_inline[TS_CORO_EH_INLINE];
  int fin_tgt_inline[TS_CORO_EH_INLINE];
  int fin_top;               /* active finally-pending slots */
} ts_coro;
_Static_assert(TS_CELL_ZERO_WORDS(ts_coro), "a coroutine answers the class and shape words with zero");
int         ts_coro_eh_push_slot(ts_coro* c);
int         ts_coro_fin_push_slot(ts_coro* c);
/* Promise/Coro handle APIs are the primary runtime boundary. */
tsv         ts_promise_new_v(void);
void        ts_promise_settle_v(tsv pv, tsv v, int rejected);
void        ts_promise_resolve_v(tsv pv, tsv v);
void        ts_promise_reject_v(tsv pv, tsv v);
tsv         ts_promise_resolved(tsv v);
tsv         ts_promise_rejected(tsv v);
tsv         ts_promise_all(tsv arr);
tsv         ts_promise_race(tsv arr);
tsv         ts_promise_allsettled(tsv arr);
tsv         ts_promise_any(tsv arr);
tsv         ts_promise_then(tsv pv, tsv on_f, tsv on_r);
tsv         ts_promise_catch(tsv pv, tsv on_r);
tsv         ts_promise_finally(tsv pv, tsv on_fin);
tsv         ts_promise_new_executor(tsv executor);
void        ts_await_register_v(tsv pv, tsv cv);
tsv         ts_coro_new_v(tsv (*resume)(tsv));
tsv         ts_coro_alloc_v(size_t size, tsv (*resume)(tsv));
/* The frame's first nvals words after the header are its tsv locals, and the
   rest holds no reference (docs/gc_v2_design.md §6.5 step 2b). */
tsv         ts_coro_alloc_vn(size_t size, tsv (*resume)(tsv), uint32_t nvals);
tsv         ts_coro_alloc_gen_v(size_t size, tsv (*resume)(tsv));            /* a sync generator's frame: no promise */
tsv         ts_coro_alloc_gen_vn(size_t size, tsv (*resume)(tsv), uint32_t nvals);
void        ts_coro_resume_v(tsv cv);
void        ts_run_event_loop(void);

/* fetch (async HTTP) */
tsv ts_fetch(tsv urlv, tsv opts);
tsv ts_response_text(tsv resp);
tsv ts_response_json(tsv resp);
tsv ts_headers_new(tsv init);
void ts_headers_make_immutable(tsv headers);
tsv ts_headers_get(tsv headers, tsv namev);
int ts_headers_has(tsv headers, tsv namev);
tsv ts_headers_keys(tsv headers);
tsv ts_headers_values(tsv headers);
tsv ts_headers_entries(tsv headers);
tsv ts_headers_append(tsv headers, tsv namev, tsv valuev);
tsv ts_headers_set(tsv headers, tsv namev, tsv valuev);
tsv ts_headers_delete(tsv headers, tsv namev);
tsv ts_abort_controller_new(void);
tsv ts_abort_signal_new(int aborted);
tsv ts_abort_signal_timeout(tsv msv);
int ts_abort_signal_is_aborted(tsv signal);
tsv ts_abort_signal_reason(tsv signal);
tsv ts_abort_controller_abort(tsv controller);
tsv ts_abort_controller_abort_reason(tsv controller, tsv reason);
tsv ts_abortcontrollerproto_abort(tsv* a, int n);

/* generators */
tsv ts_gen_new_v(tsv cv);
tsv ts_gen_new_fn(tsv cv, uint32_t fnid);   /* a generator of the function `fnid` */
tsv ts_set_fn_kind(tsv fv, int kind, uint32_t fnid);   /* a generator or async function boxed as a value */
tsv ts_gen_next(tsv genobj, tsv sent);
/* calls the types say are a generator's: the value's own methods, when it has any */
tsv ts_gen_next_site(tsv genobj, tsv sent);
tsv ts_gen_throw_site(tsv genobj, tsv exc);
tsv ts_gen_return_site(tsv genobj, tsv val);
tsv ts_asyncgen_call_site(tsv genobj, tsv v, int kind);   /* kind: 0 next, 1 throw, 2 return */
tsv ts_gen_step(tsv genobj, tsv sent);   /* a driver's step: the coroutine's own result object (emit_c generator.step) */
tsv ts_asyncgen_next(tsv genobj, tsv sent);
tsv ts_iter_step_fresh(tsv iter, tsv next_method, tsv sent);
#if !TS_ISO_MODE
extern int g_iter_acquired_sync;
#endif
tsv ts_iter_step_with(tsv iter, tsv next_method, tsv sent); /* generic iterator step: its `next` (ts_iter_next_method) or the generator fallback */
tsv ts_iter_close(tsv iter, ts_key rmk);         /* IteratorClose: `return` when present, generator return fallback */
tsv ts_iter_acquire(tsv v, int async);           /* GetIterator over the runtime's representations */
tsv ts_encode_uri_component(tsv v);
tsv ts_encode_uri(tsv v);
tsv ts_decode_uri_component(tsv v);
tsv ts_decode_uri(tsv v);
tsv ts_asyncgen_throw(tsv genobj, tsv exc);
tsv ts_asyncgen_return(tsv genobj, tsv val);
tsv ts_gen_throw(tsv genobj, tsv exc);
tsv ts_gen_return(tsv genobj, tsv val);
tsv ts_asyncgen_new_v(tsv cv);
tsv ts_asyncgen_new_fn(tsv cv, uint32_t fnid);
tsv ts_iter_result(tsv value, int done);
int ts_is_gen_return_completion(tsv v);
tsv ts_gen_return_completion_value(tsv v);
#ifdef TS_PROGRAM_COMPACT_FIELDS
/* A local of the generated code that holds an object or undefined by every definition, one of them a load of a
   compact field (emit_c.rs `compact_value_locals`). It is a word like any tsv, declared with the other 64-bit
   integer type so that the object test of it can be the comparison with undefined: over a decoded value the C
   compiler folds that one into a test of the field's code, where the test of the selector needs the value made. */
#if __SIZEOF_LONG__ == 8 && defined(__APPLE__)
typedef unsigned long ts_refv;
#else
typedef unsigned long long ts_refv;
#endif
_Static_assert(sizeof(ts_refv) == sizeof(tsv) && !__builtin_types_compatible_p(ts_refv, tsv), "ts_refv is a type of its own");
static inline int ts_refv_is_obj(tsv v){ return v != TS_UNDEFINED; }
#define ts_is_obj(v) _Generic((v), ts_refv: ts_refv_is_obj, default: ts_is_obj)(v)
#endif
