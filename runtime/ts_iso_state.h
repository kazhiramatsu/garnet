/* ts_iso_state.h: Per-isolate runtime state and thread-worker channel structures
 * for TS_ISO_MODE != 0 (included only by runtime/ts_rt.c).
 *
 * When TS_ISO_MODE == 0, only the shared cache struct typedefs below are used and
 * every runtime global stays a plain file-scope static/extern in .bss/.data.
 * When TS_ISO_MODE != 0, struct ts_iso_full extends struct ts_iso (at offset 0)
 * and macros redirect every per-isolate global through ISO() = (ts_iso_full*)TS_ISO().
 */
#ifndef TS_ISO_STATE_H
#define TS_ISO_STATE_H

#define GC_PAYLOAD_NCLASS 72
enum { GC_RUN_YOUNG, GC_RUN_SIZED, GC_RUN_OLD, GC_RUN_OLD_SIZED, GC_RUN_PAYLOAD, GC_RUN_FAMILIES };
#define TS_ISO_ERR_KINDS 8

#define TS_SIBLING_CACHE_SIZE 256u
#define TS_LIT_KEY_CACHE 1024u
#define TS_CLASS_FIELD_CACHE_SIZE 1024u
#define TS_METHOD_CACHE_SIZE 1024u
#define TS_PROP_LOCATION_CACHE_SIZE 4096u
#define TS_PROTO_READ_CACHE_SIZE 2048u
#define TS_PROP_ADD_CACHE_SIZE 4096u
#define TS_SIZED_ABSENT_SIZE 1024u
#define TS_PROP_ABSENT_CACHE_SIZE 8192u
#define TS_PROXY_TRAPS 16
#define TS_NH_UTF8LEN_SIDE 256u

typedef struct { uint32_t sid, slot, sibling; } ts_sibling_cache_entry;
typedef struct { tsv s; uint32_t key1; } ts_lit_key_cache_entry;
typedef struct { const ts_string* s; uint32_t n; } ts_nh_utf8len_entry;
typedef struct {
  tsv proto;
  ts_key key;
  uint32_t epoch;
  size_t offset, min_size;
  int numeric, found;
} ts_class_field_cache_entry;
typedef struct { uint32_t cls; ts_key key; uint32_t shape; uint32_t slot; tsv holder; uint32_t epoch; } ts_method_cache_entry;
typedef struct {
  tsv proto;
  size_t receiver_size;
  ts_key key;
  uint32_t slot;
  uint8_t kind, numeric;
} ts_prop_location;
typedef struct {
  const ts_prop_ic* site;
  uint32_t epoch;
  uint8_t next;
  ts_prop_location entries[TS_PROP_IC_SIZE];
} ts_prop_location_cache;
typedef struct { uint32_t shape; ts_key key; uint32_t epoch; uint32_t holder_shape; uint32_t slot; tsv holder; } ts_proto_read_entry;
typedef struct {
  const ts_prop_ic* site;
  tsv proto;
  uint32_t shape_before, shape_after;
  ts_key key;
  uint32_t slot;
  uint32_t epoch;
} ts_prop_add_entry;
typedef struct { uint32_t cls; ts_key key; uint32_t epoch; uint32_t depth; uint32_t proto_shape[3]; } ts_sized_absent_entry;
typedef struct ts_prop_absent_entry {
  const ts_prop_ic* site;
  uint32_t shape;
  ts_key key;
  uint32_t epoch;
  uint8_t depth;
  uint32_t proto_shape[3];
} ts_prop_absent_entry;
typedef struct { tsv handler; tsv holder; uint32_t word; uint32_t holder_shape; uint32_t slot; uint32_t epoch; } ts_trap_cache_entry;
struct ts_sab_store;
typedef struct {
  uint8_t* p;
  size_t len, cap;
  const void** seen;
  size_t nseen, cseen;
#if TS_ISO_MODE
  struct ts_sab_store** sabs;
  uint32_t nsabs, csabs;
#endif
} msg_enc;

#if TS_ISO_MODE
#include <pthread.h>
#include <setjmp.h>

/* Reference-counted SharedArrayBuffer backing store shared across OS threads.
 * The 32-byte header sits directly before the 16-byte-aligned byte payload so
 * ts_arraybuffer.bytes points at ((uint8_t*)store + sizeof(ts_sab_store)). */
typedef struct ts_sab_store {
  uint32_t refs;
  uint32_t byte_length;
  uint32_t max_byte_length;
  uint32_t resizable;
  size_t mapped_bytes;
  uint64_t pad;
} ts_sab_store;

