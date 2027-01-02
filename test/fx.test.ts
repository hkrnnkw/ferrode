import { test } from 'node:test';
import assert from 'node:assert/strict';
import { F } from '../src/core/fraction.ts';
import { compile, builtinFx } from '../src/lang/compile.ts';
import type { Def } from '../src/dsp/protocol.ts';
import type { Program } from '../src/lang/program.ts';
import { render } from '../src/runtime/render.ts';
import { Transport } from '../src/runtime/transport.ts';
import { Engine } from '../src/dsp/engine.ts';
import { BLOCK } from '../src/dsp/synth.ts';
import * as fc from 'fast-check';
import { makeEdits, holds, makeText } from './fuzz.ts';

const SR = 48000;
const compileOk = (src: string, prev?: Program) => {
  const { program, errors } = compile(src, prev);
  assert.deepEqual(
    errors.map(e => e.message),
    [],
    src,
  );
  return program;
};
const renderAudio = (src: string, bars = 1, tail = 0) =>
  render(compileOk('tempo 120\nmaster 1\n' + src), { bars, tail, sampleRate: SR });
const measureRms = (x: Float32Array, a = 0, b = x.length) => {
  const part = x.subarray(Math.round(a), Math.round(b));
  return Math.sqrt(part.reduce((s, v) => s + v * v, 0) / part.length);
};
const getOnlyError = (src: string) => {
  const { errors } = compile(src);
  assert.equal(errors.length, 1, JSON.stringify(errors.map(e => e.message)));
  return errors[0].message;
};
const TONE = 'synth one = 0.5\n'; // 直流 0.5。パンの中央で左右 0.3536

/** 曲を途中で差し替えながら鳴らす。plan: [[秒, ソース], ...] */
function renderLive(plan: [at: number, src: string][], sec: number) {
  const engine = new Engine(SR);
  const broken: string[] = [];
  const L = new Float32Array(sec * SR);
  const R = new Float32Array(sec * SR);
  engine.onBroken = (t, fx) => broken.push(`${t}/${fx}`);
  let pg = compileOk(plan[0][1]);
  let next = 1;
  const t = new Transport(pg, SR);
  for (let i = 0; i + BLOCK <= L.length; i += BLOCK) {
    if (plan[next] && i / SR >= plan[next][0]) {
      pg = compileOk(plan[next++][1], pg);
      t.swap(pg, 'now');
    }
    if (i % (BLOCK * 8) === 0) engine.receive(t.schedule(i / SR + 0.05).msg);
    engine.process(L.subarray(i, i + BLOCK), R.subarray(i, i + BLOCK), BLOCK);
  }
  return { L, R, broken, engine };
}

test('fx はトラック全体にかかり、割合で原音と混ざる', () => {
  const sampleAt = (src: string) => renderAudio(TONE + src).left[60000];
  const dry = sampleAt('a: 0 | one');
  assert.ok(Math.abs(dry - 0.35355) < 1e-3);
  assert.ok(Math.abs(sampleAt('fx half = in*0.5\na: 0 | one | half') - dry * 0.5) < 1e-3);
  assert.ok(Math.abs(sampleAt('fx half = in*0.5\na: 0 | one | half 0.5') - dry * 0.75) < 1e-3);
  assert.ok(Math.abs(sampleAt('fx vol(v=1) = in*v\na: 0 | one | vol v=0.25') - dry * 0.25) < 1e-3);
  assert.ok(Math.abs(sampleAt('fx half = in*0.5\na: 0 | one | half | half | level 0.5') - dry * 0.125) < 1e-3);
});

