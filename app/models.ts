// 提供元が返すモデルの一覧から、曲作りに使えないものを除き、会社・系統・版の入れ子にする。画面のことは知らない。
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

/** 候補の一つ。中のある項目(会社と系統)は、id が空 */
export interface Choice {
  id: string;
  label: string;
  kids: Choice[];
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
const getSlug = (m: Listed) => m.id.slice(0, Math.max(0, m.id.indexOf('/')));
/** 表示する名前を「会社: モデル」の形から分ける */
function splitTitle(m: Listed): { m: Listed; maker: string; title: string } {
  const [, maker = '', title = m.name || m.id.slice(m.id.indexOf('/') + 1)] =
    (getSlug(m) && /^([^:]+): +(.+)$/.exec(m.name)) || [];
  return { m, maker, title: title.replace(/\s+/g, ' ').trim() };
}
type Titled = ReturnType<typeof splitTitle>;

/** 系統の名前。版、日付、27B のような大きさ、届け方の印を除いた残り。Claude Opus 5.6 なら Claude Opus */
const getFamily = ({ title }: Titled) =>
  title
    .replace(/\(.*?\)|:.*$/g, '')
    .replace(/[\s-]*\b(\d+x|[ae])?\d+(\.\d+)?[bt]\b/gi, '')
    .replace(/[\s-]*\d+(\.\d+)*(?![\da-z.])/gi, '')
    .replace(/[\s-]+(preview|instruct|it)\b/gi, '')
    .replace(/^[\s-]+|[\s-]+$/g, '') || title;
/** 版の番号。日付と、27b のような大きさは数えない */
const getVersion = (m: Listed) =>
  (
    /\d+(?![\d.]*[bt]\b)(?:[.-]\d+(?!\.?\d*[a-z]))*/.exec(
      m.id.replace(/^.*\/|:.*$/g, '').replace(/-(\d{8}|\d{4}-\d\d-\d\d|\d{4}|\d\d-\d\d)(?=-|$)/g, ''),
    )?.[0] ?? ''
  ).replaceAll('-', '.');
const compareNumeric = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });
/** 版の新しい順。同じなら、出た順 */
const compareNewer = ({ m: a }: Titled, { m: b }: Titled) =>
  compareNumeric(getVersion(b), getVersion(a)) || b.at - a.at || compareNumeric(b.id, a.id);
const findLatest = (of: Titled[]) => Math.max(...of.map(({ m }) => m.at));

/** 系統ごとにまとめ、中を版の新しい順に並べる。系統どうしは、いちばん新しいものが出た順 */
function groupFamilies(list: Titled[]): Choice[] {
  const all = [
    ...Map.groupBy(list, t =>
      getFamily(t)
        .toLowerCase()
        .replace(/[\s-]+/g, '-'),
    ).values(),
  ]
    .map(of => of.toSorted(compareNewer))
    .toSorted((a, b) => findLatest(b) - findLatest(a) || compareNewer(a[0], b[0]))
    .map((of): Choice => {
      const kids = of.map(({ m, title }): Choice => ({ id: m.id, label: title, kids: [] }));
      return kids.length > 1 ? { id: '', label: getFamily(of[0]), kids } : kids[0];
    });
  return all.length > 1 ? all : all.flatMap(c => (c.id ? [c] : c.kids)); // 一つしかない系統は、開く手間を省く
}

/** 候補を入れ子にする。会社の多い OpenRouter では、先に会社で分ける */
export function listChoices(service: string, list: Listed[]): Choice[] {
  const skip = Object.hasOwn(SKIP, service) ? SKIP[service] : null;
  const ids = new Set(list.map(m => m.id));
  const usable = list
    .filter(m => m.fit && !skip?.test(m.id) && !(DATED.test(m.id) && ids.has(m.id.replace(DATED, ''))))
    .map(splitTitle);
  const makers = Map.groupBy(usable, ({ m }) => getSlug(m));
  if (makers.size < 2) return groupFamilies(usable);
  const nested = [...makers]
    .filter(([slug]) => slug)
    .map(([slug, of]): Choice => ({ id: '', label: of.find(t => t.maker)?.maker ?? slug, kids: groupFamilies(of) }))
    .toSorted((a, b) => a.label.localeCompare(b.label, 'en'));
  return [...groupFamilies(makers.get('') ?? []), ...nested]; // 会社の付かない名前は、包まずに先へ並べる
}