static inline uint8_t* ts_sab_store_bytes(ts_sab_store* s){
  return (uint8_t*)s + sizeof(ts_sab_store);
}
static inline ts_sab_store* ts_sab_store_from_bytes(uint8_t* p){
  return (ts_sab_store*)(p - sizeof(ts_sab_store));
}

enum {
  TS_WMSG_DATA = 1,
  TS_WMSG_ERROR = 2,
  TS_WMSG_EXIT = 3,
  TS_WMSG_FROM_PARENT = 4,
  TS_WMSG_TERMINATE = 5
};

typedef struct ts_wmsg {
  struct ts_wmsg* next;
  int kind;
  int worker_id;
  int exit_code;
  uint8_t* bytes;
  size_t len;
  /* Extra refcounted SAB stores referenced by MSG_SAB tags in `bytes` */
  ts_sab_store** sabs;
  uint32_t nsabs;
} ts_wmsg;

struct ts_iso_full;

typedef struct ts_thread_worker {
  struct ts_thread_worker* next;
  struct ts_iso_full* parent_iso;
  struct ts_iso_full* child_iso;
  pthread_t tid;
  int id;
  int started;
  int shared;
  uint32_t young_mb;
  int unref;
  int unstarted; /* 0=ok, 1=thread create failed, 2=pipe failed */
  int exited;
  int terminated;
  double forked_at;
  /* Entry function pointer (top-level worker module function) */
  ts_code entry_code;
  /* Initial workerData message (encoded on parent before thread start) */
  ts_wmsg* init_msg;
} ts_thread_worker;

/* Track SharedArrayBuffer cells owned by an isolate so teardown releases their store refs. */
typedef struct ts_sab_node {
  struct ts_sab_node* next;
  ts_sab_store* store;
} ts_sab_node;

/* Forward declarations for opaque pointers stored inside ts_iso_full */
struct gc_prun;
struct gc_run;
struct ts_class_reg;
struct ts_handler;
struct ts_io;
struct ts_watch;
struct gen_slot;
struct nh_timer;
struct nh_immediate;
struct nh_tick;
struct nh_fdwatch;
struct nh_child;

