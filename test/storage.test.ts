import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadFiles, recall, remember, saveFiles } from '../app/storage.ts';

const withStorage = (data: Record<string, string>, run: (map: Map<string, string>) => void) => {
  const map = new Map(Object.entries(data));
  // 使うのは getItem と setItem だけ
  globalThis.localStorage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, String(v)),
  } as Storage;
  try {
    run(map);
  } finally {
    Reflect.deleteProperty(globalThis, 'localStorage');
  }
};

test('ファイルが一つだったころの保存も、前の名前の保存も開ける', () => {
  for (const key of ['ferrode.code', 'temper.code', 'frond.code', 'shirabe.code'])
    withStorage({ [key]: 'a: x | bd' }, () => assert.deepEqual(loadFiles(), { main: 'a: x | bd' }, key));
  withStorage({ 'shirabe.code': 'old', 'ferrode.code': 'new' }, () => assert.equal(loadFiles()?.main, 'new'));
  withStorage({ 'ferrode.files': '{broken', 'temper.code': 'kept' }, () => assert.equal(loadFiles()?.main, 'kept'));
  withStorage({}, () => assert.equal(loadFiles(), null));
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
  withStorage({}, map => {
    saveFiles(state);
    assert.deepEqual([...map.keys()], ['ferrode.files']);
    assert.deepEqual(loadFiles(), state);
  });
});

test('保存できない環境でも落ちない', () => {
  assert.equal(recall('ferrode.look'), null); // Node には localStorage がない
  assert.doesNotThrow(() => remember('ferrode.look', 'dark'));
  withStorage({ 'temper.look': 'dark' }, () => assert.equal(recall('ferrode.look', 'temper.look'), 'dark'));
});
