/* JSON.stringify (docs/json_design.md, "Writing"). Included by ts_rt.c.

   The text is made in one buffer: bytes (Latin-1) until a character past U+00FF comes, 16-bit units from there on, as
   the strings of the runtime are stored, so the result is a copy of the buffer and a text is never decoded.

   An object is written from a plan of its shape (a class instance: of its class's fields): the names quoted, with the
   comma before them and the colon behind them, in the order JSON wants them, and where each value is. A plan is made
   once and kept; what it cannot say (a dictionary, an object with a property that needs a look of its own) takes the
   general walk.

   No code of the program runs while an object without `toJSON`, without accessors and without a replacer is written.
   Before the first such call every object that is open keeps the names it still has to write (json_settle), for the
   keys of an object are fixed when it is begun (ECMA-262 25.5.2.5), whatever the call does to it. */

/* JSON.stringify's replacer: `fn` a function called as fn.call(holder, key, value) at the root
   (holder {"": value}) and at every property and element after toJSON, its result serialized;
   `allow` an array of property names, the properties every object serializes, in that order
   (arrays are not filtered). Either is undefined when absent; `rep` is NULL without a replacer. */
typedef struct json_replacer { tsv fn; tsv allow; tsv root_holder; } json_replacer;

/* ---- plans ---- */
enum { JPLAN_SLOT, JPLAN_INT32, JPLAN_FIELD, JPLAN_GETTER };
typedef struct json_plan_entry {
  uint32_t at;        /* the slot, or the field's offset */
  ts_key key;
  uint32_t text;      /* `,"name":` in the plan's text; text_n 0: the name is not clean ASCII, quoted each time */
  uint32_t text_n;
  uint8_t how;        /* JPLAN_* */
  uint8_t numeric;    /* a field's TS_FIELD_* */
} json_plan_entry;
typedef struct json_plan {
  uint64_t id;        /* the shape's id, or the address of the class's table of fields */
  struct json_plan* next;
  const char* text;
  uint32_t n;
  uint8_t special;    /* it has a name that says how the object is written: toJSON, a Date's time, a primitive's wrapper, a raw text */
  json_plan_entry e[];
} json_plan;
#define JSON_PLAN_BUCKETS 256u
#define JSON_PLAN_MAX 64u                     /* an object of more properties is written by the walk */
#define JSON_PLAN_BYTES_MAX (1u << 20)        /* of all plans: a program of ever new shapes does not keep them all */
#if !TS_ISO_MODE
static json_plan** g_json_plans = NULL;
static size_t g_json_plan_bytes = 0;
static char* g_json_buf = NULL;               /* the last text's buffer, for the next */
static size_t g_json_buf_cap = 0;
static struct json_out* g_json_out = NULL;    /* the texts being written, the innermost first: what a throw frees */
static uint32_t g_json_plain_epoch = 0, g_json_plain_shapes[2];      /* json_known_prototypes */
static uint32_t g_prop_add_epoch;
#endif
static inline int prop_epoch_live(void);
static int g_json_raw_made = 0;               /* JSON.rawJSON has made an object (any isolate) */

/* ---- the buffer ---- */
/* The objects and arrays open on the way from the value being stringified down to the current one: the cycle test, and
   what is left to write of each. Frames live on the C stack; `slot` is rooted. */
typedef struct json_path {
  tsv* slot; struct json_path* up; uint64_t at;
  enum { JFRAME_OTHER, JFRAME_PLAN, JFRAME_WALK } kind;
  uint32_t pos;                                /* the entry that is being written */
  const json_plan* plan;
  uint32_t fields;                             /* a walk: the instance's struct fields, before the entries of the map */
  int settled;                                 /* the code of the program ran: `rest` is what is left */
  ts_key* rest; uint32_t rest_n;
} json_path;
/* Where a value stands in its holder: a property's key, or the index of an element (the cycle error names both). */
#define TS_JSON_AT_INDEX(i) (((uint64_t)1 << 32) | (uint32_t)(i))
#define JSON_OUT_SMALL 512u
#define JSON_BUF_KEEP (1u << 20)
typedef struct json_out {
  char* p; size_t len, cap;                    /* in units */
  uint8_t heap, wide, high;                    /* wide: 16-bit units; high: a byte past 0x7F */
  uint8_t gap_n; uint16_t gap[10];             /* the indentation of one level; gap_n 0: the compact form */
  json_path* path; json_replacer* rep; uint64_t at;
  struct json_out* outer;
  tsv plain[4]; uint32_t plain_n;              /* prototypes that give their objects no toJSON (forgotten when the program's code runs) */
  _Alignas(8) char small[JSON_OUT_SMALL];
} json_out;
static void jo_release_buffer(json_out* b){
  if (!b->heap) return;
  size_t bytes = b->cap << b->wide;
  if (bytes <= JSON_BUF_KEEP && bytes > g_json_buf_cap){ free(g_json_buf); g_json_buf = b->p; g_json_buf_cap = bytes; }
  else free(b->p);
  b->heap = 0;
}
static char* jo_take_buffer(size_t* bytes){
  if (g_json_buf_cap >= *bytes){ char* p = g_json_buf; *bytes = g_json_buf_cap; g_json_buf = NULL; g_json_buf_cap = 0; return p; }
  char* p = (char*)malloc(*bytes);
  if (!p) ts_abort_msg("out of memory writing a JSON text");
  return p;
}
static void json_known_prototypes(json_out* b);
static void jo_begin(json_out* b, json_replacer* rep){
  b->p = b->small; b->len = 0; b->cap = JSON_OUT_SMALL; b->heap = b->wide = b->high = b->gap_n = 0;
  b->path = NULL; b->rep = rep; b->at = 0; b->plain_n = 0;
  memset(b->plain, 0, sizeof b->plain);
  b->outer = g_json_out; g_json_out = b;
  ts_prim_field_init();
  if (g_tojson_named) json_known_prototypes(b);
}
/* What a text holds besides its collector's cells, freed: at its end, and by a throw that leaves it. */
static void jo_end(json_out* b){
  for (json_path* q = b->path; q; q = q->up){ free(q->rest); q->rest = NULL; }
  jo_release_buffer(b);
  g_json_out = b->outer;
}
static TS_RT_COLD_CALL void json_abandon(struct json_out* keep){ while (g_json_out != keep) jo_end(g_json_out); }

