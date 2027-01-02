import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../src/lang/assist.ts';
import { follow, findLine, placeTake, splice } from '../app/ask.ts';
import { type Box, makeFrame, measureSpan, settleAt } from '../app/orbit.ts';
import { Pull } from '../app/pull.ts';

const SRC = 'a: 0 3 5 7 | acid\nb: x x | bd';
const TAKES = ['a: 7 5 3 0 | acid', 'a: 0 0 0 0 | pluck', 'a: 0 . 5 . | keys', 'a: 9 | pad'];
const frame = makeFrame(1200, 700);

/** 曲と、そのトラックを引く磁石。codes を案として周りに置く */
const make = (name: string | null, codes: string[]) => {
  const song = { src: SRC };
  const pull = new Pull({
    getBase: () => song.src,
    getFiles: () => new Map(),
    findLine: n => findLine(song.src, n),
    getPlayback: () => ({ program: analyze(song.src, null).program, pos: 0, live: false }),
  });
  pull.start(name, '', null);
  for (const code of codes) {
    const t = pull.check({ note: code, code });
    assert.ok(t, code);
    assert.ok(pull.add(t, { count: 4, bright: 0.2 }));
  }
  pull.arrange(frame);
  /** 画面の Keep と同じ順に進める */
  const keep = (most = 4) => {
    const take = { name: pull.track ?? '', code: pull.text };
    const before = { code: pull.lineNow ?? '', note: 'Before', program: analyze(song.src, null).program };
    song.src = splice(song.src, placeTake(song.src, take, pull.where));
    pull.cleanUpKept(before, most);
    pull.center();
    pull.rebase();
    pull.arrange(frame);
  };
  const moveTo = (i: number, k = 1) => pull.move(frame, pull.takes[i].x * k, pull.takes[i].y * k);
  return { song, pull, keep, moveTo };
};

