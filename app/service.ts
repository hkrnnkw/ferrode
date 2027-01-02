// AI の提供元と話す。利用者自身の API キーで、ブラウザから直接呼ぶ。画面のことは知らない。

import type { Listed } from './models.ts';

/** AI に文面を渡して、答えの文字を受け取る。onText は、途中までの答えが届くたびに呼ばれる */
export type Sample = (
  prompt: string,
  options: { signal: AbortSignal; onText: (so: { text: string }) => void },
) => Promise<{ text: string }>;

/** つなぎ先。base は、提供元を自分で決めるときだけ使う */
export interface Link {
  service: string;
  base: string;
  key: string;
  model: string;
}

/** 話し方の違い。ほとんどは OpenAI と同じ形(chat)で話せる */
export type Wire = 'chat' | 'anthropic';
/** open は、モデルの一覧をキーなしで見られるところ */
export const SERVICES: Record<string, { name: string; base: string; wire: Wire; open?: true }> = {
  anthropic: { name: 'Anthropic', base: 'https://api.anthropic.com/v1', wire: 'anthropic' },
  openai: { name: 'OpenAI', base: 'https://api.openai.com/v1', wire: 'chat' },
  google: { name: 'Google', base: 'https://generativelanguage.googleapis.com/v1beta/openai', wire: 'chat' },
  openrouter: { name: 'OpenRouter', base: 'https://openrouter.ai/api/v1', wire: 'chat', open: true },
  other: { name: 'Other', base: '', wire: 'chat', open: true },
};

/** rejected はキーが通らない、refused はキーのほかの理由で断られた、cut は答えの途中で通信が切れた、long は答えが長さの上限に達した。
 * spent・yours・big は、アプリが貸す AI(lent.ts)だけのもの */
type Code =
  | 'rejected'
  | 'refused'
  | 'nowhere'
  | 'long'
  | 'unpaid'
  | 'missing'
  | 'busy'
  | 'unreachable'
  | 'address'
  | 'declined'
  | 'cut'
  | 'spent'
  | 'yours'
  | 'big'
  | 'failed';
const STATUS: Record<number, Code | undefined> = {
  401: 'rejected',
  402: 'unpaid',
  403: 'refused', // 審査、予算、地域など。キーが正しくても返る
  404: 'missing',
  429: 'busy',
  529: 'busy',
};
const USED_UP = 'No free takes left today. Connect your own API key to go on';
const WHY: Record<Code, string> = {
  rejected: 'The API key was not accepted',
  unpaid: 'The account of this API key has a payment problem',
  refused: 'The service refused this request. Check the limits and permissions of your account',
  nowhere: 'The address or the model was not found. Check both',
  long: 'The answer reached the length limit. Try again, or choose another model',
  missing: 'The model was not found. Check its name',
  busy: 'The AI is busy or your usage limit is reached. Try again later',
  unreachable: 'Could not reach the service',
  address: 'The address must start with https://, or be on this computer',
  declined: 'The AI declined to answer. Try again',
  cut: 'The answer was cut off. Try again',
  spent: USED_UP,
  yours: USED_UP,
  big: 'The tune is too long for the free AI. Connect your own API key to go on',
  failed: 'The AI could not finish. Try again',
};
/** しくじり。message は、画面に出せる言葉 */
export class Fault extends Error {
  readonly code: Code;
  constructor(code: Code, why = WHY[code]) {
    super(why);
    this.code = code;
  }
}
export const toFault = (e: unknown): Fault => (e instanceof Fault ? e : new Fault('failed'));

