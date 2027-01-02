import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze, describe, complete } from '../src/lang/assist.ts';
import { getNewName } from '../src/lang/names.ts';
import { STAGES } from '../src/lang/parser.ts';
import { PARAMS, SCALES, builtinSynths, builtinFns, builtinFx } from '../src/lang/compile.ts';
import type { Program } from '../src/lang/program.ts';
import { PART_NAMES } from '../src/dsp/parts.ts';
import * as W from '../src/lang/words.ts';
import { EXAMPLES } from '../examples/index.ts';
import { makeEdits, gap, holds, makeText } from './fuzz.ts';

/** ¦ の位置を pos とする */
const splitCursor = (s: string): [src: string, pos: number] => {
  const pos = s.indexOf('¦');
  return [s.replace('¦', ''), pos];
};
const hover = (s: string) => {
  const [src, pos] = splitCursor(s);
  return describe(analyze(src), pos);
};
const offer = (s: string) => {
  const [src, pos] = splitCursor(s);
  return complete(analyze(src), pos);
};
const listLabels = (s: string) => offer(s)?.items.map(i => i.label) ?? [];
/** 候補を選んだ後の文字。カーソルの位置に ¦ を入れる */
const accept = (s: string, label: string) => {
  const [src] = splitCursor(s);
  const c = offer(s);
  assert.ok(c, s);
  const it = c.items.find(i => i.label === label);
  assert.ok(it, `${label} が候補にない: ${s}`);
  return `${src.slice(0, c.from)}${it.insert.slice(0, it.caret)}¦${it.insert.slice(it.caret)}${src.slice(c.to)}`;
};
const listWarnings = (src: string) => {
  const a = analyze(src);
  assert.deepEqual(
    a.errors.map(e => e.message),
    [],
    src,
  );
  return a.warnings.map(w => [src.slice(w.from, w.to), w.message]);
};
const checkWarned = (src: string, at: string, msg: RegExp) => {
  const w = listWarnings(src);
  assert.equal(w.length, 1, `${src}\n${JSON.stringify(w)}`);
  assert.equal(w[0][0], at, src);
  assert.match(w[0][1], msg, src);
};

test('言葉には、すべて説明がある', () => {
  const checkSame = (table: object, names: readonly string[]) =>
    assert.deepEqual(Object.keys(table).sort(), [...names].sort());
  const rename = (names: string[]) => names.map(n => getNewName('stage', n));
  checkSame(W.STAGE_WORDS, rename(Object.keys(STAGES)));
  checkSame(W.PARAM_WORDS, rename(PARAMS));
  checkSame(W.FUNC_WORDS, [...PART_NAMES]);
  checkSame(W.SCALE_WORDS, Object.keys(SCALES));
  const a = analyze('');
  for (const [type, defs] of [
    ['synth', builtinSynths],
    ['fn', builtinFns],
    ['fx', builtinFx],
  ] as const)
    for (const [n, d] of defs) {
      assert.ok(a.words[type].get(n)?.doc, `${n} に説明がない`);
      if (type !== 'fn' && 'params' in d)
        for (const p of d.params) assert.ok(W.ARG_WORDS[p.name], `${n} の ${p.name} に説明がない`);
    }
});