test('中央では曲のまま。案に重ねれば、案そのものになる', () => {
  const { pull, moveTo } = make('a', TAKES);
  assert.deepEqual([pull.moved, pull.text], [false, 'a: 0 3 5 7 | acid']);
  for (const [i, code] of TAKES.entries()) {
    assert.ok(moveTo(i), code);
    assert.deepEqual([pull.top, pull.nearest, pull.text], [1, i, code]);
  }
  assert.ok(!moveTo(3), '同じ所なら、音は変わらない');
  assert.ok(pull.center());
  assert.deepEqual([pull.moved, pull.text, pull.center()], [false, 'a: 0 3 5 7 | acid', false]);
});
test('途中まで寄せると、その割合が文に残り、聞こえる形もその文から決まる', () => {
  const { pull, moveTo } = make('a', [TAKES[1]]);
  moveTo(0, 0.6);
  assert.ok(pull.top > 0.1 && pull.top < 1);
  assert.match(pull.text, new RegExp(`toward ${pull.top} \\(`));
  moveTo(0);
  assert.equal(pull.getSound(0).length, 8); // 円の一周は 2 小節
  assert.notDeepEqual(pull.getSound(0), pull.getBefore(0));
});
test('案がなくても、端まで引けば明るさと音の数が最大になり、外へは出ない', () => {
  const { pull } = make('a', []);
  const [x, y] = measureSpan(frame);
  pull.move(frame, x, -y);
  assert.deepEqual(pull.force, [1, 1]);
  assert.match(pull.text, /\| density 1 \| tilt 1$/);
  pull.move(frame, 1e4, 1e4);
  assert.deepEqual(
    [pull.p, pull.force],
    [
      [560, 310],
      [1, -1],
    ],
  );
});
test('Keep の後は、前の形が磁石として残り、そこへ引けば元に戻る', () => {
  const { song, pull, keep, moveTo } = make('a', TAKES);
  moveTo(0);
  keep();
  assert.equal(song.src, 'a: 7 5 3 0 | acid\nb: x x | bd');
  assert.deepEqual(
    pull.takes.map(t => [t.code, !!t.old]),
    [...TAKES.slice(1).map(c => [c, false]), ['a: 0 3 5 7 | acid', true]],
  );
  moveTo(3);
  keep();
  assert.equal(song.src, SRC);
});
test('狭い画面では、遠かった案から外す', () => {
  const { pull, keep, moveTo } = make('a', TAKES);
  moveTo(0);
  keep(1);
  assert.equal(pull.takes.length, 2);
});
test('新しいパートは、残すとそのトラックの変奏になる', () => {
  const { song, pull, keep, moveTo } = make(null, ['c: 0 | pad']);
  moveTo(0);
  assert.equal(pull.track, 'c');
  keep();
  assert.deepEqual([pull.name, pull.takes, pull.asked], ['c', [], null]);
  assert.match(song.src, /^c: 0 \| pad$/m);
});
test('曲が変われば、同じになった案を外す。トラックが消えたことも分かる', () => {
  const { song, pull } = make('a', TAKES);
  song.src = SRC.replace('a: 0 3 5 7 | acid', TAKES[0]);
  assert.ok(pull.rebase(), '測り直しが要る');
  assert.deepEqual(
    pull.takes.map(t => t.code),
    TAKES.slice(1),
  );
  assert.ok(!pull.rebase());
  assert.ok(!pull.unread);
  song.src = 'b: x x | bd';
  assert.ok(pull.unread);
});
test('低い舞台でも、案は上下にはみ出さず、中央の円にも互いにも重ならない', () => {
  const notes = ['rolling sixteenths, octave jumps', 'climbing phrygian riff', 'three-three-two', '低く、間を空けて'];
  for (const [w, h] of [
    [1280, 560],
    [1280, 318],
    [1280, 200],
    [900, 270],
    [700, 200],
    [699, 240],
    [390, 420],
    // 最低の高さ(app/style/magnet.css の --stage)
    [390, 240],
    [320, 240],
  ]) {
    const [, room] = measureSpan(makeFrame(w, h));
    assert.ok(room <= h / 2 - 40, `${w}×${h}: 円を上下の端まで引ける`);
    assert.ok(makeFrame(w, h).R <= h / 2 - 46, `${w}×${h}: 中央の円が、上下の言葉にかからない`);
    for (const start of [-1.5, 0, 0.8, 3]) {
      const f = makeFrame(w, h);
      const at = `${w}×${h} で ${start} から`;
      const done: Box[] = [];
      const spots = notes.map((note, i) => {
        const { x, y, boxes } = settleAt(f, { want: start + i * 1.5, reach: 0.5, note }, done);
        done.push(...boxes);
        return [x, y];
      });
      for (const [left, top, right, bottom] of done) {
        assert.ok(top >= -h / 2 - 1 && bottom <= h / 2 + 1, `${at}: 上下 ${top} ${bottom}`);
        assert.ok(left >= -w / 2 - 1 && right <= w / 2 + 1, `${at}: 左右 ${left} ${right}`);
      }
      for (const [i, [x, y]] of spots.entries()) {
        assert.ok(Math.hypot(x, y) > f.R + f.r, `${at}: 中央の円と重なる`);
        for (const [X, Y] of spots.slice(i + 1))
          assert.ok(Math.hypot(x - X, y - Y) > f.r * 2, `${at}: 案どうしが重なる`);
      }
    }
  }
});
test('舞台の大きさが変わっても、円は同じ割合の所にいて、外へ出ない', () => {
  const { pull } = make('a', []);
  const [x, y] = measureSpan(frame);
  pull.move(frame, x * 0.5, -y);
  const low = makeFrame(1200, 200);
  pull.refit(frame, low);
  const [px, py] = pull.p;
  assert.ok(py < 0 && py >= -60, `舞台の中: ${py}`);
  assert.deepEqual(pull.force, [0.5, 1]);
  pull.move(low, px, py);
  assert.deepEqual(pull.force, [0.5, 1], 'つかみ直しても、音は同じ');
});
test('注釈の後に入れる場所は、ほかの行が増えても減っても付いていく', () => {
  const was = '# pad\na: 0 | acid\n# pad\nb: x | bd';
  const second = was.lastIndexOf('# pad') + 5;
  const followAt = (now: string, from = second) => {
    const to = follow(was, now, from);
    return to === null ? null : `${now.slice(0, to)}@`;
  };
  assert.equal(followAt(was), '# pad\na: 0 | acid\n# pad@');
  assert.equal(followAt(`# new\n${was}\n# end`), '# new\n# pad\na: 0 | acid\n# pad@');
  assert.equal(followAt(`# new\n${was}`, 5), '# new\n# pad@');
  assert.equal(followAt('# pad\nb: x | bd'), null, '二つ目がなくなった');
  assert.equal(followAt('# pad, slow\na: 0 | acid\n# pad, slow'), null, '書き直した');
  assert.equal(followAt('', 5), null);

  const { song, pull } = make(null, []);
  song.src = `# pad\n${SRC}`;
  pull.start(null, 'pad', 5);
  song.src = `# night song\n\n${song.src}`;
  pull.rebase();
  assert.equal(
    splice(song.src, placeTake(song.src, { name: 'c', code: 'c: 0 | pad' }, pull.where)),
    `# night song\n\n# pad\nc: 0 | pad\n${SRC}`,
  );
});
test('舞台の大きさが変わって案が動けば、重ねた円も付いていく。つかんでいる間は動かさない', () => {
  const { pull, moveTo } = make('a', TAKES);
  const getGap = () => [pull.p[0] - pull.takes[1].x, pull.p[1] - pull.takes[1].y].map(Math.round);
  moveTo(1);
  pull.move(frame, pull.p[0] + 6, pull.p[1]);
  const [x] = pull.p;
  const small = makeFrame(390, 420);
  pull.arrange(small, true);
  assert.equal(pull.p[0], x);
  pull.arrange(frame, true);
  pull.arrange(small);
  assert.notEqual(pull.p[0], x);
  assert.deepEqual([pull.top, getGap()], [1, [6, 0]]);

  // 端に重ねた円は、舞台と一緒に案が小さくなっても、外れない
  pull.arrange(frame);
  pull.move(frame, pull.takes[1].x + frame.r * 0.5, pull.takes[1].y);
  assert.equal(pull.top, 1);
  pull.arrange(small);
  pull.move(small, pull.p[0] + 0.5, pull.p[1]);
  assert.equal(pull.top, 1);
});
test('舞台を出す前に案を選んでも、その案の音になり、置き場所が決まれば円も重なる', () => {
  const { pull } = make(null, []);
  for (const code of ['c: 0 | pad', 'd: 0 3 | bell']) {
    const t = pull.check({ note: code, code });
    assert.ok(t && pull.add(t, { count: 4, bright: 0.2 }));
  }
  pull.choose(1);
  assert.deepEqual([pull.near, pull.track, pull.text], [[0, 1], 'd', 'd: 0 3 | bell']);
  pull.arrange(frame);
  assert.deepEqual(pull.p, [pull.takes[1].x, pull.takes[1].y]);
  assert.ok(Math.hypot(...pull.p) > 0);
  pull.choose(0);
  assert.deepEqual([pull.near, pull.track], [[1, 0], 'c']);
  assert.ok(pull.center());
  assert.ok(!pull.moved);
});
test('中央に置いた案は、まだ曲になくても、トラックのように引ける。戻せば元の一覧になる', () => {
  const { song, pull, keep } = make(null, ['c: 0 3 5 7 | acid', 'd: 0 3 | bell', 'e: 0 | pad']);
  const list = pull.takes.map(t => t.code);
  pull.plant();
  assert.equal(pull.name, null, '選んでいなければ、何もしない');
  pull.choose(0);
  pull.plant();
  pull.arrange(frame);
  assert.deepEqual([pull.name, pull.adding, pull.moved, pull.differs], ['c', true, false, true]);
  assert.equal(pull.text, 'c: 0 3 5 7 | acid');
  assert.deepEqual(
    pull.takes.map(t => t.code),
    ['c: 0 3 | bell', 'c: 0 | pad'],
  );
  assert.match(pull.base, /^c: 0 3 5 7 \| acid$/m);
  assert.equal(song.src, SRC);
  const [x] = measureSpan(frame);
  pull.move(frame, x, 0);
  assert.match(pull.text, /^c: 0 3 5 7 \| acid\s+\| tilt [\d.]+/);
  assert.equal(pull.choices.at, 0);

  pull.uproot();
  assert.deepEqual([pull.name, pull.near, pull.takes.map(t => t.code)], [null, [1, 0, 0], list]);

  pull.plant();
  pull.arrange(frame);
  pull.move(frame, x, 0);
  keep();
  assert.match(song.src, /^c: 0 3 5 7 \| acid\s+\| tilt [\d.]+/m);
  assert.deepEqual([pull.name, pull.adding, pull.differs], ['c', false, false]);
  assert.equal(pull.takes.at(-1)?.code, 'c: 0 3 5 7 | acid', '引く前の形へ戻れる');
});

