// アプリが貸す AI。自分の API キーをつないでいない人のためのもの。公開先の edge/worker.ts が答える。
// 文面は向こうで組み立てるので、送るのは頼みの中身だけ。画面のことは知らない。

import type { Order } from './ask.ts';
import type { Ask } from './errand.ts';
import { Fault, gather, read } from './service.ts';

export const LENT = '/api/takes';
/** 断られた訳。spent は全員分の一日の枠、yours は一人分の枠を使い切った。big は曲が長すぎる */
export type Denied = 'spent' | 'yours' | 'big' | 'busy' | 'failed';
const DENIED: Record<Denied, true> = { spent: true, yours: true, big: true, busy: true, failed: true };
/** 送る形。Map は JSON にできないので、並びにする */
export type Errands = Omit<Order, 'files'> & { files: [path: string, text: string][] };

/** 貸してもらえるモデルの名前。ここが貸していなければ null */
export async function fetchOffered(): Promise<string | null> {
  try {
    const r = await fetch(LENT);
    // 公開先は、ないページにも index.html を返すことがある。その時は JSON として読めない
    const { model } = (r.ok ? await r.json() : {}) as { model?: unknown };
    return typeof model === 'string' ? model : null;
  } catch {
    return null;
  }
}

async function readDenied(r: Response): Promise<Fault> {
  const { error } = (await r.json().catch(() => ({}))) as { error?: unknown };
  return new Fault(typeof error === 'string' && Object.hasOwn(DENIED, error) ? (error as Denied) : 'failed');
}

/** 借りた AI に頼む */
export const askLent: Ask = async ({ files, ...rest }, { signal, onText }) => {
  const body: Errands = { ...rest, files: [...(files ?? [])] };
  const r = await fetch(LENT, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  }).catch((e: unknown) => {
    throw signal.aborted ? e : new Fault('unreachable');
  });
  if (!r.ok) throw await readDenied(r);
  const said = await gather(read(r, 'chat'), onText);
  if (!said.text) throw new Fault('failed'); // 何も読めなかったのを、使えない案が届いたことにしない
  return said;
};
