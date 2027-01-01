/* JSON.parse's reviver: InternalizeJSONProperty, with the source text access that V8 ships (docs/json_design.md,
   "The reviver"). Included by ts_rt.c behind json_read.c.

   The text is parsed first. A second walk, of the text beside the value, notes what the reviver's third argument is made
   of: for each value, in the order of the text, four words of one array of the collector's: the value, where its source
   text begins and ends, and its name's key; of an array or object the first note behind its members', negated, stands for
   the text. A note serves while the holder still has there what the text said. */
static tsv invoke_with_this(tsv fn, tsv this_arg, tsv* args, int n);
#define JNOTE_VALUE 0u
#define JNOTE_FROM 1u
#define JNOTE_END 2u
#define JNOTE_KEY 3u
#define JNOTE_WORDS 4u
#define JNOTE_NO_KEY 4294967295.0      /* of a name that the text gives again further on */
typedef struct json_cursor { ts_strview v; const void* s; tsv text; tsv notes; uint32_t i; int twice; } json_cursor;
static inline uint32_t jc_unit(const json_cursor* c){ return (c->v.flags & TS_STR_FLAG_UTF16) ? ((const uint16_t*)c->s)[c->i] : ((const uint8_t*)c->s)[c->i]; }
/* The next unit that is no white space: the text is known to be valid, so there is one. */
static inline uint32_t jc_next(json_cursor* c){
  uint32_t u;
  while ((u = jc_unit(c)) == ' ' || u == '\n' || u == '\t' || u == '\r') c->i++;
  return u;
}
static void jc_skip_string(json_cursor* c){
  uint32_t all = 0;
  for (c->i++;; c->i += 2u){
    c->i = (c->v.flags & TS_STR_FLAG_UTF16) ? json_plain_16((const uint16_t*)c->s, c->i, c->v.len, &all) : json_plain_8((const uint8_t*)c->s, c->i, c->v.len, &all);
    if (jc_unit(c) == '"'){ c->i++; return; }
  }
}
static inline double json_note_num(tsv notes, uint32_t at, uint32_t word){ return ts_to_num(((ts_array*)ts_ptr(notes))->data[at + word]); }
static uint32_t json_note_push(json_cursor* c, tsv value, double from, double key){
  ts_array* a = (ts_array*)ts_ptr(c->notes);
  uint32_t at = a->len;
  array_ensure_cap(a, at + JNOTE_WORDS);
  a->data[at + JNOTE_VALUE] = value;
  a->data[at + JNOTE_FROM] = ts_num(from); a->data[at + JNOTE_END] = ts_num(from); a->data[at + JNOTE_KEY] = ts_num(key);
  a->len = at + JNOTE_WORDS;
  array_write_barrier(a, at, value);
  return at;
}
static void json_note(json_cursor* c, tsv value, double key);
static void json_note(json_cursor* c, tsv value, double key);
/* The members of an object in a text that gives some name twice in one object: each name is read, and the last note of a
   name counts. (The value is the last one's for each of them: it need not be what stands here.) */