test('新しいパートの案は、残す前に書き直せる。鳴らせない文なら、理由を返して何も変えない', () => {
  const { song, pull, keep } = make(null, ['c: 0 3 5 7 | acid', 'd: 0 3 | bell', 'e: 0 | pad']);
  assert.equal(pull.edit(''), 'Keep this to one track, like hook: 0 3 5 | pluck');
  pull.choose(1);
  assert.equal(pull.edit('a: 0 | bell'), '"a" is already in the tune. Use another name');
  assert.equal(pull.edit('d: . | bell'), 'This line makes no sound yet');
  assert.ok(pull.edit('d: 0 3 | nosuch'));
  assert.equal(pull.text, 'd: 0 3 | bell');
  assert.equal(pull.edit('d: 0 3 5 | bell'), null);
  assert.deepEqual([pull.text, pull.near, pull.track], ['d: 0 3 5 | bell', [0, 0, 1, 0], 'd']);
  assert.equal(pull.takes[1].code, 'd: 0 3 | bell', '元の案は隣に残る');

  pull.plant();
  pull.arrange(frame);
  const [x] = measureSpan(frame);
  pull.move(frame, x, 0);
  const pulled = pull.text;
  assert.equal(pull.edit(`${pulled.replace('d:', 'f:')} | gain 0.5`), null);
  assert.deepEqual([pull.name, pull.moved, pull.differs], ['f', false, true], '引いた分も文に入り、中央に戻る');
  assert.match(pull.text, /^f: 0 3 5 \| bell\s+\| tilt [\d.]+[^]* \| gain 0\.5$/);
  assert.ok(pull.takes.every(t => t.name === 'f'));
  assert.equal(pull.choices.takes.length, 4, '手で直した案は、増やさずに替える');
  assert.equal(pull.choices.at, 2);
  assert.equal(song.src, SRC);
  keep();
  assert.match(song.src, /^f: 0 3 5 \| bell\s+\| tilt [\d.]+[^]* \| gain 0\.5$/m);
});

