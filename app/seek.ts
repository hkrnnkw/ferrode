// 検索と置換の、文字の計算。画面のことは知らないので、Worker の中でも動く。

/** 探し方。exact は大文字と小文字を分ける、word は語の全体、regex は正規表現 */
export interface Query {
  text: string;
  exact?: boolean;
  word?: boolean;
  regex?: boolean;
}
/** 見つかった所 1 つ。groups は正規表現の ( ) の中身で、0 は全体 */
export interface Found {
  from: number;
  to: number;
  groups: (string | undefined)[];
}

const LETTER = '[\\p{L}\\p{N}_]';
/** そのままの文字を探す正規表現にする */
export const quote = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

/** src の中で q に合う所。正規表現として読めなければ null。長さのない一致は数えない */
export function seek(src: string, { text, exact, word, regex }: Query): Found[] | null {
  if (!text) return [];
  const body = regex ? text : quote(text);
  const flags = exact ? 'gmu' : 'gimu';
  try {
    const plain = new RegExp(body, flags);
    // 「| bd」のように記号で始まる・終わるものは、その側の隣に何があってもよい
    const re = word
      ? new RegExp(`(?:(?<!${LETTER})|(?!${LETTER}))(?:${body})(?:(?!${LETTER})|(?<!${LETTER}))`, flags)
      : plain;
    return [...src.matchAll(re)].flatMap(m =>
      m[0] ? [{ from: m.index, to: m.index + m[0].length, groups: [...m] }] : [],
    );
  } catch {
    return null;
  }
}

/** 一致した所に入れる文字。正規表現のときだけ、$1 や $& や \n を読み替える */
export const fill = (into: string, { groups }: Found, regex = false): string =>
  regex
    ? into.replace(/\$([$&\d])|\\([nt\\])/g, (all, mark?: string, slash?: string) => {
        if (slash) return { n: '\n', t: '\t' }[slash] ?? slash;
        if (mark === '$') return '$';
        const i = mark === '&' ? 0 : Number(mark);
        return i < groups.length ? (groups[i] ?? '') : all;
      })
    : into;

/** src の list をすべて置き換えた文字 */
export const fillAll = (src: string, list: Found[], into: string, regex = false): string =>
  list.map((m, i) => src.slice(list[i - 1]?.to ?? 0, m.from) + fill(into, m, regex)).join('') +
  src.slice(list.at(-1)?.to ?? 0);

/** pos にかかっている言葉 */
export const getWordAt = (src: string, pos: number): string =>
  (/[\p{L}\p{N}_]*$/u.exec(src.slice(0, pos))?.[0] ?? '') + (/^[\p{L}\p{N}_]*/u.exec(src.slice(pos))?.[0] ?? '');

/** list をすべて置き換えた後の、pos の行き先。置き換わる所の中にあれば、その終わり */
export const findLanding = (pos: number, list: Found[], into: string, regex = false): number =>
  list
    .filter(m => m.from < pos)
    .reduce(
      (at, m) => at + fill(into, m, regex).length - (m.to - m.from),
      Math.max(pos, list.find(m => m.from < pos && pos < m.to)?.to ?? 0),
    );
