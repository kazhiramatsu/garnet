/* JSON.parse (docs/json_design.md, "Reading"). Included by ts_rt.c behind json_write.c.

   The text is read as it is stored, bytes or 16-bit units (json_read_text.h, once for each). No code of the program runs
   while a text is read.

   The values of an open array or object wait on a stack that the collector marks; the array is then made at its length,
   the object in its shape. Objects of one kind come in rows, so the shape of the last object at a place (the property it
   was for) is what the next one is compared with: as long as its keys come in the same order, a key costs one comparison
   with the name expected, and nothing is hashed. */
typedef struct json_reader { const void* s; uint32_t i, n; int ok; int twice; } json_reader;      /* twice: an object gave a name again */
#define JSON_VALS_FLUSH 4096u      /* an array longer than this is made as it grows: every collection marks the stack */
#define JSON_VALS_KEEP 65536u      /* the stack is given back when it grew past this */
#define JSON_KEYS_MAX 32u          /* an object of more keys (looked through for a second of the same name) likewise */
#define JSON_LIKE_SLOTS 64u
#if !TS_ISO_MODE
static tsv* g_json_vals = NULL; static ts_key* g_json_keys = NULL;
static uint32_t g_json_vals_n = 0, g_json_vals_cap = 0;
static uint32_t g_json_like[JSON_LIKE_SLOTS];
#endif
static TS_RT_SLOW_CALL void json_vals_grow(void){
  g_json_vals_cap = g_json_vals_cap ? g_json_vals_cap * 2u : 256u;
  g_json_vals = (tsv*)realloc(g_json_vals, sizeof(tsv) * (size_t)g_json_vals_cap);
  g_json_keys = (ts_key*)realloc(g_json_keys, sizeof(ts_key) * (size_t)g_json_vals_cap);
  if (!g_json_vals || !g_json_keys) ts_abort_msg("out of memory reading a JSON text");
}
TS_RT_ALWAYS_INLINE void json_push_value(tsv v){
  if (TS_RT_UNLIKELY(g_json_vals_n == g_json_vals_cap)) json_vals_grow();
  g_json_vals[g_json_vals_n++] = v;
}
static TS_RT_SLOW_CALL void json_flush_array(uint32_t base, int made){
  if (!made) g_json_vals[base] = new_array_lit_impl(g_json_vals_n - base, g_json_vals + base, 0);
  else {
    tsv arr = g_json_vals[base];
    ts_array* a = (ts_array*)ts_ptr(arr);
    array_ensure_cap(a, a->len + (g_json_vals_n - base - 1u));
    for (uint32_t i = base + 1u; i < g_json_vals_n; i++){
      tsv v = g_json_vals[i]; uint32_t at = a->len++;
      a->data[at] = v; array_write_barrier(a, at, v);
    }
  }
  g_json_vals_n = base + 1u;
}
/* 1: it had the key */
static int json_put_large(tsv obj, ts_key key, tsv v){
  ts_object* o = (ts_object*)ts_ptr(obj);
  uint32_t n = obj_map(o)->len;
  ts_pref p = props_define(o, key, TS_PROP_DEFAULT);
  tsv* at = pref_valp(p); *at = v;
  if (obj_shaped(o)) ts_write_barrier_ptr(obj, at, v); else ts_write_barrier(obj, v);
  return obj_map(o)->len == n;
}
static TS_RT_SLOW_CALL void json_make_large(uint32_t base, uint32_t n){
  tsv obj = ts_new_object();
  ts_gc_root(&obj);
  for (uint32_t i = 0; i < n; i++) json_put_large(obj, g_json_keys[base + i], g_json_vals[base + i]);
  ts_gc_unroot(1);
  g_json_vals[base] = obj; g_json_vals_n = base + 1u;
}
static inline uint32_t json_shape_depth(uint32_t sid){ return g_shapes[sid].depth; }
/* The next object here may be of this shape. (A name that is no clean ASCII is not compared with the text.) */
static TS_RT_SLOW_CALL void json_note_like(uint32_t slot, uint32_t sid, uint32_t n){
  for (uint32_t i = 0; i < n; i++){
    ts_key k = g_ts_shape_keys[sid][i];
    if (!json_bytes_clean_ascii(g_field_names[k], g_field_lens[k])){ g_json_like[slot] = 0; return; }
  }
  g_json_like[slot] = sid;
}
static tsv json_end_large(tsv obj, uint32_t slot){
  ts_object* o = (ts_object*)ts_ptr(obj);
  if (obj_shaped(o) && obj_map(o)->len <= TS_INLINE_SLOTS_MAX) json_note_like(slot, ts_obj_shape_id(o), obj_map(o)->len);
  return obj;
}
/* The object of the n values from `base` on: in the shape `like` if its keys were the object's, else of g_json_keys. */
static tsv json_make_object(uint32_t base, uint32_t n, uint32_t like, uint32_t slot){
  uint32_t sid = like;
  if (!like || n != json_shape_depth(like)){
    sid = TS_SHAPE_EMPTY;
    for (uint32_t i = 0; i < n && sid != TS_SHAPE_NONE; i++){
      ts_key k = like ? g_ts_shape_keys[like][i] : g_json_keys[base + i];
      if (like) g_json_keys[base + i] = k;
      sid = shape_transition(sid, k);
    }
    if (TS_RT_UNLIKELY(sid == TS_SHAPE_NONE)){       /* no shapes left: a dictionary */
      json_make_large(base, n);
      return g_json_vals[base];
    }
    if (sid != g_json_like[slot]) json_note_like(slot, sid, n);
  }
  tsv obj = ts_new_object_impl(0, n);
  ts_object* o = (ts_object*)ts_ptr(obj);
  tsv* slots = ts_obj_inline_vals(o);
  const tsv* vals = g_json_vals + base;
  for (uint32_t i = 0; i < n; i++) slots[i] = vals[i];
  obj_map_plain(o)->len = n;
  ts_obj_set_shape(o, sid);
  return obj;
}

