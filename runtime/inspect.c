/* console.log's formatter, one translation unit with the runtime (included by ts_rt.c;
   docs/console_inspect_design.md): Node's util.inspect and util.format, as Node 25.2's
   lib/internal/util/inspect.js writes them, over the runtime's values. Each object becomes a list
   of entries that is joined on one line when it fits in 80 columns and laid out one entry per line
   otherwise (compact 3), an array of more than six entries is grouped in aligned columns, nothing
   below a depth of 2 is opened (`[Object]`), a cycle prints `[Circular *n]` with `<ref *n>` on its
   target, a string is quoted as Node picks the quote and split at its newlines when it is long, an
   Error prints its text in brackets (garnet's errors carry no stack), and a format string's
   placeholders (%s %d %i %f %j %o %O %c %%) take the arguments. The functions keep Node's names
   (formatValue -> insp_value, formatRaw -> insp_raw, ...) so the two read side by side.

   Every function that holds a value across a call that can allocate keeps it rooted: a getter Node
   also runs (an error's name, message, stack, cause), a ToString, a date's text. The objects being
   formatted (Node's ctx.seen) and the targets of the cycles met (ctx.circular) live in two runtime
   arrays the entry keeps rooted, so a moving collection in the middle of a print cannot leave a
   stale pointer behind. */

enum { K_OBJECT = 0, K_ARRAY = 1, K_ARRAY_EXTRAS = 2 };   /* kObjectType, kArrayType, kArrayExtrasType */
#define INSP_INF 0x3fffffff                                /* a depth or a length without a limit */
#define INSP_COMPACT_TRUE (-1)                             /* compact: true (the single-line mode) */
/* a level that is NaN: Node formats an error's non-string stack with no recurseTimes, so the
   depth test never stops it and its entries never share a line (NaN compares false) */
#define INSP_RT_NAN (-0x40000000)
#define INSP_IS_NAN(rt) ((rt) < -0x20000000)

/* ---- text: growable UTF-8 ---- */
typedef struct { char* p; uint32_t n, cap; } istr;
static void is_reserve(istr* s, uint32_t extra){
  if (s->n + extra <= s->cap) return;
  uint32_t cap = s->cap ? s->cap : 64;
  while (cap < s->n + extra) cap *= 2;
  s->p = (char*)realloc(s->p, cap);
  s->cap = cap;
}
static void is_putn(istr* s, const char* p, uint32_t n){ if (!n) return; is_reserve(s, n); memcpy(s->p + s->n, p, n); s->n += n; }
static void is_puts(istr* s, const char* z){ is_putn(s, z, (uint32_t)strlen(z)); }
static void is_putc(istr* s, char ch){ is_reserve(s, 1); s->p[s->n++] = ch; }
static void is_cat(istr* s, const istr* t){ is_putn(s, t->p, t->n); }
static void is_spaces(istr* s, int n){ while (n-- > 0) is_putc(s, ' '); }
static void is_putu(istr* s, uint64_t u){ char b[24]; int k = snprintf(b, sizeof b, "%llu", (unsigned long long)u); is_putn(s, b, (uint32_t)k); }
static void is_free(istr* s){ free(s->p); s->p = NULL; s->n = s->cap = 0; }
static int is_eqz(const istr* s, const char* z){ size_t k = strlen(z); return s->n == k && memcmp(s->p, z, k) == 0; }
static int is_has_nl(const istr* s){ return s->n && memchr(s->p, '\n', s->n) != NULL; }
/* a code point as UTF-8; a lone surrogate is U+FFFD, as Node's stdout encodes one */
static void is_put_cp(istr* s, uint32_t c){
  if (c >= 0xD800u && c <= 0xDFFFu) c = 0xFFFDu;
  char b[4]; uint32_t n;
  if (c < 0x80u){ b[0] = (char)c; n = 1; }
  else if (c < 0x800u){ b[0] = (char)(0xC0 | (c >> 6)); b[1] = (char)(0x80 | (c & 0x3F)); n = 2; }
  else if (c < 0x10000u){ b[0] = (char)(0xE0 | (c >> 12)); b[1] = (char)(0x80 | ((c >> 6) & 0x3F)); b[2] = (char)(0x80 | (c & 0x3F)); n = 3; }
  else { b[0] = (char)(0xF0 | (c >> 18)); b[1] = (char)(0x80 | ((c >> 12) & 0x3F)); b[2] = (char)(0x80 | ((c >> 6) & 0x3F)); b[3] = (char)(0x80 | (c & 0x3F)); n = 4; }
  is_putn(s, b, n);
}
/* an ANSI sequence at p[i] (ESC '[' ... final byte): its length, 0 when there is none */
static uint32_t is_csi_len(const char* p, uint32_t n, uint32_t i){
  if ((unsigned char)p[i] != 0x1b || i + 1 >= n || p[i + 1] != '[') return 0;
  uint32_t j = i + 2;
  while (j < n && !((unsigned char)p[j] >= 0x40 && (unsigned char)p[j] <= 0x7e)) j++;
  return j < n ? j + 1 - i : n - i;
}
/* the text's String.prototype.length (a code point above U+FFFF counts two); without the color
   sequences when `colors` (Node's removeColors) */
static uint32_t is_len16(const char* p, uint32_t n, int colors){
  uint32_t len = 0;
  for (uint32_t i = 0; i < n; i++){
    if (colors){ uint32_t k = is_csi_len(p, n, i); if (k){ i += k - 1; continue; } }
    unsigned char ch = (unsigned char)p[i];
    if ((ch & 0xC0) == 0x80) continue;
    len += ch >= 0xF0 ? 2 : 1;
  }
  return len;
}
static int insp_zero_width(uint32_t c){
  return c <= 0x1F || (c >= 0x7F && c <= 0x9F) || (c >= 0x300 && c <= 0x36F) || (c >= 0x200B && c <= 0x200F) ||
         (c >= 0x20D0 && c <= 0x20FF) || (c >= 0xFE00 && c <= 0xFE0F) || (c >= 0xFE20 && c <= 0xFE2F) ||
         (c >= 0xE0100 && c <= 0xE01EF);
}
static int insp_full_width(uint32_t c){
  return c >= 0x1100 && (c <= 0x115f || c == 0x2329 || c == 0x232a || (c >= 0x2e80 && c <= 0x3247 && c != 0x303f) ||
         (c >= 0x3250 && c <= 0x4dbf) || (c >= 0x4e00 && c <= 0xa4c6) || (c >= 0xa960 && c <= 0xa97c) ||
         (c >= 0xac00 && c <= 0xd7a3) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xfe10 && c <= 0xfe19) ||
         (c >= 0xfe30 && c <= 0xfe6b) || (c >= 0xff01 && c <= 0xff60) || (c >= 0xffe0 && c <= 0xffe6) ||
         (c >= 0x1b000 && c <= 0x1b001) || (c >= 0x1f200 && c <= 0x1f251) || (c >= 0x1f300 && c <= 0x1f64f) ||
         (c >= 0x20000 && c <= 0x3fffd));
}
/* the columns the text takes (getStringWidth: East Asian wide characters two, combining marks
   and controls none), the color sequences left out when `colors` */
static uint32_t is_width(const char* p, uint32_t n, int colors){
  uint32_t w = 0;
  for (uint32_t i = 0; i < n; ){
    if (colors){ uint32_t k = is_csi_len(p, n, i); if (k){ i += k; continue; } }
    uint32_t cp = utf8_next_cp_allow_surrogate((const unsigned char*)p, n, &i);
    if (cp < 127){ w += cp >= 32; continue; }
    if (insp_zero_width(cp)) continue;
    w += insp_full_width(cp) ? 2 : 1;
  }
  return w;
}

/* ---- code points (the escaper's input) ---- */
typedef struct { uint32_t* v; uint32_t n, cap; } icp;
static void icp_push(icp* a, uint32_t c){
  if (a->n == a->cap){ a->cap = a->cap ? a->cap * 2 : 32; a->v = (uint32_t*)realloc(a->v, a->cap * sizeof(uint32_t)); }
  a->v[a->n++] = c;
}
static void icp_free(icp* a){ free(a->v); a->v = NULL; a->n = a->cap = 0; }
static void icp_from_str(icp* a, tsv s){
  ts_strview sv = ts_str_view_typed(s);
  for (uint32_t i = 0; i < sv.len; i++) icp_push(a, ts_str_cp_at_view(sv, &i));
}
static void icp_from_bytes(icp* a, const char* p, uint32_t n){
  for (uint32_t i = 0; i < n; ) icp_push(a, utf8_next_cp_allow_surrogate((const unsigned char*)p, n, &i));
}
static uint32_t icp_len16(const uint32_t* v, uint32_t n){ uint32_t l = 0; for (uint32_t i = 0; i < n; i++) l += v[i] >= 0x10000u ? 2 : 1; return l; }
/* a string's text as UTF-8 (lone surrogates as U+FFFD) */
static void is_put_str(istr* s, tsv str){
  uint32_t n = 0;
  char* u = ts_str_utf8_copy_view(ts_str_view_typed(str), &n);
  is_putn(s, u, n);
  free(u);
}

/* ---- strEscape ---- */
static const char* const k_insp_ctl[32] = {
  "\\x00", "\\x01", "\\x02", "\\x03", "\\x04", "\\x05", "\\x06", "\\x07", "\\b", "\\t", "\\n", "\\x0B", "\\f", "\\r", "\\x0E", "\\x0F",
  "\\x10", "\\x11", "\\x12", "\\x13", "\\x14", "\\x15", "\\x16", "\\x17", "\\x18", "\\x19", "\\x1A", "\\x1B", "\\x1C", "\\x1D", "\\x1E", "\\x1F" };
/* one code point of an escaped text: the single quote (when it is the quote), the backslash, the
   C0 and C1 controls, a lone surrogate */
static void insp_esc_cp(istr* out, uint32_t c, int escape_sq){
  char b[12];
  if (c == '\'' && escape_sq) is_puts(out, "\\'");
  else if (c == '\\') is_puts(out, "\\\\");
  else if (c < 32) is_puts(out, k_insp_ctl[c]);
  else if (c >= 0x7F && c < 0xA0){ snprintf(b, sizeof b, "\\x%02X", c); is_puts(out, b); }
  else if (c >= 0xD800 && c <= 0xDFFF){ snprintf(b, sizeof b, "\\u%x", c); is_puts(out, b); }
  else is_put_cp(out, c);
}
/* the text quoted: single quotes, double quotes when it holds a single quote, a backtick when it
   holds both and neither a backtick nor `${` */
