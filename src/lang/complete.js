// 入力の候補

import { FUNCS } from '../dsp/synth.js';
import { contents } from './analyze.js';
import { funcParams, signature, soundsAt, trackCard } from './describe.js';
import { DEFS, PARAMS } from './modules.js';
import { STAGES } from './parser.js';
import { CHAIN, countWords, definition, statementAt, trackPlace } from './place.js';
import {
  AMBIENT_WORDS,
  ARG_WORDS,
  ARP_WORDS,
  FUNC_WORDS,
  KEYWORDS,
  PARAM_WORDS,
  SCALE_WORDS,
  SETTING_WORDS,
  SIGNAL_WORDS,
  STAGE_WORDS,
} from './words.js';

const has = Object.hasOwn;
const ROUTE = ['send', 'to', 'level', 'duck', 'tilt'];
const OUTSIDE_FX = ['freq', 'vel']; // fx の式では使えない値

/** 名前で探し、合うものがなければ説明の言葉から探す(reverb と打つと hall や room が出る)。行頭では新しい名前を打つことが多いので、名前だけで探す */
function match(items, q, meaning, say) {
  const s = q.toLowerCase();
  const score = it => {
    const n = it.label.toLowerCase();
    if (n.startsWith(s)) return 0;
    if (s.length > 1 && n.includes(s)) return 1;
    if (meaning && s.length > 2 && ` ${it.text ?? ''}`.toLowerCase().includes(` ${s}`)) return 2;
    if (meaning && s.length > 1 && /[^\x00-\x7f]/.test(s) && say(it.text ?? '').includes(s)) return 2;
    if (s.length > 2) {
      let i = 0;
      for (const c of n) if (c === s[i]) i++;
      if (i === s.length) return 3;
    }
    return -1;
  };
  const found = items.map((it, i) => [score(it), i, it]).filter(([k]) => k >= 0);
  const named = found.some(([k]) => k < 2);
  return found
    .filter(([k]) => !named || k !== 2)
    .sort((x, y) => x[0] - y[0] || x[1] - y[1])
    .map(x => x[2]);
}

/**
 * pos に入る言葉の候補。
 * @returns {{ from, to, items: { label, kind, text, insert, caret }[], eager } | null}
 *   say は説明文を別の言語に直す関数。渡すと、その言語の言葉でも探せる
 *   caret は挿入した後のカーソルの位置(insert の中)。eager は、まだ何も打っていなくても見せてよい場所か
 */