test('曲例の単語は、どれも説明が出る', () => {
  for (const e of EXAMPLES) {
    const a = analyze(e.code, null, new Map(Object.entries(e.files ?? {})));
    for (const m of e.code.matchAll(/(?<![\p{L}\p{N}_#.])[\p{L}_][\p{L}\p{N}_]*/gu)) {
      if (/(^|\s)#/.test(e.code.slice(e.code.lastIndexOf('\n', m.index) + 1, m.index))) continue;
      const c = describe(a, m.index);
      assert.ok(c?.text || c?.example, `${e.id}: ${m[0]} (${e.code.slice(m.index - 12, m.index + 12)})`);
    }
  }
});

test('説明は場所によって変わる', () => {
  assert.match(hover('kick: x... | b¦d')!.text, /Bass drum/);
  assert.match(hover('kick: b¦d*4')!.title, /^bd\(tune=48/);
  assert.equal(hover('a: 0 | ro¦om 0.3')?.kind, 'parameter');
  assert.equal(hover('ro¦om 0.3')?.kind, 'setting');
  assert.equal(hover('a: 0 | lpf t¦ri(200, 900)')?.kind, 'moving value');
  assert.equal(hover('synth s = t¦ri(freq)')?.kind, 'built-in');
  assert.equal(hover('scale a minor\na: ¦2')?.title, '2 → c4');
  assert.equal(hover('scale a minor\na: ¦2 | scale c major')?.title, '2 → e4');
  assert.match(hover('k: x ¦1 | bd')!.text, /ignores pitch/);
  assert.match(hover('a: a¦4')!.text, /440\.0 Hz/);
  assert.match(hover('a: 0 | lpf ¦800')!.title, /^lpf/);
  assert.match(hover('a: 0 | acid | cu¦t 300')!.title, /cut=350/);
  assert.match(hover('a: 0 | acid cut=¦300')!.kind, /argument of acid/);
  assert.equal(hover('k: x | bd\na: 0 | duck k¦ 0.5'), null);
  assert.equal(hover('k: x | bd\na: 0 | duck ¦k 0.5')?.kind, 'track');
  assert.equal(hover('a: ¦x..x')?.title, 'x..x');
  assert.equal(hover('a: <0¦ 3>'), null);
  assert.equal(hover('a: ¦<0 3>')?.title, '< >');
  assert.equal(hover('a: 0 | pluck # b¦d'), null);
  assert.equal(hover('scale c mi¦yako')?.kind, 'scale');
  assert.equal(hover('a: 0 | every 4 (re¦v)')?.kind, 'transform');
});
test('自作の定義は、上の注釈が説明になる', () => {
  const src = '# 波のような音\nsynth nami(cut=800) = saw(freq) | lpf(cut)\n\na: 0 | na¦mi';
  const c = hover(src);
  assert.ok(c);
  assert.equal(c.text, '波のような音');
  assert.equal(c.note, 'Defined on line 2');
  assert.equal(c.args?.[0].name, 'cut');
  assert.equal(hover('fn f(x) = ¦x*2')?.kind, 'argument');
  assert.equal(hover('fn f(x) = k = x; ¦k*2')?.kind, 'local value');
});
test('式の数字は、何番目の引数かを示す', () => {
  assert.equal(hover('synth s = saw(freq) | amp(adsr(0.1, 0.2, ¦0.7, 0.1))')?.at, 's');
  assert.equal(hover('synth s = saw(freq) | lpf(800, ¦0.5)')?.at, 'res');
  assert.equal(hover('synth s = saw(freq) | lpf((1 + ¦2)*3)')?.at, 'cut');
});

test('候補は場所に合ったものだけ', () => {
  assert.ok(listLabels('kick: x | b¦').includes('bd'));
  assert.ok(listLabels('te¦').includes('tempo'));
  assert.deepEqual(listLabels('kick: x | bd\nrev: in | hall\na: 0 | duck ¦'), ['kick']);
  assert.deepEqual(listLabels('kick: x | bd\nrev: in | hall\na: 0 | send ¦'), ['rev']);
  assert.deepEqual(listLabels('a: 0 | scale d dor¦'), ['dorian']);
  assert.deepEqual(listLabels('a: 0 | arp up¦'), ['up', 'updown']);
  assert.ok(listLabels('a: 0 | acid | c¦').indexOf('cut') < 4);
  assert.ok(!listLabels('a: x | bd | cu¦').includes('cut'), 'bd に cut はない');
  assert.deepEqual(listLabels('a: 0 | hall siz¦'), ['size=']);
  assert.ok(!listLabels('a: 0 | hall size=0.5 s¦').includes('size='));
  assert.ok(listLabels('rev: in | ¦').includes('hall'));
  assert.ok(!listLabels('rev: in | ¦').some(l => ['fast', 'bd', 'gain'].includes(l)), 'バスで使えないものは出さない');
  assert.ok(!listLabels('a: 0 | every 4 (¦)').some(l => ['send', 'hall', 'duck'].includes(l)));
  assert.ok(listLabels('synth s(cut=3) = saw(freq) | ¦').includes('lpf'));
  assert.ok(!listLabels('synth s = saw(freq) | n¦').includes('noise'), '入力を取らない関数は | の後に置けない');
  assert.ok(listLabels('synth s(cut=3) = c¦').indexOf('cut') === 0);
  assert.ok(!listLabels('fx f = fr¦').includes('freq'));
  assert.ok(listLabels('fx f = i¦').includes('in'));
  assert.ok(!listLabels('fx f = ad¦').includes('adsr'));
  assert.deepEqual(listLabels('scene a = x\nk: x\nsong ¦'), listLabels('scene a = x\nk: x\nsong ¦'));
  assert.deepEqual(listLabels('kick: x\nscene a = ki¦'), ['kick']);
  for (const s of ['# b¦', 'a: 0 | gain 0.5¦', 'a: c4¦', 'a: 0 | pluck # b¦', 'tempo 12¦', 'synth sa¦'])
    assert.equal(offer(s), null, s);
});
test('まだ選んでいないものを先に出す', () => {
  assert.equal(listLabels('a: 0 | ¦')[0], 'bd');
  assert.equal(listLabels('a: 0 | acid | ¦')[0], 'cut');
  assert.equal(listLabels('a: bd | ¦')[0], 'tune');
  assert.equal(listLabels('a: 0 | every 4 (¦)')[0], 'fast');
});
test('日本語で説明の中からも探せる', () => {
  const l = listLabels('a: 0 | reverb¦');
  assert.ok(l.includes('hall') && l.includes('room'));
  assert.ok(listLabels('a: 0 | distort¦').includes('drive'));
});
test('選ぶと、続きが書ける形で入る', () => {
  assert.equal(accept('a: 0 | ga¦', 'gain'), 'a: 0 | gain ¦');
  assert.equal(accept('a: 0 | ga¦ 0.5', 'gain'), 'a: 0 | gain¦ 0.5');
  assert.equal(accept('a: 0 | ev¦', 'every'), 'a: 0 | every 4 (¦)');
  assert.equal(accept('synth s = saw(freq) | lp¦', 'lpf'), 'synth s = saw(freq) | lpf(¦)');
  assert.equal(accept('synth s = saw(freq) | tan¦', 'tanh'), 'synth s = saw(freq) | tanh¦');
  assert.equal(accept('synth s = sa¦(freq)', 'saw'), 'synth s = saw¦(freq)');
  assert.equal(accept('a: 0 | lpf si¦', 'sine'), 'a: 0 | lpf sine(¦)');
  assert.equal(accept('a: 0 | plu¦k', 'pluck'), 'a: 0 | pluck¦');
});
test('候補を選んだ結果は、そこが原因の誤りにならない', () => {
  for (const [s, fill] of [
    ['k: x\nr: in\na: 0 | ¦', '0.5'],
    ['k: x\nr: in\na: 0 | copy 1/8 (¦)', '0.5'],
  ])
    for (const it of offer(s)!.items) {
      const [src, pos] = splitCursor(accept(s, it.label));
      const words: Record<string, string> = { duck: 'k', send: 'r', to: 'r', scale: 'c', arp: 'up' };
      const v = it.label === 'toward' ? '0 3 | rev' : CHAINS.has(it.label) ? 'rev' : (words[it.label] ?? fill);
      const full = `${src.slice(0, pos)}${it.insert.endsWith(' ') || CHAINS.has(it.label) ? v : ''}${src.slice(pos)}`;
      assert.deepEqual(
        analyze(full).errors.map(e => e.message),
        [],
        full,
      );
    }
});
const CHAINS = new Set(['every', 'copy', 'maybe', 'sides', 'toward']);

test('効かない書き方を知らせる', () => {
  for (const [src, at, msg] of [
    ['k: x | bd | cut 300', 'cut 300', /bd has no argument cut.*tune punch length/],
    ['k: x | bd | oct 1', 'oct 1', /ignores pitch/],
    ['k: 1 0 0 1 | bd', '1 0 0 1', /"\." for a rest/],
    ['a: 0 | bd | sd', 'bd', /Replaced by/],
    ['a: bd hh | pluck', 'bd', null],
    ['a: 0 | gain 0.5 | gain 0.8', 'gain 0.5', /Overridden/],
    ['a: 0 | acid cut=300 | cut 900', 'cut=300', /Overridden/],
    ['a: 0 | pan 0.5 | sides (rev)', 'pan 0.5', /sides/],
    ['a: 0 | fast 1', 'fast 1', /changes nothing/],
    ['a: 0 | chop 4 0 1 2 3', 'chop 4 0 1 2 3', /changes nothing/],
    ['a: 0 | chop 4 0 1 . 9', '9', /wraps around to 1/],
    ['a: 0 | prob 0', 'prob 0', /makes no sound/],
    ['a: 0 | toward 0 (3)', 'toward 0 (3)', /changes nothing/],
    ['a: 0 | every 1 (rev)', 'every 1 (rev)', /every bar/],
    ['a: 0 | add 0', 'add 0', /Adding 0/],
    ['a: 0 | gain 0', 'gain 0', /silent/],
    ['a: 0 | hall 0', 'hall 0', /mix is 0/],
    ['a: 0 | pan 3', '3', /same as 1/],
    ['a: 0 | lpf 0.5', '0.5', /Hz/],
    ['a: 0 | res 0.5', 'res 0.5', /without one/],
    ['a: 0 | rhythm 1 0 1 1', '0', /0 is a hit/],
    ['a: . .', 'a', /Never plays/],
    ['a:', 'a', /No pattern/],
    ['a: 0 | mask 0', 'a', /Never plays/],
    ['tempo 90\ntempo 120\na: 0', 'tempo', /later line/],
    ['echo 1/8\na: 0', 'echo', /No track sends/],
    ['r: in | hall', 'r', /send r/],
    ['-r: in\na: 0 | to r', 'to r', /muted/],
    ['synth s = saw(freq)\na: 0', 's', /not used anywhere/],
    ['fn f(x) = x\na: 0', 'f', /not used anywhere/],
    ['synth s(k=1) = saw(freq)\na: 0 | s', 'k', /never used/],
    ['fn f(x) = y = x; x\nsynth s = f(1)\na: 0 | s', 'y', /never used/],
    ['fx f = sine(200)\na: 0 | f', 'f', /thrown away/],
    ['a: 0\nscene s = a', 'scene s', /no song line/],
    ['a: 0\nb: 0\nscene s = a\nsong s', 'b', /Not in any scene/],
    ['a: 0\nscene s = a\nscene u = a\nsong s', 'u', /this scene is not used/],
  ] as [string, string, RegExp | null][])
    if (msg) checkWarned(src, at, msg);
    else assert.equal(listWarnings(src).length, 2, src);
});
test('意味のある書き方には何も言わない', () => {
  for (const src of [
    'k: x | bd | gain 0.5 0.8',
    'k: 0 0 0 | bd',
    'a: 0 | acid | cut 300 | squelch 0.5',
    'a: 0 | every 4 (gain 0.5) | room 0.2',
    'a: bd 0 | cut 300',
    'a: 0 | copy 1/8 ()',
    'a: 0 | copy 0 (add 7)',
    'a: <. . . . . . . x>',
    'a: 0?0.05',
    'a: 0 | lpf 500 | res 0.4',
    'a: 0 | lpf sine(0, 2000, 4)',
    'a: 0 | gain <0 1>',
    '-a: 0 | pluck',
    '!a: 0\nb: 3',
    'a: 0 | sides (pluck | cut 200)',
    'synth s = saw(freq)\na: 0 | toward 0.5 (s 3 | s)',
    'a: 0 | toward saw(0, 1, 8) (0 3 | acid) | cut 300',
    'fn g(x) = x*2\nsynth s = saw(freq) | g\na: 0 | s',
    'synth bd = sine(50)\nk: bd',
    'echo 1/8\na: 0 | every 2 (echo 0.4)',
    'fx f(k=1) = in*k\na: 0 | f k=0.5',
    'synth s(freq=3) = sine(freq)\na: 0 | s',
  ])
    assert.deepEqual(listWarnings(src), [], src);
  for (const e of EXAMPLES)
    assert.deepEqual(
      analyze(e.code, null, new Map(Object.entries(e.files ?? {}))).warnings.map(w => w.message),
      [],
      e.name,
    );
});
test('誤りがある間は、使われていないという判定を控える', () => {
  assert.deepEqual(analyze('synth s = saw(freq)\na: 0 | s | (').warnings, []);
});

test('曲例を一文字ずつ打っても、どの時点でも落ちない', () => {
  for (const e of EXAMPLES)
    for (let i = 1, files = new Map(Object.entries(e.files ?? {})); i <= e.code.length; i += 3) {
      const a = analyze(e.code.slice(0, i), null, files);
      complete(a, i);
      describe(a, i - 1);
    }
});
test('でたらめな文字でも落ちない', async () => {
  const bits = [
    'a:',
    'b: ',
    '|',
    '(',
    ')',
    '[',
    '<',
    '>',
    '{',
    ',',
    '0',
    '3.5',
    '-',
    '!',
    '#',
    '\n',
    '\n  ',
    ' ',
    'bd',
    'in',
    'every',
    'send',
    'hall',
    'size=',
    '=',
    ';',
    'synth',
    'fx',
    'fn',
    'scene',
    'song',
    'scale',
    'self',
    'x..x',
    'c#4',
    '..',
    '@',
    '*',
    '?',
    '_',
    '音',
    'constructor',
    '__proto__',
  ];
  await holds(1200, makeEdits(makeText(bits, 2, 15, gap)), list => {
    let prev: Program | null = null;
    for (const src of list) {
      const a = analyze(src, prev);
      prev = a.program;
      for (let i = 0; i <= src.length; i++) {
        const d = describe(a, i);
        const c = complete(a, i);
        if (d) assert.ok(d.from <= i && i < d.to && d.title);
        if (c) assert.ok(c.from <= i && i <= c.to);
      }
    }
  });
});