test('fx の値は小節の時間で動く', () => {
  const { left: x } = renderAudio(TONE + 'fx vol(v=1) = in*v\na: 0 | one | vol v=[1 0.2]', 1);
  assert.ok(Math.abs(x[40000] - 0.3536) < 1e-3);
  assert.ok(Math.abs(x[60000] - 0.0707) < 1e-3);
  const { left: y } = renderAudio(TONE + 'a: 0/2 | one | level sine(0, 1, 1)', 1);
  assert.ok(y[24000] > 0.33 && y[72000] < 0.02);
  const { left: z } = renderAudio(TONE + 'fx vol(v=1) = in*v\na: 0/2 | one | vol <0 1>', 2);
  assert.ok(Math.abs(z[90000] - 0.3536) < 1e-3, '最初の小節は 0(原音)');
});

test('左右: pair・swap・left・right・mono と、self の左右', () => {
  const sampleAt = (body: string) => {
    const { left, right } = renderAudio(`${TONE}fx f = ${body}\na: 0 | one | f`);
    return [left[60000], right[60000]].map(v => Math.round((v / 0.35355) * 100) / 100);
  };
  assert.deepEqual(sampleAt('pair(in*0.5, 0)'), [0.5, 0]);
  assert.deepEqual(sampleAt('swap(pair(left(in), in*0.5))'), [0.5, 1]);
  assert.deepEqual(sampleAt('mono(pair(in, 0))'), [0.5, 0.5]);
  assert.deepEqual(sampleAt('right(pair(0, in)) * pair(1, 2)*0.5'), [0.5, 1]);
  assert.deepEqual(sampleAt('pair(1, 0)*in*0.5 + swap(self)*0.5'), [0.67, 0.33], '互いに半分ずつ渡し合う');
  assert.deepEqual(sampleAt('pair(0.2*in, 0.4*in) + self*0.5'), [0.4, 0.8]);
  assert.deepEqual(sampleAt('swap(self)*1 + pair(0, 0)'), [0, 0]);
});

test('音色も左右を持てる。雑音は左右で別になる', () => {
  const { left, right } = renderAudio('synth w = pair(noise, noise)*0.3\na: 0 | w');
  let c = 0;
  for (let i = 0; i < 48000; i++) c += left[i] * right[i];
  assert.ok(Math.abs(c / 48000 / (measureRms(left) * measureRms(right))) < 0.05);
});

test('標準の fx はどれも鳴り、発散せず、やがて止む', () => {
  for (const n of builtinFx.keys()) {
    const { left: x } = renderAudio(`a: x . . . | rim | ${n}\nscene s = a\nscene e = a -a\nsong s@1 e@99`, 1, 12);
    assert.ok(x.every(Number.isFinite), n);
    assert.ok(measureRms(x, 0, SR) > 1e-3, `${n} が小さい`);
    assert.ok(
      measureRms(x, x.length - SR, x.length) < 2e-3,
      `${n} が止まらない ${measureRms(x, x.length - SR, x.length)}`,
    );
  }
});

test('バス: send は分け、to は送り先だけに流す', () => {
  const sampleAt = (src: string) => renderAudio(TONE + src).left[60000] / 0.35355;
  const checkNear = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.01, `${a} / ${b}`);
  const rev = 'fx half = in*0.5\nrev: in | half\n';
  checkNear(sampleAt(`${rev}a: 0 | one | send rev`), 1.5);
  checkNear(sampleAt(`${rev}a: 0 | one | send rev 0.4`), 1.2);
  checkNear(sampleAt(`${rev}a: 0 | one | to rev`), 0.5);
  checkNear(sampleAt(`${rev}a: 0 | one | gain 0.5 | to rev\nb: 0 | one | gain 0.5 | to rev`), 0.5);
  checkNear(sampleAt(`${rev}sum: in | half | to rev\na: 0 | one | to sum`), 0.25);
  checkNear(sampleAt(`fx half = in*0.5\na: 0 | one | send rev\nrev: in | half`), 1.5);
  checkNear(sampleAt(`${rev.replace('rev:', '-rev:')}a: 0 | one | send rev`), 1);
  checkNear(sampleAt(`${rev}!a: 0 | one | send rev\nb: 0 | one`), 1.5);
  checkNear(sampleAt(`${rev}a: 0 | one | send rev\nscene s = a\nsong s`), 1.5);
});