typedef struct ts_iso_full {
  ts_iso pub; /* MUST remain at offset 0 so (ts_iso_full*)TS_ISO() is zero-cost */
  uint32_t iso_id; /* unique non-zero per-isolate owner id for g_cage_block_owner[] */

  /* ---- GC & Heap Allocator ---- */
  int gc_config_inited;
  size_t young_threshold;
  size_t heap_bytes;
  size_t old_bytes;
  size_t full_threshold_bytes;
  int full_threshold_forced;
  size_t young_fresh_bytes;
  size_t young_cap_bytes;
  size_t payload_fresh_bytes;
  size_t payload_budget_bytes;
  int gc_collecting;
  int gc_hold;
  int region_mode;
  uint32_t shared_workers_alive;
  int alloc_bits_pending;
  uint32_t* alloc_dirty;
  size_t alloc_dirty_len, alloc_dirty_cap, alloc_dirty_written;
  uint32_t free_blocks;
  uint32_t free_blocks_n;
  uint32_t fresh_blocks_lo;
  uint32_t fresh_blocks_hi;
  uint32_t fresh_payload_lo, fresh_payload_hi;   /* the same for the payload blocks (gc_payload_block_take) */
  int block_take_fresh;
  uint32_t large_head;
  uint32_t large_cell_head;
  uint32_t payload_epoch;
  ts_gc_pclass pclass[GC_PAYLOAD_NCLASS];
  void* payload_freelist[GC_PAYLOAD_NCLASS];
  ts_gc_pclass cclass[GC_PAYLOAD_NCLASS];
  ts_gc_pclass cclass_old[GC_PAYLOAD_NCLASS];
  ts_gc_pclass cclass_sized[GC_PAYLOAD_NCLASS];
  ts_gc_pclass cclass_old_sized[GC_PAYLOAD_NCLASS];
  ts_gc_pclass* run_classes[GC_RUN_FAMILIES];
  void* payload_runs;
  size_t payload_runs_len, payload_runs_cap;
  void* runs;
  size_t runs_len, runs_cap;
  uint32_t run_cur[GC_RUN_FAMILIES][GC_PAYLOAD_NCLASS];
  int runs_on;
  int arena_depth;
  size_t arena_runs_from;
  uint32_t arena_large_cell_head;
  uint32_t arena_large_head;
  unsigned long long arena_count, arena_cells, arena_bytes;
  uint32_t region_blocks_used;
  /* Non-default custom prototypes kept alive by publish() */
  ts_gc_header** published_keep;
  size_t published_keep_len, published_keep_cap;
  /* SharedArrayBuffer cells created/decoded in this isolate (release store refs on exit) */
  void** sab_cells;
  size_t sab_cells_len, sab_cells_cap;

  ts_gc_header** young_log;
  size_t young_log_len, young_log_cap;
  ts_gc_header** survivors;
  size_t survivors_len, survivors_cap;
  size_t young_new_since_minor;
  tsv** roots;
  int root_len, root_cap;
  tsv** static_roots;
  int static_root_len, static_root_cap;
  ts_gc_header** remset;
  size_t rem_len, rem_cap;
  ts_gc_header** markstack;
  size_t markstack_len, markstack_cap;
  ts_gc_header** marked_nonheap;
  size_t marked_nonheap_len, marked_nonheap_cap;
  ts_gc_header** weak_work;
  size_t weak_work_len, weak_work_cap;
  uint64_t stack_lo;
  uint64_t stack_hi;
  const uint64_t* scan_cur;
  char* overflow_stack;
  ts_gc_header** cq;
  size_t cq_head, cq_len, cq_cap, cq_bytes;
  uint64_t minor_collections;
  ts_alloc_site* alloc_sites;
  uint16_t* site_touched;
  uint32_t site_touched_len, site_touched_cap;

  /* ---- Builtin Prototypes & Singletons ---- */
  tsv map_proto_v;
  tsv set_proto_v;
  tsv weakmap_proto_v;
  tsv weakset_proto_v;
  tsv headers_proto_v;
  tsv string_proto_v;
  tsv regexp_proto_v;
  tsv number_proto_v;
  tsv boolean_proto_v;
  tsv promise_proto_v;
  tsv global_this_v;
  tsv wksym_singletons[TS_WKSYM_COUNT];
  int wksym_inited;
  tsv throw_type_error;
  tsv species_lib;
  tsv map_iterator_proto;
  tsv set_iterator_proto;
  tsv array_iterator_proto;
  tsv date_proto_v;
  tsv error_protos[TS_ISO_ERR_KINDS];
  tsv error_stack_accessor_v;
  int error_protos_init;
  tsv error_ctor_values[TS_ISO_ERR_KINDS];
  tsv regexp_ctor_v;
  tsv ta_proto[TS_TA_COUNT];
  tsv typed_array_proto;
  tsv arraybuffer_proto;
  tsv sab_proto;
  tsv ta_ctor[TS_TA_COUNT];
  tsv ab_ctor, sab_ctor;
  tsv ta_abstract;
  tsv atomics_notify_hook;
  tsv te_proto, td_proto;
  tsv te_ctor, td_ctor;
  tsv string_iterator_proto;
  tsv symbol_proto_v;
  tsv ctor_object, ctor_number, ctor_boolean, ctor_string, ctor_symbol;
  tsv gen_return_tag;
  tsv generator_protos[2];
  tsv genfn_protos[3];
  tsv new_target;
  ts_code new_target_code;
  tsv dyn_new_target, dyn_active, construct_target, native_new_target;
  tsv entry_promise;
  tsv async_ctx;
  int async_ctx_used;
  tsv* ctx_saves;
  int ctx_saves_len, ctx_saves_cap;
  tsv import_records;
  int import_order, import_entry;
  tsv inspect_custom_symbol;
  tsv bigint_proto_v;
  tsv iterator_proto, iterator_ctor, iter_helper_proto, wrap_iter_proto;
  tsv nh_exit_hook_v;
  tsv nh_uncaught_hook_v;
  tsv nh_late_handled_v;
  tsv array_species_library_array;

  /* ---- Per-Isolate Class Registry, Protos & Inline Caches ---- */
  void* class_regs;
  int class_reg_len, class_reg_cap;
  uint32_t* class_reg_index;
  uint32_t class_reg_index_cap;
  ts_class_field_cache_entry class_field_cache[TS_CLASS_FIELD_CACHE_SIZE];
  tsv* class_proto_tab;
  uint32_t class_proto_tab_cap;
  tsv* class_proto_by_word;
  uint32_t class_proto_by_word_n;
  uint8_t* class_evaluated;
  uint32_t class_evaluated_cap;
  void** class_reg_by_word;
  uint32_t class_reg_by_word_n;
  void** struct_methods;
  tsv* struct_method_home;
  uint32_t struct_methods_cap, struct_methods_len;
  ts_code* class_ctor_code;
  uint32_t class_ctor_cap;
  void* json_layouts;
  uint32_t json_layouts_len, json_layouts_cap;
  ts_class_word_cache_entry class_word_cache[TS_CLASS_WORD_CACHE_SIZE];
  struct ts_short_key_entry short_key_cache[1u << TS_SHORT_KEY_CACHE_LOG2];
  ts_sibling_cache_entry sibling_cache[TS_SIBLING_CACHE_SIZE];
  ts_lit_key_cache_entry lit_key_cache[TS_LIT_KEY_CACHE];
  ts_method_cache_entry method_cache[TS_METHOD_CACHE_SIZE];
  ts_prop_location_cache prop_locations[TS_PROP_LOCATION_CACHE_SIZE];
  uint32_t prop_add_epoch;
  uint32_t prop_absent_epoch;
  ts_proto_read_entry proto_read_cache[TS_PROTO_READ_CACHE_SIZE];
  ts_prop_add_entry prop_add_cache[TS_PROP_ADD_CACHE_SIZE];
  ts_sized_absent_entry sized_absent[TS_SIZED_ABSENT_SIZE];
  ts_prop_absent_entry prop_absent_cache[TS_PROP_ABSENT_CACHE_SIZE];
  ts_trap_cache_entry trap_cache[TS_PROXY_TRAPS];
  uint32_t for_in_changes;
  int for_in_asks;
  int proto_tracking;
  int has_wrappers;
  int has_arguments_objects;
  int builtin_tags_defined;
  int has_class_regs;
  int fact_fields;
  int native_new;
  int species;
  int track_views;
  int inspect_color;
  int str_value_depth;
  uint32_t object_proto_stores_seen;
  int object_proto_stores_yes;
  uint32_t shape_copies_yes[256];
  void* builtin_fn_table[64];
  void* bigint_lit_table[64];
  void* import_metas;
  tsv* join_stack;
  uint32_t join_depth, join_cap;
  tsv* sym_value;
  uint32_t sym_value_len, sym_value_cap;
  void* symreg;
  uint32_t symreg_len, symreg_cap;
  ts_rt_ic forof_ic_done, forof_ic_value;
  ts_rt_ic ai_ic_index0, ai_ic_index, ai_ic_source, ai_ic_kind;
  ts_rt_ic mi_ic_kind, mi_ic_source, mi_ic_last;
  ts_prop_ic rx_li_ic_read, rx_li_ic_write;
  double fork_trace_forked_at;
  uint32_t fork_trace_frontier;
  void** gen_slots;
  uint32_t gen_slot_cap;
  uint32_t* json_dom_field_hints;
  uint32_t json_dom_field_hints_cap;
  struct tjson_value** dom_foreign;
  uint32_t dom_foreign_n, dom_foreign_cap;
  struct tjson_value** dom_chars;
  tsv dom_string_value;
  struct tjson_value* dom_string_node;
  int dom_string_rooted;

  /* ---- Exceptions, Microtasks & Event Loop ---- */
  void* handlers;
  tsv exception;
  void* handler_free;
  void* open_loops;
  struct json_out* json_out;
  void* json_plans;
  size_t json_plan_bytes;
  char* json_buf;
  size_t json_buf_cap;
  tsv* json_vals;
  ts_key* json_keys;
  uint32_t json_vals_n, json_vals_cap;
  uint32_t json_like[64];
  uint32_t json_plain_epoch, json_plain_shapes[2];
  int open_loops_n, open_loops_cap;
  void* unhandled;
  void* loop_handler;
  int mq_draining;
  int unhandled_len, unhandled_cap;
  tsv* microq;
  int mq_head, mq_len, mq_cap;
  void* io_head;
  void* io_tail;
  void* io_active;
  void* curl_multi;

  /* ---- Host (node_host.c) ---- */
  int nh_last_errno;
  ts_nh_utf8len_entry nh_utf8len_side[TS_NH_UTF8LEN_SIDE];
  void* nh_timers;
  uint32_t nh_next_id;
  int nh_refed_timers;
  void* nh_imm_head;
  void* nh_imm_tail;
  void* nh_imm_phase;
  int nh_refed_immediates;
  void* nh_tick_head;
  void* nh_tick_tail;
  void* nh_fdwatches;
  int nh_active_fdwatches;
  void* nh_children;
  int nh_pending_children;

  /* ---- Thread Workers & Parent Inbox ---- */
  int is_worker;
  int thread_id;
  tsv worker_data;
  tsv worker_start;
  tsv parent_handler;
  tsv watch_handlers;
  int parent_watching;
  int watch_ids;
  msg_enc post_enc;
  ts_thread_worker* self_worker;
  ts_thread_worker* child_workers;
  pthread_mutex_t inbox_mu;
  pthread_cond_t inbox_cv;
  ts_wmsg* inbox_head;
  void* inbox_batch;
  ts_wmsg* inbox_tail;
  int inbox_wake_pipe[2];
  int inbox_inited;
  int inbox_closed;
  int worker_exit_code;
  int worker_exit_set;
  jmp_buf worker_exit_jmp;
  /* terminate() was asked of this worker: set under g_atomics_wait_mu by the thread that asks, read there by
     Atomics.wait, which a TERMINATE message in the inbox cannot reach (ts_atomics_wait) */
  int terminate_requested;
  /* Side table for lazily observed Map/Set iteration order (rare; keeps ts_map 64B, ts_set_t 48B) */
  void* mapset_iter_entries;
  uint32_t mapset_iter_cap;
  uint32_t mapset_iter_len;
  uint32_t mapset_iter_tombs;
} ts_iso_full;

