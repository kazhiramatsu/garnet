// Large ArrayBuffers (1 MB and more) are pages of their own (runtime: `ts_arraybuffer.mapped`, Session
// 374 (7)): zero until written, given back when the buffer dies or is transferred. Their contents, views,
// resizing, transfer and the collection of many of them must read as any buffer's.
const MB = 1 << 20;

// zero where nothing was written; written bytes read back through views of several widths and offsets
const big = new ArrayBuffer(3 * MB + 5);
const bytes = new Uint8Array(big);
let zeros = 0;
for (let i = 0; i < bytes.length; i += 4093) if (bytes[i] === 0) zeros++;
console.log(big.byteLength, zeros);
for (let i = 0; i < bytes.length; i += 65536) bytes[i] = (i >> 16) & 255;
const words = new Uint32Array(big, 65536 * 4, 8);
const tail = new Uint8Array(big, big.byteLength - 3);
tail[2] = 77;
console.log(bytes[65536 * 7], words[0], tail.join(), bytes[bytes.length - 1]);

// a resizable buffer reserves its maximum and keeps its bytes across resizes
const grow = new ArrayBuffer(MB, { maxByteLength: 4 * MB });
const g8 = new Uint8Array(grow);
g8[MB - 1] = 9;
grow.resize(3 * MB);
console.log(grow.byteLength, g8.length, g8[MB - 1], g8[2 * MB]);
grow.resize(MB / 2);
console.log(grow.byteLength, g8.length);

// transfer moves the bytes to a new buffer and detaches the old one, at any size either side
const t1 = new ArrayBuffer(2 * MB);
new Uint16Array(t1)[12345] = 4242;
const t2 = t1.transfer();
console.log(t1.byteLength, t1.detached, t2.byteLength, new Uint16Array(t2)[12345]);
const t3 = t2.transfer(1024);
console.log(t2.detached, t3.byteLength, new Uint16Array(t3)[100]);
const small = new ArrayBuffer(16);
new Uint8Array(small)[3] = 5;
const t4 = small.transfer(2 * MB);
console.log(t4.byteLength, new Uint8Array(t4)[3], new Uint8Array(t4)[2 * MB - 1]);

// many large buffers made and dropped: the collector releases them, the live ones keep their bytes
let sum = 0;
const kept: Uint8Array[] = [];
for (let k = 0; k < 40; k++) {
  const b = new Uint8Array(MB + k * 4096);
  b[b.length - 1] = k + 1;
  b[k * 1000] = 3;
  sum += b[b.length - 1] + b[k * 1000];
  if (k % 10 === 0) kept.push(b);
}
for (const b of kept) sum += b[b.length - 1];
console.log(sum, kept.length, kept[3].length);