test('duck は fx の余韻にも効く', () => {
  const { left: x } = renderAudio(`${TONE}k: . x | bd | gain 0\nfx keep = in\na: 0 | one | keep | duck k 1 0.4`);
  assert.ok(x[49000] < 0.12 && x[47000] > 0.34 && x[90000] > 0.34, `${x[49000]}`);
});

const makeTail = (size: number, extra = '') =>
  `tempo 60\nmaster 1\nfx r(k=0.97) = in + delay(self, 0.03 + 0*k, 0.1)*${size}\na: x${' .'.repeat(63)} | rim ${extra}| r`;
test('fx を書き換えても残響は途切れない', () => {
  const steady = renderLive([[0, makeTail(0.97)]], 1).L;
  const edited = renderLive(
    [
      [0, makeTail(0.97)],
      [0.4, makeTail(0.971)],
    ],
    1,
  ).L;
  assert.ok(measureRms(edited, 0.55 * SR, 0.7 * SR) > measureRms(steady, 0.55 * SR, 0.7 * SR) * 0.95);
  // 別の fx を前に足しても、あとの fx の記憶はそのまま
  const added = renderLive(
    [
      [0, makeTail(0.97)],
      [0.4, makeTail(0.97, '| chorus 0 ')],
    ],
    1,
  ).L;
  assert.ok(measureRms(added, 0.55 * SR, 0.7 * SR) > measureRms(steady, 0.55 * SR, 0.7 * SR) * 0.95);
  // 名前が同じでも中身がまるで違えば、合う部分だけを引き継ぐ
  assert.ok(
    renderLive(
      [
        [0, makeTail(0.97)],
        [0.4, 'tempo 60\nfx r = in*0.5 + onepole(in, 0.2)\na: x . | rim | r'],
      ],
      1,
    ).L.every(Number.isFinite),
  );
});
test('標準の fx も、引数や式を変えて余韻が続く', () => {
  const makeSrc = (damp: number) =>
    `tempo 60\nmaster 1\nfx hall2(size=0.8) = x = in | allpass(pair(0.005, 0.0047)); room1(x, pair(0.03, 0.031), 3, ${damp})\na: x${' .'.repeat(63)} | rim | hall2`;
  const a = renderLive([[0, makeSrc(0.3)]], 1).L;
  const b = renderLive(
    [
      [0, makeSrc(0.3)],
      [0.3, makeSrc(0.31)],
    ],
    1,
  ).L;
  assert.ok(measureRms(b, 0.4 * SR, 0.6 * SR) > measureRms(a, 0.4 * SR, 0.6 * SR) * 0.8);
});
test('書き換えや、fx の付け外しで大きな段差が出ない', () => {
  const base = 'tempo 60\nmaster 1\nsynth s = sine(200)*0.5\n';
  const measureStep = (x: Float32Array) => {
    let m = 0;
    for (let i = 0.3 * SR; i < 0.9 * SR; i++) m = Math.max(m, Math.abs(x[i + 1] - x[i]));
    return m;
  };
  const plain = measureStep(renderLive([[0, `${base}a: 0 | s`]], 1).L);
  const swap = (p: string, q: string) =>
    measureStep(
      renderLive(
        [
          [0, base + p],
          [0.4, base + q],
        ],
        1,
      ).L,
    );
  for (const [p, q] of [
    ['a: 0/9 | s', 'a: 0/9 | s | phaser'],
    ['a: 0/9 | s | phaser', 'a: 0/9 | s'],
    ['a: 0/9 | s | level 1', 'a: 0/9 | s | level 0'],
    ['a: 0/9 | s | tape 0.5 steps=1', 'a: 0/9 | s | tape 0.5 steps=1 feedback=0.2'],
  ])
    assert.ok(swap(p, q) < plain * 2.5, `${p} → ${q}: ${swap(p, q)} / ${plain}`);
});
test('消したトラックの音は、fx とバスを通ったまま鳴り終わる', () => {
  const { engine, L } = renderLive(
    [
      [0, 'tempo 120\nfx half = in*0.5\nrev: in | half\na: x | rim | hall | to rev\nb: . | bd'],
      [0.2, 'tempo 120\nfx half = in*0.5\nrev: in | half\nb: . | bd'],
    ],
    9,
  );
  assert.ok(measureRms(L, 0.3 * SR, 0.5 * SR) > 1e-3);
  assert.deepEqual([...engine['channels'].keys()].sort(), ['b', 'rev'], '鳴り終わったら片付ける');
});
test('発散した fx だけを外して知らせ、直せば戻る', () => {
  const bad = 'tempo 120\nfx boom = in + self*1.01\na: 0 | organ | boom';
  const { broken, L } = renderLive(
    [
      [0, bad],
      [1, bad.replace('1.01', '0.01')],
    ],
    2,
  );
  assert.deepEqual(broken, ['a/boom']);
  assert.ok(L.every(v => Math.abs(v) <= 1));
  assert.ok(measureRms(L, 1.5 * SR) > 0.01);
});