static void json_note_named(json_cursor* c, tsv value){
  tsv seen = ts_object_create(TS_NULL); ts_gc_root(&seen);
  int known = ts_is_obj(value) && ((ts_gc_header*)ts_ptr(value))->kind == TS_KIND_OBJECT;
  for (;;){
    jc_next(c);
    uint32_t from = c->i;
    jc_skip_string(c);
    ts_key key = ts_intern_string_value(ts_json_parse(ts_string_slice_view(c->text, from, c->i - from)));
    jc_next(c); c->i++;                            /* the colon */
    tsv before = ts_get(seen, key);
    if (ts_is_num(before)) ((ts_array*)ts_ptr(c->notes))->data[(uint32_t)ts_to_num(before) + JNOTE_KEY] = ts_num(JNOTE_NO_KEY);
    ts_define_data(seen, key, ts_num(((ts_array*)ts_ptr(c->notes))->len), 1, 1, 1);
    json_note(c, known ? ts_get(value, key) : TS_UNDEFINED, (double)key);
    uint32_t u = jc_next(c); c->i++;
    if (u != ',') break;
  }
  ts_gc_unroot(1);
}
static void json_note(json_cursor* c, tsv value, double key){
  uint32_t u = jc_next(c), from = c->i;
  uint32_t at = json_note_push(c, value, from, key);
  if (u == '['){
    c->i++;
    if (jc_next(c) == ']'){ c->i++; }
    else for (uint32_t k = 0;; k++){
      const ts_array* a = TS_RT_LIKELY(ts_is_indexed_array_fast(value)) ? (const ts_array*)ts_ptr(value) : NULL;
      json_note(c, TS_RT_LIKELY(a && k < a->len) ? a->data[k] : TS_UNDEFINED, (double)k);
      u = jc_next(c); c->i++;
      if (u != ',') break;
    }
  } else if (u == '{'){
    c->i++;
    if (jc_next(c) == '}') c->i++;
    else if (TS_RT_UNLIKELY(c->twice)) json_note_named(c, value);
    else for (uint32_t k = 0;; k++){               /* the members are the object's properties in turn */
      ts_pref p = { (ts_object*)ts_ptr(value), k };
      jc_next(c); jc_skip_string(c); jc_next(c); c->i++;
      json_note(c, *pref_valp(p), (double)obj_key_at(p.o, k));
      u = jc_next(c); c->i++;
      if (u != ',') break;
    }
  } else {
    if (u == '"') jc_skip_string(c);
    else while (c->i < c->v.len && (u = jc_unit(c)) != ',' && u != ']' && u != '}' && u > ' ') c->i++;
    ((ts_array*)ts_ptr(c->notes))->data[at + JNOTE_END] = ts_num(c->i);
    return;
  }
  ts_array* a = (ts_array*)ts_ptr(c->notes);
  a->data[at + JNOTE_FROM] = ts_num(-(double)a->len);
}

