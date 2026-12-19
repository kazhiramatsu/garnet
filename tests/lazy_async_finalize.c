/* Run under ASan with the production enrollment policy. Access to the log is
   local to this test so normal ASan builds can keep checking every cell. */
#include "../runtime/ts_rt.c"
#include <assert.h>

static void check_waiters(void){
  tsv pv = ts_promise_new_v();
  tsv cv = ts_coro_alloc_gen_vn(sizeof(ts_coro), NULL, 0);
  size_t before = g_young_log_len;
  ts_await_register_v(pv, cv);
  assert(!ts_promise_ptr(pv)->waiters && g_young_log_len == before);
  for (int i = 0; i < 12; i++) ts_await_register_v(pv, cv);
  void* waiters = ts_promise_ptr(pv)->waiters;
  assert(waiters && g_young_log_len == before + 1);
  ts_gc_collect_young();
  assert(__asan_address_is_poisoned(waiters));
}

static void check_spill(size_t bytes, int finally_first, int promote){
  size_t before = g_young_log_len;
  tsv cv = ts_coro_alloc_gen_vn(bytes, NULL, 0);
  ts_coro* c = ts_ptr(cv);
  ts_gc_root(&cv);
  assert(g_young_log_len == before + (bytes > GC_PAYLOAD_SMALL_MAX));
  if (promote){
    ts_gc_collect_young();
    assert(ts_hdr_gen(&c->h) == TS_GEN_OLD && !(c->h.flags & TS_HDR_YOUNG_LOGGED));
  }
  for (int pass = 0; pass < 2; pass++){
    for (int i = 0; i < 9; i++){
      if (finally_first != pass){
        int slot = ts_coro_fin_push_slot(c);
        c->fin_pending[slot] = 0;
        c->fin_exc[slot] = TS_UNDEFINED;
        c->fin_tgt[slot] = 0;
      } else {
        int slot = ts_coro_eh_push_slot(c);
        c->eh_catch_state[slot] = c->eh_gc_depth[slot] = 0;
      }
    }
    assert(g_young_log_len == (promote ? 0 : before + 1));
  }
  void* buffers[] = {c->eh_catch_state, c->eh_gc_depth, c->fin_pending, c->fin_exc, c->fin_tgt};
  ts_gc_unroot(1);
  if (promote) ts_gc_collect(); else ts_gc_collect_young();
  for (size_t i = 0; i < sizeof(buffers) / sizeof(buffers[0]); i++)
    assert(__asan_address_is_poisoned(buffers[i]));
}

static void check_queue(void){
  tsv cv = ts_coro_alloc_gen_vn(sizeof(ts_coro), NULL, 0);
  tsv gen = ts_asyncgen_new_v(cv);
  ts_coro* c = ts_ptr(cv);
  c->ag_running = 1;  /* Suspend the consumer while requests accumulate. */
  size_t before = g_young_log_len;
  void* requests[4];
  for (int i = 0; i < 4; i++){
    ts_asyncgen_next(gen, TS_UNDEFINED);
    requests[i] = c->ag_tail;
    assert(requests[i] && g_young_log_len == before + 1);
  }
  ts_gc_collect_young();
  for (int i = 0; i < 4; i++) assert(__asan_address_is_poisoned(requests[i]));
}

int ts_user_main(void){
  gc_config_init();
  assert(g_young_log_kinds == ~0u);
  g_young_log_kinds = GC_FINALIZABLE_KINDS;
  check_waiters();
  check_spill(sizeof(ts_coro), 0, 0);
  check_spill(sizeof(ts_coro), 1, 0);
  check_spill(GC_PAYLOAD_SMALL_MAX + 16, 0, 0);
  check_spill(GC_PAYLOAD_SMALL_MAX + 16, 1, 1);
  check_queue();
  puts("[lazy-async] ASan verified all external buffers were freed");
  return 0;
}
