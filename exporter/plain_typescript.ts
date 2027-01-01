/** Loaded before every other import of "typescript": the package exports each of its names through a getter, and `import * as ts`
 *  of a module compiled to CommonJS puts another in front of it, so `ts.isIdentifier(n)` was two calls before the one that
 *  is meant. The exporter asks such questions of every node, many times: 4% of an export. Here the module's names become
 *  plain properties, for all that import it from now on. */
// (V8's code for the exporter and for TypeScript is kept beside the build: 9 MB of text are not compiled at each start.
// NODE_DISABLE_COMPILE_CACHE=1 turns it off)
(require("node:module") as { enableCompileCache?: (directory: string) => unknown }).enableCompileCache?.(process.env.NODE_COMPILE_CACHE ?? require("node:path").join(__dirname, "..", "build", "node-compile-cache"));
const loaded = require.cache[require.resolve("typescript")] ?? (require("typescript"), require.cache[require.resolve("typescript")]);
if (loaded !== undefined) loaded.exports = { ...loaded.exports, __esModule: true };
/** The environment as it was at the start: a read of `process.env` asks the system each time. */
export const ENV: NodeJS.ProcessEnv = { ...process.env };