static TS_RT_SLOW_CALL void jo_grow(json_out* b, size_t more){
  size_t need = b->len + more, cap = b->cap * 2u;
  while (cap < need) cap *= 2u;
  size_t bytes = cap << b->wide;
  if (bytes < 4096u) bytes = 4096u;
  if (b->heap){
    b->p = (char*)realloc(b->p, bytes);
    if (!b->p) ts_abort_msg("out of memory writing a JSON text");
  } else {
    char* p = jo_take_buffer(&bytes);
    memcpy(p, b->p, b->len << b->wide);
    b->p = p; b->heap = 1;
  }
  b->cap = bytes >> b->wide;
}
static TS_RT_SLOW_CALL void jo_widen(json_out* b){
  size_t bytes = b->cap * 2u;
  if (bytes < 4096u) bytes = 4096u;
  char* p = jo_take_buffer(&bytes);
  uint16_t* to = (uint16_t*)p; const unsigned char* from = (const unsigned char*)b->p;
  for (size_t i = 0; i < b->len; i++) to[i] = from[i];
  jo_release_buffer(b);
  b->p = p; b->heap = 1; b->cap = bytes >> 1; b->wide = 1;
}
TS_RT_ALWAYS_INLINE void jo_need(json_out* b, size_t n){ if (TS_RT_UNLIKELY(b->len + n > b->cap)) jo_grow(b, n); }
TS_RT_ALWAYS_INLINE void jo_put_fast(json_out* b, char c){
  if (TS_RT_UNLIKELY(b->wide)) ((uint16_t*)b->p)[b->len++] = (unsigned char)c; else b->p[b->len++] = c;
}
TS_RT_ALWAYS_INLINE void jo_put(json_out* b, char c){ jo_need(b, 1); jo_put_fast(b, c); }
static TS_RT_SLOW_CALL void jo_ascii_wide(json_out* b, const char* s, uint32_t n){
  jo_need(b, n);
  uint16_t* o = (uint16_t*)b->p + b->len;
  for (uint32_t i = 0; i < n; i++) o[i] = (unsigned char)s[i];
  b->len += n;
}
/* `n` bytes of ASCII that can be read 16 at a time past their end */
TS_RT_ALWAYS_INLINE void jo_padded(json_out* b, const char* s, uint32_t n){
  if (TS_RT_UNLIKELY(b->wide)){ jo_ascii_wide(b, s, n); return; }
  jo_need(b, (size_t)n + 16u);
  char* o = b->p + b->len;
  memcpy(o, s, 16);
  if (TS_RT_UNLIKELY(n > 16u)) memcpy(o + 16, s + 16, n - 16u);
  b->len += n;
}
static void jo_ascii(json_out* b, const char* s, uint32_t n){
  if (TS_RT_UNLIKELY(b->wide)){ jo_ascii_wide(b, s, n); return; }
  jo_need(b, n); memcpy(b->p + b->len, s, n); b->len += n;
}
static void jo_word(json_out* b, const char* s){ jo_ascii(b, s, (uint32_t)strlen(s)); }
static TS_RT_SLOW_CALL void jo_newline(json_out* b, int depth){
  size_t n = 1u + (size_t)depth * b->gap_n;
  for (uint32_t k = 0; k < b->gap_n; k++) if (b->gap[k] > 0xFFu && !b->wide) jo_widen(b);
  jo_need(b, n);
  if (b->wide){
    uint16_t* o = (uint16_t*)b->p + b->len; *o++ = '\n';
    for (int i = 0; i < depth; i++) for (uint32_t k = 0; k < b->gap_n; k++) *o++ = b->gap[k];
  } else {
    char* o = b->p + b->len; *o++ = '\n';
    for (int i = 0; i < depth; i++) for (uint32_t k = 0; k < b->gap_n; k++){ *o++ = (char)b->gap[k]; b->high |= b->gap[k] >= 0x80u; }
  }
  b->len += n;
}

/* ---- texts ---- */
/* The escape of a unit below 0x20, of a quotation mark, a backslash or a lone surrogate */
static uint32_t json_escape(uint16_t c, char out[6]){
  static const char hex[] = "0123456789abcdef";
  out[0] = '\\';
  switch (c){
    case '"': out[1] = '"'; return 2;
    case '\\': out[1] = '\\'; return 2;
    case '\n': out[1] = 'n'; return 2;
    case '\r': out[1] = 'r'; return 2;
    case '\t': out[1] = 't'; return 2;
    case '\b': out[1] = 'b'; return 2;
    case '\f': out[1] = 'f'; return 2;
  }
  out[1] = 'u';
  for (int i = 0; i < 4; i++) out[2 + i] = hex[(c >> (12 - 4 * i)) & 15];
  return 6;
}
#define JSON_ONES 0x0101010101010101ull
#define JSON_TOPS 0x8080808080808080ull
/* the bytes of a word that are no text as they stand: below 0x20, a quotation mark, a backslash (the lowest marked byte is
   one, those above it may not be) */
