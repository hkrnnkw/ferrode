// 公開先(Cloudflare Pages)で動く口。アプリが貸す AI に、訪れた人の頼みを渡す。組み立てると dist/_worker.js から呼ばれる。
//
// 無料枠の中だけで貸す。全員分の枠は Cloudflare の Free プランが止め、一人分はここで数える。
// AI と TALLY の両方がつながっていなければ貸さない。
// ログインした開発者(access.ts)だけは、一人分を数えない。全員分の枠と、曲の長さの上限は同じ

import { type Order, TAKES, buildPrompt } from '../app/ask.ts';
import { type Denied, type Errands, LENT } from '../app/lent.ts';
import { type Gate, isKnown } from './access.ts';

/** 開発者がログインに開くアドレス。公開先では、ここだけを Access で守る */
export const DOOR = '/api/dev';
const MODEL = 'gpt-oss-120b';
/** 一人が一日に頼める回数 */
export const DAILY = 10;
/** 曲と、取り込んでいるファイルの文字の数。長い曲が一度で枠を使い切らないように */
export const LONGEST = 24_000;
/** 答えの長さの上限。考える分も入る */
const MOST = 4000;
const DAY = 86_400;
/** 同じ欄に続けて書けるのは 1 秒に 1 度(ミリ秒) */
const REST = 1200;

interface Env extends Gate {
  AI?: { run(model: string, input: object): Promise<ReadableStream<Uint8Array<ArrayBuffer>>> };
  /** 一人ずつの回数 */
  TALLY?: {
    get(key: string): Promise<string | null>;
    put(key: string, value: string, o: { expirationTtl: number }): Promise<void>;
  };
}

/** 答えを返した後も、仕事を続けさせる口 */
interface After {
  waitUntil(job: Promise<unknown>): void;
}

const HEADERS = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
const STATUS: Record<Denied, number> = { spent: 429, yours: 429, big: 413, busy: 503, failed: 502 };
const deny = (error: Denied): Response => Response.json({ error }, { status: STATUS[error], headers: HEADERS });
const makePlain = (status: number): Response => new Response(null, { status, headers: HEADERS });

const isText = (v: unknown, most: number): v is string => typeof v === 'string' && v.length <= most;
const isOptionalText = (v: unknown, most: number): v is string | null | undefined => v == null || isText(v, most);
/** 届いたものを確かめて、頼みにする。画面が送る形でなければ null */
function parseOrder(body: unknown): Order | null {
  const { src, files, name, wish, brief, scene, notes } = (body ?? {}) as Partial<Record<keyof Errands, unknown>>;
  if (typeof src !== 'string' || !Array.isArray(files)) return null;
  const pairs = files.filter(
    (f: unknown): f is [string, string] => Array.isArray(f) && f.length === 2 && f.every(s => typeof s === 'string'),
  );
  if (pairs.length !== files.length) return null;
  if (
    !isOptionalText(name, 100) ||
    !isOptionalText(scene, 100) ||
    !isOptionalText(wish, 1000) ||
    !isOptionalText(brief, 300)
  )
    return null;
  return {
    src,
    files: new Map(pairs),
    name,
    scene,
    wish: wish ?? undefined,
    brief: brief ?? undefined,
    notes: notes === 'Japanese' ? 'Japanese' : 'English',
    count: TAKES + 1,
  };
}
const measureSize = ({ src, files }: Order): number =>
  [...(files ?? [])].reduce((n, [path, text]) => n + path.length + text.length, src.length);