/* ---- numbers ---- */
static const uint64_t g_json_tens[9] = { 1u, 10u, 100u, 1000u, 10000u, 100000u, 1000000u, 10000000u, 100000000u };
/* m * 10^e, correctly rounded; 0 when this does not say (strtod then): the neighborhood of a tie, a subnormal, the ends of
   the range. */
static int json_decimal(uint64_t m, int e, double* out){
  static const double tens[] = { 1e0, 1e1, 1e2, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12, 1e13, 1e14, 1e15, 1e16, 1e17, 1e18, 1e19, 1e20, 1e21, 1e22 };
  if (m == 0){ *out = 0; return 1; }
  if (TS_RT_LIKELY(m <= (1ull << 53) && e >= -22 && e <= 22)){       /* both exact: one rounding */
    *out = e < 0 ? (double)m / tens[-e] : (double)m * tens[e];
    return 1;
  }
  if (e < -DTOA_K_MAX || e > 300) return 0;
  /* 10^e = beta 2^r with 2^125 <= beta < 2^126, and g = floor(beta) + 1 is the table's for k = -e (dtoa_shortest). With m
     shifted to 64 bits, m g / 2^63 is less than 2 above m beta / 2^63, and its part below the unit is cut here. */
  uint64_t g1 = g_dtoa_g[2 * (-e - DTOA_K_MIN)], g0 = g_dtoa_g[2 * (-e - DTOA_K_MIN) + 1];
  int lz = __builtin_clzll(m);
  uint64_t w = m << lz;
  unsigned __int128 sum = (unsigned __int128)w * g1 + (uint64_t)(((unsigned __int128)w * g0) >> 63);
  int bits = 128 - __builtin_clzll((uint64_t)(sum >> 64)), cut = bits - 53;      /* (sum >= 2^125) */
  uint64_t q = (uint64_t)(sum >> cut);
  unsigned __int128 rest = sum & (((unsigned __int128)1 << cut) - 1u), half = (unsigned __int128)1 << (cut - 1);
  if (rest + 2u >= half && rest <= half + 2u) return 0;
  q += rest > half;
  int x = cut + 63 + dtoa_flog2pow10(e) - 125 - lz;
  if (q >> 53){ q >>= 1; x++; }
  if (x + 52 < -1022 || x + 52 > 1023) return 0;
  uint64_t word = ((uint64_t)(x + 52 + 1023) << 52) | (q & ((1ull << 52) - 1u));
  memcpy(out, &word, 8);
  return 1;
}
static tsv json_strtod(const char* text){ return ts_num(strtod(text, NULL)); }
static TS_RT_SLOW_CALL tsv json_slow_number_8(const uint8_t* s, uint32_t n){
  char few[64]; char* z = n < sizeof few ? few : (char*)malloc((size_t)n + 1u);
  memcpy(z, s, n); z[n] = 0;
  tsv r = json_strtod(z);
  if (z != few) free(z);
  return r;
}
static TS_RT_SLOW_CALL tsv json_slow_number_16(const uint16_t* s, uint32_t n){
  uint8_t few[64]; uint8_t* z = n < sizeof few ? few : (uint8_t*)malloc((size_t)n + 1u);
  for (uint32_t i = 0; i < n; i++) z[i] = (uint8_t)s[i];
  tsv r = json_slow_number_8(z, n);
  if (z != few) free(z);
  return r;
}
/* the next `len` units (the text has them) are this name of clean ASCII */
TS_RT_ALWAYS_INLINE int json_same_8(const uint8_t* s, const char* name, uint32_t len){
  uint32_t i = 0;
  for (; i + 8u <= len; i += 8u){ uint64_t a, b; memcpy(&a, s + i, 8); memcpy(&b, name + i, 8); if (a != b) return 0; }
  for (; i < len; i++) if (s[i] != (uint8_t)name[i]) return 0;
  return 1;
}
static inline int json_same_16(const uint16_t* s, const char* name, uint32_t len){
  for (uint32_t i = 0; i < len; i++) if (s[i] != (uint8_t)name[i]) return 0;
  return 1;
}
/* ---- a decoded text, in json_write.c's buffer ---- */
static void jo_unit(json_out* b, uint16_t c){
  if (c > 0xFFu && !b->wide) jo_widen(b);
  b->high |= c >= 0x80u;
  jo_need(b, 1);
  if (b->wide) ((uint16_t*)b->p)[b->len++] = c; else b->p[b->len++] = (char)c;
}
static void json_put_run_8(json_out* b, const uint8_t* s, uint32_t n){
  if (!ts_bytes_ascii((const char*)s, n)) b->high = 1;
  jo_ascii(b, (const char*)s, n);
}
static void json_put_run_16(json_out* b, const uint16_t* s, uint32_t n){ for (uint32_t i = 0; i < n; i++) jo_unit(b, s[i]); }

