# What is compared, each at one version (docs/aot_compare.md). The program is tsc-ts at the commit that garnet's own benchmark
# has (benchmarks/tsc_ts_native/upstream/fork.pin), its work the compiler of TypeScript 6.0.3.
BUN_VERSION=1.5.0          # npm: bun
PERRY_VERSION=0.5.1665     # npm: @perryts/perry
SCRIPTC_VERSION=0.5.1      # npm: @scriptc/threads, /experimental, /types: what tsc-ts's sources import
NODE_TYPES_VERSION=24      # npm: @types/node
LIBRARY_PACKAGE=@scriptc/cli-darwin-arm64@0.4.0   # the lib.*.d.ts files that every one of them reads (the package's files are the same for every platform)