#define ISO() ((ts_iso_full*)TS_ISO())

/* Per-isolate global redirections (active only when TS_ISO_MODE != 0) */
#define g_gc_config_inited (ISO()->gc_config_inited)
#define g_young_threshold (ISO()->young_threshold)
#define g_heap_bytes (ISO()->heap_bytes)
#define g_old_bytes (ISO()->old_bytes)
#define g_full_threshold_bytes (ISO()->full_threshold_bytes)
#define g_full_threshold_forced (ISO()->full_threshold_forced)
#define g_young_fresh_bytes (ISO()->young_fresh_bytes)
#define g_young_cap_bytes (ISO()->young_cap_bytes)
#define g_payload_fresh_bytes (ISO()->payload_fresh_bytes)
#define g_payload_budget_bytes (ISO()->payload_budget_bytes)
#define g_gc_collecting (ISO()->gc_collecting)
#define g_gc_hold (ISO()->gc_hold)
#define g_region_mode (ISO()->region_mode)
#define g_shared_workers_alive (ISO()->shared_workers_alive)
#define g_alloc_bits_pending (ISO()->alloc_bits_pending)
#define g_alloc_dirty (ISO()->alloc_dirty)
#define g_alloc_dirty_len (ISO()->alloc_dirty_len)
#define g_alloc_dirty_cap (ISO()->alloc_dirty_cap)
#define g_alloc_dirty_written (ISO()->alloc_dirty_written)
#define g_free_blocks (ISO()->free_blocks)
#define g_block_take_fresh (ISO()->block_take_fresh)
#define g_large_head (ISO()->large_head)
#define g_large_cell_head (ISO()->large_cell_head)
#define g_payload_epoch (ISO()->payload_epoch)
#define g_pclass (ISO()->pclass)
#define g_payload_freelist (ISO()->payload_freelist)
#define g_run_classes (ISO()->run_classes)
#define g_payload_runs (*(gc_prun**)&ISO()->payload_runs)
#define g_payload_runs_len (ISO()->payload_runs_len)
#define g_payload_runs_cap (ISO()->payload_runs_cap)
#define g_runs (*(gc_run**)&ISO()->runs)
#define g_runs_len (ISO()->runs_len)
#define g_runs_cap (ISO()->runs_cap)
#define g_run_cur (ISO()->run_cur)
#define g_runs_on (ISO()->runs_on)
#define g_arena_depth (ISO()->arena_depth)
#define g_arena_runs_from (ISO()->arena_runs_from)
#define g_mapset_iter_entries_raw (ISO()->mapset_iter_entries)
#define g_mapset_iter_cap (ISO()->mapset_iter_cap)
#define g_mapset_iter_len (ISO()->mapset_iter_len)
#define g_mapset_iter_tombs (ISO()->mapset_iter_tombs)
#define g_arena_large_cell_head (ISO()->arena_large_cell_head)
#define g_arena_count (ISO()->arena_count)
#define g_arena_cells (ISO()->arena_cells)
#define g_arena_bytes (ISO()->arena_bytes)
#define g_young_log (ISO()->young_log)
#define g_young_log_len (ISO()->young_log_len)
#define g_young_log_cap (ISO()->young_log_cap)
#define g_survivors (ISO()->survivors)
#define g_survivors_len (ISO()->survivors_len)
#define g_survivors_cap (ISO()->survivors_cap)
#define g_young_new_since_minor (ISO()->young_new_since_minor)
#define g_roots (ISO()->roots)
#define g_root_len (ISO()->root_len)
#define g_root_cap (ISO()->root_cap)
#define g_static_roots (ISO()->static_roots)
#define g_static_root_len (ISO()->static_root_len)
#define g_static_root_cap (ISO()->static_root_cap)
#define g_remset (ISO()->remset)
#define g_rem_len (ISO()->rem_len)
#define g_rem_cap (ISO()->rem_cap)
#define g_markstack (ISO()->markstack)
#define g_markstack_len (ISO()->markstack_len)
#define g_markstack_cap (ISO()->markstack_cap)
#define g_marked_nonheap (ISO()->marked_nonheap)
#define g_marked_nonheap_len (ISO()->marked_nonheap_len)
#define g_marked_nonheap_cap (ISO()->marked_nonheap_cap)
#define g_weak_work (ISO()->weak_work)
#define g_weak_work_len (ISO()->weak_work_len)
#define g_weak_work_cap (ISO()->weak_work_cap)
#define g_stack_hi (ISO()->stack_hi)
#define g_scan_cur (ISO()->scan_cur)
#define g_overflow_stack (ISO()->overflow_stack)
#define g_cq (ISO()->cq)
#define g_cq_head (ISO()->cq_head)
#define g_cq_len (ISO()->cq_len)
#define g_cq_cap (ISO()->cq_cap)
#define g_cq_bytes (ISO()->cq_bytes)
#define g_minor_collections (ISO()->minor_collections)
#define g_site_touched (ISO()->site_touched)
#define g_site_touched_len (ISO()->site_touched_len)
#define g_site_touched_cap (ISO()->site_touched_cap)

