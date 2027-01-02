import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../src/lang/compile.ts';
import type { Program } from '../src/lang/program.ts';
import { analyze, look, describe, complete, findOrigin } from '../src/lang/assist.ts';
import {
  type Change,
  addImport,
  findDefinitionAt,
  findFree,
  makeWay,
  moveOut,
  pack,
  repoint,
  tidy,
  buildTree,
  unpack,
} from '../app/files.ts';
import { EXAMPLES } from '../examples/index.ts';
import { F } from '../src/core/fraction.ts';
import { toJa } from '../app/say.ts';

const LIB: Record<string, string> = {
  'synths/lead': 'fn half(x) = x*0.5\n# A wobble\nsynth wob(rate=3) = saw(freq*half(rate)) | amp(perc)',
  'fx/dirt': 'import half from fn/math\nfx dirt(k=2) = in | drive(k) | half',
  'fn/math': 'fn half(x) = x*0.2\nfn third(x) = x/3',
};
const toMap = (o: Record<string, string>) => new Map(Object.entries(o));
const compileSrc = (src: string, files = LIB) =>
  compile(src, null, toMap(files)).errors.map(e => `${e.file ?? 'main'}: ${e.message}`);
const listSounds = (a: { program: Program }) =>
  a.program
    .listEvents(F(0), F(4))
    .map(e => `${e.track}/${e.synth.id}/${e.midi}/${e.cycle}`)
    .join();
const patch = (src: string, [a, b, s]: Change) => src.slice(0, a) + s + src.slice(b);