TS_RT_ALWAYS_INLINE uint64_t json_odd_bytes(uint64_t w){
  uint64_t q = w ^ (JSON_ONES * '"'), s = w ^ (JSON_ONES * '\\');
  return (((w - JSON_ONES * 0x20u) & ~w) | ((q - JSON_ONES) & ~q) | ((s - JSON_ONES) & ~s)) & JSON_TOPS;
}
/* `n` Latin-1 bytes quoted into a buffer of bytes */
static void json_quote_bytes(json_out* b, const unsigned char* s, uint32_t n){
  jo_need(b, (size_t)n + 2u);
  unsigned char* o = (unsigned char*)b->p + b->len;
  uint64_t seen = 0;
  uint32_t i = 0;
  *o++ = '"';
  for (;;){
#if defined(__ARM_NEON)
    uint8x16_t any = vdupq_n_u8(0);
    for (; i + 16u <= n; i += 16u, o += 16){
      uint8x16_t v = vld1q_u8(s + i);
      uint8x16_t odd = vorrq_u8(vcltq_u8(v, vdupq_n_u8(0x20)), vorrq_u8(vceqq_u8(v, vdupq_n_u8('"')), vceqq_u8(v, vdupq_n_u8('\\'))));
      if (TS_RT_UNLIKELY(vmaxvq_u8(odd))) break;
      vst1q_u8(o, v);
      any = vorrq_u8(any, v);
    }
    if (vmaxvq_u8(any) >= 0x80u) b->high = 1;
#elif defined(__SSE2__)
    int any = 0;
    for (; i + 16u <= n; i += 16u, o += 16){
      __m128i v = _mm_loadu_si128((const __m128i*)(s + i));
      __m128i odd = _mm_or_si128(_mm_cmpeq_epi8(_mm_max_epu8(v, _mm_set1_epi8(0x20)), _mm_set1_epi8(0x20)),
                                 _mm_or_si128(_mm_cmpeq_epi8(v, _mm_set1_epi8('"')), _mm_cmpeq_epi8(v, _mm_set1_epi8('\\'))));
      odd = _mm_andnot_si128(_mm_cmpeq_epi8(v, _mm_set1_epi8(0x20)), odd);   /* (the maximum marks a space too) */
      if (TS_RT_UNLIKELY(_mm_movemask_epi8(odd))) break;
      _mm_storeu_si128((__m128i*)o, v);
      any |= _mm_movemask_epi8(v);
    }
    if (any) b->high = 1;
#endif
    for (; i + 8u <= n; i += 8u, o += 8){
      uint64_t w; memcpy(&w, s + i, 8);
      if (TS_RT_UNLIKELY(json_odd_bytes(w))) break;
      memcpy(o, &w, 8);
      seen |= w;
    }
    if (TS_RT_LIKELY(i + 4u <= n)){
      uint32_t h; memcpy(&h, s + i, 4);
      if (TS_RT_LIKELY(!(json_odd_bytes(h | 0x2020202000000000ull)))){ memcpy(o, &h, 4); seen |= h; i += 4u; o += 4; }
    }
    for (; i < n; i++){
      unsigned char c = s[i];
      if (TS_RT_UNLIKELY(c < 0x20u || c == '"' || c == '\\')) break;
      *o++ = c; seen |= c;
    }
    if (TS_RT_LIKELY(i == n)) break;
    b->len = (size_t)((char*)o - b->p);
    jo_need(b, (size_t)(n - i) + 7u);
    o = (unsigned char*)b->p + b->len;
    o += json_escape(s[i++], (char*)o);
  }
  *o++ = '"';
  if (seen & JSON_TOPS) b->high = 1;
  b->len = (size_t)((char*)o - b->p);
}
/* `n` units (at any address) quoted into the buffer */
static void json_quote_units(json_out* b, const char* s, uint32_t n){
  if (!b->wide){
    uint16_t all = 0;
    for (uint32_t i = 0; i < n; i++) all |= ts_u16_at(s, i);
    if (all > 0xFFu) jo_widen(b);
    else {
      jo_put(b, '"');
      for (uint32_t i = 0; i < n; i++){
        uint16_t c = ts_u16_at(s, i);
        if (c < 0x20u || c == '"' || c == '\\'){ char e[6]; uint32_t k = json_escape(c, e); jo_ascii(b, e, k); continue; }
        b->high |= c >= 0x80u;
        jo_put(b, (char)c);
      }
      jo_put(b, '"');
      return;
    }
  }
  jo_need(b, (size_t)n + 2u);
  uint16_t* o = (uint16_t*)b->p + b->len;
  *o++ = '"';
  for (uint32_t i = 0;;){
#if TS_U16_VEC
    for (; i + 8u <= n; i += 8u, o += 8){
      ts_u16x8 v = ts_u16x8_load(s + 2u * i);
      ts_u16x8 odd = ts_u16x8_or(ts_u16x8_or(ts_u16x8_eq(v, ts_u16x8_splat('"')), ts_u16x8_eq(v, ts_u16x8_splat('\\'))),
                                 ts_u16x8_or(ts_u16x8_eq(ts_u16x8_and(v, ts_u16x8_splat(0xFFE0)), ts_u16x8_splat(0)),
                                             ts_u16x8_eq(ts_u16x8_and(v, ts_u16x8_splat(0xF800)), ts_u16x8_splat(0xD800))));
      if (TS_RT_UNLIKELY(ts_u16x8_any(odd))) break;
      memcpy(o, s + 2u * i, 16);
    }
#endif
    uint32_t stop = n - i < 8u ? n : i + 8u;     /* the units of the block that stopped, one at a time */
    for (; i < stop; i++){
      uint16_t c = ts_u16_at(s, i);
      if ((c & 0xF800u) == 0xD800u){
        if (c < 0xDC00u && i + 1u < n && (ts_u16_at(s, i + 1u) & 0xFC00u) == 0xDC00u){ *o++ = c; *o++ = ts_u16_at(s, ++i); continue; }
      } else if (TS_RT_LIKELY(c >= 0x20u && c != '"' && c != '\\')){ *o++ = c; continue; }
      b->len = (size_t)(o - (uint16_t*)b->p);
      jo_need(b, (size_t)(n - i) + 7u);
      o = (uint16_t*)b->p + b->len;
      char e[6]; uint32_t k = json_escape(c, e);
      for (uint32_t x = 0; x < k; x++) *o++ = (unsigned char)e[x];
    }
    if (i >= n) break;
  }
  *o++ = '"';
  b->len = (size_t)(o - (uint16_t*)b->p);
}
static TS_RT_SLOW_CALL void json_quote_bytes_wide(json_out* b, const unsigned char* s, uint32_t n){
  jo_need(b, (size_t)n + 2u);
  uint16_t* o = (uint16_t*)b->p + b->len;
  *o++ = '"';
  for (uint32_t i = 0; i < n; i++){
    unsigned char c = s[i];
    if (TS_RT_LIKELY(c >= 0x20u && c != '"' && c != '\\')){ *o++ = c; continue; }
    b->len = (size_t)(o - (uint16_t*)b->p);
    jo_need(b, (size_t)(n - i) + 7u);
    o = (uint16_t*)b->p + b->len;
    char e[6]; uint32_t k = json_escape(c, e);
    for (uint32_t x = 0; x < k; x++) *o++ = (unsigned char)e[x];
  }
  *o++ = '"';
  b->len = (size_t)(o - (uint16_t*)b->p);
}
static inline void json_put_string(json_out* b, tsv v){
  char short_data[TS_SHORTSTR_MAX];
  ts_strview s = ts_str_view_typed(v);
  const char* data = ts_str_view_data(&s, short_data);
  if (TS_RT_UNLIKELY(s.flags & TS_STR_FLAG_UTF16)) json_quote_units(b, data, s.len);
  else if (TS_RT_UNLIKELY(b->wide)) json_quote_bytes_wide(b, (const unsigned char*)data, s.len);
  else json_quote_bytes(b, (const unsigned char*)data, s.len);
}
/* every byte of a name is printable ASCII that needs no escape */
static int json_bytes_clean_ascii(const char* d, uint32_t len){
  uint32_t i = 0;
  for (; i + 8u <= len; i += 8u){ uint64_t w; memcpy(&w, d + i, 8); if (json_odd_bytes(w) | (w & JSON_TOPS)) return 0; }
  for (; i < len; i++){ unsigned char c = (unsigned char)d[i]; if (c < 0x20u || c == '"' || c == '\\' || c >= 0x80u) return 0; }
  return 1;
}
static void json_put_name(json_out* b, ts_key key){
  const char* name = ts_field_name(key); uint32_t len = ts_field_name_len(key);
  if (TS_RT_LIKELY(json_bytes_clean_ascii(name, len))){
    jo_put(b, '"'); jo_ascii(b, name, len); jo_put(b, '"');
    return;
  }
  uint16_t few[64]; uint16_t* u = len <= 64u ? few : (uint16_t*)malloc(sizeof(uint16_t) * (size_t)len);
  if (!u) ts_abort_msg("out of memory writing a JSON text");
  uint32_t n = 0;
  for (uint32_t i = 0; i < len;){
    uint32_t c = utf8_next_cp_allow_surrogate((const unsigned char*)name, len, &i);
    if (c > 0xFFFFu){ c -= 0x10000u; u[n++] = (uint16_t)(0xD800u + (c >> 10)); u[n++] = (uint16_t)(0xDC00u + (c & 0x3FFu)); }
    else u[n++] = (uint16_t)c;
  }
  json_quote_units(b, (const char*)u, n);
  if (u != few) free(u);
}

/* ---- numbers ---- */
#define JSON_NUM_MAX TS_NUM_CHARS
/* the number in the JSON_NUM_MAX bytes at `o`; how many it has */
TS_RT_ALWAYS_INLINE uint32_t json_number(char* o, double d){
  if (TS_RT_LIKELY(d > -2147483649.0 && d < 2147483648.0)){
    int32_t i = (int32_t)d;
    if (TS_RT_LIKELY((double)i == d)) return ts_i32_to_str(i, o);
  }
  if (TS_RT_UNLIKELY(!(d - d == 0))){ memcpy(o, "null", 4); return 4; }   /* NaN, an infinity */
  return ts_num_to_chars(d, o);
}
static void json_put_number(json_out* b, double d){
  if (TS_RT_UNLIKELY(b->wide)){ char t[JSON_NUM_MAX]; uint32_t n = json_number(t, d); jo_ascii_wide(b, t, n); return; }
  jo_need(b, JSON_NUM_MAX);
  b->len += json_number(b->p + b->len, d);
}
double ts_json_num_len(double d){ char t[JSON_NUM_MAX]; return (double)json_number(t, d); }
static double json_quoted_view_len(ts_strview s){
  double n = 2.0; /* quotes */
  for (uint32_t i = 0; i < s.len; i++){
    uint32_t c = ts_str_cp_at_view(s, &i);
    switch (c){
      case '"': case '\\': case '\n': case '\r': case '\t': case '\b': case '\f': n += 2.0; break;
      default: n += (c < 0x20u || ts_is_surrogate_code_unit(c)) ? 6.0 : (c > 0xFFFFu ? 2.0 : 1.0);
    }
  }
  return n;
}
double ts_json_string_len_fast(tsv v){ return json_quoted_view_len(ts_str_view_typed(v)); }
double ts_json_string_len(tsv v){ return ts_is_str(v) ? ts_json_string_len_fast(v) : ts_json_stringify_len(v); }