#define JR(name) json_##name##_8
#define JR_UNIT uint8_t
#define JR_WIDE 0
#include "json_read_text.h"
#define JR(name) json_##name##_16
#define JR_UNIT uint16_t
#define JR_WIDE 1
#include "json_read_text.h"

TS_RT_NORETURN static void json_parse_failed(tsv text);
static tsv json_parse_text(tsv text, int* twice){
  if (!ts_is_str(text)) text = ts_to_string_template(text); /* JS: JSON.parse coerces ToString first (JSON.parse(5)->5) */
  ts_gc_root(&text);
  ts_strview view = ts_str_view_typed(text);
  char few[TS_SHORTSTR_MAX];
  json_reader p = { ts_str_view_data(&view, few), 0, view.len, 1, 0 };
  g_json_vals_n = 0;
  tsv r;
  if (TS_RT_UNLIKELY(view.flags & TS_STR_FLAG_UTF16)){ r = json_value_16(&p, 0); p.i = json_blank_16((const uint16_t*)p.s, p.i, p.n); }
  else { r = json_value_8(&p, 0); p.i = json_blank_8((const uint8_t*)p.s, p.i, p.n); }
  g_json_vals_n = 0;
  if (TS_RT_UNLIKELY(!p.ok || p.i != p.n)) json_parse_failed(text);
  ts_gc_unroot(1);
  *twice = p.twice;
  if (TS_RT_UNLIKELY(g_json_vals_cap > JSON_VALS_KEEP)){
    free(g_json_vals); free(g_json_keys); g_json_vals = NULL; g_json_keys = NULL; g_json_vals_cap = 0;
  }
  return r;
}
tsv ts_json_parse(tsv text){ int twice; return json_parse_text(text, &twice); }