#define g_map_proto_v (ISO()->map_proto_v)
#define g_set_proto_v (ISO()->set_proto_v)
#define g_weakmap_proto_v (ISO()->weakmap_proto_v)
#define g_weakset_proto_v (ISO()->weakset_proto_v)
#define g_headers_proto_v (ISO()->headers_proto_v)
#define g_string_proto_v (ISO()->string_proto_v)
#define g_regexp_proto_v (ISO()->regexp_proto_v)
#define g_number_proto_v (ISO()->number_proto_v)
#define g_boolean_proto_v (ISO()->boolean_proto_v)
#define g_promise_proto_v (ISO()->promise_proto_v)
#define g_global_this_v (ISO()->global_this_v)
#define g_wksym_singletons (ISO()->wksym_singletons)
#define g_wksym_inited (ISO()->wksym_inited)
#define g_throw_type_error (ISO()->throw_type_error)
#define g_species_lib (ISO()->species_lib)
#define g_map_iterator_proto (ISO()->map_iterator_proto)
#define g_set_iterator_proto (ISO()->set_iterator_proto)
#define g_array_iterator_proto (ISO()->array_iterator_proto)
#define g_date_proto_v (ISO()->date_proto_v)
#define g_error_protos (ISO()->error_protos)
#define g_error_stack_accessor (ISO()->error_stack_accessor_v)
#define g_error_protos_init (ISO()->error_protos_init)
#define g_error_ctor_values (ISO()->error_ctor_values)
#define g_ta_proto (ISO()->ta_proto)
#define g_typed_array_proto (ISO()->typed_array_proto)
#define g_arraybuffer_proto (ISO()->arraybuffer_proto)
#define g_sab_proto (ISO()->sab_proto)
#define g_ta_ctor (ISO()->ta_ctor)
#define g_ab_ctor (ISO()->ab_ctor)
#define g_sab_ctor (ISO()->sab_ctor)
#define g_ta_abstract (ISO()->ta_abstract)
#define g_atomics_notify_hook (ISO()->atomics_notify_hook)
#define g_te_proto (ISO()->te_proto)
#define g_td_proto (ISO()->td_proto)
#define g_te_ctor (ISO()->te_ctor)
#define g_td_ctor (ISO()->td_ctor)
#define g_string_iterator_proto (ISO()->string_iterator_proto)
#define g_symbol_proto_v (ISO()->symbol_proto_v)
#define g_ctor_object (ISO()->ctor_object)
#define g_ctor_number (ISO()->ctor_number)
#define g_ctor_boolean (ISO()->ctor_boolean)
#define g_ctor_string (ISO()->ctor_string)
#define g_ctor_symbol (ISO()->ctor_symbol)
#define g_gen_return_tag (ISO()->gen_return_tag)
#define g_generator_protos (ISO()->generator_protos)
#define g_genfn_protos (ISO()->genfn_protos)
#define g_new_target (ISO()->new_target)
#define g_new_target_code (ISO()->new_target_code)
#define g_dyn_new_target (ISO()->dyn_new_target)
#define g_dyn_active (ISO()->dyn_active)
#define g_construct_target (ISO()->construct_target)
#define g_native_new_target (ISO()->native_new_target)
#define g_entry_promise (ISO()->entry_promise)
#define g_async_ctx (ISO()->async_ctx)
#define g_async_ctx_used (ISO()->async_ctx_used)
#define g_ctx_saves (ISO()->ctx_saves)
#define g_ctx_saves_len (ISO()->ctx_saves_len)
#define g_ctx_saves_cap (ISO()->ctx_saves_cap)
#define g_import_records (ISO()->import_records)
#define g_import_order (ISO()->import_order)
#define g_import_entry (ISO()->import_entry)
#define g_inspect_custom_symbol (ISO()->inspect_custom_symbol)
#define g_bigint_proto_v (ISO()->bigint_proto_v)
#define g_iterator_proto (ISO()->iterator_proto)
#define g_iterator_ctor (ISO()->iterator_ctor)
#define g_iter_helper_proto (ISO()->iter_helper_proto)
#define g_wrap_iter_proto (ISO()->wrap_iter_proto)
#define nh_exit_hook (ISO()->nh_exit_hook_v)
#define nh_uncaught_hook (ISO()->nh_uncaught_hook_v)
#define nh_late_handled (ISO()->nh_late_handled_v)