/* ---- the program's code ---- */
static ts_key json_date_key(void){
  static ts_key k;
#if TS_ISO_MODE
  return ts_cached_key_at(&k, "__date_ms", 9, 0u);
#else
  if (!k) k = ts_intern_field("__date_ms", 9);
  return k;
#endif
}
static ts_key raw_json_key(void){
  static ts_key k;
#if TS_ISO_MODE
  return ts_cached_key_at(&k, "__raw_json", 10, 0u);
#else
  if (!k) k = ts_intern_field("__raw_json", 10);
  return k;
#endif
}
/* The names that an open object still has to write, kept before code of the program runs. */
static void json_settle_frame(json_path* q){
  q->settled = 1;
  if (q->kind == JFRAME_OTHER) return;
  ts_object* o = (ts_object*)ts_ptr(*q->slot);
  uint32_t total = q->kind == JFRAME_PLAN ? q->plan->n : q->fields + obj_map(o)->len;
  if (q->pos + 1u >= total) return;
  q->rest = (ts_key*)malloc(sizeof(ts_key) * (size_t)(total - q->pos - 1u));
  if (!q->rest) ts_abort_msg("out of memory writing a JSON text");
  ts_class_reg* reg = q->kind == JFRAME_WALK && q->fields ? class_reg_for(o) : NULL;
  for (uint32_t i = q->pos + 1u; i < total; i++){
    if (q->kind == JFRAME_PLAN) q->rest[q->rest_n++] = q->plan->e[i].key;
    else if (i < q->fields){ ts_key k = class_reg_field_key(reg, (int)i); if (sized_field_enumerable(o, k)) q->rest[q->rest_n++] = k; }
    else if (prop_enum_data_at(o, i - q->fields)) q->rest[q->rest_n++] = obj_key_at(o, i - q->fields);
  }
}
static void json_before_outer(json_out* b, json_path* q){
  for (; q && !q->settled; q = q->up) json_settle_frame(q);
  memset(b->plain, 0, sizeof b->plain);
}
static inline void json_before_program(json_out* b){ json_before_outer(b, b->path); }
/* toJSON's and the replacer's argument: the name as a text */
static tsv json_key_string(uint64_t at){
  if (at >> 32){ char t[16]; return ts_new_string_ascii(t, ts_i32_to_str((int32_t)(uint32_t)at, t)); }
  return ts_key_to_value((ts_key)at);
}
/* SerializeJSONProperty step 2: a value with a callable `toJSON` is what that gives for the name. */
static TS_RT_SLOW_CALL tsv json_apply_tojson(json_out* b, tsv v, uint64_t at, int root){
  ts_gc_root(&v);
  json_before_program(b);      /* (the property can be a getter) */
  tsv tj = g_tojson_named ? ts_prim_method(v, g_tojson_field, g_tojson_key) : TS_UNDEFINED;
  if (!ts_is_callable(tj)){
    /* a Date (the object carrying the time value at the reserved field) serializes as its
       Date.prototype.toJSON would: the ISO string, null when invalid */
    ts_key kd = json_date_key();
    if (((ts_gc_header*)ts_ptr(v))->kind == TS_KIND_OBJECT && ts_has_own(v, kd)){
      tsv ms = ts_get(v, kd);
      v = ts_date_to_json(ts_is_num(ms) ? ts_to_num(ms) : NAN);
    }
    ts_gc_unroot(1);
    return v;
  }
  ts_gc_root(&tj);
  tsv ks = root ? ts_ascii_small_string(0, 0) : json_key_string(at);
  ts_gc_root(&ks);
  tsv args[2] = { v, ks };
  tsv r = ts_call_method(tj, args, 2);   /* this = v, arg0 = key (dropped for an arrow or a plain function value) */
  ts_gc_unroot(3);
  return r;
}
/* SerializeJSONProperty step 3: the replacer function on (holder, key, value), after toJSON. */
static TS_RT_SLOW_CALL tsv json_apply_replacer(json_out* b, tsv holder, uint64_t at, int root, tsv val){
  ts_gc_root(&holder); ts_gc_root(&val);
  json_before_program(b);
  tsv ks = root ? ts_ascii_small_string(0, 0) : json_key_string(at);
  ts_gc_root(&ks);
  tsv args[3] = { holder, ks, val };
  tsv r = ts_call_method(b->rep->fn, args, 3);   /* this = holder, arg0 = key, arg1 = value (the receiver dropped for an arrow) */
  ts_gc_unroot(3);
  return r;
}

/* ---- plans, and which objects have no toJSON ---- */
static ts_key primitive_slot_key(void);
static int json_key_special(ts_key k){ return (g_tojson_named && (k == g_tojson_field || (g_tojson_key && k == g_tojson_key))) || k == json_date_key() || k == raw_json_key() || k == primitive_slot_key(); }
static int json_own_tojson(ts_object* o){
  return g_tojson_named && (pref_ok(prop_find(o, g_tojson_field)) || (g_tojson_key && pref_ok(prop_find(o, g_tojson_key))) || class_has_field(o, g_tojson_field));
}
static TS_RT_SLOW_CALL int json_own_special(ts_object* o){
  return json_own_tojson(o) || pref_ok(prop_find(o, json_date_key())) || pref_ok(prop_find(o, raw_json_key())) || pref_ok(prop_find(o, primitive_slot_key()));
}
static json_plan* json_plan_make(uint64_t id, const ts_class_reg* reg, uint32_t sid, uint32_t n){
  json_plan_entry tmp[JSON_PLAN_MAX];
  uint32_t m = 0, text_n = 0, indexed = 0; int special = 0;
  for (uint32_t i = 0; i < n; i++){
    json_plan_entry e; memset(&e, 0, sizeof e);
    if (reg){ e.key = reg->fields[i].name_id; e.at = (uint32_t)reg->fields[i].offset; e.how = JPLAN_FIELD; e.numeric = (uint8_t)reg->fields[i].numeric; }
    else {
      uint8_t f = g_ts_shape_flags[sid][i];
      e.key = g_ts_shape_keys[sid][i]; e.at = i;
      e.how = (f & TS_PROP_ACCESSOR) ? JPLAN_GETTER : (f & TS_PROP_INT32) ? JPLAN_INT32 : JPLAN_SLOT;
      if (json_key_special(e.key)) special = 1;
      if (!(f & TS_PROP_ENUMERABLE) || !field_enumerable(e.key)) continue;
    }
    if (json_key_special(e.key)) special = 1;
    if (reg && class_field_is_private(e.key)) continue;
    const char* name = ts_field_name(e.key); uint32_t len = ts_field_name_len(e.key);
    if (!name) continue;
    if (json_bytes_clean_ascii(name, len)){ e.text = text_n; e.text_n = len + 4u; text_n += len + 4u; }
    /* the integer keys come first, in their order */
    uint32_t idx, to = m;
    if (prop_key_is_array_index(e.key, &idx)){
      for (to = 0; to < indexed; to++){ uint32_t x = 0; prop_key_is_array_index(tmp[to].key, &x); if (x > idx) break; }
      memmove(tmp + to + 1, tmp + to, (m - to) * sizeof tmp[0]);
      indexed++;
    }
    tmp[to] = e; m++;
  }
  size_t head = sizeof(json_plan) + m * sizeof(json_plan_entry), bytes = head + text_n + 16u;
  if (g_json_plan_bytes + bytes > JSON_PLAN_BYTES_MAX) return NULL;
  json_plan* p = (json_plan*)malloc(bytes);
  if (!p) return NULL;
  g_json_plan_bytes += bytes;
  char* t = (char*)p + head;
  memset(t, 0, text_n + 16u);
  p->id = id; p->text = t; p->n = m; p->special = (uint8_t)special;
  for (uint32_t i = 0; i < m; i++){
    p->e[i] = tmp[i];
    if (!tmp[i].text_n) continue;
    char* at = t + tmp[i].text; uint32_t len = tmp[i].text_n - 4u;
    at[0] = ','; at[1] = '"'; memcpy(at + 2, ts_field_name(tmp[i].key), len); at[2 + len] = '"'; at[3 + len] = ':';
  }
  return p;
}
static TS_RT_SLOW_CALL const json_plan* json_plan_new(uint64_t id, const ts_class_reg* reg, uint32_t sid, uint32_t n, uint32_t slot){
  if (!g_json_plans && !(g_json_plans = (json_plan**)calloc(JSON_PLAN_BUCKETS, sizeof(json_plan*)))) return NULL;
  json_plan* p = json_plan_make(id, reg, sid, n);
  if (!p) return NULL;
  p->next = g_json_plans[slot]; g_json_plans[slot] = p;
  return p;
}
/* The plan of an object of kind OBJECT (a plain object, a class's instance), or NULL: the walk */
static inline const json_plan* json_plan_of(ts_object* o){
  const ts_class_reg* reg = NULL; uint64_t id; uint32_t sid = 0, n;
  if (ts_obj_is_sized(o)){
    /* an instance with properties of its own beside the fields, or with a field's attributes changed, has a map */
    if (ts_obj_has_ext(o) || ((o->h.flags & TS_HDR_SIDECAR) ? obj_map(o)->len != 0 : !ts_obj_is_compact(o) && obj_map(o)->len != 0)) return NULL;
    reg = class_reg_for_sized_in(o);
    if (!reg) return NULL;
    id = (uint64_t)(uintptr_t)reg->fields; n = (uint32_t)reg->nfields;
  } else {
    sid = ts_obj_shape_id(o);
    if (sid == TS_SHAPE_NONE) return NULL;
    id = ((uint64_t)sid << 1) | 1u; n = obj_map(o)->len;
  }
  if (TS_RT_UNLIKELY(n > JSON_PLAN_MAX)) return NULL;
  uint32_t slot = (uint32_t)((id * 0x9E3779B97F4A7C15ull) >> 56);
  if (TS_RT_LIKELY(g_json_plans != NULL))
    for (const json_plan* p = g_json_plans[slot]; p; p = p->next) if (TS_RT_LIKELY(p->id == id)) return p;
  return json_plan_new(id, reg, sid, n, slot);
}
static int json_chain_plain(tsv p){
  for (int k = 0; k < 64; k++){
    if (!ts_proto_ref(p)) return 1;
    if (!ts_is_obj(p) || (g_has_proxies && ts_is_proxy(p)) || ts_is_prim_cell(p)) return 0;
    ts_object* o = (ts_object*)ts_ptr(p);
    if (json_own_tojson(o)) return 0;
    p = ts_obj_proto(o);
  }
  return 0;
}
/* Object.prototype and Array.prototype, when neither has a toJSON: known from one text to the next while both keep their
   shapes (a shape has one sequence of keys) and the epoch does not move (a prototype relinked, shapes given back). */
