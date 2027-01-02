import { test } from 'node:test';
import assert from 'node:assert/strict';
import { type Checked, checkTake } from '../app/ask.ts';
import { type Sample, Fault } from '../app/service.ts';
import { Errand, makeAsk } from '../app/errand.ts';

const SRC = 'a: 0 3 | acid';
const makeRow = (code: string) => `${JSON.stringify({ note: code, code })}\n`;
/** 一行ずつ返す AI */
const says =
  (...rows: string[]): Sample =>
  async (_, { onText }) => {
    let text = '';
    for (const r of rows) {
      text += r;
      onText({ text });
      await new Promise(r => setTimeout(r));
    }
    return { text };
  };
const fails =
  (e: unknown): Sample =>
  async () => {
    throw e;
  };
const run = async (sample: Sample, place: (t: Checked, e: Errand) => void | Promise<void> = () => {}, room = 9) => {
  const errand = new Errand();
  const got: string[] = [];
  const end = await errand.run(
    makeAsk(sample),
    { src: SRC, name: 'a', wish: 'Vary it' },
    {
      check: t => checkTake(SRC, t, { name: 'a' }),
      isFull: () => got.length >= room,
      place: async t => {
        await place(t, errand);
        if (errand.live) got.push(t.code);
      },
    },
  );
  return { end, got, live: errand.live };
};
const [A, B, C, D, E] = [1, 2, 4, 5, 6].map(n => `a: 0 ${n} | acid`);

test('使える案だけを、届いた順に一つずつ渡す', async () => {
  let now = 0;
  const { end, got, live } = await run(says(makeRow(A), makeRow('a: 0 | nope'), makeRow(A), makeRow(B)), async () => {
    assert.equal(++now, 1, '前の案を置き終えてから');
    await new Promise(r => setTimeout(r, 5));
    now--;
  });
  assert.deepEqual([end, got, live], [{ kind: 'done' }, [A, B], false]);
});
test('多く届いても、四つまで。置く所がなくなれば、それより前に止める', async () => {
  assert.deepEqual((await run(says(...[A, B, C, D, E].map(makeRow)))).got, [A, B, C, D]);
  assert.deepEqual((await run(says(...[A, B, C].map(makeRow)), undefined, 1)).got, [A]);
});
test('止めた後に届いた案は捨て、終わり方も伝えない', async () => {
  const { end, got } = await run(says(makeRow(A), makeRow(B), makeRow(C)), (t, e) => {
    if (t.code === B) e.stop();
  });
  assert.deepEqual([end, got], [null, [A]]);
});
test('一つの案を置けなくても、次へ進む', async t => {
  t.mock.method(console, 'warn', () => {});
  const { end, got } = await run(says(makeRow(A), makeRow(B)), t => {
    if (t.code === A) throw new Error('x');
  });
  assert.deepEqual([end, got], [{ kind: 'done' }, [B]]);
});
test('終わり方を見分ける', async () => {
  const getEnd = async (e: unknown) => (await run(fails(e))).end;
  assert.deepEqual(await getEnd(new Fault('rejected')), { kind: 'lost', why: 'The API key was not accepted' });
  assert.deepEqual(await getEnd(new Fault('busy')), { kind: 'failed', why: new Fault('busy').message });
  for (const e of [new TypeError('x'), 'x', undefined])
    assert.deepEqual(await getEnd(e), { kind: 'failed', why: 'The AI could not finish. Try again' });
});