test('曲にあるトラックも、残す前に書き直せる。書いた文が中央に来て、そこから引ける', () => {
  const { song, pull, keep } = make('a', ['a: 0 3 | bell', 'a: 0 | pad']);
  const [x] = measureSpan(frame);
  pull.move(frame, x, 0);
  const pulled = pull.text;
  assert.equal(pull.edit('z: 0 | acid'), 'Keep the name a here. You can rename the track in the code');
  assert.equal(pull.edit('a: . | acid'), 'This line makes no sound yet');
  assert.equal(pull.text, pulled, '鳴らせない文では何も変わらない');
  assert.equal(pull.edit(`${pulled} | gain 0.5`), null);
  assert.deepEqual([pull.name, pull.adding, pull.seeded, pull.moved, pull.differs], ['a', false, true, false, true]);
  assert.equal(pull.text, `${pulled} | gain 0.5`);
  assert.equal(pull.takes.length, 2, '周りの案は残る');
  assert.equal(song.src, SRC);

  pull.uproot();
  const own = findLine(SRC, 'a') ?? '';
  assert.deepEqual([pull.differs, pull.lineNow], [false, own], '外せば曲の文に戻る');
  assert.equal(pull.edit(own), null);
  assert.equal(pull.back, true, '曲の文と同じ');
  assert.equal(pull.edit(`${own} | gain 0.4`), null);
  assert.equal(pull.back, false);
  keep();
  assert.ok(song.src.includes(`${own} | gain 0.4`));
  assert.deepEqual([pull.seeded, pull.differs], [false, false]);
});

test('手で書いた文は、曲のほかの所が変わっても持ち越す。その文が変わっていれば、しまう', () => {
  const { song, pull } = make('a', ['a: 0 3 | bell']);
  pull.edit('a: 0 3 5 | acid | gain 0.4');
  song.src = SRC.replace('b: x x', 'b: x x x');
  assert.equal(pull.carry(false), true);
  pull.rebase();
  assert.equal(pull.text, 'a: 0 3 5 | acid | gain 0.4');
  song.src = song.src.replace('a: 0 3 5 7', 'a: 0 3');
  assert.equal(pull.carry(false), false);

  const pulled = make('a', ['a: 0 3 | bell']);
  pulled.moveTo(0);
  assert.equal(pulled.pull.carry(false), null, '手で書いていなければ、これまでどおり曲の音に戻る');

  const part = make(null, ['c: 0 3 | bell', 'd: 0 | pad']);
  part.pull.choose(0);
  part.pull.edit('c: 0 3 5 | bell');
  part.song.src = `${SRC}\n\ne: 0 | pluck`;
  assert.equal(part.pull.carry(false), true);
  part.pull.rebase();
  assert.deepEqual([part.pull.text, part.pull.takes.length], ['c: 0 3 5 | bell', 3]);
});

test('新しいパートの案は、同じ名前のトラックを自分で書いたら外れる', () => {
  const { song, pull } = make(null, ['c: 0 3 | bell', 'd: 0 | pad']);
  song.src = `${SRC}\nc: 0 0 | bell`;
  pull.rebase();
  assert.deepEqual(
    pull.takes.map(t => t.name),
    ['d'],
  );
});

test('手で書いた文の後ろの注釈は残す。前の注釈は、後ろへ書くように知らせる', () => {
  const { song, pull, keep } = make('a', []);
  assert.equal(pull.edit('# memo\na: 0 3 | acid'), 'Put notes after the line here, not above it');
  assert.equal(pull.edit('a: 0 3 | acid # memo'), null);
  keep();
  assert.match(song.src, /^a: 0 3 \| acid # memo$/m);
  assert.match(song.src, /^b: x x \| bd$/m);
});
