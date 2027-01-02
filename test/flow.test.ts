// 「書く・反映する・鳴らす」の流れ。画面と音声の代わりに、起きたことを書き留めるだけのものをつなぐ
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { F } from '../src/core/fraction.ts';
import { filterByType } from '../src/lang/syntax.ts';
import { parse } from '../src/lang/parser.ts';
import type { Program } from '../src/lang/program.ts';
import type { Shown } from '../src/runtime/transport.ts';
import type { Editor, Span } from '../app/editor.ts';
import { Flow } from '../app/flow.ts';
import { Glow } from '../app/glow.ts';
import { Work } from '../app/work.ts';

const SRC = 'a: 0 3 | acid\nb: x x | bd';

const make = (main = SRC) => {
  const page = { main, marks: [] as Span[] };
  const editor = {
    path: 'main',
    files: new Map<string, string>(),
    read: () => page.main,
    undo: () => false,
    mark: (_: string, spans: Span[]) => void (page.marks = spans),
  };
  const log = {
    said: [] as string[],
    started: [] as Program[],
    swapped: [] as string[],
    opened: 0,
    open: () => Promise.resolve(),
  };
  const player = {
    playing: false,
    programs: [] as Program[],
    open: () => (log.opened++, log.open()),
    start: (p: Program) => {
      player.playing = true;
      player.programs = [p];
      log.started.push(p);
    },
    stop: () => {
      player.playing = false;
      player.programs = [];
    },
    swap: (p: Program, when: string) => {
      log.swapped.push(when);
      if (player.playing) player.programs = [p];
      return player.playing ? F(4) : null;
    },
  };
  const say = (s: string) => void log.said.push(s);
  const glow = new Glow(editor);
  /** 文字を打つ・画面の操作で書き換える */
  const write = (from: number, to: number, s: string) => {
    page.main = page.main.slice(0, from) + s + page.main.slice(to);
    glow.recordEdits([{ from, del: to - from, ins: s.length }]);
  };
  const work = new Work(editor as unknown as Editor, () => flow.program);
  const flow = new Flow(
    { editor, work, player, glow, diagnosis: { cancel() {}, report: (_e, _w, note) => say(note) } },
    {
      showProgram() {},
      rebase: () => null,
      showDue() {},
      rewrite: write,
      onPlayingChange() {},
      getLoop: () => null,
      say,
    },
  );
  /** program のトラック a の最初の数字が鳴っているときに、光る文字 */
  const isLit = (program = flow.program) => {
    const at = SRC.indexOf('0');
    glow.show([{ program, loc: [[at, at + 1]] } as unknown as Shown]);
    return page.marks.map(([a, b]) => page.main.slice(a, b));
  };
  return { flow, work, log, player, write, lit: isLit, page };
};
/** トラック a を消音する */
const mute = (src: string): [number, number, string] | undefined => {
  const st = filterByType(parse(src).statements, 'track').find(s => s.name === 'a');
  return st && [st.from, st.from, '-'];
};

test('反映すると、切り替わる小節を知らせる', async () => {
  const { flow, log } = make();
  flow.evaluate();
  await flow.play();
  flow.evaluate();
  flow.evaluate('now');
  flow.evaluate('now', true);
  assert.deepEqual(log.said, ['', '', 'Applies from bar 5', 'Applied', '']);
  assert.deepEqual(log.swapped, ['bar', 'bar', 'now', 'now']);
});

test('画面の操作は、書きかけを待たせたまま、その分だけを鳴らす', () => {
  const { flow, work, write, page, log } = make();
  flow.evaluate();
  write(page.main.length, page.main.length, '\nc: x | sd');
  flow.amend(mute);
  assert.equal(work.applied, `-${SRC}`);
  assert.equal(page.main, `-${SRC}\nc: x | sd`);
  assert.deepEqual([...flow.program.tracks.keys()], ['a', 'b']);
  assert.ok(work.waiting);
  assert.match(log.said.at(-1) ?? '', /still wait for Apply/);
});

test('書きかけがなければ、画面の操作はそのまま反映する', () => {
  const { flow, work, page } = make();
  flow.evaluate();
  flow.amend(mute);
  assert.equal(page.main, `-${SRC}`);
  assert.ok(!work.waiting);
  flow.amend(() => null);
  assert.equal(page.main, `-${SRC}`);
});

test('光る場所は、反映した後に打った文字の分だけずれる', () => {
  const { flow, write, lit: isLit } = make();
  flow.evaluate();
  assert.deepEqual(isLit(), ['0']);
  write(0, 0, '# head\n');
  assert.deepEqual(isLit(), ['0']);
  write(7 + SRC.indexOf('0'), 8 + SRC.indexOf('0'), '');
  assert.deepEqual(isLit(), []);
});

test('試聴している間も、光る場所は今の文字に合う', () => {
  const { flow, write, lit: isLit } = make();
  flow.evaluate();
  write(0, 0, '# head\n');
  flow.perform(SRC);
  assert.deepEqual(isLit(), ['0']);
});

test('準備を待つ間に何度押しても始まるのは一度', async () => {
  const { flow, log, player } = make();
  flow.evaluate();
  const old = flow.program;
  const both = [flow.play(), flow.play()];
  flow.evaluate();
  await Promise.all(both);
  assert.equal(log.opened, 2);
  assert.deepEqual(log.started, [flow.program]);
  assert.notEqual(flow.program, old);
  await flow.play();
  assert.equal(player.playing, false);
});

test('もう鳴らない曲の、光る場所は追わない', async () => {
  const { flow, write, lit: isLit } = make();
  flow.evaluate();
  const first = flow.program;
  flow.evaluate();
  const second = flow.program;
  write(0, 0, '# head\n');
  assert.notDeepEqual(isLit(first), ['0']);
  assert.deepEqual(isLit(second), ['0']);
  await flow.play();
  write(0, 0, '# more\n');
  assert.notDeepEqual(isLit(second), ['0']);
});

test('音声を用意できなければ知らせ、もう一度押せば鳴る', async () => {
  const { flow, log } = make();
  log.open = () => Promise.reject(new Error('no device'));
  await flow.play();
  assert.equal(log.said.at(-1), 'Could not start audio: no device');
  assert.equal(log.started.length, 0);
  log.open = () => Promise.resolve();
  await flow.play();
  assert.equal(log.started.length, 1);
});