static void insp_str_escape(istr* out, const uint32_t* v, uint32_t n){
  int sq = 0, dq = 0, bt = 0, tpl = 0;
  for (uint32_t i = 0; i < n; i++){
    if (v[i] == '\'') sq = 1;
    else if (v[i] == '"') dq = 1;
    else if (v[i] == '`') bt = 1;
    else if (v[i] == '$' && i + 1 < n && v[i + 1] == '{') tpl = 1;
  }
  char q = '\'';
  if (sq){ if (!dq) q = '"'; else if (!bt && !tpl) q = '`'; }
  is_putc(out, q);
  for (uint32_t i = 0; i < n; i++) insp_esc_cp(out, v[i], q == '\'');
  is_putc(out, q);
}

/* ---- the context ---- */
typedef struct {
  int indent;        /* indentationLvl */
  int cur_depth;     /* currentDepth: the level whose entries were formatted last */
  int depth;         /* the levels opened (2; INSP_INF for null or Infinity) */
  int compact;       /* 3; 0 for false; INSP_COMPACT_TRUE */
  int break_len;     /* 80 */
  int max_array, max_string;
  int show_hidden, colors, sorted, custom_inspect;
  tsv* seen;         /* the objects being formatted: a runtime array the entry keeps rooted */
  tsv* circ;         /* the cycles' targets, numbered from 1 */
} ictx;

enum { ST_SPECIAL, ST_NUMBER, ST_BOOLEAN, ST_UNDEFINED, ST_NULL, ST_STRING, ST_SYMBOL, ST_DATE, ST_REGEXP };
static void insp_style_on(ictx* c, istr* out, int st){
  static const char* const on[] = { "\x1b[36m", "\x1b[33m", "\x1b[33m", "\x1b[90m", "\x1b[1m", "\x1b[32m", "\x1b[32m", "\x1b[35m", "\x1b[31m" };
  if (c->colors) is_puts(out, on[st]);
}
static void insp_style_off(ictx* c, istr* out, int st){
  if (c->colors) is_puts(out, st == ST_NULL ? "\x1b[22m" : "\x1b[39m");
}
static void insp_styled(ictx* c, istr* out, const char* p, uint32_t n, int st){ insp_style_on(c, out, st); is_putn(out, p, n); insp_style_off(c, out, st); }
static void insp_styledz(ictx* c, istr* out, const char* z, int st){ insp_styled(c, out, z, (uint32_t)strlen(z), st); }

/* the formatted entries of one object */
typedef struct { istr* v; uint32_t n, cap; } iout;
static void io_push(iout* o, istr* s){
  if (o->n == o->cap){ o->cap = o->cap ? o->cap * 2 : 8; o->v = (istr*)realloc(o->v, o->cap * sizeof(istr)); }
  o->v[o->n++] = *s;
  s->p = NULL; s->n = s->cap = 0;
}
static void io_free(iout* o){ for (uint32_t i = 0; i < o->n; i++) is_free(&o->v[i]); free(o->v); o->v = NULL; o->n = o->cap = 0; }

/* an object's keys */
typedef struct { ts_key* v; uint32_t n, cap; } ikeys;
static void ik_push(ikeys* ks, ts_key k){
  if (ks->n == ks->cap){ ks->cap = ks->cap ? ks->cap * 2 : 8; ks->v = (ts_key*)realloc(ks->v, ks->cap * sizeof(ts_key)); }
  ks->v[ks->n++] = k;
}
static int ik_has(const ikeys* ks, ts_key k){ for (uint32_t i = 0; i < ks->n; i++) if (ks->v[i] == k) return 1; return 0; }
static void ik_remove(ikeys* ks, ts_key k){
  for (uint32_t i = 0; i < ks->n; i++) if (ks->v[i] == k){ memmove(ks->v + i, ks->v + i + 1, (ks->n - i - 1) * sizeof(ts_key)); ks->n--; return; }
}

static ts_key g_insp_k_name, g_insp_k_message, g_insp_k_stack, g_insp_k_cause, g_insp_k_errors, g_insp_k_ctor,
              g_insp_k_prototype, g_insp_k_length, g_insp_k_date_ms;
static void insp_keys_init(void){
  if (g_insp_k_name) return;
  g_insp_k_name = ts_intern_field("name", 4); g_insp_k_message = ts_intern_field("message", 7);
  g_insp_k_stack = ts_intern_field("stack", 5); g_insp_k_cause = ts_intern_field("cause", 5);
  g_insp_k_errors = ts_intern_field("errors", 6); g_insp_k_ctor = ts_intern_field("constructor", 11);
  g_insp_k_prototype = ts_intern_field("prototype", 9); g_insp_k_length = ts_intern_field("length", 6);
  g_insp_k_date_ms = ts_intern_field("__date_ms", 9);
}

/* ---- seen and the cycles ---- */
static int insp_seen_has(ictx* c, tsv v){
  ts_array* a = (ts_array*)ts_ptr(*c->seen);
  for (uint32_t i = 0; i < a->len; i++) if (a->data[i] == v) return 1;
  return 0;
}
static uint32_t insp_circ_get(ictx* c, tsv v){
  ts_array* a = (ts_array*)ts_ptr(*c->circ);
  for (uint32_t i = 0; i < a->len; i++) if (a->data[i] == v) return i + 1;
  return 0;
}
static uint32_t insp_circ_add(ictx* c, tsv v){
  uint32_t k = insp_circ_get(c, v);
  if (k) return k;
  ts_array_push_rooted(*c->circ, v);
  return ts_array_len(*c->circ);
}

/* ---- the own properties, read without running a getter ---- */
/* the value stored under an own key (an accessor cell for an accessor) and whether it is
   enumerable; 0 when there is no such own property */
static int insp_own(tsv v, ts_key k, tsv* val, int* enumerable){
  *enumerable = 1;
  if (!ts_is_obj(v) && !ts_is_func(v)) return 0;
  if (ts_is_func(v)){
    ts_object* sc = ts_class_static_container(v);
    if (sc){
      ts_pref p = prop_find(sc, k);
      if (pref_ok(p)){ *val = pref_val(p); *enumerable = pref_is_enumerable(p); return 1; }
    }
  }
  ts_object* o = (ts_object*)ts_ptr(v);
  if (o->h.kind == TS_KIND_OBJECT){
    size_t off; int numeric;
    if (class_field_lookup(o, k, &off, &numeric)){ *val = struct_field_get(o, off, numeric); *enumerable = sized_field_enumerable(o, k); return 1; }
  }
  if (!kind_has_common_header(o->h.kind)) return 0;
  ts_pref p = prop_find(o, k);
  if (!pref_ok(p)) return 0;
  *val = pref_val(p);
  *enumerable = pref_is_enumerable(p);
  return 1;
}
static void cb_insp_key(uint32_t key, tsv val, void* ud){ (void)val; if (ts_field_name(key)) ik_push((ikeys*)ud, key); }
static void cb_insp_sym(uint32_t key, tsv val, void* ud){ (void)val; ik_push((ikeys*)ud, key); }
/* the own string keys that are not enumerable (showHidden), in the property map's order */
static void insp_hidden_keys(tsv v, ikeys* ks, int skip_indices){
  if (!ts_is_obj(v) && !ts_is_func(v)) return;
  ts_object* o = (ts_object*)ts_ptr(v);
  if (!kind_has_common_header(o->h.kind)) return;
  for (uint32_t i = 0; i < obj_map(o)->len; i++){
    ts_key k = obj_key_at(o, i); uint32_t idx;
    if (k >= TS_WKSYM_KEY_BASE || !ts_field_name(k) || field_is_hidden(k) || !field_enumerable(k)) continue;
    if (obj_flags_at(o, i) & TS_PROP_ENUMERABLE) continue;
    if (skip_indices && prop_key_is_array_index(k, &idx)) continue;
    ik_push(ks, k);
  }
}
/* getKeys: Object.keys, then the enumerable symbols (the hidden string keys too for showHidden) */
static void insp_get_keys(ictx* c, tsv v, ikeys* ks){
  ts_gc_root(&v);
  ts_prop_own_enum(v, cb_insp_key, ks);
  if (c->show_hidden) insp_hidden_keys(v, ks, 0);
  ts_prop_own_enum_symbols(v, cb_insp_sym, ks);
  ts_gc_unroot(1);
}
/* getOwnNonIndexProperties of an array or a typed array: its named keys, then its symbols */
static void insp_named_keys(ictx* c, tsv v, ikeys* ks){
  ts_gc_root(&v);
  if (c->show_hidden && ts_is_indexed_array_fast(v)) ik_push(ks, g_insp_k_length);
  ts_object* o = (ts_object*)ts_ptr(v);
  for (uint32_t i = 0; i < obj_map(o)->len; i++){
    ts_key k = obj_key_at(o, i); uint32_t idx;
    if (k >= TS_WKSYM_KEY_BASE || !ts_field_name(k) || prop_key_is_array_index(k, &idx)) continue;
    if (prop_enum_data_at(o, i)) ik_push(ks, k);
  }
  if (c->show_hidden) insp_hidden_keys(v, ks, 1);
  ts_prop_own_enum_symbols(v, cb_insp_sym, ks);
  ts_gc_unroot(1);
}

/* ---- names ---- */
/* getConstructorName: the name of the first own `constructor` up the chain (a function with a
   name that the value inherits from, which leaves out a prototype's own); 0 for an object whose
   chain has none and ends at once (a null prototype) */
