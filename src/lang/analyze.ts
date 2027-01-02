// 書かれている文字を調べて、鳴らせる曲・誤り・注意・使える言葉をまとめる

import { type Compiled, compile } from './compile.ts';
import { type Warning, lint, lintModule } from './lint.ts';
import { type Files, type Module, type Modules, DEFS, filesAt, NONE } from './modules.ts';
import { parse } from './parser.ts';
import { PRELUDE } from './prelude.ts';
import type { Program } from './program.ts';
import { type At, type Kind, type Param, type Statement, ofType } from './syntax.ts';

/** 定義の説明。file が null なら main、line が 0 なら標準の部品 */
export interface Meaning extends At {
  params: Param[];
  doc: string;
  line: number;
  file: string | null;
}
export type Words = Record<Kind, Map<string, Meaning>>;
/** 調べた結果。file は開いているファイルで、null なら main */
export interface Analysis extends Compiled {
  src: string;
  file: string | null;
  files: Files;
  warnings: Warning[];
  words: Words;
}
/** ファイルが定義しているもの 1 つ */
export interface Content {
  kind: Kind;
  name: string;
  params: Param[];
  doc: string;
  path: string;
}

/** 定義の一覧。説明は定義のすぐ上の注釈から取る */
function glossary(src: string, statements: Statement[], own: boolean, file: string | null = null): Words {
  const out: Words = { synth: new Map(), fn: new Map(), fx: new Map() };
  const lines = src.split('\n');
  /** 各行の頭の位置 */
  const heads = [0];
  for (const l of lines) heads.push(heads[heads.length - 1] + l.length + 1);
  /** 位置 at のある行の番号(0 から) */
  const rowOf = (at: number, lo = 0, hi = lines.length): number => {
    if (hi - lo <= 1) return lo;
    const mid = (lo + hi) >> 1;
    return heads[mid] <= at ? rowOf(at, mid, hi) : rowOf(at, lo, mid);
  };
  /** row のすぐ上に続く注釈の、初めの行 */
  const topOf = (row: number): number => {
    for (let i = row; i > 0; i--) if (!/^\s*#/.test(lines[i - 1])) return i;
    return 0;
  };
  for (const st of statements)
    if (st.type === 'synth' || st.type === 'fn' || st.type === 'fx') {
      const row = rowOf(st.from);
      const doc = lines.slice(topOf(row), row).map(l => l.replace(/^\s*#\s?/, ''));
      out[st.type].set(st.name, {
        params: st.params,
        doc: doc.join(' ').trim(),
        line: own ? row + 1 : 0,
        file,
        from: st.nameFrom,
        to: st.nameTo,
      });
    }
  return out;
}
const STANDARD = glossary(PRELUDE, parse(PRELUDE).statements, false);

const GLOSS = new WeakMap<Module, Words>();
const glossOf = (m: Module): Words => {
  const words = GLOSS.get(m) ?? glossary(m.src, m.statements, true, m.path);
  GLOSS.set(m, words);
  return words;
};
/** そのファイルの中で使える言葉。標準のもの、取り込んだもの、自分で定義したものの順に重ねる */
function wordsIn(statements: Statement[], mine: Words, modules: Modules): Words {
  const words: Words = { synth: new Map(STANDARD.synth), fn: new Map(STANDARD.fn), fx: new Map(STANDARD.fx) };
  for (const st of ofType(statements, 'import'))
    for (const g of st.gives ?? []) {
      const m = modules.get(g.path);
      const d = m && glossOf(m)[g.kind].get(g.name);
      if (d) words[g.kind].set(g.name, d);
    }
  for (const k of DEFS) for (const [n, d] of mine[k]) words[k].set(n, d);
  return words;
}

/** いまの文字を調べた結果。演奏中の内容には触らない。files は main のほかのファイル */
export function analyze(src: string, prev: Program | null = null, files: Files = NONE): Analysis {
  const made = compile(src, prev, files);
  return {
    src,
    file: null,
    files,
    ...made,
    warnings: lint(made),
    words: wordsIn(made.statements, glossary(src, made.statements, true), made.modules),
  };
}
/** 同じ結果を、main 以外のファイルを開いているつもりで見る */
export function look(a: Analysis, path: string | null): Analysis {
  const m = path && a.modules.get(path);
  return m
    ? {
        ...a,
        file: path,
        src: m.src,
        statements: m.statements,
        errors: m.errors,
        warnings: lintModule(m).map(w => ({ ...w, file: path })),
        words: wordsIn(m.statements, glossOf(m), a.modules),
      }
    : { ...a, errors: a.errors.filter(e => !e.file) };
}

/** ファイルが定義しているもの。{ kind, name, doc } の並び */
export const contents = (a: Analysis, path: string): Content[] =>
  filesAt(a.files, path).flatMap(p => {
    const m = a.modules.get(p);
    if (!m) return [];
    const g = glossOf(m);
    return DEFS.flatMap(kind =>
      [...g[kind]].map(([name, d]) => ({ kind, name, params: d.params, doc: d.doc, path: p })),
    );
  });