test('誤りの伝え方', () => {
  for (const [src, msg] of [
    ['a: bd | hall sise=0.5', /Did you mean "size"/],
    ['fx f = freq*in', /freq does not work inside fx/],
    ['fx f = in | amp(adsr)', /adsr does not work inside fx/],
    ['fn f(x) = in', /only works in the body of an fx/],
    ['a: bd | every 2 (hall)', /directly on a track/],
    ['a: bd | send b\nb: hh', /is not a bus/],
    ['a: in | rev', /A bus .* only takes/],
    ['a: in | send b\nb: in | send a', /in a loop/],
    ['a: in | to a', /to itself/],
    ['!a: in | hall', /cannot be soloed/],
    ['a: [in bd]', /stands alone/],
    ['a: bd | acid 300', /acid cut=800/],
    ['a: 0 | acid cuts=3', /Did you mean "cut"/],
    ['a: bd | gain x=3', /just the value/],
    ['fx acid = in', /already a sound,/],
    ['fx cut = in', /already a sound argument/],
    ['synth hall = saw(freq)', /built-in fx/],
    ['r: in\na: bd\nscene s = a r', /without being in a scene/],
    ['a: bd | hall size=', /needs a value/],
    ['fx f(a) = in*a', /needs a default/],
  ] as const)
    assert.match(getOnlyError(src), msg, src);
});
test('音色の引数も名前付きで渡せる', () => {
  const pg = compileOk('a: 0 | acid cut=300 squelch=<0.2 0.9>');
  const e = pg.listEvents(F(0), F(1));
  assert.deepEqual([e[0].p.cut, e[0].p.squelch], [300, 0.2]);
});
test('書き損じた fx は前の定義のまま、経路も保たれる', () => {
  const makeSrc = (b: string) => `fx f = in*${b}\nrev: in | f\na: bd | send rev | f`;
  const v1 = compileOk(makeSrc('0.5'));
  const { program, errors } = compile(makeSrc('('), v1);
  assert.equal(errors.length, 1);
  assert.equal(program.tracks.get('a')?.route?.fx[0].def.id, (v1.fx.get('f') as Def).id);
  const lost = compile('rev: in | hal\na: bd | send rev', compileOk('rev: in | hall\na: bd | send rev'));
  assert.equal(lost.errors.length, 1);
  assert.equal(lost.program.tracks.get('rev')?.route?.fx[0].def.name, 'hall');
});
test('でたらめな fx と経路でも LangError 以外で落ちない', async () => {
  const ex = [
    'in',
    'self',
    '=',
    ';',
    '(',
    ')',
    ',',
    '+',
    '*',
    '|',
    '0.5',
    'pair',
    'swap',
    'left',
    'mono',
    'delay',
    'onepole',
    'comb',
    'bar',
    'x',
    'constructor',
  ];
  const rt = [
    '|',
    'hall',
    'f',
    'send',
    'to',
    'level',
    'duck',
    'a',
    'b',
    'r',
    '0.3',
    'size=0.4',
    'size=<1 2>',
    'in',
    'x',
    '(',
    ')',
    'fast 2',
    'every 2 (f)',
    'sine(0,1)',
    'constructor',
    '__proto__',
  ];
  const source = fc
    .tuple(makeText(ex, 1, 8), makeText(rt, 1, 5), makeText(rt, 1, 6), makeText(rt, 1, 6))
    .map(([f, r, a, b]) => `fx f(x=1) = ${f}\nr: in ${r}\na: x ${a}\nb: hh ${b}`);
  const out = new Float32Array(BLOCK);
  await holds(2800, makeEdits(source), list => {
    const engine = new Engine(SR);
    let prev: Program | undefined;
    for (const src of list) {
      prev = compile(src, prev).program;
      engine.receive({ events: [{ at: engine.frame, cfg: prev.getConfig() }] });
      engine.process(out, out, BLOCK);
      assert.ok(out.every(Number.isFinite));
    }
  });
});

