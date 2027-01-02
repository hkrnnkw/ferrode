import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadFiles, Opening, recall, remember, Vault } from '../app/storage.ts';

const runWithStorage = (data: Record<string, string>, run: (map: Map<string, string>) => void) => {
  const map = new Map(Object.entries(data));
  // 使うのは、この三つだけ
  globalThis.localStorage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, String(v)),
    removeItem: (k: string) => void map.delete(k),
  } as Storage;
  try {
    run(map);
  } finally {
    Reflect.deleteProperty(globalThis, 'localStorage');
  }
};

test('ファイルが一つだったころの保存も、前の名前の保存も開ける', () => {
  for (const key of ['ferrode.code', 'temper.code', 'frond.code', 'shirabe.code'])
    runWithStorage({ [key]: 'a: x | bd' }, () => assert.deepEqual(loadFiles(), { main: 'a: x | bd' }, key));
  runWithStorage({ 'shirabe.code': 'old', 'ferrode.code': 'new' }, () => assert.equal(loadFiles()?.main, 'new'));
  runWithStorage({ 'ferrode.files': '{broken', 'temper.code': 'kept' }, () => assert.equal(loadFiles()?.main, 'kept'));
  runWithStorage({}, () => assert.equal(loadFiles(), null));
});

test('保存したものは、同じ形で戻る', () => {
  const state = {
    main: 'a: x',
    files: new Map([['fx/a', 'fx a = in']]),
    folders: ['b'],
    tabs: ['fx/a'],
    shut: [],
    at: 'fx/a',
  };
  runWithStorage({}, map => {
    assert.equal(new Vault(state).save(state), 'saved');
    assert.deepEqual([...map.keys()], ['ferrode.files']);
    assert.deepEqual(loadFiles(), state);
  });
});

test('保存できない環境でも落ちない', () => {
  assert.equal(recall('ferrode.look'), null); // Node には localStorage がない
  assert.doesNotThrow(() => remember('ferrode.look', 'dark'));
  runWithStorage({ 'temper.look': 'dark' }, () => assert.equal(recall('ferrode.look', 'temper.look'), 'dark'));
});

test('別のタブの保存を、黙って上書きしない', () => {
  const makeSong = (main: string, at = 'main') => ({ main, files: new Map(), folders: [], tabs: [], shut: [], at });
  runWithStorage({}, () => {
    const [a, b] = [new Vault(makeSong('a: 0')), new Vault(makeSong('a: 0'))];
    assert.equal(a.save(makeSong('a: 1')), 'saved');
    assert.equal(b.save(makeSong('a: 0', 'x')), 'saved'); // 何も書いていないタブは、もう一方の保存に触らない
    assert.equal(loadFiles()?.main, 'a: 1');
    assert.equal(b.save(makeSong('a: 2')), 'clash');
    assert.equal(b.save(makeSong('a: 23')), 'clash');
    assert.equal(loadFiles()?.main, 'a: 1');
    assert.equal(b.save(makeSong('a: 1')), 'saved'); // 同じ中身になれば、争うものはない
    assert.equal(b.save(makeSong('a: 3')), 'saved');
    assert.equal(a.save(makeSong('a: 4')), 'clash');
    assert.equal(a.force(makeSong('a: 4')), 'saved');
    assert.equal(a.save(makeSong('a: 5')), 'saved');
    assert.equal(loadFiles()?.main, 'a: 5');
  });
});

test('保存できなければ、書いたものがあるときだけ知らせる', () => {
  const makeSong = (main: string) => ({ main, files: new Map(), folders: [], tabs: [], shut: [], at: 'main' });
  const v = new Vault(makeSong('a: 0'));
  assert.equal(v.save(makeSong('a: 0')), 'saved');
  assert.equal(v.save(makeSong('a: 1')), 'failed');
  runWithStorage({}, () => assert.equal(v.save(makeSong('a: 1')), 'saved'));
});

test('上書きを選んだことは、書き込めなくても覚えている', () => {
  const makeSong = (main: string) => ({ main, files: new Map(), folders: [], tabs: [], shut: [], at: 'main' });
  runWithStorage({}, map => {
    const [a, b] = [new Vault(makeSong('a: 0')), new Vault(makeSong('a: 0'))];
    a.save(makeSong('a: 1'));
    assert.equal(b.save(makeSong('a: 2')), 'clash');
    localStorage.setItem = () => {
      throw new Error('full');
    };
    assert.equal(b.force(makeSong('a: 2')), 'failed');
    assert.equal(b.save(makeSong('a: 0')), 'failed');
    localStorage.setItem = (k, v) => void map.set(k, v);
    assert.equal(b.save(makeSong('a: 3')), 'saved');
    assert.equal(loadFiles()?.main, 'a: 3');
  });
});

test('開いている途中で固まったことが、次に開いたときに分かる', () => {
  runWithStorage({}, map => {
    const first = new Opening(1_000_000);
    assert.equal(first.stuck, false);
    first.finish();
    first.finish();
    assert.equal(map.size, 0);
    assert.equal(new Opening(1_001_000).stuck, false); // 反映し終えないまま、画面が固まる
    assert.equal(new Opening(1_002_000).stuck, false); // 別のタブが、ちょうど開いている途中かもしれない
    const next = new Opening(1_060_000);
    assert.equal(next.stuck, true);
    assert.equal(new Opening(1_061_000).stuck, true); // 無事に反映し終えるまでは、何度開いても
    next.finish();
    assert.equal(new Opening(1_062_000).stuck, false);
  });
  runWithStorage({ 'ferrode.opening': 'broken' }, () => assert.equal(new Opening().stuck, true));
  assert.equal(new Opening().stuck, false); // 保存できない環境
});
