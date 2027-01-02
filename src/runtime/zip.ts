// ZIP に包む・取り出す。包むときは圧縮しない。取り出すときは、ほかの道具で作った、圧縮した ZIP も読む。

const TABLE = Uint32Array.from({ length: 256 }, (_, n) =>
  Array.from({ length: 8 }).reduce<number>(c => (c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1), n),
);
const computeCrc32 = (data: Uint8Array): number =>
  (data.reduce((c, x) => TABLE[(c ^ x) & 255] ^ (c >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0;

export type Bytes = Uint8Array<ArrayBuffer>;
export type Entry = [name: string, data: Bytes];
const sumSize = (list: Bytes[]): number => list.reduce((n, x) => n + x.length, 0);
type Field = [size: 2 | 4, value: number];

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const UTF8 = 0x0800; // 名前が UTF-8 だという印

function pack(fields: Field[]): Bytes {
  const v = new DataView(new ArrayBuffer(fields.reduce((n, [size]) => n + size, 0)));
  fields.reduce((o, [size, x]) => {
    if (size === 2) v.setUint16(o, x, true);
    else v.setUint32(o, x, true);
    return o + size;
  }, 0);
  return new Uint8Array(v.buffer);
}

/** つなげると ZIP になる断片を返す */
export function zip(entries: Entry[], when = new Date()): Bytes[] {
  const time = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1);
  const date = ((when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
  const bodies: Bytes[] = [];
  const index: Bytes[] = [];
  for (const [name, data] of entries) {
    const at = sumSize(bodies);
    const label = new TextEncoder().encode(name);
    const about: Field[] = [
      [2, 20],
      [2, UTF8],
      [2, 0],
      [2, time],
      [2, date],
      [4, computeCrc32(data)],
      [4, data.length],
      [4, data.length],
      [2, label.length],
      [2, 0],
    ];
    const body = [pack([[4, LOCAL], ...about]), label, data];
    bodies.push(...body);
    index.push(pack([[4, CENTRAL], [2, 20], ...about, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]]), label);
  }
  const end = pack([
    [4, END],
    [2, 0],
    [2, 0],
    [2, entries.length],
    [2, entries.length],
    [4, sumSize(index)],
    [4, sumSize(bodies)],
    [2, 0],
  ]);
  return [...bodies, ...index, end];
}

const ROOM = 16 * 1024 * 1024; // 取り出す中身の合計の上限。小さな ZIP でも、広げると何 GB にもなることがある
const MANY = 2000; // 取り出すものの数の上限
class TooLarge extends Error {
  constructor() {
    super('There is too much in the ZIP file to open it');
  }
}

/** 圧縮を解く。most を超えたら、解き終える前に止める */
async function inflate(data: Bytes, most: number): Promise<Bytes> {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts: Bytes[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return new Uint8Array(await new Blob(parts).arrayBuffer());
    parts.push(value);
    if (sumSize(parts) > most) {
      void reader.cancel().catch(() => {}); // 残りは要らない
      throw new TooLarge();
    }
  }
}

/** want に合う名前のものだけを取り出す。読めないか、多すぎれば投げる */
export async function unzip(bytes: Bytes, want: (name: string) => boolean): Promise<Entry[]> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const readU16 = (o: number) => v.getUint16(o, true);
  const readU32 = (o: number) => v.getUint32(o, true);
  // 終わりの印の後ろには、65535 字までの注釈が付くことがある
  const end = bytes.findLastIndex((_, i) => i <= bytes.length - 22 && readU32(i) === END);
  if (end < 0) throw new Error('This is not a ZIP file');
  const out: Entry[] = [];
  try {
    const at = [readU32(end + 16)]; // 見出しの位置。一つ読むと、次が分かる
    for (let n = 0; n < readU16(end + 10); n++) {
      const o = at[n];
      if (readU32(o) !== CENTRAL) throw new Error('no entry');
      const [method, crc, packed] = [readU16(o + 10), readU32(o + 16), readU32(o + 20)];
      const nameEnd = o + 46 + readU16(o + 28);
      const name = new TextDecoder().decode(bytes.subarray(o + 46, nameEnd));
      const local = readU32(o + 42);
      at.push(nameEnd + readU16(o + 30) + readU16(o + 32));
      if (!want(name)) continue;
      const from = local + 30 + readU16(local + 26) + readU16(local + 28);
      const raw = bytes.subarray(from, from + packed);
      if (method !== 0 && method !== 8) throw new Error('unknown method');
      const room = ROOM - sumSize(out.map(([, x]) => x));
      if (out.length >= MANY || raw.length > room) throw new TooLarge();
      const data = method === 8 ? await inflate(raw, room) : raw.slice();
      if (computeCrc32(data) !== crc) throw new Error('bad checksum');
      out.push([name, data]);
    }
  } catch (e) {
    if (e instanceof TooLarge) throw e;
    throw new Error('The ZIP file is damaged or uses a format that cannot be read', { cause: e });
  }
  return out;
}