static void json_known_prototypes(json_out* b){
  tsv op = g_object_proto_v, ap = ts_array_proto();
  if (TS_RT_UNLIKELY(!ts_is_obj(op) || !ts_is_obj(ap) || (g_has_proxies && (ts_is_proxy(op) || ts_is_proxy(ap))))) return;
  ts_object* o = (ts_object*)ts_ptr(op); ts_object* a = (ts_object*)ts_ptr(ap);
  uint32_t ow = ts_shape_word(o), aw = ts_shape_word(a);
  if (TS_RT_UNLIKELY(g_json_plain_epoch != g_prop_add_epoch || g_json_plain_shapes[0] != ow || g_json_plain_shapes[1] != aw)){
    if (!prop_epoch_live() || !obj_shaped(o) || !obj_shaped(a) || ts_obj_proto(a) != op || !json_chain_plain(ap)) return;
    g_json_plain_epoch = g_prop_add_epoch; g_json_plain_shapes[0] = ow; g_json_plain_shapes[1] = aw;
  }
  b->plain[0] = op; b->plain[1] = ts_bool(1); b->plain_n = 2;
}
/* The object `v`, nothing of its own named toJSON: does its prototype give it none? Known of the prototype, or asked.
   (true stands for an array's default prototype, which is a call away.) */
static TS_RT_SLOW_CALL int json_proto_ask(json_out* b, tsv v, tsv known){
  tsv proto = ts_obj_proto((ts_object*)ts_ptr(v));
  if (!json_chain_plain(proto)) return 0;
  b->plain[b->plain_n++ & 3u] = known;
  return 1;
}
TS_RT_ALWAYS_INLINE int json_proto_plain(json_out* b, tsv v, tsv known){
  if (TS_RT_LIKELY(b->plain[0] == known || b->plain[1] == known || b->plain[2] == known || b->plain[3] == known)) return 1;
  return json_proto_ask(b, v, known);
}
/* `v` has the object selector. Step 2 for it; *plan is what to write it by, if it has one and is still itself. */
TS_RT_ALWAYS_INLINE tsv json_resolve(json_out* b, tsv v, uint64_t at, int root, const json_plan** plan){
  ts_object* o = (ts_object*)ts_obj_ptr(v);
  *plan = NULL;
  if (TS_RT_LIKELY(o->h.kind == TS_KIND_OBJECT)){
    const json_plan* p = json_plan_of(o);
    if (TS_RT_LIKELY(p ? !p->special : !json_own_special(o)))
      if (TS_RT_LIKELY(!g_tojson_named) || json_proto_plain(b, v, ts_obj_proto(o))){ *plan = p; return v; }
  } else if (o->h.kind == TS_KIND_ARRAY){
    if (TS_RT_LIKELY(!g_tojson_named)) return v;
    if (TS_RT_LIKELY(ts_obj_is_compact(o) && !ts_obj_has_ext(o))){ if (TS_RT_LIKELY(json_proto_plain(b, v, ts_bool(1)))) return v; }
    else if (obj_map(o)->len == 0 && json_proto_plain(b, v, ts_obj_proto(o))) return v;
  }
  return json_apply_tojson(b, v, at, root);
}

/* ---- cycles and depth ---- */
/* Open an object or array: a value already open on the path is a cycle (json_throw_cycle); past a depth the
   C stack cannot take, V8's RangeError for a stack overflow. Below 1024 levels every value
   is looked up on the path, as V8 does; deeper, every 1024th, or a chain of a million links costs
   half a million million steps: a cycle that long is found up to 1024 levels late. */
#define TS_JSON_MAX_DEPTH 2000000
typedef struct { const json_path* at; const void* p; uint32_t level; } json_step;
static int json_step_cmp(const void* a, const void* b){
  const json_step* x = (const json_step*)a; const json_step* y = (const json_step*)b;
  return x->p != y->p ? (x->p < y->p ? -1 : 1) : x->level < y->level ? -1 : x->level > y->level;
}
static void json_cycle_step(jbuf* t, const char* lead, uint64_t at){
  jb_putz(t, lead);
  if (at >> 32){ char n[24]; snprintf(n, sizeof n, "index %u", (uint32_t)at); jb_putz(t, n); return; }
  const char* name = ts_field_name((uint32_t)at); uint32_t len = ts_field_name_len((uint32_t)at);
  if (!len){ jb_putz(t, "<anonymous>"); return; }
  jb_putz(t, "property '"); jb_puts(t, name, len); jb_putc(t, '\'');
}
static void json_cycle_object(jbuf* t, tsv v){
  jb_putz(t, "object with constructor '");
  jb_putz(t, g_has_proxies && ts_is_proxy(v) ? "Object" : ts_obj_ctor_name_for_message(v));
  jb_putz(t, "'");
}
/* V8's message: the object the cycle starts at, the first two steps and the last one, the step that closes it.
   `last`, which stands on the path already, is the newest step; a cycle found late has gone around, and its first
   repeated object is the one the message is about. */
static TS_RT_COLD_CALL void json_throw_cycle(const json_path* last){
  uint32_t n = 0;
  for (const json_path* q = last; q; q = q->up) n++;
  json_step* steps = (json_step*)malloc(2u * (size_t)n * sizeof(json_step));
  json_step* sorted = steps + n;
  uint32_t i = n;
  for (const json_path* q = last; q; q = q->up){ i--; steps[i].at = q; steps[i].p = ts_ptr(*q->slot); steps[i].level = i; }
  memcpy(sorted, steps, n * sizeof(json_step));
  qsort(sorted, n, sizeof(json_step), json_step_cmp);
  uint32_t start = 0, close = n - 1;
  for (i = 1; i < n; i++)
    if (sorted[i].p == sorted[i - 1].p && sorted[i].level <= close){ close = sorted[i].level; start = sorted[i - 1].level; }
  jbuf t; jb_init(&t);
  jb_putz(&t, "Converting circular structure to JSON\n    --> starting at ");
  json_cycle_object(&t, *steps[start].at->slot);
  for (i = start + 1; i < close; i++){
    if (i == start + 3 && i + 1 < close){ jb_putz(&t, "\n    |     ..."); i = close - 1; }
    json_cycle_step(&t, "\n    |     ", steps[i].at->at);
    jb_putz(&t, " -> ");
    json_cycle_object(&t, *steps[i].at->slot);
  }
  json_cycle_step(&t, "\n    --- ", steps[close].at->at);
  jb_putz(&t, " closes the circle");
  free(steps);
  tsv message = ts_new_string(t.p, (uint32_t)t.len);
  jb_free(&t);
  ts_throw(ts_new_error(TS_ERR_TYPE, message));
}
TS_RT_ALWAYS_INLINE void json_enter(json_out* b, json_path* node, tsv* slot, int depth){
  if (TS_RT_UNLIKELY(depth > TS_JSON_MAX_DEPTH)) ts_throw_range_error_msg("Maximum call stack size exceeded");
  node->slot = slot; node->up = b->path; node->at = b->at;
  node->kind = JFRAME_OTHER; node->settled = 0; node->rest = NULL; node->rest_n = 0;
  if (depth < 1024 || (depth & 1023) == 0){
    void* p = ts_ptr(*slot);
    for (json_path* q = b->path; q; q = q->up)
      if (TS_RT_UNLIKELY(ts_ptr(*q->slot) == p)) json_throw_cycle(node);
  }
  b->path = node;
}
static inline void json_leave(json_out* b, json_path* node){
  b->path = node->up;
  if (TS_RT_UNLIKELY(node->rest != NULL)){ free(node->rest); node->rest = NULL; }
}

