// ファイル一つを、圧縮せずに ZIP へ包む。.wav をそのまま渡せない場所(claude.ai のページ)で使う。

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});
function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = TABLE[(c ^ data[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** name は英数字の名前。つなげると ZIP になる断片を返す */
export function zipOne(name: string, data: Uint8Array<ArrayBuffer>, when = new Date()): Uint8Array<ArrayBuffer>[] {
  const label = new TextEncoder().encode(name);
  const crc = crc32(data);
  const time = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1);
  const date = ((when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
  type Field = [size: 2 | 4, value: number];
  const pack = (fields: Field[]) => {
    const v = new DataView(new ArrayBuffer(fields.reduce((n, [size]) => n + size, 0)));
    let o = 0;
    for (const [size, x] of fields) {
      if (size === 2) v.setUint16(o, x, true);
      else v.setUint32(o, x, true);
      o += size;
    }
    return new Uint8Array(v.buffer);
  };
  const about: Field[] = [
    [2, 20],
    [2, 0],
    [2, 0],
    [2, time],
    [2, date],
    [4, crc],
    [4, data.length],
    [4, data.length],
    [2, label.length],
    [2, 0],
  ];
  const local = pack([[4, 0x04034b50], ...about]);
  const central = pack([[4, 0x02014b50], [2, 20], ...about, [2, 0], [2, 0], [2, 0], [4, 0], [4, 0]]);
  const end = pack([
    [4, 0x06054b50],
    [2, 0],
    [2, 0],
    [2, 1],
    [2, 1],
    [4, central.length + label.length],
    [4, local.length + label.length + data.length],
    [2, 0],
  ]);
  return [local, label, data, central, label, end];
}
