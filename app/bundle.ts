// ファイル一式を ZIP にする・ZIP から戻す。中は main.ferrode と、木と同じ並びの .ferrode なので、
// 取り出せばそのまま bin/ferrode.ts でも鳴らせる。

import { LETTERS, split } from '../src/lang/parser.ts';
import { type Bytes, type Entry, unzip, zip } from '../src/runtime/zip.ts';
import { type Kept, findFree, tidy } from './files.ts';

const EXT = '.ferrode';

/** つなげると ZIP になる断片 */
export const bundle = ({ main, files }: Pick<Kept, 'main' | 'files'>): Bytes[] =>
  zip([['main', main] as const, ...files].map(([p, text]): Entry => [p + EXT, new TextEncoder().encode(text)]));

export interface Unbundled {
  /** main がなければ null */
  main: string | null;
  files: Map<string, string>;
  /** 場所の名前に使えない文字があって、読まなかったもの */
  skipped: string[];
}
/**
 * 定義だけのファイルか。トラックや設定を書けるのは曲の main だけなので、中身で部品と見分けられる。
 * 書きかけで読めない行は parse の結果に残らないので、文の頭の言葉だけを見る
 */
function isPart(text: string): boolean {
  const heads = split(text).map(
    ({ from }) => /^(synth|fn|fx|import)(?![\p{L}\p{N}_]|[ \t]*:)/u.exec(text.slice(from))?.[1],
  );
  return heads.every(Boolean) && heads.some(h => h !== 'import');
}
/** 外側のフォルダごと包んだ ZIP も開く */
export async function unbundle(bytes: Bytes): Promise<Unbundled> {
  // macOS は、本体のほかに __MACOSX/ と ._ で始まるものを入れる
  const isOurs = (n: string) => n.endsWith(EXT) && !/(^|\/)(__MACOSX\/|\.)/.test(n);
  // macOS の名前は、濁点が分かれていることがある
  const list = (await unzip(bytes, isOurs)).map(([n, data]): [string, string] => [
    n.slice(0, -EXT.length).normalize('NFC'),
    new TextDecoder().decode(data).replace(/\r\n?/g, '\n'),
  ]);
  if (!list.length) throw new Error('There are no .ferrode files in it');
  // 長すぎるファイルは演奏できないうえ、文字の欄に出すだけで画面が固まる
  if (list.some(([, text]) => text.length > LETTERS)) throw new Error('There is too much in the ZIP file to open it');
  // 外側のフォルダとみなすのは、曲の main があり、ほかもすべてその下にあるときだけ。synths/main は、ただの部品
  const wraps = (p: string) => list.every(([q]) => q.startsWith(p.slice(0, -'main'.length)));
  const top = list.find(([p, text]) => p === 'main' || (p.endsWith('/main') && wraps(p) && !isPart(text)))?.[0];
  const root = top?.slice(0, -'main'.length) ?? '';
  const out: Unbundled = { main: null, files: new Map(), skipped: [] };
  for (const [name, text] of list) {
    if (name === top) {
      out.main = text;
      continue;
    }
    const path = tidy(name.startsWith(root) ? name.slice(root.length) : name);
    if (path === null || path.startsWith('main/')) out.skipped.push(name);
    else out.files.set(findFree(path, new Set(['main', ...out.files.keys()])), text);
  }
  return out;
}