export function complete(a, pos, say = x => x) {
  const { src } = a;
  const st = statementAt(src, pos);
  const path = st.kind === 'import';
  const before = (path ? /[\p{L}\p{N}_/-]*$/u : /[\p{L}_][\p{L}\p{N}_]*$/u).exec(src.slice(0, pos))?.[0] ?? '';
  const from = pos - before.length;
  const to = pos + (path ? /^[\p{L}\p{N}_/-]*/u : /^[\p{L}\p{N}_]*/u).exec(src.slice(pos))[0].length;
  if (/[\p{N}.#]$/u.test(src.slice(0, from))) return null; // 数や音名の途中
  const found = candidates(a, st, from, src.slice(to));
  if (!found) return null;
  const items = match(found.items, before, st.kind !== 'start', say).map(({ insert = '', ...it }) => {
    const text = insert || it.label;
    const cut = text.indexOf('¦');
    return { ...it, insert: text.replace('¦', ''), caret: cut < 0 ? text.length : cut };
  });
  return items.length ? { from, to, items, eager: !!found.eager } : null;
}

const word = (kind, table) => Object.entries(table).map(([label, [, text]]) => ({ label, kind, text }));
const withSpace = (it, rest) => (/^[ \t]/.test(rest) ? it : { ...it, insert: `${it.label} ¦` });

function candidates(a, st, from, rest) {
  const { src } = a;
  const tracks = [...a.program.tracks.values()];
  const trackItem = t => ({ label: t.name, kind: t.bus ? 'bus' : 'track', text: trackCard(a, t.name)?.example ?? '' });
  if (st.kind === 'comment') return null;
  if (st.kind === 'start') {
    if (from !== (st.word ? st.from : from) || src.lastIndexOf('\n', from - 1) + 1 !== from) return null;
    return {
      items: [
        ...(a.file ? [] : word('setting', SETTING_WORDS)),
        ...word('statement', KEYWORDS).filter(it => !a.file || [...DEFS, 'import'].includes(it.label)),
      ].map(it => withSpace(it, rest)),
    };
  }
  if (st.kind === 'track') {
    if (from < st.body) return null;
    const voiced = [...src.slice(st.body, from).matchAll(/[\p{L}_][\p{L}\p{N}_]*/gu)].some(m =>
      a.program.synths.has(m[0]),
    );
    return trackCandidates(a, st, { ...trackPlace(src, st.body, from), voiced }, rest, tracks, trackItem);
  }
  if (DEFS.includes(st.kind)) return exprCandidates(a, st, from, rest);
  const head = src.slice(st.from, from);
  if (st.kind === 'import') return importItems(a, st, head, rest);
  if (st.kind === 'scale') return scaleItems(countWords(head) - 1);
  if (st.kind === 'scene' && head.includes('='))
    return {
      eager: false,
      items: [{ label: 'all', kind: 'scene', text: 'Every track' }, ...tracks.filter(t => !t.bus).map(trackItem)],
    };
  if (st.kind === 'song')
    return {
      eager: true,
      items: [...a.program.scenes].map(([label, s]) => ({ label, kind: 'scene', text: [...s].join(' ') })),
    };
  return null;
}

/** import の後は、ファイルとフォルダ。from の左では、右のファイルが定義している名前 */
function importItems(a, st, head, rest) {
  const paths = [...a.files.keys()].filter(p => p !== a.file);
  const folders = [...new Set(paths.filter(p => p.includes('/')).map(p => p.slice(0, p.lastIndexOf('/'))))].filter(
    p => !paths.includes(p),
  );
  const file = path => ({
    label: path,
    kind: a.files.has(path) ? 'file' : 'folder',
    text: `Defines: ${contents(a, path)
      .map(d => d.name)
      .join(' ')}`,
  });
  const all = [...paths.sort(), ...folders.sort()].map(file);
  if (/\sfrom\s+$/.test(head)) return { eager: true, items: all };
  const source = /\sfrom\s+([\p{L}\p{N}_/-]+)/u.exec(rest)?.[1];
  const names = (source ? contents(a, source) : paths.flatMap(p => contents(a, p))).map(d => ({
    label: d.name,
    kind: { synth: 'sound', fx: 'effect', fn: 'function' }[d.kind],
    text: d.doc || `Defined in ${d.path}`,
    ...(source || /,\s*$/.test(head) ? {} : { insert: `${d.name} from ${d.path}` }),
  }));
  return { eager: true, items: source || /,\s*$/.test(head) ? names : [...all, ...names] };
}

/** まだ取り込んでいないファイルの定義。選ぶと import の行も足す(bring) */
const waiting = (a, kinds) =>
  [...a.modules.values()]
    .filter(m => m.path !== a.file)
    .flatMap(m => contents(a, m.path))
    .filter(d => kinds.includes(d.kind) && !a.words[d.kind].has(d.name))
    .map(d => ({
      label: d.name,
      kind: { synth: 'sound', fx: 'effect', fn: 'function' }[d.kind],
      params: d.params,
      text: `${d.doc || signature(d.name, d.params)}. Adds: import ${d.path}`,
      bring: d.path,
    }));

const scaleItems = index =>
  index === 0
    ? { items: ['c', 'd', 'e', 'f', 'g', 'a', 'b'].map(label => ({ label, kind: 'root', text: '' })) }
    : index === 1
      ? { eager: true, items: Object.entries(SCALE_WORDS).map(([label, text]) => ({ label, kind: 'scale', text })) }
      : null;

function trackCandidates(a, st, f, rest, tracks, trackItem) {
  const pg = a.program;
  const defs = (type, kind) =>
    [...a.words[type]]
      .filter(([n]) => type !== 'synth' || pg.synths.has(n))
      .map(([label, d]) => ({ label, kind, text: d.doc || signature(label, d.params) }));
  if (f.place === 'head')
    return {
      items: [
        ...defs('synth', 'sound'),
        ...waiting(a, ['synth']),
        ...word('moving value', SIGNAL_WORDS).map(it => ({ ...it, insert: `${it.label}(¦)` })),
        ...(f.words || f.inside || f.chain
          ? []
          : [{ label: 'in', kind: 'bus', text: 'Take in what other tracks send' }]),
      ],
    };
  if (f.place === 'name') {
    const bus = pg.tracks.get(st.name)?.bus || /^\s*in\s*(\||$)/.test(a.src.slice(st.body, st.end));
    const top = !f.chain;
    const stages = word('transform', STAGE_WORDS)
      .filter(it => (top || !ROUTE.includes(it.label)) && (!bus || ROUTE.includes(it.label)))
      .map(it =>
        CHAIN.includes(it.label)
          ? {
              ...it,
              insert: {
                every: 'every 4 (¦)',
                off: 'off 1/8 (¦)',
                maybe: 'maybe 0.3 (¦)',
                jux: 'jux (¦)',
                toward: 'toward 0.5 (¦)',
              }[it.label],
            }
          : it.label === 'chop'
            ? { ...it, insert: 'chop 8 ¦' }
            : STAGES[it.label].length
              ? withSpace(it, rest)
              : it,
      );
    const fx = top ? [...defs('fx', 'effect'), ...waiting(a, ['fx'])] : [];
    if (bus) return { eager: true, items: [...fx, ...stages] };
    const own = [
      ...new Set([...soundsAt(a, st)].flatMap(n => a.words.synth.get(n)?.params ?? []).map(p => p.name)),
    ].filter(n => !PARAMS.includes(n));
    const params = [
      ...own.map(label => ({ label, kind: 'argument', text: ARG_WORDS[label] ?? '' })),
      ...word('parameter', PARAM_WORDS),
    ].map(it => withSpace(it, rest));
    const sounds = [...defs('synth', 'sound'), ...waiting(a, ['synth'])];
    // 音色を選んだ後や ( ) の中では、次に欲しいのはたいてい音色以外
    return {
      eager: true,
      items: f.chain
        ? [...stages, ...params, ...sounds]
        : f.voiced
          ? [...params, ...stages, ...fx, ...sounds]
          : [...sounds, ...params, ...stages, ...fx],
    };
  }
  if (f.inside && !f.value) return signalItems(f);
  if (f.stage === 'duck')
    return f.words === 0
      ? { eager: true, items: tracks.filter(t => !t.bus && t.name !== st.name).map(trackItem) }
      : null;
  if (f.stage === 'send' || f.stage === 'to')
    return f.words === 0
      ? { eager: true, items: tracks.filter(t => t.bus && t.name !== st.name).map(trackItem) }
      : signalItems(f);
  if (f.stage === 'scale') return scaleItems(f.words);
  if (f.stage === 'arp')
    return f.words === 0
      ? { eager: true, items: Object.entries(ARP_WORDS).map(([label, text]) => ({ label, kind: 'order', text })) }
      : null;
  if (has(STAGES, f.stage)) return signalItems(f);
  const type = !pg.params.has(f.stage) && (pg.synths.has(f.stage) ? 'synth' : pg.fx.has(f.stage) ? 'fx' : null);
  const args = type
    ? (a.words[type].get(f.stage)?.params ?? [])
        .filter(p => !f.named.includes(p.name))
        .map(p => ({
          label: `${p.name}=`,
          kind: 'argument',
          text: `${ARG_WORDS[p.name] ?? 'Argument'}. Defaults to ${p.value}`,
        }))
    : [];
  return { items: [...args, ...(type === 'synth' && !f.named.length ? [] : (signalItems(f)?.items ?? []))] };
}
/** 動く値を書けるのは、パターンを受け取る所だけ */
const signalItems = f =>
  STAGES[f.stage]?.every(k => !k.startsWith('pat'))
    ? null
    : { items: word('moving value', SIGNAL_WORDS).map(it => ({ ...it, insert: `${it.label}(¦)` })) };

function exprCandidates(a, st, from, rest) {
  const d = definition(a.src, st);
  if (!d || from < d.body) return null;
  const piped = /\|\s*$/.test(a.src.slice(d.body, from));
  const fx = st.kind === 'fx';
  const open = rest.startsWith('(');
  const fn = (label, kind, params, text) => {
    const need = params.slice(piped ? 1 : 0).some(p => p.value === undefined);
    return {
      label,
      kind,
      text: text || signature(label, params),
      insert: open || !params.length || (piped && params.length === 1) ? label : need || !piped ? `${label}(¦)` : label,
    };
  };
  const funcs = [
    ...[...a.words.fn].filter(([n]) => n !== d.name).map(([n, w]) => fn(n, 'function', w.params, w.doc)),
    ...waiting(a, ['fn']).map(w => ({ ...fn(w.label, w.kind, w.params, w.text), bring: w.bring })),
    ...Object.keys(FUNCS)
      .filter(n => !a.words.fn.has(n) && !(fx && FUNCS[n].note))
      .map(n => fn(n, 'built-in', funcParams(n), FUNC_WORDS[n])),
  ];
  if (piped)
    return {
      eager: true,
      items: funcs.filter(it => it.bring || (a.words.fn.get(it.label)?.params ?? funcParams(it.label)).length),
    };
  const locals = [
    ...d.params.map(p => ({ label: p.name, kind: 'argument', text: ARG_WORDS[p.name] ?? '' })),
    ...d.binds.filter(b => b.from < from).map(b => ({ label: b.name, kind: 'local value', text: '' })),
  ];
  const taken = new Set(locals.map(l => l.label));
  const ambient = Object.entries(AMBIENT_WORDS)
    .filter(([n]) => !taken.has(n) && (n === 'in' ? fx : !(fx && OUTSIDE_FX.includes(n))))
    .map(([label, text]) => ({ label, kind: 'value', text }));
  return { items: [...locals, ...ambient, ...funcs.filter(it => !taken.has(it.label))] };
}
