// Claude への使い。一度の頼みにつき一つ作る。流れてくる答えから案を拾って順に渡し、終わり方を見分ける。画面のことは知らない。

import { type Checked, type Order, type Take, TAKES, prompt, readTakes } from './ask.ts';
import { type Sample, codeOf } from './claude.ts';

// Claude に頼めないと分かる理由と、もう一度頼めるしくじりの伝え方
const LOST = new Set(['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed']);
const FAILED: Record<string, string> = {
  rate_limited: 'Claude is busy or your usage limit is reached. Try again later',
  session_expired: 'Sign in to Claude again, then retry',
};

/** 終わり方。lost は、このページでは Claude に頼めない。cancelled は、こちらが止めていないのに取り消された */
export type Outcome = { kind: 'done' | 'cancelled' } | { kind: 'lost' | 'failed'; why: string };

interface Hands {
  /** 曲の中で確かめる。使えない案なら null */
  check: (take: Omit<Take, 'name'>) => Checked | null;
  /** もう置く所がないか */
  full: () => boolean;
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
  async run(sample: Sample, order: Order, { check, full, place }: Hands): Promise<Outcome | null> {
    /** もう調べた案の数だけ並ぶ */
    const read: unknown[] = [];
    /** 案を置く仕事。前のものが終わってから次を始める */
    const jobs: Promise<void>[] = [Promise.resolve()];
    const seen = new Set<string>();
    const take = (text: string, done: boolean) => {
      if (!this.live) return;
      for (const raw of readTakes(text, done).slice(read.length)) {
        if (full()) break;
        read.push(raw);
        const t = check(raw);
        if (!t || seen.has(t.key) || seen.size >= TAKES) continue;
        seen.add(t.key);
        jobs.push(jobs[jobs.length - 1].then(() => place(t)).catch(e => console.warn(e)));
      }
    };
    try {
      const { text } = await sample(prompt(order), {
        cache: false,
        signal: this.ctl.signal,
        onText: ({ text }) => take(text, false),
      });
      take(text, true);
      await jobs.at(-1);
      return this.live ? { kind: 'done' } : null;
    } catch (e) {
      if (!this.live) return null;
      const code = codeOf(e) ?? '';
      if (code === 'cancelled') return { kind: 'cancelled' };
      if (LOST.has(code)) return { kind: 'lost', why: 'Claude is not available on this page' };
      return {
        kind: 'failed',
        why: Object.hasOwn(FAILED, code) ? FAILED[code] : 'Claude could not finish. Try again',
      };
    } finally {
      this.over = true;
    }
  }
}
