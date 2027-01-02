// 提供元が返すモデルの一覧から、曲作りに使えないものを除いて並べる。画面のことは知らない。
//
// 使えるものの名前を一つずつ書くと、新しいモデルが出るたびに古くなる。そのため、使えないものの印だけを書く

/** 提供元の一覧の一つ。分からないことは、空か 0 */
export interface Listed {
  id: string;
  name: string;
  /** 出た時刻(ミリ秒) */
  at: number;
  /** 文字で答え、まだしばらく使える */
  fit: boolean;
}

const SKIP: Record<string, RegExp> = {
  // 前半は文字で答えないもの、後半はこちらの頼み方(chat/completions)では使えないものと、分野を限ったもの
  openai:
    /embed|tts|whisper|transcribe|audio|realtime|live|image|dall-e|moderation|sora|babbage|davinci|instruct|search|codex|computer|deep-research|-pro$|-latest$|-preview|-(cyber|law|healthcare)|daybreak|rosalind/,
  google:
    /^(?!gemini-)|embed|tts|transcribe|audio|live|image|banana|omni|robotics|computer|deep-research|customtools|-latest$/,
  // ~ はいつも最新を指す別名、openrouter/ は相手を自動で選ぶもの、:batch と :tee は同じモデルの別の届け方
  openrouter: /^(~|openrouter\/)|:(batch|tee)$/,
};
/** 日付の付いた版。付いていない名前が、いつも新しいほうを指す */
const DATED = /-(\d{4}-\d\d-\d\d|\d{3,4})$/;
/** OpenRouter の名前は「会社/モデル」の形。ほかの提供元では空 */
const makerOf = (m: Listed) => m.id.slice(0, Math.max(0, m.id.indexOf('/')));
/** 会社と、末尾の日付や届け方の印を除いた名前 */
const coreOf = (m: Listed) =>
  m.id.replace(/^.*\/|:.*$|-preview\b/g, '').replace(/-(\d{8}|\d{4}-\d\d-\d\d|\d{4}|\d\d-\d\d)(?=-|$)/g, '');
/** 系統。名前から番号を除いた残り。claude-opus-5-6 と claude-opus-4.1 は、どちらも claude-opus になる */
const familyOf = (m: Listed) =>
  coreOf(m)
    .replace(/[\d.]+/g, '')
    .replace(/-+/g, '-')
    .replace(/-$/, '');
/** 版の番号。27b のような大きさは数えない */
const versionOf = (m: Listed) =>
  (/\d+(?![\d.]*[bt]\b)(?:[.-]\d+(?!\.?\d*[a-z]))*/.exec(coreOf(m))?.[0] ?? '').replaceAll('-', '.');
const numeric = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });
/** 版の新しい順。同じなら、出た順 */
const newer = (a: Listed, b: Listed) => numeric(versionOf(b), versionOf(a)) || b.at - a.at || numeric(b.id, a.id);

/** 会社ごと、系統ごとにまとめ、その中を版の新しい順に並べる。系統どうしは、いちばん新しいものが出た順 */
export function choices(service: string, list: Listed[]): Listed[] {
  const skip = Object.hasOwn(SKIP, service) ? SKIP[service] : null;
  const ids = new Set(list.map(m => m.id));
  const usable = list.filter(
    m => m.fit && !skip?.test(m.id) && !(DATED.test(m.id) && ids.has(m.id.replace(DATED, ''))),
  );
  return [...Map.groupBy(usable, m => `${makerOf(m)}/${familyOf(m)}`).values()]
    .map(of => ({ of: of.toSorted(newer), at: Math.max(...of.map(m => m.at)) }))
    .toSorted(
      ({ of: [a], at }, { of: [b], at: bt }) =>
        makerOf(a).localeCompare(makerOf(b), 'en') ||
        bt - at ||
        numeric(versionOf(b), versionOf(a)) ||
        familyOf(a).localeCompare(familyOf(b), 'en'),
    )
    .flatMap(({ of }) => of);
}