#define g_class_regs (*(ts_class_reg**)&ISO()->class_regs)
#define g_class_reg_len (ISO()->class_reg_len)
#define g_class_reg_cap (ISO()->class_reg_cap)
#define g_class_reg_index (ISO()->class_reg_index)
#define g_class_reg_index_cap (ISO()->class_reg_index_cap)
#define g_class_field_cache (ISO()->class_field_cache)
#define g_class_proto_tab (ISO()->class_proto_tab)
#define g_class_proto_by_word (ISO()->class_proto_by_word)
#define g_class_proto_by_word_n (ISO()->class_proto_by_word_n)
#define g_class_evaluated (ISO()->class_evaluated)
#define g_class_reg_by_word (*(ts_class_reg***)&ISO()->class_reg_by_word)
#define g_class_reg_by_word_n (ISO()->class_reg_by_word_n)
#define g_struct_methods (ISO()->struct_methods)
#define g_struct_method_home (ISO()->struct_method_home)
#define g_struct_methods_cap (ISO()->struct_methods_cap)
#define g_struct_methods_len (ISO()->struct_methods_len)
#define g_class_ctor_code (ISO()->class_ctor_code)
#define g_class_ctor_cap (ISO()->class_ctor_cap)
#define g_json_layouts (*(ts_lit_layout***)&ISO()->json_layouts)
#define g_json_layouts_len (ISO()->json_layouts_len)
#define g_json_layouts_cap (ISO()->json_layouts_cap)
#define g_sibling_cache (ISO()->sibling_cache)
#define g_lit_key_cache (ISO()->lit_key_cache)
#define g_method_cache (ISO()->method_cache)
#define g_prop_locations (ISO()->prop_locations)
#define g_prop_add_epoch (ISO()->prop_add_epoch)
#define g_prop_absent_epoch (ISO()->prop_absent_epoch)
#define g_proto_read_cache (ISO()->proto_read_cache)
#define g_prop_add_cache (ISO()->prop_add_cache)
#define g_sized_absent (ISO()->sized_absent)
#define g_prop_absent_cache (ISO()->prop_absent_cache)
#define g_trap_cache (ISO()->trap_cache)
#define g_for_in_changes (ISO()->for_in_changes)
#define g_for_in_asks (ISO()->for_in_asks)
#define g_proto_tracking (ISO()->proto_tracking)
#define g_has_wrappers (ISO()->has_wrappers)
#define g_has_arguments_objects (ISO()->has_arguments_objects)
#define g_builtin_tags_defined (ISO()->builtin_tags_defined)
#define g_has_class_regs (ISO()->has_class_regs)
#define g_fact_fields (ISO()->fact_fields)
#define g_native_new (ISO()->native_new)
#define g_inspect_color (ISO()->inspect_color)
#define g_fork_trace_forked_at (ISO()->fork_trace_forked_at)
#define g_fork_trace_frontier (ISO()->fork_trace_frontier)
#define g_join_stack (ISO()->join_stack)
#define g_join_depth (ISO()->join_depth)
#define g_join_cap (ISO()->join_cap)
#define g_sym_value (ISO()->sym_value)
#define g_sym_value_len (ISO()->sym_value_len)
#define g_sym_value_cap (ISO()->sym_value_cap)
#define g_symreg (*(ts_symreg_entry**)&ISO()->symreg)
#define g_symreg_len (ISO()->symreg_len)
#define g_symreg_cap (ISO()->symreg_cap)
#define forof_ic_done (ISO()->forof_ic_done)
#define forof_ic_value (ISO()->forof_ic_value)
#define g_gen_slots (*(gen_slot***)&ISO()->gen_slots)
#define g_gen_slot_cap (ISO()->gen_slot_cap)
#define ts_json_dom_field_hints (ISO()->json_dom_field_hints)
#define ts_json_dom_field_hints_cap (ISO()->json_dom_field_hints_cap)
#define g_dom_foreign (ISO()->dom_foreign)
#define g_dom_foreign_n (ISO()->dom_foreign_n)
#define g_dom_foreign_cap (ISO()->dom_foreign_cap)
#define g_dom_chars (ISO()->dom_chars)
#define g_dom_string_value (ISO()->dom_string_value)
#define g_dom_string_node (ISO()->dom_string_node)
#define g_dom_string_rooted (ISO()->dom_string_rooted)