test('import した定義を使える。ファイルごと、名前を選んで、フォルダごと', () => {
  for (const src of [
    'import synths/lead\na: 0 | wob rate=4',
    'import wob from synths/lead\na: 0 | wob',
    'import synths # all\na: 0 | wob',
    'a: 0 | wob | dirt\nimport synths/lead\nimport fx/dirt',
  ])
    assert.deepEqual(compileSrc(src), [], src);
});
test('同じ名前の部品は、書いたファイルのものを使う', () => {
  const p = compile(
    'import synths/lead\nfn half(x) = x*9\nsynth z = half(saw(freq))\na: 0 | wob\nb: 0 | z',
    null,
    toMap(LIB),
  ).program;
  const toJson = (n: string) => JSON.stringify(p.synths.get(n)?.body);
  assert.match(toJson('wob'), /0\.5/);
  assert.match(toJson('z'), /"v":9/);
  assert.match(JSON.stringify(compile('import fx\na: 0 | dirt', null, toMap(LIB)).program.fx.get('dirt')), /0\.2/);
});
test('取り込んでいない名前は使えず、どこにあるかを教える', () => {
  assert.deepEqual(compileSrc('a: 0 | wob'), [
    'main: "wob" is in synths/lead. To use it here, add the line: import synths/lead',
  ]);
  assert.ok(
    compileSrc('import synths/lead\nsynth s = third(saw(freq))\na: 0 | s').includes(
      'main: "third" is in fn/math. To use it here, add the line: import fn/math',
    ),
  );
  assert.match(compileSrc('import fx/dirt\nsynth s = third(saw(freq))\na: 0 | s')[0], /"third" is in fn\/math/);
});
test('どこにあるかは、書いた場所で使える種類からだけ探す', () => {
  const compileAt = (src: string, files: Record<string, string>) => compileSrc(src, files)[0];
  const lib = {
    f: 'fn function(x) = x',
    s: 'synth function = saw(freq)',
    x: 'fx wet = in | drive(2)',
    u: 'fn up(x) = x*2',
  };
  assert.match(compileAt('a: 0 | function', lib), /"function" is in s\./, '変換の所');
  assert.match(compileAt('a: function', lib), /"function" is in s\./, '並びの中');
  assert.match(compileAt('a: 0 | wet', lib), /"wet" is in x\./, 'fx');
  assert.match(compileAt('synth z = function(freq)', lib), /"function" is in f\./, '式で呼ぶ');
  assert.match(compileAt('synth z = saw(freq) * up', lib), /"up" is in u\./, '式の中の名前だけ');
  assert.match(compileAt('a: 0 | up', lib), /^main: No transform/, '式でしか使えないもの');
});
test('import の誤り', () => {
  for (const [src, files, re] of [
    ['import synths/led', LIB, /no file "synths\/led"\. Did you mean "synths\/lead"/],
    ['import wub from synths/lead', LIB, /does not define "wub"\. Did you mean "wob"/],
    ['import main', LIB, /cannot be imported/],
    ['import a\nimport b', { a: 'synth q = saw(freq)', b: 'synth q = sine(freq)' }, /already comes from a/],
    [
      'import a',
      { a: 'import b\nsynth q = saw(freq)', b: 'import a' },
      /b: The files import each other in a circle: a → b → a/,
    ],
    ['import a', { a: 'k: x | bd' }, /a: Only main plays/],
    ['import "a"', {}, /without quotes/],
    ['import x y from z', {}, /Put ","/],
    ['import x,', {}, /name after/],
  ] as [string, Record<string, string>, RegExp][]) {
    const m = compileSrc(src, files);
    assert.match(m.join('\n'), re, src);
    for (const x of m) assert.match(toJa(x.replace(/^\S+: /, '')), /[ぁ-ん]/, x);
  }
});
test('取り込んだファイルを書き損じても、前の音で鳴り続ける', () => {
  const src = 'import synths/lead\na: 0 | wob';
  const one = compile(src, null, toMap(LIB)).program;
  const two = compile(src, one, toMap({ ...LIB, 'synths/lead': 'synth wob(rate=3) = sawx(freq)' }));
  assert.equal(two.errors.length, 1);
  assert.equal(two.errors[0].file, 'synths/lead');
  assert.equal(two.program.tracks.get('a')?.stale, false);
  assert.equal(two.program.synths.get('wob')?.id, one.synths.get('wob')?.id);
});
test('使っていないものの知らせ', () => {
  const warns = (src: string, path: string | null = null) =>
    look(analyze(src, null, toMap(LIB)), path).warnings.map(w => w.message);
  assert.deepEqual(warns('import synths/lead\na: 0'), ['Nothing from synths/lead is used in this file']);
  assert.deepEqual(warns('import wob, half from synths/lead\na: 0 | wob'), ['half is not used in this file']);
  assert.deepEqual(warns('import synths/lead\nimport fx/dirt\na: 0 | wob | dirt'), []);
  assert.deepEqual(warns('a: 0', 'synths/lead'), []);
});
test('説明・候補・定義の場所は、開いているファイルから見たもの', () => {
  const src = 'import synths/lead\na: 0 | wob';
  const a = analyze(src, null, toMap(LIB));
  const at = src.lastIndexOf('wob');
  assert.equal(describe(a, at)?.text, 'A wobble');
  assert.equal(describe(a, at)?.note, 'Defined in synths/lead, line 3');
  assert.match(describe(a, 9)!.text, /Defines: wob half/);
  assert.equal(findOrigin(a, at)?.file, 'synths/lead');
  assert.equal(findOrigin(a, 9)?.file, 'synths/lead');
  const m = look(a, 'fx/dirt');
  const i = m.src.lastIndexOf('half');
  assert.equal(findOrigin(m, i)?.file, 'fn/math');
  assert.equal(describe(m, i)?.note ?? '', '');
  const offer = (s: string, p = s.length) => complete(analyze(s, null, toMap(LIB)), p)?.items ?? [];
  assert.deepEqual(
    offer('import sy').map(i => i.label),
    ['synths/lead', 'synths'],
  );
  assert.ok(offer('import ').some(i => i.label === 'synths/lead'));
  assert.deepEqual(
    offer('import  from synths/lead', 7).map(i => i.label),
    ['wob', 'half'],
  );
  const bring = offer('a: 0 | wo').find(i => i.label === 'wob');
  assert.equal(bring?.bring, 'synths/lead');
});
test('import の行を足す場所', () => {
  const add = (s: string, p: string, n?: string) => {
    const e = addImport(s, p, n);
    return e && patch(s, e);
  };
  assert.equal(
    add('# song\ntempo 90\nscale a minor\n\na: 0\n', 'x/y'),
    '# song\ntempo 90\nscale a minor\n\nimport x/y\n\na: 0\n',
  );
  assert.equal(add('import a\nb: 0', 'x'), 'import a\nimport x\nb: 0');
  assert.equal(add('import x\nb: 0', 'x/y'), null);
  for (const s of ['', '# a\n\nk: x', 'k: x', '# a\nk: x'])
    assert.deepEqual(compile(add(s, 'synths/lead')!, null, toMap(LIB)).errors, [], s);
});
test('曲例の定義を一つずつファイルへ移しても、鳴る音は変わらない', () => {
  for (const e of EXAMPLES) {
    let src = e.code;
    let files = toMap(e.files ?? {});
    const first = listSounds(analyze(src, null, files));
    for (let k = 0; ; k++) {
      const a = analyze(src, null, files);
      const st = a.statements.map(s => findDefinitionAt([s], s.from)).find(s => s);
      if (!st) break;
      const m = moveOut(src, a.statements, st, files);
      src = patch(src, m.edit);
      files = new Map(files).set(m.path, m.text);
      const b = analyze(src, null, files);
      assert.deepEqual(
        [...b.errors, ...b.warnings].map(x => x.message),
        [],
        `${e.id} ${m.path}`,
      );
      assert.equal(listSounds(b), first, e.id);
    }
  }
});
test('場所の名前、木、名前の変更、保存', () => {
  assert.equal(tidy(' my lead.ferrode', 'synths'), 'synths/my-lead');
  assert.equal(tidy('/fx/a', 'synths'), 'fx/a');
  assert.equal(tidy('a?b'), null);
  assert.equal(tidy('/'), null);
  assert.equal(tidy('音/低い'), '音/低い');
  assert.equal(findFree('a', new Set(['a', 'a-2'])), 'a-3');
  const t = buildTree(['b/x', 'a', 'b/c/y'], ['e']);
  assert.deepEqual(
    [t.files, t.folders.map(f => f.path), t.folders[0].files, t.folders[0].folders[0].files],
    [['a'], ['b', 'e'], ['b/x'], ['b/c/y']],
  );
  const src = 'import wob from synths/lead\nimport fx\n';
  assert.deepEqual(
    repoint(src, p => p.replace('synths', 'voices')),
    [[16, 27, 'voices/lead']],
  );
  const kept = unpack(
    pack({ main: 'a: 0', files: toMap(LIB), folders: ['e'], tabs: ['fn/math', 'gone'], shut: [], at: 'gone' }),
  )!;
  assert.deepEqual(
    [kept.main, [...kept.files], kept.tabs, kept.at],
    ['a: 0', Object.entries(LIB), ['fn/math'], 'main'],
  );
  assert.equal(unpack('{'), null);
  assert.equal(unpack('{"files":{}}'), null);
});

test('入れるファイルと重なるものを、kept へよける', () => {
  const findWay = (own: string[], incoming: Record<string, string>, folders: string[] = []) =>
    Object.fromEntries(makeWay(new Map(own.map(p => [p, 'mine'])), folders, incoming));
  assert.deepEqual(findWay(['a', 'b'], { a: 'mine', c: 'new' }), {});
  assert.deepEqual(findWay(['a', 'kept/a'], { a: 'new' }), { a: 'kept/a-2' });
  assert.deepEqual(findWay(['lead'], { 'lead/wob': 'new' }), { lead: 'kept/lead' });
  assert.deepEqual(findWay(['lead/a', 'leads'], { lead: 'new' }), { 'lead/a': 'kept/lead/a' });
  // 移した先でも重ならない
  assert.deepEqual(findWay(['lead', 'kept/lead/a'], { lead: 'new' }), { lead: 'kept/lead-2' });
  assert.deepEqual(findWay(['lead/a', 'kept/lead'], { lead: 'new' }), { 'lead/a': 'kept-2/lead/a' });
  assert.deepEqual(findWay(['lead'], { 'lead/wob': 'new' }, ['kept/lead']), { lead: 'kept/lead-2' });
});
