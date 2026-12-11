// @scriptc/experimental for tsc-ts: a lifetime region is a hint under garnet (the API server only).
export class LifetimeRegion {
  run<T>(work: () => T): T {
    return work();
  }
  release(): void {}
}