test('止めると、自分で音を出す fx も静かになり、また鳴らせる', () => {
  const engine = new Engine(SR);
  const out = new Float32Array(SR);
  const other = new Float32Array(SR);
  const run = (sec: number) => {
    let m = 0;
    for (let i = 0; i + BLOCK <= sec * SR; i += BLOCK) {
      engine.process(out.subarray(0, BLOCK), other.subarray(0, BLOCK), BLOCK);
      if (i > (sec - 0.5) * SR) m = Math.max(m, measureRms(out, 0, BLOCK));
    }
    return m;
  };
  const pg = compileOk('fx hum = in + sine(200)*0.3\na: x | bd | hum');
  engine.receive({ events: [{ at: 0, cfg: pg.getConfig() }] });
  assert.ok(run(2) > 0.05);
  engine.receive({ stop: true });
  assert.ok(run(12) < 1e-3);
  engine.receive({ events: [{ at: engine.frame, cfg: pg.getConfig() }] });
  assert.ok(run(1) > 0.05);
  engine.receive({
    events: [{ at: engine.frame, cfg: compileOk('fx hum = in + sine(200)*0.3\n-a: x | bd | hum').getConfig() }],
  });
  assert.ok(run(12) < 1e-3, '消音でも静かになる');
});
test('発散した fx は、引数を直しただけでも戻る', () => {
  const makeSrc = (k: number) => `tempo 120\nfx boom(k=0) = in + self*k\na: 0 | organ | boom k=${k}`;
  const { broken, L } = renderLive(
    [
      [0, makeSrc(1.01)],
      [1, makeSrc(0.1)],
    ],
    2,
  );
  assert.deepEqual(broken, ['a/boom']);
  assert.ok(measureRms(L, 1.5 * SR) > 0.01);
});
test('pos は小節の位置に合う', () => {
  const { left: x } = renderAudio(`${TONE}fx stutter = in * (frac(pos*4) < 0.5)\na: 0/9 | one | stutter`, 2);
  for (const beat of [1, 2, 5, 7]) {
    assert.ok(x[beat * 24000 + 600] > 0.3, `${beat} 拍目`);
    assert.ok(Math.abs(x[beat * 24000 + 12600]) < 1e-6);
  }
});
test('書き出しは余韻が消えるまで待つ', () => {
  const measureLen = (src: string) =>
    render(compileOk(`tempo 240\n${src}\nscene s = a\nsong s`), { bars: 1 }).left.length / SR;
  assert.ok(Math.abs(measureLen('a: x . . . | rim') - 3) < 0.1);
  const long = measureLen('a: x . . . | rim | hall size=0.7');
  assert.ok(long > 4 && long < 13.1, `${long}`);
});