/** キーの頭の文字と、それを出す提供元。先にあるものから見る */
const MARKS: [mark: string, service: string][] = [
  ['sk-ant-', 'anthropic'],
  ['sk-or-', 'openrouter'],
  ['sk-', 'openai'],
  ['AIza', 'google'],
  ['AQ.', 'google'],
];
/** キーを出した提供元。見分けられなければ undefined */
export const findOwner = (key: string): string | undefined => MARKS.find(([mark]) => key.startsWith(mark))?.[1];
/** 選んだ相手とは明らかに違う提供元のキーなら、そのしくじり。Other は中継のサーバーかもしれないので、問わない */
export function findStray({ service, key }: Link): Fault | null {
  const owner = findOwner(key);
  if (!owner || !service || owner === service || service === 'other') return null;
  const [from, to] = [owner, service].map(s => SERVICES[s].name);
  return new Fault('rejected', `This looks like a key for ${from}, so it was not sent to ${to}`);
}

const getWire = (l: Link): Wire => (Object.hasOwn(SERVICES, l.service) ? SERVICES[l.service].wire : 'chat');
/** 呼び先。キーを平文で外へ流さないように、https か、この端末の中だけにする */
function buildAddress({ service, base }: Link, path: string): string {
  const own = Object.hasOwn(SERVICES, service) ? SERVICES[service].base : '';
  const root = (own || base.trim()).replace(/\/+$/, '');
  const u = URL.parse(root);
  if (!u || !(u.protocol === 'https:' || (u.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/.test(u.hostname))))
    throw new Fault('address');
  return `${root}${path}`;
}
function buildHeaders(l: Link): Record<string, string> {
  if (!l.key && SERVICES[l.service]?.open) return {}; // キーの要らないサーバーもある
  if (!/^[\x21-\x7e]+$/.test(l.key)) throw new Fault('rejected'); // 見出しに書けない文字
  const stray = findStray(l);
  if (stray) throw stray;
  return getWire(l) === 'anthropic'
    ? {
        'x-api-key': l.key,
        'anthropic-version': '2026-10-21',
        'anthropic-dangerous-direct-browser-access': 'true', // ブラウザから呼ぶときに要る
      }
    : { authorization: `Bearer ${l.key}` };
}
async function call(l: Link, path: string, init: RequestInit): Promise<Response> {
  const headers = { ...buildHeaders(l), ...init.headers };
  // 書かれた提供元とは別の所へ、キーや曲の文字を転送しない
  const r = await fetch(buildAddress(l, path), { ...init, headers, redirect: 'error' }).catch((e: unknown) => {
    throw init.signal?.aborted ? e : new Fault('unreachable');
  });
  if (r.ok) return r;
  // Google は、通らないキーにも 400 を返す
  const text = await r.text().catch(() => '');
  if (r.status === 404 && l.service === 'other') throw new Fault('nowhere');
  throw new Fault(STATUS[r.status] ?? (r.status === 400 && /api key/i.test(text) ? 'rejected' : 'failed'));
}

/** 一覧の一つの、提供元ごとに違う形 */
interface Raw {
  id?: unknown;
  display_name?: string;
  name?: string;
  created?: number;
  created_at?: string;
  lifecycle?: string;
  architecture?: { output_modalities?: string[] };
}
/** 使えるモデル */
export async function fetchModels(l: Link, signal: AbortSignal): Promise<Listed[]> {
  const r = await call(l, getWire(l) === 'anthropic' ? '/models?limit=1000' : '/models', { signal });
  const { data } = (await r.json()) as { data?: Raw[] };
  return (Array.isArray(data) ? data : []).flatMap(m => {
    if (typeof m.id !== 'string') return [];
    const out = m.architecture?.output_modalities;
    return {
      id: m.id.replace(/^models\//, ''),
      name: m.display_name ?? m.name ?? '',
      at: (m.created ?? 0) * 1000 || Date.parse(m.created_at ?? '') || 0,
      fit: (m.lifecycle ?? 'active') === 'active' && (!out || String(out) === 'text'),
    };
  });
}

/** 流れてくる文字を、行に切る */
class Lines {
  private rest = '';
  feed(text: string): string[] {
    const all = (this.rest + text).split(/\r?\n/);
    this.rest = all.pop() ?? '';
    return all;
  }
}
/** 流れてくる知らせ(Server-Sent Events)の中身 */
async function* readEvents(body: ReadableStream<Uint8Array<ArrayBuffer>>): AsyncGenerator<string> {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  const lines = new Lines();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      for (const l of lines.feed(done ? '\n' : value)) if (l.startsWith('data:')) yield l.slice(5).trim();
      if (done) return;
    }
  } finally {
    void reader.cancel().catch(() => {}); // 途中でやめたら、残りは受け取らない
  }
}

