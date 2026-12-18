/* A second isolate may receive cell blocks from the first. Conservative
   stack scanning must see only cells already allocated by the new owner. */
#include "ts_rt.h"
#include <stdio.h>
#include <stdlib.h>

enum { CELLS = 32768, CELL_BYTES = 80 };
static tsv previous[CELLS];   /* Addresses only. Never dereference a former owner's cells. */
static int finished, reused, stale;

static int by_address(const void* left, const void* right){
  uintptr_t a = ts_payload(*(const tsv*)left), b = ts_payload(*(const tsv*)right);
  return (a > b) - (a < b);
}

static tsv fill_blocks(tsv* args, int n){
  (void)args; (void)n;
  for (int i = 0; i < CELLS; i++) previous[i] = ts_new_sized(CELL_BYTES);
  /* Flush the allocation cursor, then exit without a final collection. */
  if (!ts_gc_debug_alloc_bit(previous[CELLS - 1])) abort();
  qsort(previous, CELLS, sizeof(tsv), by_address);
  finished++;
  return TS_UNDEFINED;
}

static tsv reuse_blocks(tsv* args, int n){
  (void)args; (void)n;
  for (int i = 0; i < CELLS && reused < 2000; i++){
    tsv current = ts_new_sized(CELL_BYTES);
    if (!ts_gc_debug_alloc_bit(current)) abort();
    const tsv* old = bsearch(&current, previous, CELLS, sizeof(tsv), by_address);
    if (!old || old + 1 == previous + CELLS || ts_payload(old[1]) != ts_payload(current) + CELL_BYTES) continue;
    /* The bump cursor has reached current, leaving its successor free. */
    reused++;
    if (ts_gc_debug_alloc_bit(old[1])) stale++;
  }
  finished++;
  return TS_UNDEFINED;
}

int main(void){
  ts_gc_set_conservative_roots(1);
  for (int i = 0; i < 2; i++){
    tsv entry = ts_make_fn_t(i ? reuse_blocks : fill_blocks, NULL, 0, 0);
    ts_gc_root(&entry);
    ts_worker_start(entry, TS_UNDEFINED, 0);
    ts_run_event_loop();   /* joins the worker before the next one starts */
    ts_gc_unroot(1);
  }
  printf("worker GC: %d workers finished, %d cells reused, %d stale allocation bits\n", finished, reused, stale);
  return finished != 2 || !reused || stale != 0;
}