/* ---- values ---- */
static tsv wrapper_value(tsv v);
static void json_put_cell(json_out* b, tsv v, const json_plan* plan, int depth);
/* SerializeJSONProperty from step 2 on: 0 when there is nothing to write (undefined, a function, a symbol), and nothing has
   been written. `text`, `,"name":`, comes before the value: a property's (NULL: the name is quoted here); `name` 0: an
   element, which has none. */
enum { JSON_ELEMENT, JSON_NAMED, JSON_ROOT };
static TS_RT_SLOW_CALL void json_put_name_gap(json_out* b, ts_key key, const char* text, uint32_t text_n, int first, int depth){
  if (!first) jo_put(b, ',');
  if (b->gap_n) jo_newline(b, depth + 1);
  if (text) jo_ascii(b, text + 1, text_n - 1u);
  else { json_put_name(b, key); jo_put(b, ':'); }
  if (b->gap_n) jo_put(b, ' ');
}
TS_RT_ALWAYS_INLINE void json_open_member(json_out* b, ts_key key, const char* text, uint32_t text_n, int first, int depth){
  if (TS_RT_LIKELY(text && !b->gap_n)) jo_padded(b, text + first, text_n - (uint32_t)first);
  else json_put_name_gap(b, key, text, text_n, first, depth);
}
TS_RT_ALWAYS_INLINE int json_put_value(json_out* b, tsv holder, tsv v, uint64_t at, int where, const char* text, uint32_t text_n, int first, int depth){
  const json_plan* plan = NULL;
  if (ts_is_obj(v)) v = json_resolve(b, v, at, where == JSON_ROOT, &plan);
  if (TS_RT_UNLIKELY(b->rep != NULL) && !ts_is_undef(b->rep->fn)){ v = json_apply_replacer(b, holder, at, where == JSON_ROOT, v); plan = NULL; }
  /* a Number, String or Boolean object becomes its value after toJSON and the replacer, which see the object
     (SerializeJSONProperty step 4: the root's was unwrapped first, so a replacer saw 3 for `new Number(3)`) */
  if (TS_RT_UNLIKELY(g_has_wrappers)){ tsv w = wrapper_value(v); if (w != TS_UNDEFINED && !ts_is_symbol(w)){ v = w; plan = NULL; } }
#define JSON_OPEN() do { if (where == JSON_NAMED) json_open_member(b, (ts_key)at, text, text_n, first, depth); } while (0)
  if (ts_is_num(v)){ JSON_OPEN(); json_put_number(b, ts_to_num(v)); return 1; }
  if (ts_is_str(v)){ JSON_OPEN(); json_put_string(b, v); return 1; }
  if (ts_is_obj(v)){
    if (TS_RT_UNLIKELY(ts_is_prim_cell(v))){
      if (ts_is_symbol(v)) return 0;
      ts_throw_type_error_msg("Do not know how to serialize a BigInt");
    }
    if (TS_RT_UNLIKELY(g_has_proxies) && ts_is_proxy(v) && ts_is_callable(v)) return 0;
    JSON_OPEN();
    b->at = at;
    json_put_cell(b, v, plan, depth + (where != JSON_ROOT));
    return 1;
  }
  if (ts_is_undef(v) || ts_is_func(v)) return 0;
  JSON_OPEN();
  if (ts_is_bool(v)) jo_word(b, (v & 1) ? "true" : "false");
  else jo_word(b, "null");
  return 1;
#undef JSON_OPEN
}
static void json_put_array(json_out* b, tsv v, int depth){
  json_path node;
  ts_gc_root(&v);
  json_enter(b, &node, &v, depth);
  uint32_t len = ((ts_array*)ts_obj_ptr(v))->len;
  jo_put(b, '[');
  for (uint32_t i = 0; i < len; i++){
    ts_array* a = (ts_array*)ts_obj_ptr(v);
    tsv elem;
    if (TS_RT_LIKELY(i < a->len && i < a->cap && !array_is_hole(a->data[i]))){
      elem = a->data[i];
      if (ts_is_num(elem) && TS_RT_LIKELY(!b->gap_n && !b->rep && !b->wide)){
        jo_need(b, JSON_NUM_MAX + 1u);
        b->p[b->len] = ',';
        b->len += i != 0;
        b->len += json_number(b->p + b->len, ts_to_num(elem));
        continue;
      }
    } else {
      if (g_proto_elements) json_before_program(b);      /* (an accessor of a prototype answers a hole) */
      elem = ts_array_get(v, i);
    }
    if (i) jo_put(b, ',');
    if (TS_RT_UNLIKELY(b->gap_n)) jo_newline(b, depth + 1);
    if (!json_put_value(b, v, elem, TS_JSON_AT_INDEX(i), JSON_ELEMENT, NULL, 0, 0, depth)) jo_word(b, "null");   /* holes/undef -> null */
  }
  json_leave(b, &node);
  if (len && b->gap_n) jo_newline(b, depth);
  jo_put(b, ']');
  ts_gc_unroot(1);
}
static __attribute__((noinline)) int json_put_named(json_out* b, tsv holder, tsv v, ts_key key, int first, int depth){
  return json_put_value(b, holder, v, key, JSON_NAMED, NULL, 0, first, depth);
}
/* The properties named by `keys` (an object's that settled, or that is no ordinary one), read one after the other. */
static int json_put_keys(json_out* b, tsv* v, const ts_key* keys, uint32_t n, int first, int depth){
  for (uint32_t i = 0; i < n; i++){
    json_before_program(b);
    if (json_put_named(b, *v, ts_get(*v, keys[i]), keys[i], first, depth)) first = 0;
  }
  return first;
}
static void json_close(json_out* b, json_path* node, int first, int depth){
  json_leave(b, node);
  if (!first && b->gap_n) jo_newline(b, depth);
  jo_put(b, '}');
}
static void json_put_planned(json_out* b, tsv v, const json_plan* plan, int depth){
  json_path node;
  ts_gc_root(&v);
  json_enter(b, &node, &v, depth);
  node.kind = JFRAME_PLAN; node.plan = plan;
  jo_put(b, '{');
  int first = 1;
  uint32_t n = plan->n;
  for (uint32_t i = 0; i < n; i++){
    const json_plan_entry* e = &plan->e[i];
    ts_object* o = (ts_object*)ts_obj_ptr(v);
    const char* text = TS_RT_LIKELY(e->text_n) ? plan->text + e->text : NULL;
    tsv val;
    node.pos = i;
    if (e->how == JPLAN_SLOT) val = *ts_obj_slot_ptr(o, e->at);
    else if (e->how == JPLAN_INT32){
      json_open_member(b, e->key, text, e->text_n, first, depth); first = 0;
      json_put_number(b, (double)ts_int_slot_value(*ts_obj_slot_ptr(o, e->at)));
      continue;
    }
    else if (e->how == JPLAN_FIELD) val = ts_class_field_read((const char*)o + e->at, e->numeric);
    else { json_before_program(b); val = enum_resolve_value(v, *ts_obj_slot_ptr(o, e->at)); }
    if (json_put_value(b, v, val, e->key, JSON_NAMED, text, e->text_n, first, depth)) first = 0;
    if (TS_RT_UNLIKELY(node.settled)){ first = json_put_keys(b, &v, node.rest, node.rest_n, first, depth); break; }
  }
  json_close(b, &node, first, depth);
  ts_gc_unroot(1);
}
typedef struct { ts_key* keys; uint32_t n, cap; } json_keys;
static void json_collect_key(uint32_t key, tsv val, void* ud){
  (void)val;
  json_keys* k = (json_keys*)ud;
  if (k->n == k->cap){
    k->cap = k->cap ? k->cap * 2u : 16u;
    k->keys = (ts_key*)realloc(k->keys, sizeof(ts_key) * (size_t)k->cap);
    if (!k->keys) ts_abort_msg("out of memory writing a JSON text");
  }
  k->keys[k->n++] = key;
}
/* Can the map be written in its own order, after the struct's fields? Not with an integer key (they come first, the
   struct's fields after them) nor with an accessor. */
