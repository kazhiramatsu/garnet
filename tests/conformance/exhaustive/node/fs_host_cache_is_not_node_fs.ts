// The host's cache of file calls (enableVfsCache: a compiler's, for a run whose files do not change) answers
// the calls made for it and never node:fs: a file written and read back, and a link made again, are read
// from the disk whether the cache is on or not. (Under Node there is no such host: the same answers.)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
interface Host { enableVfsCache?: () => boolean; disableVfsCache?: () => void }
const host = (globalThis as { __garnet_node?: Host }).__garnet_node;
if (host !== undefined && host.enableVfsCache !== undefined) host.enableVfsCache();
function main(): void {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "garnet-vfs-"));
  const record = path.join(dir, "record.json");
  let missing = "read";
  try { fs.readFileSync(record, "utf8"); } catch (e) { missing = (e as { code?: string }).code ?? "?"; }
  fs.writeFileSync(record, '{"v":1}');
  const first = fs.readFileSync(record, "utf8");
  fs.writeFileSync(record, '{"v":2,"more":true}');
  const second = fs.readFileSync(record, "utf8");
  fs.writeFileSync(record, "");
  const empty = fs.readFileSync(record, "utf8");
  console.log([missing, first, second, JSON.stringify(empty)].join(" | "));
  const a = path.join(dir, "a.json");
  const b = path.join(dir, "b.json");
  const link = path.join(dir, "link.json");
  fs.writeFileSync(a, "a");
  fs.writeFileSync(b, "b");
  let gone = "found";
  try { fs.realpathSync(link); } catch (e) { gone = (e as { code?: string }).code ?? "?"; }
  fs.symlinkSync(a, link);
  const toA = path.basename(fs.realpathSync(link)) + ":" + fs.readFileSync(link, "utf8");
  fs.unlinkSync(link);
  fs.symlinkSync(b, link);
  const toB = path.basename(fs.realpathSync(link)) + ":" + fs.readFileSync(link, "utf8");
  console.log([gone, toA, toB, fs.existsSync(link), fs.statSync(link).isFile()].join(" | "));
  fs.unlinkSync(link);
  console.log(fs.existsSync(link), (fs.readdirSync(dir) as string[]).sort().join(","));
  fs.rmSync(dir, { recursive: true, force: true });
}
main();
if (host !== undefined && host.disableVfsCache !== undefined) host.disableVfsCache();
