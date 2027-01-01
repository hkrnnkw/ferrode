// 書かれている文字を調べて、鳴らせる曲・誤り・注意・使える言葉をまとめる

import { compile } from './compile.ts';
import { lint, lintModule } from './lint.ts';
import { DEFS, filesAt, NONE } from './modules.ts';
import { parse } from './parser.ts';
import { PRELUDE } from './prelude.ts';

/** 定義の一覧。説明は定義のすぐ上の注釈から取る */
function glossary(src, statements, own, file = null) {
  const out = { synth: new Map(), fn: new Map(), fx: new Map() };
  for (const st of statements)
    if (out[st.type]) {
      const above = src.slice(0, st.from).split('\n').slice(0, -1);
      const doc = [];
      while (above.length && /^\s*#/.test(above.at(-1))) doc.unshift(above.pop().replace(/^\s*#\s?/, ''));
      out[st.type].set(st.name, {
        params: st.params,
        doc: doc.join(' ').trim(),
        line: own ? src.slice(0, st.from).split('\n').length : 0,
        file,
        from: st.nameFrom,
        to: st.nameTo,
      });
    }
  return out;
}
const STANDARD = glossary(PRELUDE, parse(PRELUDE).statements, false);

const GLOSS = new WeakMap();
const glossOf = m => GLOSS.get(m) ?? GLOSS.set(m, glossary(m.src, m.statements, true, m.path)).get(m);
/** そのファイルの中で使える言葉。標準のもの、取り込んだもの、自分で定義したものの順に重ねる */
function wordsIn(statements, mine, modules) {
  const words = {};
  for (const k of DEFS) words[k] = new Map(STANDARD[k]);
  for (const st of statements)
    for (const g of st.gives ?? []) {
      const d = glossOf(modules.get(g.path))[g.kind].get(g.name);
      if (d) words[g.kind].set(g.name, d);
    }
  for (const k of DEFS) for (const [n, d] of mine[k]) words[k].set(n, d);
  return words;
}

/** いまの文字を調べた結果。演奏中の内容には触らない。files は main のほかのファイル */
export function analyze(src, prev = null, files = NONE) {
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
export function look(a, path) {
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
export const contents = (a, path) =>
  filesAt(a.files, path).flatMap(p => {
    const m = a.modules.get(p);
    const g = glossOf(m);
    return DEFS.flatMap(kind =>
      [...g[kind]].map(([name, d]) => ({ kind, name, params: d.params, doc: d.doc, path: p })),
    );
  });