static int insp_ctor_name(tsv v, istr* out){
  if (ts_is_func(v)){ is_puts(out, "Function"); return 1; }
  ts_gc_header* h = (ts_gc_header*)ts_ptr(v);
  switch (h->kind){
    case TS_KIND_ARRAY: is_puts(out, "Array"); return 1;
    case TS_KIND_MAP: is_puts(out, ((ts_map*)h)->weak ? "WeakMap" : "Map"); return 1;
    case TS_KIND_SET: is_puts(out, ((ts_set_t*)h)->weak ? "WeakSet" : "Set"); return 1;
    case TS_KIND_TYPEDARRAY: is_puts(out, g_ta_name[((ts_typedarray*)h)->elem]); return 1;
    case TS_KIND_ARRAYBUFFER: is_puts(out, ((ts_arraybuffer*)h)->shared ? "SharedArrayBuffer" : "ArrayBuffer"); return 1;
    case TS_KIND_REGEXP: is_puts(out, "RegExp"); return 1;
    case TS_KIND_PROMISE: is_puts(out, "Promise"); return 1;
    case TS_KIND_OBJECT: break;
    default: is_puts(out, "Object"); return 1;
  }
  const ts_object* o = (const ts_object*)h;
  if (ts_obj_is_sized(o) && !(o->cls & TS_CLS_RELINKED)){
    const char* nm = ts_class_name_of_word(o->cls);
    if (nm && *nm){ is_puts(out, nm); return 1; }
  }
  if (ts_has_own(v, g_insp_k_date_ms)){ is_puts(out, "Date"); return 1; }
  tsv p = v;
  ts_gc_root(&v); ts_gc_root(&p);
  int found = 0, first = 1, null_first = 0;
  for (int guard = 0; guard < 4096 && (ts_is_obj(p) || ts_is_func(p)); guard++){
    tsv cf; int en;
    /* found on the value itself, the value is the constructor's prototype: not an instance */
    if (!first && insp_own(p, g_insp_k_ctor, &cf, &en) && ts_is_func(cf)){
      const char* nm = ((ts_func*)ts_ptr(cf))->name;
      if (nm && *nm){ is_puts(out, nm); found = 1; break; }
    }
    p = ts_get_proto(p);
    if (first && !(ts_is_obj(p) || ts_is_func(p))) null_first = 1;
    first = 0;
  }
  if (!found && !null_first){
    /* no own `constructor` up the chain (a built-in prototype answers it from its table): the
       one a property read finds */
    tsv cf = ts_get(v, g_insp_k_ctor);
    const char* nm = ts_is_func(cf) ? ((ts_func*)ts_ptr(cf))->name : NULL;
    is_puts(out, nm && *nm ? nm : "Object");
    found = 1;
  }
  ts_gc_unroot(2);
  return found;
}
/* the value's Symbol.toStringTag when it is a non-empty string that is not an own enumerable
   property (an object's; the built-in kinds' tags are their constructors' names) */
static void insp_tag(tsv v, istr* tag){
  if (!ts_is_obj(v) || ((ts_gc_header*)ts_ptr(v))->kind != TS_KIND_OBJECT) return;
  ts_gc_root(&v);
  tsv t = ts_get(v, TS_KEY_WKSYM(TS_WKSYM_TO_STRING_TAG));
  if (ts_is_str(t) && ts_str_len_typed(t) > 0){
    ts_gc_root(&t);
    tsv raw; int en;
    if (!(insp_own(v, TS_KEY_WKSYM(TS_WKSYM_TO_STRING_TAG), &raw, &en) && en)) is_put_str(tag, t);
    ts_gc_unroot(1);
  }
  ts_gc_unroot(1);
}
/* getPrefix: `Ctor ` (`Ctor(size) `), `Ctor [tag] `, `[fallback: null prototype] ` */
static void insp_prefix(istr* out, const istr* ctor, const istr* tag, const char* fallback, const char* size){
  if (!ctor){
    is_putc(out, '['); is_puts(out, fallback); is_puts(out, size); is_puts(out, ": null prototype] ");
    if (tag->n && !is_eqz(tag, fallback)){ is_putc(out, '['); is_cat(out, tag); is_puts(out, "] "); }
    return;
  }
  is_cat(out, ctor); is_puts(out, size); is_putc(out, ' ');
  if (tag->n){
    const char* at = NULL;
    for (uint32_t i = 0; i + tag->n <= ctor->n; i++) if (memcmp(ctor->p + i, tag->p, tag->n) == 0){ at = ctor->p + i; break; }
    int add = 1;
    if (at){
      uint32_t end = (uint32_t)(at - ctor->p) + tag->n;
      add = end != ctor->n && !(ctor->p[end] >= 'A' && ctor->p[end] <= 'Z');
    }
    if (add){ is_putc(out, '['); is_cat(out, tag); is_puts(out, "] "); }
  }
}
/* getCtxStyle */
static void insp_ctx_style(istr* out, const istr* ctor, const istr* tag){
  const char* fallback = "";
  if (!ctor) fallback = "Object";
  insp_prefix(out, ctor, tag, fallback, "");
}

/* ---- primitives ---- */
static void insp_number(ictx* c, istr* out, double d, int styled){
  char b[40];
  if (d == 0.0 && signbit(d)) strcpy(b, "-0"); else ts_fmt_num(d, b, sizeof b);
  if (styled) insp_styledz(c, out, b, ST_NUMBER); else is_puts(out, b);
}
static void insp_symbol_text(istr* out, tsv sym){
  is_puts(out, "Symbol(");
  tsv d = ts_symbol_description(sym);
  if (ts_is_str(d)) is_put_str(out, d);
  is_putc(out, ')');
}
/* formatPrimitive's string: at most maxStringLength code units, split after each newline when it
   is longer than 16 and than what is left of the line */
static void insp_string(ictx* c, istr* out, tsv s){
  icp a = {0}; icp_from_str(&a, s);
  uint32_t len16 = icp_len16(a.v, a.n), remaining = 0;
  if (c->max_string < INSP_INF && len16 > (uint32_t)c->max_string){
    uint32_t want = (uint32_t)c->max_string, u = 0, k = 0;
    remaining = len16 - want;
    while (k < a.n && u < want){
      uint32_t w = a.v[k] >= 0x10000u ? 2 : 1;
      if (u + w > want){ a.v[k] = 0xD800u + ((a.v[k] - 0x10000u) >> 10); u++; k++; break; }   /* a pair cut in two */
      u += w; k++;
    }
    a.n = k; len16 = u;
  }
  if (c->compact != INSP_COMPACT_TRUE && len16 > 16 && (int)len16 > c->break_len - c->indent - 4){
    uint32_t start = 0;
    for (uint32_t k = 0; k + 1 < a.n; k++){
      if (a.v[k] != '\n') continue;
      if (start){ is_puts(out, " +\n"); is_spaces(out, c->indent + 2); }
      insp_style_on(c, out, ST_STRING); insp_str_escape(out, a.v + start, k + 1 - start); insp_style_off(c, out, ST_STRING);
      start = k + 1;
    }
    if (start){ is_puts(out, " +\n"); is_spaces(out, c->indent + 2); }
    insp_style_on(c, out, ST_STRING); insp_str_escape(out, a.v + start, a.n - start); insp_style_off(c, out, ST_STRING);
  } else {
    insp_style_on(c, out, ST_STRING); insp_str_escape(out, a.v, a.n); insp_style_off(c, out, ST_STRING);
  }
  if (remaining){ is_puts(out, "... "); is_putu(out, remaining); is_puts(out, remaining > 1 ? " more characters" : " more character"); }
  icp_free(&a);
}

static void insp_value(ictx* c, istr* out, tsv v, int rt);
static void insp_raw(ictx* c, istr* out, tsv v, int rt);

/* ---- util.inspect.custom ---- */
typedef struct insp_opts_s { int depth, colors, show_hidden, compact, break_len, max_array, max_string, sorted, custom_inspect; } insp_opts;
static void insp_default_opts(insp_opts* op, int colors){
  op->depth = 2; op->colors = colors; op->show_hidden = 0; op->compact = 3; op->break_len = 80;
  op->max_array = 100; op->max_string = 10000; op->sorted = 0; op->custom_inspect = 1;
}
static void insp_inspect(istr* out, tsv v, const insp_opts* op);
/* util.inspect's options as a custom inspect function receives them and util.inspect reads them:
   depth (null or Infinity for no limit), colors, showHidden, compact (true, false or a number),
   breakLength, maxArrayLength, maxStringLength, sorted, customInspect */
