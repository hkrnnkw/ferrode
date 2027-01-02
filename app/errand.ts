// AI への使い。一度の頼みにつき一つ作る。流れてくる答えから案を拾って順に渡し、終わり方を見分ける。画面のことは知らない。

import { type Checked, type Order, type Take, TAKES, buildPrompt, readTakes } from './ask.ts';
import { type Sample, toFault } from './service.ts';

/** 頼みを渡して、答えの文字を受け取る口。文面は、受け取った側が組み立てる */
export type Ask = (order: Order, options: Parameters<Sample>[1]) => ReturnType<Sample>;
/** 文面を受け取る AI を、頼みを渡せる口にする */
export const makeAsk =
  (sample: Sample): Ask =>
  (order, options) =>
    sample(buildPrompt(order), options);

/** 終わり方。lost は、もう頼めない */
export type Outcome = { kind: 'done' } | { kind: 'lost' | 'failed'; why: string };

interface Hands {
  /** 曲の中で確かめる。使えない案なら null */
  check: (take: Omit<Take, 'name'>) => Checked | null;
  /** もう置く所がないか */
  isFull: () => boolean;
  /** 案を一つ受け取る。前の案を置き終えてから呼ぶ */
  place: (take: Checked) => Promise<void>;
}

export class Errand {
  private readonly ctl = new AbortController();
  private over = false;

  /** まだ答えを待っているか。止めた後や終わった後に届いたものは、捨てる */
  get live(): boolean {
    return !this.over && !this.ctl.signal.aborted;
  }
  stop(): void {
    this.ctl.abort();
  }

  /** 頼んで、終わるまで待つ。途中で止めたら null */
  async run(ask: Ask, order: Order, { check, isFull, place }: Hands): Promise<Outcome | null> {
    /** もう調べた案の数だけ並ぶ */
    const read: unknown[] = [];
    /** 案を置く仕事。前のものが終わってから次を始める */
    const jobs: Promise<void>[] = [Promise.resolve()];
    const seen = new Set<string>();
    const take = (text: string, done: boolean) => {
      if (!this.live) return;
      for (const raw of readTakes(text, done).slice(read.length)) {
        if (isFull()) break;
        read.push(raw);
        const t = check(raw);
        if (!t || seen.has(t.key) || seen.size >= TAKES) continue;
        seen.add(t.key);
        jobs.push(jobs[jobs.length - 1].then(() => place(t)).catch(e => console.warn(e)));
      }
    };
    try {
      const { text } = await ask(order, {
        signal: this.ctl.signal,
        onText: ({ text }) => take(text, false),
      });
      take(text, true);
      await jobs.at(-1);
      return this.live ? { kind: 'done' } : null;
    } catch (e) {
      if (!this.live) return null;
      const { code, message } = toFault(e);
      return { kind: code === 'rejected' ? 'lost' : 'failed', why: message };
    } finally {
      this.over = true;
    }
  }
}
