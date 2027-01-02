// 提供元が返すモデルの一覧から、曲作りに使えるものを選び、人が選べる形に並べる。画面のことは知らない。
//
// 名前を一つずつ書くと、新しいモデルが出るたびに古くなる。そのため、系統の名前と、使えないものの印だけで決める。
// 決まりに合うお勧めがなければ、どれも勧めない

/** 提供元の一覧の一つ。分からないことは、空か 0 */
export interface Listed {
  id: string;
  name: string;
  /** 出た時刻(ミリ秒) */
  at: number;
  /** 提供元が言う系統 */
  line: string;
  /** 文字で答え、まだしばらく使える */
  fit: boolean;
}
export interface Choice {
  id: string;
  name: string;
}
export interface Choices {
  best: Choice | null;
  /** 作った会社ごと。新しい順。一社だけの提供元では、名前は空 */
  groups: [maker: string, list: Choice[]][];
}

interface Rule {
  /** お勧め。合うもののうち、いちばん新しいものにする */
  best: (m: Listed) => boolean;
  /** 一覧には出るが、曲作りには使えないもの */
  skip: RegExp;
}
/** 日付の付いた版。付いていない名前が、いつも新しいほうを指す */
const DATED = /-(\d{4}-\d\d-\d\d|\d{3,4})$/;
const RULES: Record<string, Rule> = {
  anthropic: { best: m => m.line === 'opus', skip: /^$/ },
  openai: {
    best: m => /^gpt-[\d.]+-sol$/.test(m.id),
    // 前半は文字で答えないもの、後半はこちらの頼み方(chat/completions)では使えないものと、分野を限ったもの
    skip: /embed|tts|whisper|transcribe|audio|realtime|live|image|dall-e|moderation|sora|babbage|davinci|instruct|search|codex|computer|deep-research|-pro$|-latest$|-preview|-(cyber|law|healthcare|rosalind)|daybreak|rosalind/,
  },
  google: {
    best: m => /^gemini-[\d.]+-neon$/.test(m.id),
    skip: /^(?!gemini-)|embed|tts|transcribe|audio|live|image|banana|omni|robotics|computer|deep-research|customtools|-latest$/,
  },
  // ~ はいつも最新を指す別名、openrouter/ は相手を自動で選ぶもの、:batch と :tee は同じモデルの別の届け方
  openrouter: { best: m => /^anthropic\/claude-opus-[\d.]+$/.test(m.id), skip: /^(~|openrouter\/)|:(batch|tee)$/ },
};

/** 新しい順。時刻が分からなければ、名前の番号の大きい順 */
const newer = (a: Listed, b: Listed) => b.at - a.at || b.id.localeCompare(a.id, 'en', { numeric: true });

/** 選べるものを並べる。決まりのない相手(自分のサーバー)では、何も出さない */
export function choices(service: string, list: Listed[]): Choices {
  if (!Object.hasOwn(RULES, service)) return { best: null, groups: [] };
  const { best, skip } = RULES[service];
  const ids = new Set(list.map(m => m.id));
  const usable = list
    .filter(m => m.fit && !skip.test(m.id) && !(DATED.test(m.id) && ids.has(m.id.replace(DATED, ''))))
    .toSorted(newer);
  const top = usable.find(best);
  if (service !== 'openrouter') {
    const all = usable.map(({ id, name }): Choice => ({ id, name: name || id }));
    return { best: all.find(c => c.id === top?.id) ?? null, groups: all.length ? [['', all]] : [] };
  }
  // 「会社: モデル」の形の名前を、会社とモデルに分ける
  const cut = usable.map(m => {
    const [, maker = '', name = m.name || m.id] = /^([^:]+): (.+)$/.exec(m.name) ?? [];
    return { slug: m.id.split('/')[0], maker, choice: { id: m.id, name } };
  });
  const groups = [...Map.groupBy(cut, c => c.slug)].map(([slug, of]): Choices['groups'][number] => [
    of.find(c => c.maker)?.maker ?? slug,
    of.map(c => c.choice),
  ]);
  return {
    best: cut.find(c => c.choice.id === top?.id)?.choice ?? null,
    groups: groups.toSorted(([a], [b]) => a.localeCompare(b, 'en')),
  };
}