/** 同じ人を見分けるもの。IPv6 は、一軒にまとめて配られる前半だけを見る */
export function getHome(ip: string): string {
  if (!ip.includes(':')) return ip;
  const [head, tail] = ip.split('::');
  const a = head.split(':');
  const b = tail === undefined ? [] : tail.split(':');
  const full = tail === undefined ? a : [...a, ...Array<string>(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b];
  return full
    .slice(0, 4)
    .map(s => parseInt(s || '0', 16).toString(16))
    .join(':');
}
/**
 * その日の、その人の欄の名前。IP アドレスは、そのままでは残さない。ただし、控えを読める人なら総当たりで割り出せるので、2 日で消す。
 * 日付は無料枠と同じく UTC で変わる
 */
async function getPage(r: Request): Promise<string> {
  const day = new Date().toISOString().slice(0, 10);
  const who = new TextEncoder().encode(`${day} ${getHome(r.headers.get('cf-connecting-ip') ?? '')}`);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', who));
  return `${day}:${[...hash.slice(0, 16)].map(b => b.toString(16).padStart(2, '0')).join('')}`;
}

/** 数えた 1 回を戻す */
async function giveBack(tally: NonNullable<Env['TALLY']>, page: string): Promise<void> {
  await new Promise(r => setTimeout(r, REST));
  const used = Number((await tally.get(page)) ?? 0);
  if (used > 0) await tally.put(page, String(used - 1), { expirationTtl: 2 * DAY });
}

/** Workers AI のしくじり。3036 と 4006 は、一日の無料枠を使い切ったとき */
const getReason = (e: unknown): Denied => {
  const said = String((e as Error | null)?.message ?? e);
  if (/\b(3036|4006)\b|neurons/i.test(said)) return 'spent';
  return /\b(3040|429)\b|capacity|rate limit/i.test(said) ? 'busy' : 'failed';
};

/** 一人分の回数を数える。使い切っていれば null。返すのは、数えた 1 回を戻す口 */
async function count(r: Request, tally: NonNullable<Env['TALLY']>): Promise<(() => Promise<void>) | null> {
  const page = await getPage(r);
  const used = Number((await tally.get(page)) ?? 0);
  if (used >= DAILY) return null;
  // 先に数える。まとめて送られても、同じ欄に続けて書けるのは 1 秒に 1 度なので、AI に届く前に断れる
  await tally.put(page, String(used + 1), { expirationTtl: 2 * DAY });
  return () => giveBack(tally, page);
}

async function take(
  r: Request,
  ai: NonNullable<Env['AI']>,
  tally: NonNullable<Env['TALLY']>,
  gate: Gate,
  after: After,
): Promise<Response> {
  // ほかのサイトのページからは使わせない
  if (r.headers.get('origin') !== new URL(r.url).origin) return makePlain(403);
  // 字数の上限を超えるものは、読み込む前に断る。UTF-8 では 1 字が 3 バイトまで
  if (Number(r.headers.get('content-length') ?? 0) > LONGEST * 4) return deny('big');
  const order = parseOrder(await r.json().catch(() => null));
  if (!order) return makePlain(400);
  if (measureSize(order) > LONGEST) return deny('big');
  try {
    const undo = (await isKnown(r, gate)) ? async () => {} : await count(r, tally);
    if (!undo) return deny('yours');
    const answer = await ai
      .run(`@cf/openai/${MODEL}`, {
        messages: [{ role: 'user', content: buildPrompt(order) }],
        stream: true,
        max_tokens: MOST,
        reasoning_effort: 'low', // 考える長さも枠を使う
      })
      .catch((e: unknown) => {
        // 答えられなかった分は、その人の回数に入れない。全員分の枠が切れた後は、頼み直しても同じなので戻さない
        if (getReason(e) !== 'spent') after.waitUntil(undo().catch((e: unknown) => console.error(e)));
        throw e;
      });
    return new Response(answer, { headers: { ...HEADERS, 'content-type': 'text/event-stream' } });
  } catch (e) {
    console.error(e);
    return deny(getReason(e));
  }
}

/** ログインを済ませた人をアプリへ送る。403 なら、Access の鍵を一時的に取れないか、Access と設定のどちらかが合っていない */
const enter = async (r: Request, gate: Gate): Promise<Response> =>
  (await isKnown(r, gate))
    ? new Response(null, { status: 302, headers: { ...HEADERS, location: '/' } })
    : makePlain(403);

export default {
  async fetch(r: Request, { AI, TALLY, ...gate }: Env, after: After): Promise<Response> {
    const { pathname } = new URL(r.url);
    if (pathname === DOOR) return enter(r, gate);
    if (pathname !== LENT || !AI || !TALLY) return makePlain(404);
    if (r.method === 'GET') return Response.json({ model: MODEL }, { headers: HEADERS });
    return r.method === 'POST' ? take(r, AI, TALLY, gate, after) : makePlain(405);
  },
};