static int json_map_direct_ok(ts_object* o){
  uint32_t idx;
  for (uint32_t i = 0; i < obj_map(o)->len; i++){
    if (obj_flags_at(o, i) & TS_PROP_ACCESSOR) return 0;
    if (prop_enum_data_at(o, i) && prop_key_is_array_index(obj_key_at(o, i), &idx)) return 0;
  }
  return 1;
}
/* Any other object: a dictionary, an instance with properties beside its fields, a collection, a view, a Proxy. */
static void json_put_walk(json_out* b, tsv v, int depth){
  json_path node;
  ts_gc_root(&v);
  json_enter(b, &node, &v, depth);
  jo_put(b, '{');
  int first = 1;
  ts_object* o = (ts_object*)ts_obj_ptr(v);
  if (b->rep && !ts_is_undef(b->rep->allow)){        /* an array replacer: its names, in its order */
    for (uint32_t i = 0; i < ts_array_len(b->rep->allow); i++){
      ts_key key = ts_intern_view(ts_str_view_typed(ts_array_get(b->rep->allow, i)));
      json_before_program(b);
      if (json_put_named(b, v, ts_get(v, key), key, first, depth)) first = 0;
    }
  } else if (g_has_proxies && ts_is_proxy(v)){       /* the keys are settled first, a value read afterwards for each */
    json_before_program(b);
    node.settled = 1;
    tsv keys = ts_proxy_enumerable_keys(v); ts_gc_root(&keys);
    for (uint32_t i = 0, n = ts_array_len(keys); i < n; i++){
      tsv kv = ts_array_get(keys, i);
      ts_key k;
      if (!ts_key_from_value(kv, &k)) continue;
      json_before_program(b);
      if (json_put_named(b, v, ts_proxy_get_v(v, kv, v), k, first, depth)) first = 0;
    }
    ts_gc_unroot(1);
  } else if (ts_is_typed_array(v) || !json_map_direct_ok(o)){
    json_keys k = { NULL, 0, 0 };
    uint32_t elements = ts_is_typed_array(v) ? ((ts_typedarray*)o)->length : 0u;
    if (ts_is_typed_array(v)){ for (uint32_t i = 0; i < obj_map(o)->len; i++) if (prop_enum_data_at(o, i)) json_collect_key(obj_key_at(o, i), 0, &k); }
    else ts_prop_own_enum(v, json_collect_key, &k);
    node.rest = k.keys; node.rest_n = k.n; node.settled = 1;
    for (uint32_t i = 0; i < elements; i++){         /* (no element's index becomes a name of the program) */
      char t[40]; memset(t, 0, sizeof t);
      t[0] = ','; t[1] = '"'; uint32_t m = 2u + ts_u32_digits(i, t + 2); t[m++] = '"'; t[m++] = ':';
      if (json_put_value(b, v, ts_ta_get(v, i), TS_JSON_AT_INDEX(i), JSON_NAMED, t, m, first, depth)) first = 0;
    }
    json_before_outer(b, node.up);
    first = json_put_keys(b, &v, node.rest, node.rest_n, first, depth);
  } else {
    node.kind = JFRAME_WALK; node.fields = (uint32_t)class_reg_nfields(class_reg_for(o));
    for (uint32_t i = 0;; i++){
      tsv val; ts_key key;
      o = (ts_object*)ts_obj_ptr(v);
      if (i < node.fields){
        ts_class_reg* reg = class_reg_for(o);
        key = class_reg_field_key(reg, (int)i);
        if (!sized_field_enumerable(o, key)) continue;
        val = class_reg_field_value(reg, o, (int)i);
      } else {
        uint32_t at = i - node.fields;
        if (at >= obj_map(o)->len) break;
        if (!prop_enum_data_at(o, at)) continue;
        key = obj_key_at(o, at);
        val = obj_val_read(o, at);
      }
      node.pos = i;
      if (json_put_named(b, v, val, key, first, depth)) first = 0;
      if (TS_RT_UNLIKELY(node.settled)){ first = json_put_keys(b, &v, node.rest, node.rest_n, first, depth); break; }
    }
  }
  json_close(b, &node, first, depth);
  ts_gc_unroot(1);
}
/* JSON.rawJSON: a frozen object without a prototype, its text an own property, stringified as it stands. */
static int json_is_raw(tsv v){ return ts_is_obj(v) && !ts_is_prim_cell(v) && ((ts_gc_header*)ts_ptr(v))->kind == TS_KIND_OBJECT && find_slot((ts_object*)ts_ptr(v), raw_json_key(), 0) != NULL; }
/* a Proxy around an array: an array, its elements through the traps */
static TS_RT_SLOW_CALL void json_put_proxied_array(json_out* b, tsv v, int depth){
  json_path node;
  ts_gc_root(&v);
  json_enter(b, &node, &v, depth);
  json_before_program(b);
  uint32_t len = (uint32_t)arrlike_len(v);
  jo_put(b, '[');
  for (uint32_t i = 0; i < len; i++){
    if (i) jo_put(b, ',');
    if (b->gap_n) jo_newline(b, depth + 1);
    json_before_program(b);
    if (!json_put_value(b, v, arrlike_get(v, (double)i), TS_JSON_AT_INDEX(i), JSON_ELEMENT, NULL, 0, 0, depth)) jo_word(b, "null");
  }
  json_leave(b, &node);
  if (len && b->gap_n) jo_newline(b, depth);
  jo_put(b, ']');
  ts_gc_unroot(1);
}
static void json_put_cell(json_out* b, tsv v, const json_plan* plan, int depth){
  if (TS_RT_LIKELY(plan != NULL && !b->rep)){ json_put_planned(b, v, plan, depth); return; }
  if (ts_is_array(v)){ json_put_array(b, v, depth); return; }
  if (TS_RT_UNLIKELY(g_json_raw_made) && json_is_raw(v)){
    tsv text = ts_get(v, ts_intern_field("rawJSON", 7));
    ts_strview s = ts_str_view_typed(text); char few[TS_SHORTSTR_MAX];
    const char* d = ts_str_view_data(&s, few);
    for (uint32_t i = 0; i < s.len; i++){
      uint16_t c = (s.flags & TS_STR_FLAG_UTF16) ? ts_u16_at(d, i) : (unsigned char)d[i];
      if (c > 0xFFu && !b->wide) jo_widen(b);
      jo_need(b, 1);
      if (b->wide) ((uint16_t*)b->p)[b->len++] = c; else { b->p[b->len++] = (char)c; b->high |= c >= 0x80u; }
    }
    return;
  }
  if (TS_RT_UNLIKELY(g_has_proxies) && ts_is_proxy(v) && ts_array_is_array(v)){ json_put_proxied_array(b, v, depth); return; }
  if (!b->rep && ((ts_gc_header*)ts_ptr(v))->kind == TS_KIND_OBJECT && (plan = json_plan_of((ts_object*)ts_ptr(v))) != NULL){ json_put_planned(b, v, plan, depth); return; }
  json_put_walk(b, v, depth);
}