#define g_handlers (*(ts_handler**)&ISO()->handlers)
#define g_exception (ISO()->exception)
#define g_handler_free (*(ts_handler**)&ISO()->handler_free)
#define g_open_loops (*(open_loop**)&ISO()->open_loops)
#define g_open_loops_n (ISO()->open_loops_n)
#define g_json_out (ISO()->json_out)
#define g_json_plans (*(json_plan***)&ISO()->json_plans)
#define g_json_plan_bytes (ISO()->json_plan_bytes)
#define g_json_buf (ISO()->json_buf)
#define g_json_buf_cap (ISO()->json_buf_cap)
#define g_json_vals (ISO()->json_vals)
#define g_json_keys (ISO()->json_keys)
#define g_json_vals_n (ISO()->json_vals_n)
#define g_json_vals_cap (ISO()->json_vals_cap)
#define g_json_like (ISO()->json_like)
#define g_json_plain_epoch (ISO()->json_plain_epoch)
#define g_json_plain_shapes (ISO()->json_plain_shapes)
#define g_open_loops_cap (ISO()->open_loops_cap)
#define g_unhandled (*(ts_rejection**)&ISO()->unhandled)
#define g_loop_handler (*(ts_handler**)&ISO()->loop_handler)
#define g_mq_draining (ISO()->mq_draining)
#define g_unhandled_len (ISO()->unhandled_len)
#define g_unhandled_cap (ISO()->unhandled_cap)
#define g_microq (ISO()->microq)
#define g_mq_head (ISO()->mq_head)
#define g_mq_len (ISO()->mq_len)
#define g_mq_cap (ISO()->mq_cap)
#define g_io_head (*(ts_io**)&ISO()->io_head)
#define g_io_tail (*(ts_io**)&ISO()->io_tail)
#define g_io_active (*(ts_io**)&ISO()->io_active)
#define g_curl_multi (*(CURLM**)&ISO()->curl_multi)