static int insp_opt_limit(tsv x, int dflt){
  if (ts_is_null(x)) return INSP_INF;
  if (!ts_is_num(x)) return dflt;
  double d = ts_to_num(x);
  if (d != d) return dflt;
  if (d >= (double)INSP_INF) return INSP_INF;
  return d < -1 ? -1 : (int)d;
}
static void insp_read_options(tsv opts, insp_opts* op){
  if (!ts_is_obj(opts)) return;
  ts_gc_root(&opts);
  tsv x = ts_get(opts, ts_intern_field("depth", 5));
  if (!ts_is_undef(x)) op->depth = insp_opt_limit(x, op->depth);
  x = ts_get(opts, ts_intern_field("colors", 6));
  if (!ts_is_undef(x)) op->colors = ts_truthy(x);
  x = ts_get(opts, ts_intern_field("showHidden", 10));
  if (!ts_is_undef(x)) op->show_hidden = ts_truthy(x);
  x = ts_get(opts, ts_intern_field("compact", 7));
  if (ts_is_bool(x)) op->compact = (x & 1) ? INSP_COMPACT_TRUE : 0;
  else if (ts_is_num(x)) op->compact = insp_opt_limit(x, op->compact);
  x = ts_get(opts, ts_intern_field("breakLength", 11));
  if (!ts_is_undef(x)) op->break_len = insp_opt_limit(x, op->break_len);
  x = ts_get(opts, ts_intern_field("maxArrayLength", 14));
  if (!ts_is_undef(x)) op->max_array = insp_opt_limit(x, op->max_array);
  x = ts_get(opts, ts_intern_field("maxStringLength", 15));
  if (!ts_is_undef(x)) op->max_string = insp_opt_limit(x, op->max_string);
  x = ts_get(opts, ts_intern_field("sorted", 6));
  if (!ts_is_undef(x)) op->sorted = ts_truthy(x);
  x = ts_get(opts, ts_intern_field("customInspect", 13));
  if (!ts_is_undef(x)) op->custom_inspect = ts_truthy(x);
  ts_gc_unroot(1);
}
/* inspect(value, options): the third argument a custom inspect function receives */
static tsv insp_thunk_inspect(tsv* a, int n){
  tsv v = n > 0 ? a[0] : TS_UNDEFINED, opts = n > 1 ? a[1] : TS_UNDEFINED;
  ts_gc_root(&v);
  insp_opts op; insp_default_opts(&op, 0);
  insp_read_options(opts, &op);
  istr s = {0};
  insp_inspect(&s, v, &op);
  tsv r = ts_new_string(s.p ? s.p : "", s.n);
  is_free(&s);
  ts_gc_unroot(1);
  return r;
}
/* options.stylize(text, styleType): Node's styles when the output is colored, the text otherwise */
static tsv insp_stylize(tsv* a, int n, int colors){
  tsv text = n > 0 ? a[0] : TS_UNDEFINED, st = n > 1 ? a[1] : TS_UNDEFINED;
  ts_gc_root(&st);
  tsv s = ts_is_str(text) ? text : ts_to_string_v(text);
  if (!colors || !ts_is_str(st)){ ts_gc_unroot(1); return s; }
  ts_gc_root(&s);
  static const char* const names[] = { "special", "number", "bigint", "boolean", "undefined", "null", "string", "symbol", "date", "regexp", "module", NULL };
  static const char* const on[] = { "\x1b[36m", "\x1b[33m", "\x1b[33m", "\x1b[33m", "\x1b[90m", "\x1b[1m", "\x1b[32m", "\x1b[32m", "\x1b[35m", "\x1b[31m", "\x1b[4m" };
  static const char* const off[] = { "\x1b[39m", "\x1b[39m", "\x1b[39m", "\x1b[39m", "\x1b[39m", "\x1b[22m", "\x1b[39m", "\x1b[39m", "\x1b[39m", "\x1b[39m", "\x1b[24m" };
  istr name = {0}; is_put_str(&name, st);
  tsv r = s;
  for (int i = 0; names[i]; i++) if (is_eqz(&name, names[i])){
    istr t = {0}; is_puts(&t, on[i]); is_put_str(&t, s); is_puts(&t, off[i]);
    r = ts_new_string(t.p, t.n);
    is_free(&t);
    break;
  }
  is_free(&name);
  ts_gc_unroot(2);
  return r;
}
static tsv insp_thunk_stylize_color(tsv* a, int n){ return insp_stylize(a, n, 1); }
static tsv insp_thunk_stylize_plain(tsv* a, int n){ return insp_stylize(a, n, 0); }
static tsv g_insp_fn_inspect, g_insp_fn_stylize[2];
static int g_insp_fn_rooted[3];
static ts_key g_insp_custom_key;
static void insp_custom_init(void){
  if (g_insp_custom_key) return;
  g_insp_fn_inspect = ts_make_fn_t(insp_thunk_inspect, NULL, 0, 0);
  ts_root_static_once(&g_insp_fn_inspect, &g_insp_fn_rooted[0]);
  g_insp_fn_stylize[0] = ts_make_fn_t(insp_thunk_stylize_plain, NULL, 0, 0);
  ts_root_static_once(&g_insp_fn_stylize[0], &g_insp_fn_rooted[1]);
  g_insp_fn_stylize[1] = ts_make_fn_t(insp_thunk_stylize_color, NULL, 0, 0);
  ts_root_static_once(&g_insp_fn_stylize[1], &g_insp_fn_rooted[2]);
  /* Symbol.for("nodejs.util.inspect.custom"): util.inspect.custom (the registry keeps it) */
  g_insp_custom_key = ts_symbol_key(ts_symbol_for(ts_new_string("nodejs.util.inspect.custom", 26)));
}
static tsv insp_limit_value(int x){ return x >= INSP_INF ? ts_num(INFINITY) : ts_num((double)x); }
/* getUserOptions */
static tsv insp_user_options(ictx* c){
  tsv o = ts_new_object();
  ts_gc_root(&o);
  ts_set(o, ts_intern_field("stylize", 7), g_insp_fn_stylize[c->colors ? 1 : 0]);
  ts_set(o, ts_intern_field("showHidden", 10), ts_bool(c->show_hidden));
  ts_set(o, ts_intern_field("depth", 5), insp_limit_value(c->depth));
  ts_set(o, ts_intern_field("colors", 6), ts_bool(c->colors));
  ts_set(o, ts_intern_field("customInspect", 13), ts_bool(c->custom_inspect));
  ts_set(o, ts_intern_field("showProxy", 9), ts_bool(0));
  ts_set(o, ts_intern_field("maxArrayLength", 14), insp_limit_value(c->max_array));
  ts_set(o, ts_intern_field("maxStringLength", 15), insp_limit_value(c->max_string));
  ts_set(o, ts_intern_field("breakLength", 11), insp_limit_value(c->break_len));
  ts_set(o, ts_intern_field("compact", 7), c->compact == INSP_COMPACT_TRUE ? ts_bool(1) : c->compact == 0 ? ts_bool(0) : ts_num((double)c->compact));
  ts_set(o, ts_intern_field("sorted", 6), ts_bool(c->sorted));
  ts_set(o, ts_intern_field("getters", 7), ts_bool(0));
  ts_set(o, ts_intern_field("numericSeparator", 16), ts_bool(0));
  ts_gc_unroot(1);
  return o;
}
/* a function at value[util.inspect.custom] (not a prototype's own, not util.inspect itself) is
   called with (depth left, options, inspect): a string it returns is the text (its lines indented
   to the entry), any other value but the receiver is formatted in its place; 1 when it answered */
static int insp_custom(ictx* c, istr* out, tsv v, int rt){
  insp_custom_init();
  ts_gc_root(&v);
  tsv fn = ts_get(v, g_insp_custom_key);
  if (!ts_is_callable(fn) || fn == g_insp_fn_inspect){ ts_gc_unroot(1); return 0; }
  ts_gc_root(&fn);
  tsv cf; int en;
  if (insp_own(v, g_insp_k_ctor, &cf, &en) && ts_is_func(cf)){
    tsv pr = ts_get(cf, g_insp_k_prototype);
    if (pr == v){ ts_gc_unroot(2); return 0; }
  }
  tsv args[3];
  args[0] = c->depth >= INSP_INF ? TS_NULL : (INSP_IS_NAN(rt) ? ts_num(NAN) : ts_num((double)(c->depth - rt)));
  args[1] = TS_UNDEFINED; args[2] = g_insp_fn_inspect;
  for (int i = 0; i < 3; i++) ts_gc_root(&args[i]);
  args[1] = insp_user_options(c);
  tsv ret = invoke_with_this(fn, v, args, 3);
  ts_gc_root(&ret);
  int answered = ret != v;
  if (answered){
    if (!ts_is_str(ret)) insp_value(c, out, ret, rt);
    else {
      istr t = {0}; is_put_str(&t, ret);
      for (uint32_t i = 0; i < t.n; i++){ is_putc(out, t.p[i]); if (t.p[i] == '\n') is_spaces(out, c->indent); }
      is_free(&t);
    }
  }
  ts_gc_unroot(6);
  return answered;
}

/* formatValue */
static void insp_value(ictx* c, istr* out, tsv v, int rt){
  if (ts_is_num(v)){ insp_number(c, out, ts_to_num(v), 1); return; }
  if (ts_is_str(v)){ insp_string(c, out, v); return; }
  if (ts_is_bool(v)){ insp_styledz(c, out, (v & 1) ? "true" : "false", ST_BOOLEAN); return; }
  if (ts_is_undef(v)){ insp_styledz(c, out, "undefined", ST_UNDEFINED); return; }
  if (ts_is_null(v)){ insp_styledz(c, out, "null", ST_NULL); return; }
  if (ts_is_symbol(v)){ istr t = {0}; insp_symbol_text(&t, v); insp_styled(c, out, t.p, t.n, ST_SYMBOL); is_free(&t); return; }
  if (!ts_is_obj(v) && !ts_is_func(v)){ is_puts(out, "[object]"); return; }
  /* a proxy shows its target, without running a trap */
  for (int guard = 0; ts_is_proxy(v) && guard < 4096; guard++){
    ts_proxy* px = (ts_proxy*)ts_ptr(v);
    if (px->revoked || !(ts_is_obj(px->target) || ts_is_func(px->target))){ insp_styledz(c, out, "<Revoked Proxy>", ST_SPECIAL); return; }
    v = px->target;
  }
  if (c->custom_inspect && insp_custom(c, out, v, rt)) return;
  if (insp_seen_has(c, v)){
    uint32_t k = insp_circ_add(c, v);
    istr t = {0}; is_puts(&t, "[Circular *"); is_putu(&t, k); is_putc(&t, ']');
    insp_styled(c, out, t.p, t.n, ST_SPECIAL); is_free(&t);
    return;
  }
  insp_raw(c, out, v, rt);
}