/* ---- the entries ---- */
/* The text of `v`, 0 for none (undefined, a function, a symbol); the caller reads it and ends `b` */
static int json_run(json_out* b, tsv v){
  ts_gc_root(&v);
  int some = json_put_value(b, b->rep ? b->rep->root_holder : TS_UNDEFINED, v, 0, JSON_ROOT, NULL, 0, 1, 0);
  ts_gc_unroot(1);
  return some;
}
static tsv jo_string(json_out* b){
  if (b->len > TS_STR_MAX_LENGTH) ts_throw_range_error_msg("Invalid string length");
  if (!b->wide && b->len <= TS_SHORTSTR_MAX && !b->high) return ts_short_str_ascii(b->p, (uint32_t)b->len);
  uint32_t flags = b->wide ? TS_STR_FLAG_UTF16 : 0u;
  ts_string* s = ts_string_alloc_storage((uint32_t)b->len, flags);
  memcpy(s->data, b->p, b->len << b->wide);
  s->flags = b->wide || b->high ? flags : TS_STR_FLAG_ASCII;
  return ts_str_v(s);
}
static tsv json_text(json_out* b, tsv v){
  tsv r = json_run(b, v) ? jo_string(b) : TS_UNDEFINED;
  jo_end(b);
  return r;
}
tsv ts_json_stringify(tsv v){ json_out b; jo_begin(&b, NULL); return json_text(&b, v); }
double ts_json_stringify_len(tsv v){
  json_out b; jo_begin(&b, NULL);
  double n = json_run(&b, v) ? (double)b.len : NAN;
  jo_end(&b);
  return n;
}
/* A Number or String object as the space argument: ToNumber, ToString (the caller roots what it holds) */
static tsv json_space(tsv space){
  if (TS_RT_UNLIKELY(g_has_wrappers)){
    tsv w = wrapper_value(space);
    if (ts_is_num(w)) return ts_num(ts_number_coerce(space));
    if (ts_is_str(w)) return ts_to_string_template(space);
  }
  return space;
}
/* The gap: at most ten spaces or the first ten units of a string */
static void json_set_gap(json_out* b, tsv space){
  if (ts_is_num(space)){
    double d = ts_to_num(space);
    b->gap_n = (uint8_t)(d != d || d < 1 ? 0 : d >= 10 ? 10 : (int)d);
    for (uint32_t i = 0; i < b->gap_n; i++) b->gap[i] = ' ';
  } else if (ts_is_str(space)){
    ts_strview s = ts_str_view_typed(space);
    b->gap_n = (uint8_t)(s.len > 10u ? 10u : s.len);
    for (uint32_t i = 0; i < b->gap_n; i++) b->gap[i] = ts_str_cu_at_view(s, i);
  }
}
/* JSON.stringify(value, null, space): pretty-print. `space` is a number (that
   many spaces, clamped to 10) or a string (used directly, first 10 chars). A
   non-positive / non-string space falls back to compact. */
tsv ts_json_stringify_indent(tsv v, tsv space){
  ts_gc_root(&v);
  space = json_space(space);
  json_out b; jo_begin(&b, NULL); json_set_gap(&b, space);
  ts_gc_unroot(1);
  return json_text(&b, v);
}
double ts_json_stringify_indent_len(tsv v, tsv space){
  ts_gc_root(&v);
  space = json_space(space);
  json_out b; jo_begin(&b, NULL); json_set_gap(&b, space);
  ts_gc_unroot(1);
  double n = json_run(&b, v) ? (double)b.len : NAN;
  jo_end(&b);
  return n;
}
/* JSON.stringify(value, replacer, space): the general form. A callable replacer or an array of
   property names (strings and numbers, as the spec's PropertyList: others skipped, duplicates
   once); anything else is no replacer, and without a space either the compact form. */
tsv ts_json_stringify_replacer(tsv v, tsv replacer, tsv space){
  json_replacer rep; rep.fn = TS_UNDEFINED; rep.allow = TS_UNDEFINED; rep.root_holder = TS_UNDEFINED;
  ts_gc_root(&v); ts_gc_root(&replacer); ts_gc_root(&space);
  ts_gc_root(&rep.fn); ts_gc_root(&rep.allow); ts_gc_root(&rep.root_holder);
  if (ts_is_callable(replacer)) rep.fn = replacer;
  else if (ts_array_is_array(replacer)){
    rep.allow = ts_new_array(0);
    double replacer_len = arrlike_len(replacer);
    for (double i=0;i<replacer_len;i++){
      tsv e = ts_get_dyn(replacer, ts_num(i));
      tsv name;
      if (ts_is_str(e)) name = e;
      else if (ts_is_num(e)) name = ts_number_to_string_radix_d(e, 10.0);
      else if (TS_RT_UNLIKELY(g_has_wrappers) && (ts_is_str(wrapper_value(e)) || ts_is_num(wrapper_value(e)))) name = ts_to_string_template(e);
      else continue;
      ts_gc_root(&name);
      int dup = 0;
      ts_array* al=ts_ptr(rep.allow);
      for (uint32_t k=0;k<al->len;k++) if (ts_strict_eq_str(ts_array_get(rep.allow, k), name)){ dup=1; break; }
      if (!dup) ts_array_push(rep.allow, name);
      ts_gc_unroot(1);
    }
  }
  space = json_space(space);
  tsv r;
  if (ts_is_undef(rep.fn) && ts_is_undef(rep.allow)){
    r = (ts_is_num(space) || ts_is_str(space)) ? ts_json_stringify_indent(v, space) : ts_json_stringify(v);
    ts_gc_unroot(6);
    return r;
  }
  rep.root_holder = ts_new_object();
  ts_set_cstr(rep.root_holder, "", v);
  json_out b; jo_begin(&b, &rep); json_set_gap(&b, space);
  r = json_text(&b, v);
  ts_gc_unroot(6);
  return r;
}

static tsv json_raw_fn(tsv* a, int n){
  tsv s = ts_to_string_template(n > 0 ? a[0] : TS_UNDEFINED); ts_gc_root(&s);
  uint32_t len = ts_str_len_typed(s);
  ts_strview v = ts_str_view_typed(s);
  if (len == 0) ts_throw_syntax_error_msg("Invalid value for JSON.rawJSON");
  uint16_t first = ts_str_cu_at_view(v, 0), last = ts_str_cu_at_view(v, len - 1);
  if (first == 9 || first == 10 || first == 13 || first == 32 || last == 9 || last == 10 || last == 13 || last == 32 || first == '[' || first == '{')
    ts_throw_syntax_error_msg("Invalid value for JSON.rawJSON");
  (void)ts_json_parse(s);
  tsv o = ts_new_object(); ts_gc_root(&o);
  ((ts_object*)ts_ptr(o))->proto = TS_NULL;
  ts_define_data(o, raw_json_key(), ts_bool(1), 0, 0, 0);
  ts_set(o, ts_intern_field("rawJSON", 7), s);
  ts_object_freeze(o);
  __atomic_store_n(&g_json_raw_made, 1, __ATOMIC_RELAXED);
  ts_gc_unroot(2);
  return o;
}
static tsv json_is_raw_fn(tsv* a, int n){ return ts_bool(n > 0 && json_is_raw(a[0])); }
void ts_json_extras(tsv json){
  ts_gc_root(&json);
  tsv f = ts_make_fn_t(json_raw_fn, NULL, 0, 0); ts_gc_root(&f);
  ts_set_fn_meta(f, 1u, "rawJSON");
  ts_define_data(json, ts_intern_field("rawJSON", 7), f, 0, 1, 1);
  f = ts_make_fn_t(json_is_raw_fn, NULL, 0, 0);
  ts_set_fn_meta(f, 1u, "isRawJSON");
  ts_define_data(json, ts_intern_field("isRawJSON", 9), f, 0, 1, 1);
  ts_gc_unroot(2);
}