#define nh_last_errno (ISO()->nh_last_errno)
#define g_nh_utf8len_side (ISO()->nh_utf8len_side)
#define g_nh_timers (*(nh_timer**)&ISO()->nh_timers)
#define g_nh_next_id (ISO()->nh_next_id)
#define g_nh_refed_timers (ISO()->nh_refed_timers)
#define g_nh_imm_head (*(nh_immediate**)&ISO()->nh_imm_head)
#define g_nh_imm_tail (*(nh_immediate**)&ISO()->nh_imm_tail)
#define g_nh_imm_phase (*(nh_immediate**)&ISO()->nh_imm_phase)
#define g_nh_refed_immediates (ISO()->nh_refed_immediates)
#define g_nh_tick_head (*(nh_tick**)&ISO()->nh_tick_head)
#define g_nh_tick_tail (*(nh_tick**)&ISO()->nh_tick_tail)
#define g_nh_fdwatches (*(nh_fdwatch**)&ISO()->nh_fdwatches)
#define g_nh_active_fdwatches (ISO()->nh_active_fdwatches)
#define g_nh_children (*(nh_child**)&ISO()->nh_children)
#define g_nh_pending_children (ISO()->nh_pending_children)

#define g_is_worker (ISO()->is_worker)
#define g_thread_id (ISO()->thread_id)
#define g_worker_data (ISO()->worker_data)
#define g_worker_start (ISO()->worker_start)
#define g_parent_handler (ISO()->parent_handler)
#define g_watch_handlers (ISO()->watch_handlers)
#define g_parent_watching (ISO()->parent_watching)
#define g_watch_ids (ISO()->watch_ids)
#define g_post_enc (ISO()->post_enc)

static void ts_worker_exit(int code);
#endif /* TS_ISO_MODE */
#endif /* TS_ISO_STATE_H */
