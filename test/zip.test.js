import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crc32 } from 'node:zlib';
import { zipOne } from '../src/runtime/zip.js';

test('ZIP に包んだ中身は元のまま', () => {
  const name = 'ferrode.wav',
    at = 30 + name.length,
    data = Uint8Array.from({ length: 5000 }, (_, i) => (i * 31) & 255),
    zip = Buffer.concat(zipOne(name, data));
  const end = zip.length - 22,
    dir = zip.readUInt32LE(end + 16);
  assert.equal(zip.readUInt32LE(end), 0x06054b50);
  assert.equal(zip.readUInt32LE(dir), 0x02014b50);
  assert.equal(dir + zip.readUInt32LE(end + 12), end);
  assert.equal(zip.readUInt32LE(14), crc32(data));
  assert.equal(zip.toString('latin1', 30, at), name);
  assert.deepEqual(new Uint8Array(zip.subarray(at, at + data.length)), data);
});