/** 知らせ一つから読めること。end は、これで答えが終わり */
interface Piece {
  text: string;
  end: boolean;
}
interface Said {
  type?: string;
  delta?: { text?: string; stop_reason?: string | null };
  choices?: { delta?: { content?: string | null }; finish_reason?: string | null }[];
  error?: { type?: string; code?: unknown } | null;
  /** Workers AI だけの形。数字だけの文字は、数で届くことがある */
  response?: string | number | null;
}
function parsePiece(data: string, wire: Wire): Piece {
  if (data === '[DONE]') return { text: '', end: true };
  const d = JSON.parse(data) as Said;
  if (d.error) {
    const busy = /rate_limit|overloaded/.test(d.error.type ?? '') || [429, 529].includes(Number(d.error.code));
    throw new Fault(busy ? 'busy' : 'failed');
  }
  if (wire === 'anthropic') {
    if (d.delta?.stop_reason === 'refusal') throw new Fault('declined');
    if (d.delta?.stop_reason === 'max_tokens') throw new Fault('long');
    return { text: d.delta?.text ?? '', end: d.type === 'message_stop' };
  }
  if (!d.choices && d.response != null) return { text: String(d.response), end: false };
  const c = d.choices?.[0];
  if (c?.finish_reason === 'content_filter') throw new Fault('declined');
  if (c?.finish_reason === 'length') throw new Fault('long');
  return { text: c?.delta?.content ?? '', end: !!c?.finish_reason };
}

/** 流れてくる答えの、届いた分の文字を順に渡す */
export async function* read(r: Response, wire: Wire): AsyncGenerator<string> {
  if (!r.body) throw new Fault('failed');
  for await (const data of readEvents(r.body)) {
    if (!data) continue;
    const { text, end } = parsePiece(data, wire);
    yield text;
    if (end) return;
  }
  throw new Fault('cut');
}
/** 届くたびに、それまでの全部を知らせる */
export async function gather(
  parts: AsyncIterable<string>,
  onText: (so: { text: string }) => void,
): Promise<{ text: string }> {
  const got: string[] = [];
  for await (const t of parts) {
    if (!t) continue;
    got.push(t);
    onText({ text: got.join('') });
  }
  return { text: got.join('') };
}

/** 頼んで、答えが届くたびに、その分の文字を渡す。most は答えの長さの上限で、Anthropic だけで効く */
async function* answer(l: Link, prompt: string, signal: AbortSignal, most = 16_000): AsyncGenerator<string> {
  const wire = getWire(l);
  const messages = [{ role: 'user', content: prompt }];
  const r = await call(l, wire === 'anthropic' ? '/messages' : '/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model: l.model,
      stream: true,
      messages,
      ...(wire === 'anthropic' ? { max_tokens: most } : {}), // Anthropic では省けない。ほかは、サーバーによって欄の名前が違う
    }),
    signal,
  });
  yield* read(r, wire);
}

export const makeSampler =
  (l: Link): Sample =>
  (prompt, { signal, onText }) =>
    gather(answer(l, prompt, signal), onText);

/** キーとモデルが本当に使えるか、短い頼みを一つ送って確かめる。本文が届き始めたら、そこでやめる */
export async function probe(l: Link, signal: AbortSignal): Promise<void> {
  try {
    for await (const t of answer(l, 'Reply with OK.', signal, 16)) if (t) return; // 料金がかかるので、短く
  } catch (e) {
    if (toFault(e).code !== 'long') throw e; // 考えるだけで上限に達しても、答えてはいる
  }
}
