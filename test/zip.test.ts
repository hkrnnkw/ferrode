import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crc32, deflateRawSync } from 'node:zlib';
import { bundle, unbundle } from '../app/bundle.ts';
import { type Bytes, unzip, zip } from '../src/runtime/zip.ts';

const join = (parts: Uint8Array[]): Bytes => new Uint8Array(Buffer.concat(parts));
const pack = (files: Record<string, string>) =>
  join(zip(Object.entries(files).map(([n, t]) => [n, new TextEncoder().encode(t)])));

test('ZIP に包んだ中身は元のまま', async () => {
  const name = 'ferrode.wav';
  const at = 30 + name.length;
  const data = Uint8Array.from({ length: 5000 }, (_, i) => (i * 31) & 255);
  const buf = Buffer.concat(zip([[name, data]]));
  const end = buf.length - 22;
  const dir = buf.readUInt32LE(end + 16);
  assert.equal(buf.readUInt32LE(end), 0x06054b50);
  assert.equal(buf.readUInt32LE(dir), 0x02014b50);
  assert.equal(dir + buf.readUInt32LE(end + 12), end);
  assert.equal(buf.readUInt32LE(14), crc32(data));
  assert.equal(buf.toString('latin1', 30, at), name);
  assert.deepEqual(new Uint8Array(buf.subarray(at, at + data.length)), data);
  assert.deepEqual(await unzip(new Uint8Array(buf), () => true), [[name, data]]);
});

test('ファイル一式を ZIP にして、元に戻せる', async () => {
  const files = new Map([
    ['synths/鐘', 'synth 鐘 = sin(freq)\n'],
    ['fx/a', ''],
    ['__proto__', '# x'],
  ]);
  const got = await unbundle(join(bundle({ main: 'a: 0 | 鐘\n', files })));
  assert.deepEqual(got, { main: 'a: 0 | 鐘\n', files, skipped: [] });
});

test('ほかの道具で包み直した ZIP も開く', async () => {
  const got = await unbundle(
    pack({
      'song/main.ferrode': 'a: 0\r\nb: 1',
      'song/synths/main.ferrode': '# deeper',
      ['song/synths/' + 'が'.normalize('NFD') + '.ferrode']: '# nfd',
      '__MACOSX/song/._main.ferrode': 'junk',
      'song/a+b.ferrode': '# bad name',
      'song/readme.txt': 'no',
    }),
  );
  assert.equal(got.main, 'a: 0\nb: 1');
  assert.deepEqual([...got.files.keys()], ['synths/main', 'synths/が']);
  assert.deepEqual(got.skipped, ['song/a+b']);

  // いちばん上に main がなければ、部品の main を曲とみなさない
  const parts = await unbundle(pack({ 'synths/main.ferrode': '# a', 'fx/q.ferrode': '# b', 'main/x.ferrode': '# c' }));
  assert.equal(parts.main, null);
  assert.deepEqual([...parts.files.keys()], ['synths/main', 'fx/q']);
  assert.deepEqual(parts.skipped, ['main/x']);

  // 一つのフォルダに入った main は、中身で曲か部品かを見分ける
  const inside = async (main: string) => {
    const got = await unbundle(pack({ 'synths/main.ferrode': main, 'synths/a.ferrode': 'synth a = sin(freq)' }));
    return [got.main, [...got.files.keys()]];
  };
  const def = 'import fx/q\nsynth m = saw(freq)';
  // 書きかけで読めない行があっても、曲は曲、部品は部品
  for (const part of [def, `${def}\nsynth b = sin(`, `${def}\nfx`, `${def}\nimport`])
    assert.deepEqual(await inside(part), [null, ['synths/main', 'synths/a']], part);
  for (const song of [
    `${def}\nk: 0 | m`,
    `tempo 90\n${def}`,
    '# まだ何もない',
    'k: [0 1',
    `${def}\nk: [0 1`,
    `${def}\ntempo`,
    'synth: x | bd',
  ])
    assert.deepEqual(await inside(song), [song, ['a']], song);
  assert.equal((await unbundle(pack({ 'main.ferrode': def }))).main, def);

  // 圧縮した ZIP。断片の大きさと方式だけを書き換える
  const text = new TextEncoder().encode('kick: x... | bd\n'.repeat(20));
  const small = new Uint8Array(deflateRawSync(text));
  const [local, label, , central, label2, end] = zip([['main.ferrode', text]]);
  const view = (b: Uint8Array) => new DataView(b.buffer);
  view(local).setUint16(8, 8, true);
  view(central).setUint16(10, 8, true);
  view(local).setUint32(18, small.length, true);
  view(central).setUint32(20, small.length, true);
  view(end).setUint32(16, local.length + label.length + small.length, true);
  const squeezed = await unbundle(join([local, label, small, central, label2, end]));
  assert.equal(squeezed.main, new TextDecoder().decode(text));
});

test('読めない ZIP は、理由を伝える', async () => {
  await assert.rejects(unbundle(new Uint8Array(5)), /not a ZIP/);
  await assert.rejects(unbundle(new Uint8Array(100)), /not a ZIP/);
  await assert.rejects(unbundle(pack({ 'a.txt': 'x' })), /no \.ferrode files/);
  const broken = pack({ 'main.ferrode': 'a: 0' });
  broken[30 + 'main.ferrode'.length] ^= 1;
  await assert.rejects(unbundle(broken), /damaged/);
});
