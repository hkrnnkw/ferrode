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

/** 作った会社ごとに、新しい順。時刻が分からなければ、名前の番号の大きい順 */
export function choices(service: string, list: Listed[]): Listed[] {
  const skip = Object.hasOwn(SKIP, service) ? SKIP[service] : null;
  const ids = new Set(list.map(m => m.id));
  return list
    .filter(m => m.fit && !skip?.test(m.id) && !(DATED.test(m.id) && ids.has(m.id.replace(DATED, ''))))
    .toSorted(
      (a, b) =>
        makerOf(a).localeCompare(makerOf(b), 'en') || b.at - a.at || b.id.localeCompare(a.id, 'en', { numeric: true }),
    );
}