/* formatProperty: `key: value`, the value alone for an array's element (K_ARRAY) */
static void insp_property_value(ictx* c, istr* out, tsv v, int rt, tsv val, int type){
  if (is_accessor(val)){
    ts_accessor* ac = (ts_accessor*)ts_ptr(val);
    int hg = ts_is_func(ac->getter), hs = ts_is_func(ac->setter);
    insp_styledz(c, out, hg && hs ? "[Getter/Setter]" : hg ? "[Getter]" : hs ? "[Setter]" : "undefined", hg || hs ? ST_SPECIAL : ST_UNDEFINED);
    return;
  }
  (void)v;
  int diff = (c->compact != INSP_COMPACT_TRUE || type != K_OBJECT) ? 2 : 3;
  c->indent += diff;
  insp_value(c, out, val, rt);
  c->indent -= diff;
}
static void insp_key_name(ictx* c, istr* out, ts_key k){
  if (k >= TS_WKSYM_KEY_BASE){
    tsv sym = k >= TS_USERSYM_KEY_BASE ? sym_value_by_id(k - TS_USERSYM_KEY_BASE) : ts_wksym(k - TS_WKSYM_KEY_BASE);
    istr t = {0}; insp_symbol_text(&t, sym);
    icp a = {0}; icp_from_bytes(&a, t.p, t.n);
    insp_style_on(c, out, ST_SYMBOL);
    for (uint32_t i = 0; i < a.n; i++) insp_esc_cp(out, a.v[i], 1);
    insp_style_off(c, out, ST_SYMBOL);
    icp_free(&a); is_free(&t);
    return;
  }
  const char* n = ts_field_name(k);
  uint32_t nl = ts_field_name_len(k);
  int ident = n && nl && ((n[0] >= 'a' && n[0] <= 'z') || (n[0] >= 'A' && n[0] <= 'Z') || n[0] == '_');
  for (uint32_t i = 1; ident && i < nl; i++){
    char ch = n[i];
    ident = (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9') || ch == '_';
  }
  if (ident){
    if (nl == 9 && memcmp(n, "__proto__", 9) == 0) is_puts(out, "['__proto__']"); else is_putn(out, n, nl);
    return;
  }
  icp a = {0}; icp_from_bytes(&a, n ? n : "", n ? nl : 0);
  insp_style_on(c, out, ST_STRING); insp_str_escape(out, a.v, a.n); insp_style_off(c, out, ST_STRING);
  icp_free(&a);
}
static void insp_property(ictx* c, istr* out, tsv v, int rt, ts_key k, int type){
  ts_gc_root(&v);
  tsv val = TS_UNDEFINED; int en = 1;
  if (k == g_insp_k_length && ts_is_indexed_array_fast(v)){ val = ts_num((double)ts_array_len(v)); en = 0; }
  else if (!insp_own(v, k, &val, &en)){
    /* an inherited key (`cause` on a prototype): Node's formatProperty reads the own descriptor's
       value and throws */
    ts_gc_unroot(1);
    ts_throw_type_error_msg("Cannot read properties of undefined (reading 'value')");
  }
  ts_gc_root(&val);
  if (type != K_ARRAY){
    if (!en) is_putc(out, '[');
    insp_key_name(c, out, k);
    if (!en) is_putc(out, ']');
    is_puts(out, ": ");
  }
  insp_property_value(c, out, v, rt, val, type);
  ts_gc_unroot(2);
}

/* ---- the formatters of the entries ---- */
/* formatArray and formatSpecialArray: the elements, a run of holes as `<n empty items>`, past
   maxArrayLength `... n more items` */
static uint32_t* insp_sparse_indices(tsv arr, uint32_t* count){
  ts_array* a = (ts_array*)ts_ptr(arr);
  ts_sparse_elems* s = array_sparse_table(a);
  uint32_t n = 0;
  for (uint32_t h = 0; h <= s->mask; h++) if (s->keys[h] != ARRAY_SPARSE_EMPTY) n++;
  uint32_t* v = (uint32_t*)malloc((n ? n : 1) * sizeof(uint32_t));
  n = 0;
  for (uint32_t h = 0; h <= s->mask; h++) if (s->keys[h] != ARRAY_SPARSE_EMPTY) v[n++] = s->keys[h];
  for (uint32_t i = 1; i < n; i++){ uint32_t x = v[i], j = i; while (j > 0 && v[j - 1] > x){ v[j] = v[j - 1]; j--; } v[j] = x; }
  *count = n;
  return v;
}
static void insp_empty_items(ictx* c, iout* o, uint32_t n){
  istr t = {0}; is_putc(&t, '<'); is_putu(&t, n); is_puts(&t, n > 1 ? " empty items>" : " empty item>");
  istr s = {0}; insp_styled(c, &s, t.p, t.n, ST_UNDEFINED); is_free(&t);
  io_push(o, &s);
}
static void insp_more_items(iout* o, uint32_t n){
  istr s = {0}; is_puts(&s, "... "); is_putu(&s, n); is_puts(&s, n > 1 ? " more items" : " more item");
  io_push(o, &s);
}
static void insp_array(ictx* c, tsv v, int rt, iout* o){
  ts_gc_root(&v);
  uint32_t len = ts_array_len(v);
  uint32_t max = (uint32_t)(c->max_array < 0 ? 0 : c->max_array);
  if (max > len) max = len;
  uint32_t nsp = 0, spos = 0;
  uint32_t* sp = ((ts_array*)ts_ptr(v))->sparse ? insp_sparse_indices(v, &nsp) : NULL;
  uint32_t index = 0;
  while (o->n < max){
    uint32_t j;   /* the next element at or after index */
    if (sp){
      while (spos < nsp && sp[spos] < index) spos++;
      if (spos >= nsp) break;
      j = sp[spos];
    } else {
      ts_array* a = (ts_array*)ts_ptr(v);
      if (a->sparse) break;   /* a getter made it sparse: stop at what was shown */
      j = index;
      while (j < a->len && array_is_hole(a->data[j])) j++;
      if (j >= a->len) break;
    }
    if (j >= len) break;
    if (j != index){
      insp_empty_items(c, o, j - index);
      index = j;
      if (o->n == max) break;
    }
    tsv e = ts_array_get(v, j);
    istr s = {0};
    c->indent += 2;
    insp_value(c, &s, e, rt);
    c->indent -= 2;
    io_push(o, &s);
    index = j + 1;
  }
  free(sp);
  uint32_t remaining = len > index ? len - index : 0;
  if (o->n != max){ if (remaining) insp_empty_items(c, o, remaining); }
  else if (remaining) insp_more_items(o, remaining);
  ts_gc_unroot(1);
}
static void insp_typed_array(ictx* c, tsv v, iout* o){
  ts_gc_root(&v);
  uint32_t len = ((ts_typedarray*)ts_ptr(v))->length;
  uint32_t max = (uint32_t)(c->max_array < 0 ? 0 : c->max_array);
  if (max > len) max = len;
  for (uint32_t i = 0; i < max; i++){
    istr s = {0};
    insp_number(c, &s, ts_to_num(ts_ta_get(v, i)), 1);
    io_push(o, &s);
  }
  if (len > max) insp_more_items(o, len - max);
  ts_gc_unroot(1);
}
static void insp_set(ictx* c, tsv v, int rt, iout* o){
  ts_gc_root(&v);
  ts_set_t* st = (ts_set_t*)ts_ptr(v);
  uint32_t size = st->len - st->tombs, max = (uint32_t)(c->max_array < 0 ? 0 : c->max_array), shown = 0;
  c->indent += 2;
  for (uint32_t i = 0; ; i++){
    st = (ts_set_t*)ts_ptr(v);
    if (i >= st->len || shown >= max) break;
    tsv e = st->elems[i];
    if (e == TS_MAPSET_HOLE) continue;
    istr s = {0}; insp_value(c, &s, e, rt); io_push(o, &s);
    shown++;
  }
  c->indent -= 2;
  if (size > shown && shown >= max) insp_more_items(o, size - shown);
  ts_gc_unroot(1);
}
static void insp_map(ictx* c, tsv v, int rt, iout* o){
  ts_gc_root(&v);
  ts_map* m = (ts_map*)ts_ptr(v);
  uint32_t size = m->len - m->tombs, max = (uint32_t)(c->max_array < 0 ? 0 : c->max_array), shown = 0;
  c->indent += 2;
  for (uint32_t i = 0; ; i++){
    m = (ts_map*)ts_ptr(v);
    if (i >= m->len || shown >= max) break;
    tsv k = m->keys[i], val = m->vals[i];
    if (k == TS_MAPSET_HOLE) continue;
    ts_gc_root(&val);
    istr s = {0};
    insp_value(c, &s, k, rt);
    is_puts(&s, " => ");
    insp_value(c, &s, val, rt);
    ts_gc_unroot(1);
    io_push(o, &s);
    shown++;
  }
  c->indent -= 2;
  if (size > shown && shown >= max) insp_more_items(o, size - shown);
  ts_gc_unroot(1);
}
static void insp_array_buffer(ictx* c, tsv v, iout* o){
  ts_arraybuffer* ab = (ts_arraybuffer*)ts_ptr(v);
  uint32_t max = (uint32_t)(c->max_array < 0 ? 0 : c->max_array);
  istr s = {0};
  insp_styledz(c, &s, "[Uint8Contents]", ST_SPECIAL);
  is_puts(&s, ": <");
  uint32_t n = ab->byte_length < max ? ab->byte_length : max;
  for (uint32_t i = 0; i < n; i++){ char hx[4]; snprintf(hx, sizeof hx, i ? " %02x" : "%02x", ab->bytes[i]); is_puts(&s, hx); }
  if (ab->byte_length > max){ uint32_t r = ab->byte_length - max; is_puts(&s, " ... "); is_putu(&s, r); is_puts(&s, r > 1 ? " more bytes" : " more byte"); }
  is_putc(&s, '>');
  io_push(o, &s);
  istr e = {0};
  insp_styledz(c, &e, "[byteLength]", ST_STRING);
  is_puts(&e, ": ");
  insp_number(c, &e, (double)((ts_arraybuffer*)ts_ptr(v))->byte_length, 1);
  io_push(o, &e);
}
static void insp_promise(ictx* c, tsv v, int rt, iout* o){
  tsv val = TS_UNDEFINED;
  int state = promise_state_value_v(v, &val);
  istr s = {0};
  if (state == 0) insp_styledz(c, &s, "<pending>", ST_SPECIAL);
  else {
    ts_gc_root(&val);
    if (state == 2){ insp_styledz(c, &s, "<rejected>", ST_SPECIAL); is_putc(&s, ' '); }
    c->indent += 2;
    insp_value(c, &s, val, rt);
    c->indent -= 2;
    ts_gc_unroot(1);
  }
  io_push(o, &s);
}

/* ---- functions, errors ---- */
/* getFunctionBase and getClassBase: `[Function: f]`, `[class K extends B]` */
static void insp_function_base(tsv v, istr* base){
  ts_gc_root(&v);
  istr nm = {0};
  tsv nv = ts_get(v, g_insp_k_name);   /* value.name: a bound function's, one the program defined */
  if (ts_is_str(nv)) is_put_str(&nm, nv);
  if (ts_is_class_value(v)){
    is_puts(base, "[class ");
    if (nm.n) is_cat(base, &nm); else is_puts(base, "(anonymous)");
    /* extends: the name of the class whose prototype the class's prototype inherits */
    tsv pr = ts_get(v, g_insp_k_prototype);
    if (ts_is_obj(pr)){
      tsv pp = ts_get_proto(pr);
      if (ts_is_obj(pp) && pp != ts_object_proto()){
        tsv cf; int en;
        if (insp_own(pp, g_insp_k_ctor, &cf, &en) && ts_is_func(cf)){
          const char* sn = ((ts_func*)ts_ptr(cf))->name;
          if (sn && *sn){ is_puts(base, " extends "); is_puts(base, sn); }
        }
      }
    }
    is_putc(base, ']');
  } else {
    is_puts(base, "[Function");
    if (nm.n){ is_puts(base, ": "); is_cat(base, &nm); } else is_puts(base, " (anonymous)");
    is_putc(base, ']');
  }
  is_free(&nm);
  ts_gc_unroot(1);
}
static int insp_find(const char* hay, uint32_t hn, uint32_t from, const char* needle, uint32_t nn){
  if (from > hn) return -1;
  for (uint32_t i = from; i + nn <= hn; i++) if (memcmp(hay + i, needle, nn) == 0) return (int)i;
  return -1;
}
/* ToString of a value as UTF-8 */
static void insp_to_string(istr* out, tsv v){
  if (ts_is_str(v)){ is_put_str(out, v); return; }
  tsv s = ts_to_string_v(v);
  is_put_str(out, s);
}
/* Error.prototype.toString */
static void insp_error_to_string(istr* out, tsv err){
  ts_gc_root(&err);
  istr nm = {0}, msg = {0};
  tsv name = ts_get(err, g_insp_k_name);
  if (ts_is_undef(name)) is_puts(&nm, "Error"); else insp_to_string(&nm, name);
  tsv m = ts_get(err, g_insp_k_message);
  if (!ts_is_undef(m)) insp_to_string(&msg, m);
  if (nm.n == 0) is_cat(out, &msg);
  else if (msg.n == 0) is_cat(out, &nm);
  else { is_cat(out, &nm); is_puts(out, ": "); is_cat(out, &msg); }
  is_free(&nm); is_free(&msg);
  ts_gc_unroot(1);
}
/* formatError: the stack, or Error.prototype.toString when there is none (garnet's errors), with
   the constructor worked in (improveStack), in brackets when no stack frame follows; `message`,
   `name` and `stack` leave the keys when the text shows them, `cause` and an AggregateError's
   `errors` join them */
static void insp_error(ictx* c, tsv v, const istr* ctor, const istr* tag, ikeys* keys, istr* base){
  ts_gc_root(&v);
  istr stack = {0};
  tsv st = ts_get(v, g_insp_k_stack);
  ts_gc_root(&st);
  if (ts_truthy(st)){
    if (ts_is_str(st)) is_put_str(&stack, st);
    else {
      insp_error_to_string(&stack, v);
      is_puts(&stack, "\n    ");
      ts_array_push_rooted(*c->seen, v);
      c->indent += 4;
      insp_value(c, &stack, st, INSP_RT_NAN);
      c->indent -= 4;
      (void)ts_array_pop(*c->seen);
    }
  } else insp_error_to_string(&stack, v);
  tsv message = ts_get(v, g_insp_k_message);
  ts_gc_root(&message);
  tsv name = ts_get(v, g_insp_k_name);
  ts_gc_root(&name);
  if (!c->show_hidden && keys->n){
    ik_remove(keys, g_insp_k_stack);
    for (int which = 0; which < 2; which++){
      tsv x = which ? name : message;
      ts_key k = which ? g_insp_k_name : g_insp_k_message;
      if (!ik_has(keys, k)) continue;
      int hide = !ts_is_str(x);
      if (!hide){ istr t = {0}; is_put_str(&t, x); hide = insp_find(stack.p, stack.n, 0, t.p, t.n) >= 0; is_free(&t); }
      if (hide) ik_remove(keys, k);
    }
  }
  if (ts_has_prop(v, g_insp_k_cause) && !ik_has(keys, g_insp_k_cause)) ik_push(keys, g_insp_k_cause);
  tsv errors = ts_get(v, g_insp_k_errors);
  if (ts_is_indexed_array_fast(errors) && !ik_has(keys, g_insp_k_errors)) ik_push(keys, g_insp_k_errors);
  /* improveStack */
  istr pre = {0};
  insp_prefix(&pre, ctor, tag, "Error", "");
  if (pre.n) pre.n--;                                   /* the prefix without its space */
  istr txt = {0};
  if (!ts_is_null(name) && !ts_is_undef(name) && !ts_is_str(name)){
    /* a name that is not a string: `${name}` becomes `${name} [Ctor]`, once */
    istr nm = {0}; insp_to_string(&nm, name);
    int at = insp_find(stack.p, stack.n, 0, nm.p, nm.n);
    if (at >= 0){
      is_putn(&txt, stack.p, (uint32_t)at + nm.n); is_puts(&txt, " ["); is_cat(&txt, &pre); is_putc(&txt, ']');
      is_putn(&txt, stack.p + at + nm.n, stack.n - (uint32_t)at - nm.n);
    } else is_cat(&txt, &stack);
    is_free(&nm);
  } else {
    istr nm = {0};
    if (ts_is_str(name)) is_put_str(&nm, name); else is_puts(&nm, "Error");
    uint32_t len = nm.n;
    int regular = nm.n >= 5 && memcmp(nm.p + nm.n - 5, "Error", 5) == 0 && stack.n >= len && memcmp(stack.p, nm.p, len) == 0 &&
                  (stack.n == len || stack.p[len] == ':' || stack.p[len] == '\n');
    if (regular && !(pre.n == nm.n && memcmp(pre.p, nm.p, nm.n) == 0)){
      if (insp_find(pre.p, pre.n, 0, nm.p, nm.n) >= 0){
        if (len == 0){ is_cat(&txt, &pre); is_puts(&txt, ": "); is_cat(&txt, &stack); }
        else { is_cat(&txt, &pre); is_putn(&txt, stack.p + len, stack.n - len); }
      } else { is_cat(&txt, &pre); is_puts(&txt, " ["); is_cat(&txt, &nm); is_putc(&txt, ']'); is_putn(&txt, stack.p + len, stack.n - len); }
    } else is_cat(&txt, &stack);
    is_free(&nm);
  }
  /* the frames start past the message: none, the text in brackets */
  uint32_t from = 0;
  if (ts_truthy(message)){
    istr m = {0}; insp_to_string(&m, message);
    int at = insp_find(txt.p, txt.n, 0, m.p, m.n);
    if (ts_is_str(message) && at > 0) from = (uint32_t)at + m.n;
    is_free(&m);
  }
  int frames = insp_find(txt.p, txt.n, from, "\n    at", 7) >= 0;
  istr res = {0};
  if (!frames) is_putc(&res, '[');
  is_cat(&res, &txt);
  if (!frames) is_putc(&res, ']');
  if (c->indent){
    for (uint32_t i = 0; i < res.n; i++){ is_putc(base, res.p[i]); if (res.p[i] == '\n') is_spaces(base, c->indent); }
  } else is_cat(base, &res);
  is_free(&res); is_free(&txt); is_free(&pre); is_free(&stack);
  ts_gc_unroot(4);
}

/* ---- the layout ---- */
/* isBelowBreakLength */
static int insp_below_break(ictx* c, iout* o, uint32_t start, const istr* base){
  uint32_t total = o->n + start;
  if (total + o->n > (uint32_t)c->break_len) return 0;
  for (uint32_t i = 0; i < o->n; i++){
    total += is_len16(o->v[i].p, o->v[i].n, c->colors);
    if (total > (uint32_t)c->break_len) return 0;
  }
  return !is_has_nl(base);
}
/* groupArrayElements: more than six short entries in aligned columns, the numbers right-aligned */
static void insp_group(ictx* c, iout* o, tsv value, int value_is_array){
  uint32_t out_len = o->n;
  if ((uint32_t)c->max_array < o->n) out_len--;          /* "... n more items" stays out */
  uint32_t* data_len = (uint32_t*)malloc((out_len ? out_len : 1) * sizeof(uint32_t));
  double total = 0; uint32_t max_len = 0;
  for (uint32_t i = 0; i < out_len; i++){
    uint32_t len = is_width(o->v[i].p, o->v[i].n, c->colors);
    data_len[i] = len;
    total += len + 2;
    if (max_len < len) max_len = len;
  }
  double actual_max = max_len + 2;
  if (actual_max * 3 + c->indent < c->break_len && (total / actual_max > 5 || max_len <= 6)){
    double average_bias = sqrt(actual_max - total / o->n);
    double biased_max = fmax(actual_max - 3 - average_bias, 1);
    double cols = fmin(fmin(round(sqrt(2.5 * biased_max * out_len) / biased_max), floor((c->break_len - c->indent) / actual_max)),
                       fmin((double)c->compact * 4, 15));
    if (cols > 1){
      uint32_t columns = (uint32_t)cols;
      uint32_t* max_line = (uint32_t*)malloc(columns * sizeof(uint32_t));
      for (uint32_t i = 0; i < columns; i++){
        uint32_t m = 0;
        for (uint32_t j = i; j < out_len; j += columns) if (data_len[j] > m) m = data_len[j];
        max_line[i] = m + 2;
      }
      /* right-aligned unless an element shown is not a number (a typed array's all are) */
      int pad_start = 1;
      if (value_is_array && ts_is_indexed_array_fast(value))
        for (uint32_t i = 0; i < o->n; i++) if (!ts_is_num(ts_array_get(value, i))){ pad_start = 0; break; }
      iout tmp = {0};
      for (uint32_t i = 0; i < out_len; i += columns){
        uint32_t max = i + columns < out_len ? i + columns : out_len;
        istr line = {0};
        uint32_t j = i;
        for (; j < max - 1; j++){
          uint32_t len16 = is_len16(o->v[j].p, o->v[j].n, 0) + 2;
          uint32_t padding = max_line[j - i] + len16 - 2 - data_len[j];
          if (pad_start){ if (padding > len16) is_spaces(&line, (int)(padding - len16)); is_cat(&line, &o->v[j]); is_puts(&line, ", "); }
          else { is_cat(&line, &o->v[j]); is_puts(&line, ", "); if (padding > len16) is_spaces(&line, (int)(padding - len16)); }
        }
        if (pad_start){
          uint32_t len16 = is_len16(o->v[j].p, o->v[j].n, 0);
          uint32_t padding = max_line[j - i] + len16 - data_len[j] - 2;
          if (padding > len16) is_spaces(&line, (int)(padding - len16));
          is_cat(&line, &o->v[j]);
        } else is_cat(&line, &o->v[j]);
        io_push(&tmp, &line);
      }
      if ((uint32_t)c->max_array < o->n){ istr more = o->v[out_len]; o->v[out_len].p = NULL; o->v[out_len].n = o->v[out_len].cap = 0; io_push(&tmp, &more); }
      io_free(o);
      *o = tmp;
      free(max_line);
    }
  }
  free(data_len);
}
/* reduceToSingleString */
static void insp_reduce(ictx* c, istr* out, iout* o, const istr* base, const istr* brace0, const char* brace1, int extras, int rt,
                        tsv value, int value_is_array){
  if (c->compact != INSP_COMPACT_TRUE){
    if (c->compact >= 1){
      uint32_t entries = o->n;
      if (extras == K_ARRAY_EXTRAS && entries > 6) insp_group(c, o, value, value_is_array);
      if (!INSP_IS_NAN(rt) && !INSP_IS_NAN(c->cur_depth) && c->cur_depth - rt < c->compact && entries == o->n){
        uint32_t start = o->n + (uint32_t)c->indent + is_len16(brace0->p, brace0->n, 0) + is_len16(base->p, base->n, 0) + 10;
        if (insp_below_break(c, o, start, base)){
          istr joined = {0};
          for (uint32_t i = 0; i < o->n; i++){ if (i) is_puts(&joined, ", "); is_cat(&joined, &o->v[i]); }
          if (!is_has_nl(&joined)){
            if (base->n){ is_cat(out, base); is_putc(out, ' '); }
            is_cat(out, brace0); is_putc(out, ' '); is_cat(out, &joined); is_putc(out, ' '); is_puts(out, brace1);
            is_free(&joined);
            return;
          }
          is_free(&joined);
        }
      }
    }
    if (base->n){ is_cat(out, base); is_putc(out, ' '); }
    is_cat(out, brace0);
    for (uint32_t i = 0; i < o->n; i++){
      if (i) is_putc(out, ',');
      is_putc(out, '\n'); is_spaces(out, c->indent + 2); is_cat(out, &o->v[i]);
    }
    is_putc(out, '\n'); is_spaces(out, c->indent); is_puts(out, brace1);
    return;
  }
  if (insp_below_break(c, o, 0, base)){
    is_cat(out, brace0);
    if (base->n){ is_putc(out, ' '); is_cat(out, base); }
    is_putc(out, ' ');
    for (uint32_t i = 0; i < o->n; i++){ if (i) is_puts(out, ", "); is_cat(out, &o->v[i]); }
    is_putc(out, ' '); is_puts(out, brace1);
    return;
  }
  is_cat(out, brace0);
  if (!base->n && brace0->n == 1) is_putc(out, ' ');
  else { if (base->n){ is_putc(out, ' '); is_cat(out, base); } is_putc(out, '\n'); is_spaces(out, c->indent + 2); }
  for (uint32_t i = 0; i < o->n; i++){ if (i){ is_puts(out, ",\n"); is_spaces(out, c->indent + 2); } is_cat(out, &o->v[i]); }
  is_putc(out, ' '); is_puts(out, brace1);
}
static int insp_cmp_entries(const void* a, const void* b){
  const istr* x = (const istr*)a; const istr* y = (const istr*)b;
  uint32_t n = x->n < y->n ? x->n : y->n;
  int r = memcmp(x->p, y->p, n);
  return r ? r : (x->n < y->n ? -1 : x->n > y->n);
}

/* formatRaw */
enum { F_NONE, F_ARRAY, F_TYPED, F_SET, F_MAP, F_ARRAYBUFFER, F_PROMISE, F_WEAK };
static void insp_raw(ictx* c, istr* out, tsv v, int rt){
  ts_gc_root(&v);
  istr ctor = {0}, tag = {0}, base = {0}, brace0 = {0};
  int has_ctor = insp_ctor_name(v, &ctor);
  const istr* ctorp = has_ctor ? &ctor : NULL;
  insp_tag(v, &tag);
  const char* brace1 = "}";
  int extras = K_OBJECT, formatter = F_NONE, value_is_array = 0;
  ikeys keys = {0};
  iout o = {0};
  if (ts_is_indexed_array_fast(v)){
    uint32_t len = ts_array_len(v);
    char size[24]; snprintf(size, sizeof size, "(%u)", len);
    if (!has_ctor || !is_eqz(&ctor, "Array") || tag.n) insp_prefix(&brace0, ctorp, &tag, "Array", size);
    is_putc(&brace0, '[');
    brace1 = "]";
    insp_named_keys(c, v, &keys);
    if (len == 0 && keys.n == 0){ is_cat(out, &brace0); is_putc(out, ']'); goto done; }
    extras = K_ARRAY_EXTRAS; formatter = F_ARRAY; value_is_array = 1;
  } else if (ts_is_set(v)){
    ts_set_t* st = (ts_set_t*)ts_ptr(v);
    char size[24]; snprintf(size, sizeof size, "(%u)", st->len - st->tombs);
    insp_prefix(&brace0, ctorp, &tag, "Set", size);
    if (st->len - st->tombs == 0){ is_cat(out, &brace0); is_puts(out, "{}"); goto done; }
    is_putc(&brace0, '{');
    formatter = F_SET;
  } else if (ts_is_map(v)){
    ts_map* m = (ts_map*)ts_ptr(v);
    char size[24]; snprintf(size, sizeof size, "(%u)", m->len - m->tombs);
    insp_prefix(&brace0, ctorp, &tag, "Map", size);
    if (m->len - m->tombs == 0){ is_cat(out, &brace0); is_puts(out, "{}"); goto done; }
    is_putc(&brace0, '{');
    formatter = F_MAP;
  } else if (ts_is_typed_array(v)){
    uint32_t len = ((ts_typedarray*)ts_ptr(v))->length;
    char size[24]; snprintf(size, sizeof size, "(%u)", len);
    insp_prefix(&brace0, ctorp, &tag, "", size);
    is_putc(&brace0, '[');
    brace1 = "]";
    insp_named_keys(c, v, &keys);
    if (len == 0 && keys.n == 0 && !c->show_hidden){ is_cat(out, &brace0); is_putc(out, ']'); goto done; }
    extras = K_ARRAY_EXTRAS; formatter = F_TYPED; value_is_array = 1;
  } else {
    int is_regexp = ts_is_regexp(v);
    /* the keys of the kinds whose properties are a map (a regexp's, a promise's, a buffer's are
       none the program can add) */
    if (ts_is_func(v) || ((ts_gc_header*)ts_ptr(v))->kind == TS_KIND_OBJECT) insp_get_keys(c, v, &keys);
    is_putc(&brace0, '{');
    if (ts_is_func(v)){
      insp_function_base(v, &base);
      if (keys.n == 0){ insp_styled(c, out, base.p, base.n, ST_SPECIAL); goto done; }
    } else if (has_ctor && is_eqz(&ctor, "Object") && !objproto_tostring_is_error(v) && !ts_has_own(v, g_insp_k_date_ms)){
      if (tag.n){ brace0.n = 0; insp_prefix(&brace0, ctorp, &tag, "Object", ""); is_putc(&brace0, '{'); }
      if (keys.n == 0){ is_cat(out, &brace0); is_putc(out, '}'); goto done; }
    } else if (is_regexp){
      tsv s = ts_regexp_to_string(v);
      istr t = {0}, pre = {0};
      insp_prefix(&pre, ctorp, &tag, "RegExp", "");
      if (!is_eqz(&pre, "RegExp ")) is_cat(&t, &pre);
      if (ts_is_str(s)) is_put_str(&t, s);
      insp_styled(c, out, t.p, t.n, ST_REGEXP);
      is_free(&t); is_free(&pre);
      goto done;
    } else if (ts_has_own(v, g_insp_k_date_ms)){
      tsv ms = ts_get(v, g_insp_k_date_ms);
      double d = ts_is_num(ms) ? ts_to_num(ms) : NAN;
      istr pre = {0};
      insp_prefix(&pre, ctorp, &tag, "Date", "");
      if (!is_eqz(&pre, "Date ")) is_cat(&base, &pre);
      is_free(&pre);
      if (d != d) is_puts(&base, "Invalid Date");
      else { tsv iso = ts_date_to_iso(d); is_put_str(&base, iso); }
      if (keys.n == 0){ insp_styled(c, out, base.p, base.n, ST_DATE); goto done; }
    } else if (objproto_tostring_is_error(v)){
      insp_error(c, v, ctorp, &tag, &keys, &base);
      if (keys.n == 0){ is_cat(out, &base); goto done; }
    } else if (ts_is_array_buffer(v)){
      brace0.n = 0;
      insp_prefix(&brace0, ctorp, &tag, ((ts_arraybuffer*)ts_ptr(v))->shared ? "SharedArrayBuffer" : "ArrayBuffer", "");
      is_putc(&brace0, '{');
      formatter = F_ARRAYBUFFER;
    } else if (ts_is_promise(v)){
      brace0.n = 0; insp_prefix(&brace0, ctorp, &tag, "Promise", ""); is_putc(&brace0, '{');
      formatter = F_PROMISE;
    } else if (ts_is_weakset(v) || ts_is_weakmap(v)){
      brace0.n = 0; insp_prefix(&brace0, ctorp, &tag, ts_is_weakset(v) ? "WeakSet" : "WeakMap", ""); is_putc(&brace0, '{');
      formatter = F_WEAK;
    } else {
      brace0.n = 0; insp_ctx_style(&brace0, ctorp, &tag);
      if (keys.n == 0){ is_cat(out, &brace0); is_puts(out, "{}"); goto done; }
      is_putc(&brace0, '{');
    }
  }
  if (rt > c->depth){
    istr t = {0};
    insp_ctx_style(&t, ctorp, &tag);
    if (t.n) t.n--;
    istr s = {0};
    if (has_ctor){ is_putc(&s, '['); is_cat(&s, &t); is_putc(&s, ']'); } else is_cat(&s, &t);
    insp_styled(c, out, s.p, s.n, ST_SPECIAL);
    is_free(&t); is_free(&s);
    goto done;
  }
  rt++;
  ts_array_push_rooted(*c->seen, v);
  c->cur_depth = rt;
  switch (formatter){
    case F_ARRAY: insp_array(c, v, rt, &o); break;
    case F_TYPED: insp_typed_array(c, v, &o); break;
    case F_SET: insp_set(c, v, rt, &o); break;
    case F_MAP: insp_map(c, v, rt, &o); break;
    case F_ARRAYBUFFER: insp_array_buffer(c, v, &o); break;
    case F_PROMISE: insp_promise(c, v, rt, &o); break;
    case F_WEAK: { istr s = {0}; insp_styledz(c, &s, "<items unknown>", ST_SPECIAL); io_push(&o, &s); break; }
    default: break;
  }
  uint32_t nformatted = o.n;
  for (uint32_t i = 0; i < keys.n; i++){
    istr s = {0};
    insp_property(c, &s, v, rt, keys.v[i], extras);
    io_push(&o, &s);
  }
  {
    uint32_t k = insp_circ_get(c, v);
    if (k){
      istr r = {0}, t = {0};
      is_puts(&t, "<ref *"); is_putu(&t, k); is_putc(&t, '>');
      insp_styled(c, &r, t.p, t.n, ST_SPECIAL);
      if (base.n){ is_putc(&r, ' '); is_cat(&r, &base); }
      is_free(&base); base = r;
      is_free(&t);
    }
  }
  (void)ts_array_pop(*c->seen);
  if (c->sorted){
    if (extras == K_OBJECT) qsort(o.v, o.n, sizeof(istr), insp_cmp_entries);
    else if (keys.n > 1) qsort(o.v + nformatted, keys.n, sizeof(istr), insp_cmp_entries);
  }
  insp_reduce(c, out, &o, &base, &brace0, brace1, extras, rt, v, value_is_array);
done:
  io_free(&o);
  free(keys.v);
  is_free(&ctor); is_free(&tag); is_free(&base); is_free(&brace0);
  ts_gc_unroot(1);
}

/* inspect(value, options) into `out`; `top_raw` prints a string as it is (console.log's
   arguments) */

static void insp_inspect(istr* out, tsv v, const insp_opts* op){
  insp_keys_init();
  ictx c; memset(&c, 0, sizeof c);
  c.depth = op->depth; c.colors = op->colors; c.show_hidden = op->show_hidden; c.compact = op->compact;
  c.break_len = op->break_len; c.max_array = op->max_array; c.max_string = op->max_string; c.sorted = op->sorted;
  c.custom_inspect = op->custom_inspect;
  tsv seen = TS_UNDEFINED, circ = TS_UNDEFINED;
  ts_gc_root(&v); ts_gc_root(&seen); ts_gc_root(&circ);
  if (ts_is_obj(v) || ts_is_func(v)){ seen = ts_new_array(0); circ = ts_new_array(0); }
  c.seen = &seen; c.circ = &circ;
  insp_value(&c, out, v, 0);
  ts_gc_unroot(3);
}

/* ---- util.format ---- */
/* hasBuiltInToString: the first object up the chain that owns the toString (or the
   Symbol.toPrimitive) String(value) would run is a built-in's prototype, so %s inspects the value;
   0 when the program wrote it (an own method, a class's), so %s takes String(value) */
static const char* const k_insp_builtin_ctors[] = {
  "Object", "Function", "Array", "Number", "Boolean", "String", "Symbol", "Date", "Promise", "RegExp", "Error",
  "AggregateError", "EvalError", "RangeError", "ReferenceError", "SyntaxError", "TypeError", "URIError",
  "ArrayBuffer", "SharedArrayBuffer", "DataView", "Map", "Set", "WeakMap", "WeakSet", "WeakRef",
  "FinalizationRegistry", "Proxy", "BigInt", "Int8Array", "Uint8Array", "Uint8ClampedArray", "Int16Array",
  "Uint16Array", "Int32Array", "Uint32Array", "Float32Array", "Float64Array", "BigInt64Array", "BigUint64Array",
  "Iterator", NULL };
static int insp_builtin_proto(tsv p){
  if (p == ts_object_proto() || p == ts_function_proto()) return 1;
  for (int i = 0; i < TS_ERR_KINDS; i++) if (g_error_protos[i] == p) return 1;
  tsv cf; int en;
  if (!insp_own(p, g_insp_k_ctor, &cf, &en) || !ts_is_func(cf)) return 0;
  const char* nm = ((ts_func*)ts_ptr(cf))->name;
  for (int i = 0; nm && k_insp_builtin_ctors[i]; i++) if (strcmp(nm, k_insp_builtin_ctors[i]) == 0) return 1;
  return 0;
}
static int insp_builtin_to_string(tsv v){
  for (int guard = 0; ts_is_proxy(v) && guard < 4096; guard++){
    ts_proxy* px = (ts_proxy*)ts_ptr(v);
    if (px->revoked) return 1;
    v = px->target;
  }
  ts_gc_root(&v);
  tsv key = ts_new_string("toString", 8);
  ts_gc_root(&key);
  ts_key tpk = TS_KEY_WKSYM(TS_WKSYM_TO_PRIMITIVE);
  ts_prim_field_init();
  int has_fn = ts_is_callable(ts_prim_method(v, g_tostring_field, g_tostring_key));
  int has_tp = ts_is_callable(ts_get(v, tpk));
  int look_ts = 1, look_tp = 1, result = -1;
  if (!has_fn){
    if (!has_tp) result = 1;
    else if (ts_has_own(v, tpk)) result = 0;
    else look_ts = 0;
  } else if (ts_has_own_dyn(v, key)) result = 0;
  else if (!has_tp) look_tp = 0;
  else if (ts_has_own(v, tpk)) result = 0;
  /* the other kinds cannot be subclassed: what they run is their prototype's */
  if (result < 0 && !ts_is_func(v) && ((ts_gc_header*)ts_ptr(v))->kind != TS_KIND_OBJECT) result = 1;
  if (result < 0){
    tsv p = v;
    ts_gc_root(&p);
    result = 1;
    for (int guard = 0; guard < 4096; guard++){
      p = ts_get_proto(p);
      if (!(ts_is_obj(p) || ts_is_func(p))) break;
      if ((look_ts && ts_has_own_dyn(p, key)) || (look_tp && ts_has_own(p, tpk))){ result = insp_builtin_proto(p); break; }
    }
    ts_gc_unroot(1);
  }
  ts_gc_unroot(2);
  return result;
}
/* JSON.stringify, `[Circular]` for a cycle (tryStringify) */
static tsv insp_json(tsv v){
  ts_handler* h = ts_eh_push();
  if (ts_setjmp(h->buf) != 0){
    ts_gc_set_root_depth(h->gc_root_len);
    ts_frame_restore(h->frame_top);
    ts_eh_pop();
    tsv e = ts_current_exception();
    ts_gc_root(&e);
    tsv m = ts_is_obj(e) && objproto_tostring_is_error(e) ? ts_get(e, g_insp_k_message) : TS_UNDEFINED;
    if (ts_is_str(m)){
      uint32_t n = 0; char* u = ts_string_utf8_copy(m, &n);
      int circular = n >= 36 && memcmp(u, "Converting circular structure to JSON", 36) == 0;
      free(u);
      if (circular){ ts_gc_unroot(1); return ts_new_string("[Circular]", 10); }
    }
    ts_gc_unroot(1);
    ts_throw(e);
  }
  tsv r = ts_json_stringify(v);
  ts_eh_pop();
  return r;
}
/* formatWithOptions over console.log's arguments: a first argument that is a string takes the
   others for its placeholders; what is left follows, a string as it is, anything else inspected */
static void insp_format_args_with(istr* out, tsv* args, int n, const insp_opts* opts){
  insp_keys_init();
  for (int i = 0; i < n; i++) ts_gc_root(&args[i]);
  insp_opts op = *opts;
  int a = 0;
  const char* join = "";
  if (n > 0 && ts_is_str(args[0])){
    if (n == 1){ is_put_str(out, args[0]); ts_gc_unroot(n); return; }
    icp f = {0}; icp_from_str(&f, args[0]);
    uint32_t last = 0;
    for (uint32_t i = 0; i + 1 < f.n; i++){
      if (f.v[i] != '%') continue;
      uint32_t next = f.v[++i];
      if (a + 1 != n){
        istr t = {0};
        switch (next){
          case 's': {
            /* args[a] is a rooted slot: the test below can run the program's code */
            tsv x = args[++a];
            if (ts_is_num(x)) insp_number(NULL, &t, ts_to_num(x), 0);
            else if (ts_is_symbol(x)) insp_symbol_text(&t, x);
            else if (!ts_is_obj(x) || !insp_builtin_to_string(x)) insp_to_string(&t, args[a]);
            else {
              insp_opts o2 = op; o2.depth = 0; o2.colors = 0; o2.compact = 3;
              insp_inspect(&t, args[a], &o2);
            }
            break;
          }
          case 'j': {
            tsv r = insp_json(args[++a]);
            if (ts_is_str(r)) is_put_str(&t, r); else is_puts(&t, "undefined");
            break;
          }
          case 'd': {
            tsv x = args[++a];
            if (ts_is_symbol(x)) is_puts(&t, "NaN"); else insp_number(NULL, &t, ts_number_coerce(x), 0);
            break;
          }
          case 'O': insp_inspect(&t, args[++a], &op); break;
          case 'o': { insp_opts o2 = op; o2.show_hidden = 1; o2.depth = 4; insp_inspect(&t, args[++a], &o2); break; }
          case 'i': {
            tsv x = args[++a];
            if (ts_is_symbol(x)) is_puts(&t, "NaN"); else insp_number(NULL, &t, ts_parse_int(x, 0), 0);
            break;
          }
          case 'f': {
            tsv x = args[++a];
            if (ts_is_symbol(x)) is_puts(&t, "NaN"); else insp_number(NULL, &t, ts_parse_float(x), 0);
            break;
          }
          case 'c': a++; break;
          case '%':
            for (uint32_t k = last; k < i; k++) is_put_cp(out, f.v[k]);
            last = i + 1;
            is_free(&t);
            continue;
          default: is_free(&t); continue;
        }
        for (uint32_t k = last; k + 1 < i; k++) is_put_cp(out, f.v[k]);
        is_cat(out, &t);
        is_free(&t);
        last = i + 1;
      } else if (next == '%'){
        for (uint32_t k = last; k < i; k++) is_put_cp(out, f.v[k]);
        last = i + 1;
      }
    }
    if (last != 0){
      a++;
      join = " ";
      for (uint32_t k = last; k < f.n; k++) is_put_cp(out, f.v[k]);
    }
    icp_free(&f);
  }
  for (; a < n; a++){
    is_puts(out, join);
    if (ts_is_str(args[a])) is_put_str(out, args[a]); else insp_inspect(out, args[a], &op);
    join = " ";
  }
  ts_gc_unroot(n);
}

static void insp_format_args(istr* out, tsv* args, int n, int colors){
  insp_opts op; insp_default_opts(&op, colors);
  insp_format_args_with(out, args, n, &op);
}

/* ---- the runtime's entries ---- */
/* console.log / .error: the arguments formatted, one line, one write */
static void ts_console_to(FILE* out, tsv* args, int n){
  g_inspect_color = ts_stream_wants_color(out);
  istr s = {0};
  insp_format_args(&s, args, n, g_inspect_color);
  is_putc(&s, '\n');
  /* what console.log buffered goes first: Node writes both streams as it goes, so a shared
     destination (2>&1) keeps the calls' order */
  if (out == stderr) fflush(stdout);
  fwrite(s.p, 1, s.n, out);
  is_free(&s);
}
void ts_console_log(tsv* args, int n){ ts_console_to(stdout, args, n); }
void ts_console_err(tsv* args, int n){ ts_console_to(stderr, args, n); }
/* one value as console.log prints it alone (a string as it is) */
static void ts_print_to(FILE* out, tsv v){
  istr s = {0};
  insp_format_args(&s, &v, 1, g_inspect_color);
  fwrite(s.p, 1, s.n, out);
  is_free(&s);
}
void ts_print(tsv v){ g_inspect_color = ts_stream_wants_color(stdout); ts_print_to(stdout, v); fputc('\n', stdout); }
/* console.dir(v): util.inspect's text (a string quoted) */
void ts_console_dir(tsv v){
  insp_opts op; insp_default_opts(&op, ts_stream_wants_color(stdout));
  op.custom_inspect = 0;   /* Node's console.dir: inspect(value, { customInspect: false }) */
  istr s = {0};
  insp_inspect(&s, v, &op);
  is_putc(&s, '\n');
  fwrite(s.p, 1, s.n, stdout);
  is_free(&s);
}