/* ---- the calls ---- */
static ts_key json_source_key(void){
  static ts_key k;
#if TS_ISO_MODE
  return ts_cached_key_at(&k, "source", 6, 0u);
#else
  if (!k) k = ts_intern_field("source", 6);
  return k;
#endif
}
typedef struct json_reviver { tsv fn, text, notes; } json_reviver;
/* CreateDataProperty(o, name, v), its failure ignored; `v` undefined: o.[[Delete]](name) */
static void json_put_back(tsv o, tsv name, ts_key key, uint32_t index, int is_index, tsv v){
  if (TS_RT_UNLIKELY(ts_is_undef(v))){ ts_reflect_delete(o, name); return; }
  if (is_index){
    if (TS_RT_LIKELY(ts_is_indexed_array_fast(o))){
      ts_array* a = (ts_array*)ts_ptr(o);
      if (TS_RT_LIKELY(!ts_array_sparse(a) && !ts_obj_integrity((ts_object*)a) && index < a->len && !array_is_hole(a->data[index]))){
        a->data[index] = v; array_write_barrier(a, index, v);
        return;
      }
    }
  } else if (ts_is_obj(o) && !(g_has_proxies && ts_is_proxy(o))){
    ts_object* p = (ts_object*)ts_ptr(o);
    if (TS_RT_LIKELY(p->h.kind == TS_KIND_OBJECT && ts_obj_cls(p) == 0 && !ts_obj_integrity(p))){
      ts_pref at = prop_find(p, key);
      const uint8_t all = TS_PROP_WRITABLE | TS_PROP_ENUMERABLE | TS_PROP_CONFIGURABLE;
      if (TS_RT_LIKELY(pref_ok(at) && (obj_flags_at(p, at.i) & (all | TS_PROP_ACCESSOR)) == all)){ pref_store(o, at, v); return; }
    }
  }
  tsv d = ts_new_object(); ts_gc_root(&d); ts_gc_root(&o); ts_gc_root(&name);
  ts_set(d, ts_intern_field("value", 5), v);
  ts_set(d, ts_intern_field("writable", 8), ts_bool(1));
  ts_set(d, ts_intern_field("enumerable", 10), ts_bool(1));
  ts_set(d, ts_intern_field("configurable", 12), ts_bool(1));
  ts_reflect_define_property(o, name, d);
  ts_gc_unroot(3);
}
/* what the third argument holds of a primitive that the text has as it is: { source } */
static tsv json_context(const json_reviver* r, uint32_t note){
  uint32_t from = (uint32_t)json_note_num(r->notes, note, JNOTE_FROM), end = (uint32_t)json_note_num(r->notes, note, JNOTE_END);
  tsv source = ts_string_slice_view(r->text, from, end - from);
  ts_gc_root(&source);
  tsv c = ts_new_object_impl(0, 1);
  ts_gc_root(&c);
  json_put_large(c, json_source_key(), source);
  ts_gc_unroot(2);
  return c;
}
static inline uint32_t json_note_after(tsv notes, uint32_t at){
  double from = json_note_num(notes, at, JNOTE_FROM);
  return from < 0 ? (uint32_t)-from : at + JNOTE_WORDS;
}
#define JNOTE_NONE UINT32_MAX
static tsv json_revive(const json_reviver* r, tsv holder, tsv name, tsv val, uint32_t note);
/* The elements of an array (`val`, or a Proxy of one); the notes of the text's are from `note` up to `end`. */
static void json_revive_elements(const json_reviver* r, tsv val, uint32_t note, uint32_t end){
  double len = arrlike_len(val);
  for (double i = 0; i < len; i++){
    uint32_t k = i < 4294967295.0 ? (uint32_t)i : UINT32_MAX;
    tsv name = k < 0x80000000u ? json_key_string((1ull << 32) | k) : ts_number_to_string_radix_d(ts_num(i), 10.0);
    ts_gc_root(&name);
    const ts_array* a = TS_RT_LIKELY(ts_is_indexed_array_fast(val)) ? (const ts_array*)ts_ptr(val) : NULL;
    tsv v = TS_RT_LIKELY(a && k < a->len && !ts_array_sparse(a) && !array_is_hole(a->data[k])) ? a->data[k] : ts_get_dyn(val, name);
    uint32_t at = JNOTE_NONE;
    if (note < end){ at = note; note = json_note_after(r->notes, note); }
    json_put_back(val, name, 0, k, k != UINT32_MAX, json_revive(r, val, name, v, at));
    ts_gc_unroot(1);
  }
}
/* The shape of a plain object whose keys in turn are what a walk over its properties meets; 0: none such */
static uint32_t json_plain_shape(tsv v){
  if (!ts_is_obj(v) || (g_has_proxies && ts_is_proxy(v))) return 0;
  ts_object* o = (ts_object*)ts_ptr(v);
  if (o->h.kind != TS_KIND_OBJECT || ts_obj_cls(o) != 0 || !obj_shaped(o)) return 0;
  uint32_t sid = ts_obj_shape_id(o), n = obj_map(o)->len, index;
  if (n != json_shape_depth(sid)) return 0;
  for (uint32_t i = 0; i < n; i++){
    ts_key k = g_ts_shape_keys[sid][i];
    if (g_ts_shape_flags[sid][i] != TS_PROP_DEFAULT || !field_enumerable(k) || prop_key_is_array_index(k, &index)) return 0;
  }
  return sid;
}
/* The note of `key` among those from `first` up to `end`, when the keys do not come in the order of the text */
static TS_RT_SLOW_CALL uint32_t json_note_find(tsv notes, tsv* index, uint32_t first, uint32_t end, ts_key key){
  if (ts_is_undef(*index)){
    *index = ts_object_create(TS_NULL);              /* (the caller's root) */
    for (uint32_t at = first; at < end; at = json_note_after(notes, at)){
      double k = json_note_num(notes, at, JNOTE_KEY);
      if (k != JNOTE_NO_KEY) ts_define_data(*index, (ts_key)k, ts_num(at), 1, 1, 1);
    }
  }
  tsv at = ts_get(*index, key);
  return ts_is_num(at) ? (uint32_t)ts_to_num(at) : JNOTE_NONE;
}
static void json_revive_members(const json_reviver* r, tsv val, uint32_t first, uint32_t end){
  tsv keys = TS_UNDEFINED, index = TS_UNDEFINED, name = TS_UNDEFINED;
  ts_gc_root(&keys); ts_gc_root(&index); ts_gc_root(&name);
  uint32_t sid = json_plain_shape(val), n, note = first;
  if (sid) n = json_shape_depth(sid);
  else { keys = ts_object_keys(val); n = (uint32_t)ts_array_len(keys); }
  for (uint32_t i = 0; i < n; i++){
    ts_key key; tsv v;
    if (sid){ key = g_ts_shape_keys[sid][i]; name = ts_key_to_value(key); }
    else { name = ts_array_get(keys, i); key = ts_intern_string_value(name); }
    ts_object* o = (ts_object*)ts_ptr(val);
    if (TS_RT_LIKELY(sid && obj_shaped(o) && ts_obj_shape_id(o) == sid)) v = *ts_obj_slot_ptr(o, i);
    else v = ts_get_dyn(val, name);
    while (note < end && json_note_num(r->notes, note, JNOTE_KEY) == JNOTE_NO_KEY) note = json_note_after(r->notes, note);
    uint32_t at = JNOTE_NONE;
    if (TS_RT_LIKELY(note < end && json_note_num(r->notes, note, JNOTE_KEY) == (double)key)){ at = note; note = json_note_after(r->notes, note); }
    else if (first < end) at = json_note_find(r->notes, &index, first, end, key);
    json_put_back(val, name, key, 0, 0, json_revive(r, val, name, v, at));
  }
  ts_gc_unroot(3);
}
static tsv json_revive(const json_reviver* r, tsv holder, tsv name, tsv val, uint32_t note){
  ts_gc_root(&holder); ts_gc_root(&name); ts_gc_root(&val);
  int as_read = note != JNOTE_NONE && ts_object_is(((ts_array*)ts_ptr(r->notes))->data[note + JNOTE_VALUE], val);
  tsv context;
  if ((ts_is_obj(val) || ts_is_func(val)) && !ts_is_prim_cell(val)){
    uint32_t first = as_read ? note + JNOTE_WORDS : 0u, end = as_read ? json_note_after(r->notes, note) : 0u;
    if (ts_array_is_array(val)) json_revive_elements(r, val, first, end);
    else json_revive_members(r, val, first, end);
    context = ts_new_object();
  } else context = as_read ? json_context(r, note) : ts_new_object();
  tsv a[3] = { name, val, context };
  tsv ne = invoke_with_this(r->fn, holder, a, 3);
  ts_gc_unroot(3);
  return ne;
}
tsv ts_json_parse_reviver(tsv text, tsv reviver){
  ts_gc_root(&text); ts_gc_root(&reviver);
  text = ts_to_string_template(text);
  int twice = 0;
  tsv parsed = json_parse_text(text, &twice);
  if (!ts_is_callable(reviver)){ ts_gc_unroot(2); return parsed; }       /* (JS ignores what is no function) */
  ts_gc_root(&parsed);
  char few[TS_SHORTSTR_MAX];
  json_cursor c;
  c.v = ts_str_view_typed(text); c.s = ts_str_view_data(&c.v, few); c.text = text; c.i = 0; c.twice = twice;
  c.notes = ts_new_array(0); ts_gc_root(&c.notes);
  json_note(&c, parsed, 0);
  tsv name = ts_ascii_small_string(0, 0), root = ts_new_object();
  ts_gc_root(&root);
  json_put_large(root, ts_intern_string_value(name), parsed);
  json_reviver r = { reviver, text, c.notes };
  tsv out = json_revive(&r, root, name, parsed, 0);
  ts_gc_unroot(5);
  return out;
}
