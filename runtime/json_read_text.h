/* The parser of json_read.c for one width of text: JR_UNIT is the unit, JR(name) the name of its functions. */

static inline uint32_t JR(blank)(const JR_UNIT* s, uint32_t i, uint32_t n){
  while (i < n && (s[i] == ' ' || s[i] == '\n' || s[i] == '\t' || s[i] == '\r')) i++;
  return i;
}
/* From `i` on, the first unit that is no text as it stands: a quotation mark, a backslash, below 0x20 (or `n`). The
   units before it are or-ed into *all. */
TS_RT_ALWAYS_INLINE uint32_t JR(plain)(const JR_UNIT* s, uint32_t i, uint32_t n, uint32_t* all){
  uint32_t seen = 0;
#if JR_WIDE && TS_U16_VEC
  for (; i + 8u <= n; i += 8u){
    ts_u16x8 v = ts_u16x8_load((const char*)(s + i));
    ts_u16x8 odd = ts_u16x8_or(ts_u16x8_or(ts_u16x8_eq(v, ts_u16x8_splat('"')), ts_u16x8_eq(v, ts_u16x8_splat('\\'))),
                               ts_u16x8_eq(ts_u16x8_and(v, ts_u16x8_splat(0xFFE0)), ts_u16x8_splat(0)));
    if (ts_u16x8_any(odd)) break;
    if (ts_u16x8_any(ts_u16x8_and(v, ts_u16x8_splat(0xFF00)))) seen |= 0xFFFFu;
    else if (ts_u16x8_any(ts_u16x8_and(v, ts_u16x8_splat(0x0080)))) seen |= 0xFFu;
  }
#elif !JR_WIDE
  for (; i + 8u <= n; i += 8u){
    uint64_t w; memcpy(&w, s + i, 8);
    uint64_t odd = json_odd_bytes(w);
#if __BYTE_ORDER__ == __ORDER_LITTLE_ENDIAN__
    if (odd){
      uint32_t k = (uint32_t)__builtin_ctzll(odd) >> 3;
      if (k && (w & (JSON_TOPS >> (64u - 8u * k)))) seen |= 0x80u;
      *all |= seen;
      return i + k;
    }
#else
    if (odd) break;
#endif
    if (w & JSON_TOPS) seen |= 0x80u;
  }
#endif
  for (; i < n; i++){
    uint32_t c = s[i];
    if (c == '"' || c == '\\' || c < 0x20u) break;
    seen |= c;
  }
  *all |= seen;
  return i;
}
static tsv JR(make_string)(const JR_UNIT* s, uint32_t n, uint32_t all){
  if (n <= TS_SHORTSTR_MAX && all < 0x80u){
    char few[TS_SHORTSTR_MAX];
    for (uint32_t i = 0; i < n; i++) few[i] = (char)s[i];
    return ts_short_str_ascii(few, n);
  }
  uint32_t flags = all > 0xFFu ? TS_STR_FLAG_UTF16 : 0u;
  ts_string* str = ts_string_alloc_storage(n, flags);
#if JR_WIDE
  if (flags) memcpy(str->data, s, (size_t)n * 2u);
  else for (uint32_t i = 0; i < n; i++) str->data[i] = (char)s[i];
#else
  memcpy(str->data, s, n);
#endif
  if (all < 0x80u) str->flags = TS_STR_FLAG_ASCII;
  return ts_str_v(str);
}
static int JR(hex4)(const JR_UNIT* s, uint32_t i, uint32_t n){
  if (n - i < 4u) return -1;
  int v = 0;
  for (uint32_t k = 0; k < 4u; k++){
    uint32_t h = s[i + k];
    int d = h >= '0' && h <= '9' ? (int)h - '0' : h >= 'a' && h <= 'f' ? (int)h - 'a' + 10 : h >= 'A' && h <= 'F' ? (int)h - 'A' + 10 : -1;
    if (d < 0) return -1;
    v = v * 16 + d;
  }
  return v;
}
/* A string with an escape in it: what stands before the first, at `i`, and the rest decoded. */
static TS_RT_SLOW_CALL tsv JR(escaped)(json_reader* p, uint32_t start, uint32_t i){
  const JR_UNIT* s = (const JR_UNIT*)p->s; uint32_t n = p->n;
  json_out b; jo_begin(&b, NULL);
  for (;;){
    JR(put_run)(&b, s + start, i - start);
    if (i >= n || s[i] < 0x20u) break;            /* unterminated, a control character */
    if (s[i] == '"'){ tsv r = jo_string(&b); jo_end(&b); p->i = i + 1u; return r; }
    if (++i >= n) break;
    uint32_t c = s[i++];
    switch (c){
      case '"': case '\\': case '/': break;
      case 'n': c = '\n'; break;
      case 'r': c = '\r'; break;
      case 't': c = '\t'; break;
      case 'b': c = '\b'; break;
      case 'f': c = '\f'; break;
      case 'u': { int u = JR(hex4)(s, i, n); if (u < 0) goto failed; c = (uint32_t)u; i += 4u; break; }
      default: goto failed;                         /* `\x`, `\'`: not JSON escapes */
    }
    jo_unit(&b, (uint16_t)c);
    start = i;
    uint32_t all = 0;
    i = JR(plain)(s, i, n, &all);
  }
failed:
  jo_end(&b);
  p->ok = 0;
  return TS_UNDEFINED;
}
/* p->i is behind the opening quotation mark */
static inline tsv JR(string)(json_reader* p){
  const JR_UNIT* s = (const JR_UNIT*)p->s; uint32_t all = 0, start = p->i;
  uint32_t i = JR(plain)(s, start, p->n, &all);
  if (TS_RT_LIKELY(i < p->n && s[i] == '"')){ p->i = i + 1u; return JR(make_string)(s + start, i - start, all); }
  return JR(escaped)(p, start, i);
}
static uint32_t JR(key)(json_reader* p){
  const JR_UNIT* s = (const JR_UNIT*)p->s; uint32_t all = 0, start = p->i;
  uint32_t i = JR(plain)(s, start, p->n, &all);
  if (TS_RT_LIKELY(i < p->n && s[i] == '"' && all < 0x80u)){
    uint32_t n = i - start;
#if JR_WIDE
    if (n <= 256u){
      char few[256];
      for (uint32_t k = 0; k < n; k++) few[k] = (char)s[start + k];
      p->i = i + 1u;
      return ts_intern_field(few, n);
    }
#else
    p->i = i + 1u;
    return ts_intern_field((const char*)s + start, n);
#endif
  }
  tsv key = JR(string)(p);
  if (!p->ok) return 0;
  ts_gc_root(&key);
  uint32_t id = ts_intern_string_value(key);
  ts_gc_unroot(1);
  return id;
}
#if !JR_WIDE && __BYTE_ORDER__ == __ORDER_LITTLE_ENDIAN__
#define JSON_SWAR_DIGITS 1
/* Of the eight bytes at `s`: how many are digits before one that is none, and the number they make. No branch. */
TS_RT_ALWAYS_INLINE uint32_t json_eight(const uint8_t* s, uint64_t* v){
  uint64_t w; memcpy(&w, s, 8);
  w ^= 0x3030303030303030ull;
  uint64_t other = ((w + 0x7676767676767676ull) | w) & JSON_TOPS;
  uint32_t k = other ? (uint32_t)__builtin_ctzll(other) >> 3 : 8u;
  w = k ? w << (64u - 8u * k) : 0;                   /* the digits at the top, zeros before them */
  w = ((w * 2561u) >> 8) & 0x00FF00FF00FF00FFull;
  w = ((w * 6553601ull) >> 16) & 0x0000FFFF0000FFFFull;
  *v = (w * 42949672960001ull) >> 32;
  return k;
}
#endif
/* The digits at `i`, as many as *m (below 10^18 before each) has room for. */
TS_RT_ALWAYS_INLINE uint32_t JR(digits)(const JR_UNIT* s, uint32_t i, uint32_t n, uint64_t* m){
  uint64_t v = *m; uint32_t d;
#if !JR_WIDE && defined JSON_SWAR_DIGITS
  while (n - i >= 8u && v < 10000000000ull){
    uint64_t w; uint32_t k = json_eight(s + i, &w);
    v = v * g_json_tens[k] + w; i += k;
    if (k < 8u) break;
  }
#endif
  for (; i < n && (d = (uint32_t)(s[i] - '0')) <= 9u && v < 1000000000000000000ull; i++) v = v * 10u + d;
  *m = v;
  return i;
}
TS_RT_ALWAYS_INLINE int JR(digit)(const JR_UNIT* s, uint32_t i, uint32_t n){ return i < n && (uint32_t)(s[i] - '0') <= 9u; }
/* p->i is at the sign or the first digit */
static tsv JR(number)(json_reader* p){
  const JR_UNIT* s = (const JR_UNIT*)p->s; uint32_t i = p->i, n = p->n, start = i;
  int neg = i < n && s[i] == '-';
  uint32_t first = i += (uint32_t)neg;
  uint64_t m = 0; int e = 0, lost = 0;              /* the value: m * 10^e, digits left out of it */
  i = JR(digits)(s, i, n, &m);
  if (TS_RT_UNLIKELY(i == first) || TS_RT_UNLIKELY(s[first] == '0' && i - first > 1u)){ p->ok = 0; return TS_UNDEFINED; }
  for (; TS_RT_UNLIKELY(JR(digit)(s, i, n)); i++){ lost = 1; if (e < 100000) e++; }
  if (TS_RT_LIKELY(i >= n || (s[i] != '.' && (s[i] | 32u) != 'e'))){
    p->i = i;
    if (TS_RT_UNLIKELY(lost)) return JR(slow_number)(s + start, i - start);
    double d = (double)m;
    return ts_num(neg ? -d : d);
  }
  if (s[i] == '.'){
    uint32_t point = ++i;
    if (!lost){ i = JR(digits)(s, i, n, &m); e = (int)(point - i); }
    for (; TS_RT_UNLIKELY(JR(digit)(s, i, n)); i++) lost = 1;
    if (i == point){ p->ok = 0; return TS_UNDEFINED; }
  }
  if (i < n && (s[i] | 32u) == 'e'){
    int down = 0, x = 0;
    if (++i < n && (s[i] == '+' || s[i] == '-')){ down = s[i] == '-'; i++; }
    uint32_t digits = i;
    for (; JR(digit)(s, i, n); i++) if (x < 100000) x = x * 10 + (int)(s[i] - '0');
    if (i == digits){ p->ok = 0; return TS_UNDEFINED; }
    e += down ? -x : x;
  }
  p->i = i;
  double d;
  if (TS_RT_UNLIKELY(lost) || TS_RT_UNLIKELY(!json_decimal(m, e, &d))) return JR(slow_number)(s + start, i - start);
  return ts_num(neg ? -d : d);
}
static int JR(word)(json_reader* p, const char* word, uint32_t len){
  const JR_UNIT* s = (const JR_UNIT*)p->s + p->i;
  if (p->n - p->i < len){ p->ok = 0; return 0; }
  for (uint32_t k = 0; k < len; k++) if (s[k] != (unsigned char)word[k]){ p->ok = 0; return 0; }
  p->i += len;
  return 1;
}
static tsv JR(array)(json_reader* p, uint32_t slot);
static tsv JR(object)(json_reader* p, uint32_t slot);
/* `slot`: of the property the value is for (an element: its array's), where the last object made there left its shape */
TS_RT_ALWAYS_INLINE tsv JR(value)(json_reader* p, uint32_t slot){
  const JR_UNIT* s = (const JR_UNIT*)p->s;
  uint32_t i = p->i = JR(blank)(s, p->i, p->n);
  if (TS_RT_UNLIKELY(i >= p->n)){ p->ok = 0; return TS_UNDEFINED; }
  switch (s[i]){
    case '"': p->i++; return JR(string)(p);
    case '{': p->i++; return JR(object)(p, slot);
    case '[': p->i++; return JR(array)(p, slot);
    case 't': JR(word)(p, "true", 4); return ts_bool(1);
    case 'f': JR(word)(p, "false", 5); return ts_bool(0);
    case 'n': JR(word)(p, "null", 4); return TS_NULL;
    default: return JR(number)(p);
  }
}
/* The value behind the separator: 1 another follows, 0 `close` ended it, -1 neither */
static inline int JR(next)(json_reader* p, char close){
  const JR_UNIT* s = (const JR_UNIT*)p->s;
  uint32_t i = JR(blank)(s, p->i, p->n);
  if (TS_RT_LIKELY(i < p->n)){
    p->i = i + 1u;
    if (s[i] == ',') return 1;
    if (s[i] == (unsigned char)close) return 0;
  }
  p->ok = 0;
  return -1;
}
static tsv JR(array)(json_reader* p, uint32_t slot){
  const JR_UNIT* s = (const JR_UNIT*)p->s;
  uint32_t base = g_json_vals_n; int made = 0;       /* made: a long array's first elements are in it, at vals[base] */
  p->i = JR(blank)(s, p->i, p->n);
  if (p->i < p->n && s[p->i] == ']'){ p->i++; return new_array_lit_impl(0, NULL, 0); }
  for (;;){
#if !JR_WIDE && defined JSON_SWAR_DIGITS
    /* a run of integers below 10^8, a comma behind each: the next value is always due */
    uint32_t i = p->i, room = JSON_VALS_FLUSH - (g_json_vals_n - base);
    if (g_json_vals_cap - g_json_vals_n < room) room = g_json_vals_cap - g_json_vals_n;
    tsv* to = g_json_vals + g_json_vals_n; tsv* end = to + room;
    while (to < end && p->n - i > 9u){
      uint32_t neg = s[i] == '-'; uint64_t w, k = json_eight(s + i + neg, &w);
      if (!k || s[i + neg + k] != ',' || (k > 1u && s[i + neg] == '0')) break;
      *to++ = ts_num(neg ? -(double)w : (double)w);
      i += neg + k + 1u;
    }
    p->i = i; g_json_vals_n = (uint32_t)(to - g_json_vals);
    if (TS_RT_UNLIKELY(g_json_vals_n - base >= JSON_VALS_FLUSH)){ json_flush_array(base, made); made = 1; continue; }
#endif
    tsv v = JR(value)(p, slot);
    if (TS_RT_UNLIKELY(!p->ok)) return TS_UNDEFINED;
    json_push_value(v);
    if (TS_RT_UNLIKELY(g_json_vals_n - base >= JSON_VALS_FLUSH)){ json_flush_array(base, made); made = 1; }
    int more = JR(next)(p, ']');
    if (more > 0) continue;
    if (more < 0) return TS_UNDEFINED;
    break;
  }
  tsv r;
  if (TS_RT_UNLIKELY(made)){ json_flush_array(base, 1); r = g_json_vals[base]; }
  else r = new_array_lit_impl(g_json_vals_n - base, g_json_vals + base, 0);
  g_json_vals_n = base;
  return r;
}
static tsv JR(object)(json_reader* p, uint32_t slot){
  const JR_UNIT* s = (const JR_UNIT*)p->s;
  uint32_t base = g_json_vals_n, n = 0;
  uint32_t like = g_json_like[slot];                 /* the shape whose keys have come so far, in its order; 0: others have */
  int made = 0;                                      /* a large object: it is at vals[base], a property goes straight into it */
  p->i = JR(blank)(s, p->i, p->n);
  if (p->i < p->n && s[p->i] == '}'){ p->i++; return ts_new_object(); }
  for (;;){
    uint32_t i = JR(blank)(s, p->i, p->n);
    if (TS_RT_UNLIKELY(i >= p->n || s[i] != '"')){ p->ok = 0; return TS_UNDEFINED; }
    p->i = i + 1u;
    uint32_t key, at = n;
    if (TS_RT_LIKELY(like)){
      if (TS_RT_LIKELY(n < json_shape_depth(like))){
        key = g_ts_shape_keys[like][n];
        const char* name = g_field_names[key]; uint32_t len = g_field_lens[key];
        if (TS_RT_LIKELY(p->n - p->i > len && s[p->i + len] == '"' && JR(same)(s + p->i, name, len))){ p->i += len + 1u; goto colon; }
      }
      for (uint32_t k = 0; k < n; k++) g_json_keys[base + k] = g_ts_shape_keys[like][k];
      like = 0;
    }
    key = JR(key)(p);
    if (TS_RT_UNLIKELY(!p->ok)) return TS_UNDEFINED;
    if (!made){
      for (uint32_t k = 0; k < n; k++) if (g_json_keys[base + k] == key){ at = k; p->twice = 1; break; }   /* given twice: the last value, at the first place */
      if (at == n && n >= JSON_KEYS_MAX){ json_make_large(base, n); made = 1; }
    }
  colon:
    i = JR(blank)(s, p->i, p->n);
    if (TS_RT_UNLIKELY(i >= p->n || s[i] != ':')){ p->ok = 0; return TS_UNDEFINED; }
    p->i = i + 1u;
    tsv v = JR(value)(p, key & (JSON_LIKE_SLOTS - 1u));
    if (TS_RT_UNLIKELY(!p->ok)) return TS_UNDEFINED;
    if (TS_RT_UNLIKELY(made)){ json_push_value(v); p->twice |= json_put_large(g_json_vals[base], key, v); g_json_vals_n--; }
    else if (TS_RT_LIKELY(at == n)){ json_push_value(v); if (!like) g_json_keys[base + n] = key; n++; }
    else g_json_vals[base + at] = v;
    int more = JR(next)(p, '}');
    if (more > 0) continue;
    if (more < 0) return TS_UNDEFINED;
    break;
  }
  tsv r = made ? json_end_large(g_json_vals[base], slot) : json_make_object(base, n, like, slot);
  g_json_vals_n = base;
  return r;
}
#undef JR
#undef JR_UNIT
#undef JR_WIDE
