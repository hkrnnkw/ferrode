import { brokenNotice } from '../src/runtime/notice.js';
import { Transport } from '../src/runtime/transport.js';
import { openAudio } from '../src/runtime/audio.js';
import { renderSteps, encodeWav } from '../src/runtime/render.js';
import { zipOne } from '../src/runtime/zip.js';
import { F } from '../src/core/fraction.js';
import { EXAMPLES } from '../examples/index.js';
import { Editor, follow, changes } from './editor.js';
import { Score } from './score.js';
import { buildReference } from './reference.js';
import { ICONS } from './icons.js';
import { Loop } from './loop.js';
import { buildLook } from './look.js';
import { tr, join, buildLang } from './say.js';
import { Hints } from './hints.js';
import { Chop, readChop, editChop } from './chop.js';
import { Magnet } from './magnet.js';
import { placeTake, lineOf, splice } from './ask.js';
import { parse } from '../src/lang/parser.js';
import { analyze, contents, describe, look, origin } from '../src/lang/assist.js';
import { reached } from '../src/lang/modules.js';
import { addImport, definitionAt, folderOf, free, moveOut, pack, repoint, unpack } from './files.js';
import { Tree } from './tree.js';

const $ = id => document.getElementById(id);
/** 画面の下に知らせを出す */
const say = text => {
  $('msg').textContent = tr(text);
};
const KEY = 'ferrode.files';
const OLD = ['ferrode.code', 'temper.code', 'frond.code', 'shirabe.code']; // ファイルが一つだったころや、前の名前で保存した曲も開く
const load = () => {
  try {
    const kept = unpack(localStorage.getItem(KEY));
    if (kept) return kept;
    const one = OLD.map(k => localStorage.getItem(k)).find(v => v);
    return one ? { main: one } : null;
  } catch {
    return null;
  }
};
const save = () => {
  try {
    localStorage.setItem(
      KEY,
      pack({
        main: editor.read('main'),
        files: editor.files,
        folders: [...tree.folders],
        tabs: tree.opened,
        shut: [...tree.shut],
        at: editor.path,
      }),
    );
  } catch {
    /* 保存できない環境でも演奏はできる */
  }
};

let quiet = false; // 全体の音を消しているか。聞くための道具なので、曲の文字にも WAV にも関わらない
let audio = null;
let transport = null;
let timer = 0;
let program = null;
let shown = []; // 光らせる予定の音
const edits = new Map(); // Program ごとの、評価後に入力された変更

const editor = new Editor($('code'), $('paint'), {
  onEdit: (e, path) => {
    if (path === 'main') for (const list of edits.values()) list.push(e);
    save();
    later();
    due();
  },
  onKey: e => hints.key(e),
  onScrub: () => evaluate('now', true),
});
const score = new Score($('roll'), $('lanes'), press);
const chop = new Chop($('slices'), {
  read: name => {
    const st = trackAt(name);
    return st && !program?.tracks.get(name)?.bus ? { beats: program?.beats ?? 4, chop: readChop(st) } : null;
  },
  write: (name, slices) =>
    amend(src => {
      const st = parse(src).statements.find(s => s.type === 'track' && s.name === name);
      return st && editChop(src, st, slices);
    }),
  say,
  onOpen: () => stage(program),
});
chop.onClose = name => $('lanes').querySelector(`li[data-name="${name}"] .chop`)?.focus();
const loop = new Loop($('loop'), $('ruler'), {
  here: () => Math.floor(position()),
  barAt: x => score.barAt(x),
  change: range => {
    if (transport) {
      transport.setLoop(range);
      pump();
    }
    say(
      !range
        ? 'Loop off'
        : range[1] - range[0] === 1
          ? `Looping bar ${range[0] + 1}`
          : `Looping bars ${range[0] + 1}–${range[1]}`,
    );
  },
});
/** いま聞こえている位置(小節)。止まっていれば、次に再生を始める所 */
function position() {
  return transport ? Math.max(0, transport.heard(audio.ctx.currentTime - lag()).pos) : (loop.range?.[0] ?? 0);
}
const lag = () => audio.ctx.outputLatency || audio.ctx.baseLatency || 0;
/** 譜面に曲を映す。切り分けの帯も、いまの文字に合わせ直す */
function stage(next) {
  chop.sync();
  score.setProgram(next, chop, quiet, base && magnet.moved ? { program: base, name: magnet.name } : null);
}

/* ---------- Claude のテイク ---------- */

let base = null;
let heard = null; // 試聴を始める前の Program と、試聴で鳴らしている文字
let hold = 0;
let latest = null; // 引いている間は、少し間を置いて最後の形だけを鳴らす
function listenTo(next) {
  latest = next;
  if (hold) return;
  const go = () => {
    hold = 0;
    if (!latest) return;
    const [text, name, where] = latest;
    latest = null;
    heard = null;
    if (text === null) {
      if (base) {
        base = null;
        perform(applied, 'now');
      }
    } else {
      base ??= program;
      heard = splice(applied, placeTake(applied, { name, code: text }, where));
      perform(heard, 'now');
    }
    if (transport) pump();
    hold = setTimeout(go, 40);
  };
  go();
}
/* ---------- ファイル ---------- */

/** いま鳴っている曲が使っているファイルか。import した先にまだないものも含む */
const inUse = path => reach.has(path) || wants.some(w => path === w || path.startsWith(`${w}/`));
/** 反映していない変更のあるファイル */
const unsaved = path =>
  path === 'main' ? editor.read('main') !== applied : appliedFiles.get(path) !== editor.files.get(path) && inUse(path);
const waiting = () =>
  unsaved('main') ||
  (editor.files !== appliedFiles && [...new Set([...editor.files.keys(), ...appliedFiles.keys()])].some(unsaved));
const marks = path => {
  const a = whole();
  const errs = path === 'main' ? a.errors.some(e => !e.file) : !!a.modules.get(path)?.errors.length;
  const idle = path !== 'main' && !live.has(path);
  const list = path === 'main' ? [] : contents(a, path);
  return {
    bad: errs,
    due: unsaved(path),
    idle,
    about:
      path === 'main'
        ? 'The file that plays. Tracks and settings live here'
        : [
            list.length ? `Defines: ${list.map(d => d.name).join(' ')}` : 'Nothing is defined here yet',
            idle && 'Not imported by main',
          ]
            .filter(Boolean)
            .map(tr)
            .join('\n'),
  };
};
const tree = new Tree($('tree'), $('tabs'), {
  paths: () => [...editor.files.keys()],
  at: () => editor.path,
  marks,
  say,
  save,
  within: dir => {
    const all = [...editor.files.keys()].filter(p => p.startsWith(`${dir}/`)).map(marks);
    return {
      bad: tree.shut.has(dir) && all.some(m => m.bad),
      due: tree.shut.has(dir) && all.some(m => m.due),
      idle: all.length > 0 && all.every(m => m.idle),
    };
  },
  shown: on => {
    try {
      localStorage.setItem('ferrode.tree', on ? 'open' : 'shut');
    } catch {
      /* 同上 */
    }
  },
  open: (path, type) => {
    open(path);
    if (narrow.matches) tree.show(false);
    if (type && !touch.matches) $('code').focus({ preventScroll: true });
  }, // 触る画面では、選んだだけで文字盤を出さない
  create: path => {
    editor.add(path, '');
    open(path);
    $('code').focus({ preventScroll: true });
    if (narrow.matches) tree.show(false);
  },
  rename: (from, to, folder) => {
    const move = p => (p === from ? to : folder && p.startsWith(`${from}/`) ? to + p.slice(from.length) : p);
    const quiet = !waiting();
    for (const p of [...editor.files.keys()]) if (move(p) !== p) editor.rename(p, move(p));
    for (const p of ['main', ...editor.files.keys()])
      for (const e of repoint(editor.read(p), move).reverse()) editor.write(p, ...e);
    tree.opened = tree.opened.map(move);
    tree.folders = new Set([...tree.folders].map(move));
    tree.shut = new Set([...tree.shut].map(move));
    settle(quiet);
    save();
    say(`Renamed to ${to}. The import lines follow`);
  },
  remove: (path, folder) => {
    const gone = [...editor.files.keys()].filter(p => p === path || (folder && p.startsWith(`${path}/`)));
    const pages = gone.map(p => {
      tree.forget(p);
      return [p, editor.drop(p)];
    });
    const kept = [...tree.folders];
    const up = folderOf(path);
    tree.folders = new Set(kept.filter(f => f !== path && !f.startsWith(`${path}/`)));
    if (up && !tree.exists(up)) tree.folders.add(up); // 最後の一つを消しても、フォルダは残す
    changed();
    open(editor.path);
    const b = document.createElement('button');
    b.className = 'undo';
    b.textContent = 'Undo';
    b.onclick = () => {
      tree.folders = new Set(kept);
      for (const [p, page] of pages)
        if (!editor.pages.has(p)) {
          editor.add(p, page.text);
          Object.assign(editor.pages.get(p), page);
        }
      changed();
      say(`${path} is back`);
    };
    say(`Deleted ${path}`);
    $('msg').append(b);
  },
  bring: path => {
    const e = addImport(editor.read('main'), path);
    if (e) {
      const quiet = !waiting();
      editor.write('main', ...e);
      settle(quiet);
      say(`Added to main: import ${path}`);
    }
  },
});
const narrow = matchMedia('(max-width: 860px)');
const touch = matchMedia('(pointer: coarse)');
/** ファイルが増えたり減ったりした後 */
function changed() {
  save();
  later();
  due(true);
}
/** 音の変わらない操作の後。ほかに待っている変更がなければ、そのまま反映する */
function settle(quiet) {
  if (quiet) evaluate('now', true);
  else {
    later();
    due(true);
  }
}
/** ファイルを開く。from があれば、その場所へ移る */
function open(path, from, to) {
  view(false);
  editor.open(path);
  lit = '';
  $('code').placeholder = path === 'main' ? '' : tr('Write synth, fn or fx here, then import this file from main');
  tree.reveal(editor.path);
  still = editor.text;
  if (from !== undefined) editor.goto(from, to);
  if (!$('msg').querySelector('button')) idle(); // 前のファイルでの知らせは、もう関係ない
  check(false);
  offerOut();
  save();
}
/** カーソルが定義の中にあるときだけ、別のファイルへ移すボタンを出す */
function offerOut() {
  $('out').hidden = !definitionAt(analysis().statements, $('code').selectionStart);
}
$('out').innerHTML = ICONS.out;
$('out').onclick = () => {
  const a = analysis();
  const st = definitionAt(a.statements, $('code').selectionStart);
  if (!st) return;
  const { path, text, edit, names } = moveOut(
    a.src,
    a.statements,
    st,
    new Set(['main', ...editor.files.keys(), ...tree.folders]),
  );
  const quiet = !waiting();
  const here = editor.path;
  editor.add(path, text);
  editor.write(here, ...edit);
  tree.reveal(path);
  tree.focus = path;
  settle(quiet);
  save();
  offerOut();
  say(`Moved to ${path}: ${names.join(' ')}`);
};
/** Ctrl を押しながらのクリックで、その言葉が定義されている所を開く */
$('code').addEventListener('click', e => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  const o = origin(analysis(), $('code').selectionStart);
  if (o) open(o.file ?? 'main', o.from, o.to);
});

const magnet = new Magnet($('magnet'), $('pull'), {
  base: () => applied,
  files: () => appliedFiles,
  imported: () => new Map([...appliedFiles].filter(([p]) => reach.has(p))),
  line: name => lineOf(applied, name),
  names: () => [...(base ?? program).tracks.values()].filter(t => !t.bus).map(t => t.name),
  scene: () => program?.sceneAt(F(Math.floor(position()))) || null,
  say,
  draw: () => ({ pos: position(), live: !!transport, program: base ?? program }),
  hear: (text, name, where) => listenTo([text, name, where]),
  silent: name => {
    const c = F(Math.floor(position()));
    const t = name && program.tracks.get(name);
    return !t || program.audible(t, c) ? null : (program.sceneAt(c) ?? '');
  },
  wake: () => {
    if (!transport) play(heard ?? applied);
  },
  keep: (take, where) => {
    latest = base = heard = null;
    amend(src => placeTake(src, take, src === applied ? where : { ...where, after: null }));
    say('Written into the code. Ctrl+Z takes it back');
  },
  leave: () => {
    view(false);
    $('lanes')
      .querySelector(magnet.name ? `li[data-name="${magnet.name}"] .spark` : '.out .spark')
      ?.focus({ preventScroll: true });
  },
  lost: () => {
    document.body.classList.remove('claude');
    view(false);
  },
});
/** 入力欄の外で Ctrl+Z を押したときも、画面の操作による書き換えを一つ戻して鳴らす */
function undo() {
  if (editor.undo('main')) evaluate('now');
}
/** 画面を切り替える。on なら磁石、そうでなければ譜面とコード。演奏にも寄せ方にも触らない */
function view(on) {
  document.body.classList.toggle('field', on);
  $('to-magnet').setAttribute('aria-pressed', on);
  $('to-score').setAttribute('aria-pressed', !on);
  if (on && !magnet.name && !magnet.asked && !magnet.brief)
    magnet.show({ name: [...program.tracks.values()].find(t => !t.bus)?.name ?? null });
  magnet.view(on);
  $('code').tabIndex = on ? -1 : 0;
  if (on && document.activeElement === $('code')) magnet.me.focus({ preventScroll: true }); // 見えない入力欄に、文字を打たせない
  if (!on) editor.sync();
}
function askFor(what) {
  view(true);
  magnet.show(what);
}
/** カーソルの場所から頼む。トラックの上なら変奏、注釈の上ならその注文に合う新しいパート */
function askHere() {
  if (!magnet.sample) {
    say('Claude is only available when this page is open in Claude');
    return;
  }
  if (editor.path !== 'main') {
    askFor({});
    return;
  }
  const src = editor.text;
  const caret = $('code').selectionStart;
  const eol = i => {
    const k = src.indexOf('\n', i);
    return k < 0 ? src.length : k;
  };
  const line = src.slice(src.lastIndexOf('\n', caret - 1) + 1, eol(caret));
  const note = /^\s*#\s*(.+)/.exec(line);
  if (note) {
    if (editor.text !== applied) evaluate('bar');
    askFor({ brief: note[1].slice(0, 300), after: eol(caret) });
    return;
  }
  const st = analysis().statements.find(s => s.type === 'track' && s.from <= caret && caret <= s.to);
  if (st && program.tracks.has(st.name) && !program.tracks.get(st.name).bus) askFor({ name: st.name });
  else askFor({});
}

/* ---------- 入力中の診断 ---------- */

let draft = null;
let timers = [];
let live = new Set(); // いまの文字で、main から import をたどって届くファイル
/** いまの文字すべてを調べた結果。演奏中の program は変えない */
function whole() {
  const src = editor.read('main');
  if (draft?.src !== src || draft.files !== editor.files) took(analyze(src, program, editor.files));
  return draft;
}
function took(a) {
  draft = a;
  seen = null;
  live = reached(a.statements, a.modules);
  return a;
}
let seen = null;
/** 開いているファイルから見た結果。使える言葉も誤りも、そのファイルのもの */
function analysis() {
  const a = whole();
  if (seen?.of !== a || seen.path !== editor.path)
    seen = { of: a, path: editor.path, view: look(a, editor.path === 'main' ? null : editor.path) };
  return seen.view;
}
const hints = new Hints(editor, {
  analysis,
  issuesAt,
  bring: path => {
    const e = addImport(editor.text, path);
    if (e) {
      editor.replace(...e, null);
      say(`Added: import ${path}`);
    }
  },
});
function issuesAt(pos) {
  const a = analysis();
  const hit = i => i.from <= pos && pos < i.to;
  return [
    ...a.errors.filter(hit).map(e => ({ message: e.message, from: e.from, to: e.to, bad: true })),
    ...a.warnings.filter(hit),
  ];
}

/** 打つ手が止まったら調べる。カーソルのある文は書きかけなので、もう少し待ってから知らせる */
function later() {
  timers.forEach(clearTimeout);
  timers = [setTimeout(() => check(false), 350), setTimeout(() => check(true), 1400)];
}
let spoken = false; // 入力中の知らせを画面の下に出しているか
function check(all) {
  const a = analysis();
  const caret = $('code').selectionStart;
  const line = s => editor.text.slice(0, s).split('\n').length;
  const st = a.statements.find(s => s.from <= caret && caret <= s.to);
  const here = line(caret);
  const ready = i => all || !(line(i.from) === here || (st && st.from <= i.from && i.from <= st.to));
  const errors = a.errors.filter(ready);
  const warnings = a.warnings.filter(ready);
  mark(errors, warnings);
  if (!tree.edit) tree.draw();
  if (!all) return;
  still = editor.text;
  if (errors.length + warnings.length) {
    list([...errors.map(e => [e, 'bad']), ...warnings.map(w => [w, 'warn'])], 1, '');
    spoken = true;
  } else if (spoken) {
    idle();
    spoken = false;
  }
}
function mark(errors, warnings) {
  editor.mark(
    'error',
    errors.map(e => [e.from, e.to]),
  );
  editor.mark(
    'warn',
    warnings.map(w => [w.from, w.to]),
  );
}
const idle = () => {
  say($('msg').dataset.idle);
};

/** カーソルを置いた言葉の説明を下に出す。マウスのない画面やキーボードだけの操作でも読めるように */
let resting = 0;
document.addEventListener('selectionchange', () => {
  clearTimeout(resting);
  if (document.activeElement === $('code')) offerOut();
  const { selectionStart: a, selectionEnd: b } = $('code');
  if (document.activeElement !== $('code') || a !== b) return;
  resting = setTimeout(() => {
    if ($('msg').querySelector('button') || hints.open || editor.text !== still) {
      still = editor.text;
      return;
    }
    const c = describe(analysis(), a) ?? (a && describe(analysis(), a - 1));
    if (!c) {
      if ($('msg').querySelector('.gloss')) idle();
      return;
    }
    const p = document.createElement('span');
    const t = document.createElement('b');
    p.className = 'gloss';
    t.textContent = c.title;
    p.append(t, join([c.text, c.note]));
    $('msg').replaceChildren(p);
  }, 260);
});
let still = ''; // 打っている最中は、説明より操作の結果を優先する

/* ---------- 評価 ---------- */

let applied = '';
let appliedFiles = new Map();
let reach = new Set();
let wants = []; // 反映済みの文字と、その曲が使っているファイル
/** まだ反映していない変更があれば、Apply を青く灯す */
function due(redraw = false) {
  $('apply').classList.toggle('due', waiting());
  const now = [...editor.pages.keys()].filter(unsaved).join();
  if ((redraw || now !== late) && !tree.edit) tree.draw();
  late = now;
}
let late = '';
/** いまの文字を、反映済みとして覚える */
function take(a) {
  applied = a.src;
  appliedFiles = a.files;
  reach = reached(a.statements, a.modules);
  wants = [a, ...[...reach].map(p => a.modules.get(p))].flatMap(x =>
    x.statements.filter(s => s.type === 'import').map(s => s.path),
  );
}

function evaluate(when = 'bar', quiet = false) {
  const { program: next, errors, warnings } = took(analyze(editor.read('main'), program, editor.files));
  timers.forEach(clearTimeout);
  still = editor.text;
  take(draft);
  due(true);
  program = next;
  edits.set(next, []);
  base = heard = null;
  magnet.settle();
  stage(next);
  const at = follows(next, when);
  report(
    errors,
    warnings,
    quiet
      ? ''
      : at === null
        ? 'Press Play to hear it'
        : when === 'now'
          ? 'Applied'
          : `Applies from bar ${at.valueOf() + 1}`,
  );
}

/** 演奏を next へ切り替える。戻り値は切り替わる小節 */
function follows(next, when) {
  let at = null;
  if (transport) {
    at = transport.swap(next, when);
    pump();
  }
  const live = new Set([next, ...(transport?.parts.map(p => p.program) ?? [])]);
  for (const k of edits.keys()) if (!live.has(k)) edits.delete(k);
  return at;
}

/** エディタの文字とは別の text を鳴らす。光らせる場所は、エディタの文字との違いから割り出す */
function perform(text, when) {
  program = analyze(text, program, appliedFiles).program;
  edits.set(program, changes(text, editor.read('main')));
  stage(program);
  follows(program, when);
}

/**
 * 画面の操作による書き換え。op(文字) は [from, to, 文字] か、当てはまらなければ null。
 * まだ反映していない書きかけがあれば、それはそのまま待たせて、この操作の分だけを鳴らす
 */
function amend(op) {
  const wait = waiting();
  const e = op(editor.read('main'));
  const a = wait && op(applied);
  if (!e) return;
  rewrite(...e);
  if (!wait) {
    evaluate('now');
    return;
  }
  if (a) applied = splice(applied, a);
  base = heard = null;
  magnet.settle();
  perform(applied, 'now');
  due();
  say('Applied. Your other edits still wait for Apply');
}

function report(errors, warnings, note) {
  const a = analysis(); // 線を引くのは、開いているファイルの分だけ
  mark(a.errors, a.warnings);
  spoken = false;
  if (errors.length)
    list(
      [...errors.map(e => [e, 'bad']), ...warnings.map(w => [w, 'warn'])],
      6,
      'Lines with errors keep playing their last working version. The rest is applied',
    );
  else if (warnings.length)
    list(
      warnings.map(w => [w, 'warn']),
      3,
      note,
    );
  else say(note || $('msg').dataset.idle);
}

/** 知らせを画面の下に並べる。押すとその場所へ移る */
function list(issues, most, title) {
  const head = document.createElement('div');
  head.textContent = tr(title);
  $('msg').replaceChildren(
    ...(title ? [head] : []),
    ...issues.slice(0, most).map(([e, kind], i) => {
      const b = document.createElement('button');
      const n = document.createElement('b');
      b.className = kind;
      const file = e.file ?? 'main';
      const line = editor.read(file)?.slice(0, e.from).split('\n').length;
      n.textContent = file === editor.path ? tr(`Line ${line}`) : `${file}:${line}`;
      b.append(n, tr(e.message));
      if (i === most - 1 && issues.length > most) b.append(' ', tr(`(${issues.length - most} more)`));
      b.onclick = () => open(file, e.from, e.to);
      return b;
    }),
  );
}
$('msg').dataset.idle =
  'Ctrl+Enter applies from the next bar  /  Alt+↑↓ on a number nudges it  /  Hover a word to see what it means';

/** 画面の操作で文字を書き換える。カーソルの位置と、操作していた場所は変えない */
function rewrite(from, to, s) {
  const was = document.activeElement;
  const slot = was?.closest('#slices') && was.dataset.i;
  const li = was?.closest('#lanes li')?.dataset.name;
  const kind = was?.className;
  editor.write('main', from, to, s);
  if (slot || li)
    setTimeout(() =>
      (slot ? $('slices').children[slot] : $('lanes').querySelector(`li[data-name="${li}"] .${kind}`))?.focus({
        preventScroll: true,
      }),
    );
}
const trackAt = name => whole().statements.find(s => s.type === 'track' && s.name === name);

function press(name, kind, value) {
  if (kind === 'hush') hush();
  else if (kind === 'spark') {
    askFor({ name: name ?? null });
  } else if (kind === 'chop') chop.toggle(name);
  else if (kind === 'grid') chop.setGrid(Number(value));
  else if (kind === 'clear') chop.clear();
  else toggle(name, kind);
}

function hush() {
  quiet = !quiet;
  audio?.hush(quiet);
  stage(program);
  $('lanes').querySelector('.hush').focus({ preventScroll: true });
  say(quiet ? 'Sound off. The music keeps running' : 'Sound on');
}

/** 譜面のボタンは、行頭の - や ! を書き換える。演奏の状態は常に文字の側にある */
function toggle(name, kind) {
  amend(src => {
    const m = [...src.matchAll(/^([-!]?)([ \t]*)([\p{L}_][\p{L}\p{N}_]*)(?=[ \t]*:)/gmu)].find(x => x[3] === name);
    const mark = kind === 'mute' ? '-' : '!';
    return m && [m.index, m.index + m[1].length, m[1] === mark ? '' : mark];
  });
}

/* ---------- 演奏 ---------- */

/** 隠れたタブではタイマーが間引かれるので、先の分まで予定しておく */
/** 何秒先まで音を予約しておくか。磁石の円に触れている間は短くして、動きがすぐ音になるようにする */
const ahead = () => (document.hidden ? 1.6 : audio.mode !== 'worklet' ? 0.2 : magnet.touched ? 0.06 : 0.14);

function pump() {
  if (!transport) return;
  const { msg, shown: evs } = transport.schedule(audio.ctx.currentTime + ahead());
  if (msg.events.length || msg.defs.length) audio.send(msg);
  if (evs.length) shown.push(...evs);
}

/** 同じ音色が鳴るたびに呼ばれるので、表示は 1 秒に 1 回まで */
let warned = 0;
function broken(track, fx) {
  if (performance.now() - warned < 1000) return;
  warned = performance.now();
  say(brokenNotice(track, fx));
}

/** text を渡すと、エディタの文字の代わりにそれを鳴らす(試聴) */
async function play(text = null) {
  if (transport) return stop();
  try {
    audio ??= await openAudio(broken);
    audio.hush(quiet);
    await audio.ctx.resume();
  } catch (e) {
    say(`Could not start audio: ${e.message}`);
    return;
  }
  const made = analyze(text ?? editor.read('main'), program, text === null ? editor.files : appliedFiles);
  const { program: next, errors, warnings } = made;
  program = next;
  edits.clear();
  edits.set(next, text === null ? [] : changes(text, editor.read('main')));
  if (text === null) {
    took(made);
    take(made);
    due();
    base = heard = null;
    magnet.settle();
  }
  stage(next);
  score.clear();
  transport = new Transport(next, audio.ctx.sampleRate, audio.ctx.currentTime + 0.12, loop.range);
  document.body.classList.add('on');
  label('Stop');
  if (text === null) report(errors, warnings, '');
  pump();
  timer = setInterval(pump, 25);
}

const label = t => $('play').setAttribute('aria-label', t);

function stop() {
  clearInterval(timer);
  audio.send({ stop: true });
  transport = null;
  shown = [];
  document.body.classList.remove('on');
  label('Play');
  editor.mark('active', []);
}

/* ---------- 表示 ---------- */

let wave = null;
/** いま鳴っている音の波形。返す関数は、from 小節前から to 小節前までの [最小, 最大] を答える。古すぎて残っていなければ null */
function listen(late, barSec) {
  const { ctx, meter } = audio;
  const n = meter.fftSize;
  const rate = ctx.sampleRate;
  meter.getFloatTimeDomainData((wave ??= new Float32Array(n)));
  const at = bars => Math.round(n - (late + bars * barSec) * rate); // 耳に届くまでの遅れの分だけ前を読む
  return (from, to) => {
    const a = at(from);
    const b = Math.min(n, Math.max(a + 1, at(to)));
    if (a < 0 || a >= n) return null;
    let lo = wave[a];
    let hi = lo;
    for (let i = a + 1; i < b; i++) {
      const v = wave[i];
      if (v < lo) lo = v;
      else if (v > hi) hi = v;
    }
    return [lo, hi];
  };
}

const calm = matchMedia('(prefers-reduced-motion: reduce)');
let lit = '';
function frame() {
  requestAnimationFrame(frame);
  let now = position();
  let sound = null;
  let pg = program;
  if (transport) {
    const late = lag();
    const sec = audio.ctx.currentTime - late;
    pg = transport.heard(sec).program;
    sound = listen(late, pg.barSec);
    // 速い音でも点滅に見えないよう、印は少し長めに残す
    shown = shown.filter(e => e.sec + Math.max(0.22, Math.min(e.dur, 0.6)) > sec);
    const ranges = [];
    if (!calm.matches)
      for (const e of shown)
        if (e.sec <= sec)
          for (const l of e.loc) {
            const r = follow(l, edits.get(e.program) ?? []);
            if (r) ranges.push(r);
          }
    const key = ranges.join(';');
    if (editor.path === 'main' && key !== lit) {
      lit = key;
      editor.mark('active', ranges);
    }
  } else lit = '';
  if (!pg) return;
  magnet.frame();
  $('pos').firstChild.data = `${Math.floor(now) + 1}`;
  $('pos').lastChild.textContent = `.${Math.floor((now % 1) * pg.beats) + 1}`;
  if (!document.body.classList.contains('field'))
    score.draw(now, sound, c => (transport && c > now ? transport.current.program : pg), loop.range, loop.shown);
}

/* ---------- 書き出し ---------- */

let downloads = null;
const standalone = ['localhost', '127.0.0.1'].includes(location.hostname);
if (!standalone) {
  $('wav').hidden = true;
  window.claude?.use?.('downloads').then(d => {
    downloads = d;
    $('wav').hidden = !d;
    if (d) {
      const s = $('wav').querySelector('span');
      s.dataset.say = `${s.dataset.say || s.textContent}. Comes in a ZIP`;
      s.textContent = tr(s.dataset.say);
    }
  });
}

if (!standalone)
  window.claude?.use?.('sample').then(s => {
    magnet.sample = s;
    document.body.classList.toggle('claude', !!s);
  });

async function exportWav() {
  const { program: pg, errors, warnings } = whole();
  if (errors.length) return report(errors, warnings, '');
  const bars = pg.songBars || 8;
  const b = $('wav');
  b.disabled = true;
  try {
    const it = renderSteps(pg, { bars, sampleRate: 44100, onBroken: broken });
    let s = it.next();
    let t = performance.now();
    while (!s.done) {
      if (performance.now() - t > 30) {
        say(`Exporting ${bars} bars ${Math.round(s.value * 100)}%`);
        await new Promise(r => setTimeout(r));
        t = performance.now();
      }
      s = it.next();
    }
    const wav = encodeWav(s.value, 44100);
    // claude.ai のページは .wav を渡せないので、ZIP に包む
    if (downloads)
      await downloads.save({
        filename: 'ferrode.zip',
        data: new Blob(zipOne('ferrode.wav', wav), { type: 'application/zip' }),
      });
    else {
      const data = new Blob([wav], { type: 'audio/wav' });
      const a = Object.assign(document.createElement('a'), {
        href: URL.createObjectURL(data),
        download: 'ferrode.wav',
      });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    }
    say(`Exported ${bars} bars to ${downloads ? 'ferrode.zip, with ferrode.wav inside' : 'ferrode.wav'}`);
  } catch (e) {
    say(e?.code === 'declined' ? 'Export cancelled' : `Export failed: ${e?.message ?? e}`);
  } finally {
    b.disabled = false;
  }
}

/* ---------- 操作 ---------- */

$('play').onclick = () => play();
for (const [id, on] of [
  ['to-score', false],
  ['to-magnet', true],
]) {
  $(id).innerHTML = ICONS[on ? 'magnet' : 'score'];
  $(id).onclick = () => view(on);
}
view(false);
$('apply').onclick = () => evaluate('bar');
$('wav').onclick = () => {
  $('menu').hidePopover();
  exportWav();
};
$('help').onclick = () => {
  const r = $('ref');
  r.hidden = !r.hidden;
  $('help').setAttribute('aria-pressed', !r.hidden);
  $('menu').hidePopover();
  if (!r.hidden) $('shut').focus();
};
for (const [id, icon] of [
  ['shut', 'close'],
  ['wav', 'export'],
  ['help', 'book'],
])
  $(id).insertAdjacentHTML('afterbegin', ICONS[icon]);
$('shut').onclick = () => {
  $('help').click();
  $('more').focus();
};
addEventListener('keydown', e => {
  if (!(e.ctrlKey || e.metaKey)) return;
  if (e.key === 'Enter') {
    e.preventDefault();
    evaluate(e.shiftKey ? 'now' : 'bar');
  } else if (e.shiftKey && (e.key === '>' || e.code === 'Period')) {
    e.preventDefault();
    loop.toggle();
  } else if (e.key === '.') {
    e.preventDefault();
    play();
  } else if (e.key.toLowerCase() === 'z' && !e.shiftKey && !e.altKey && document.activeElement !== $('code')) {
    e.preventDefault();
    undo();
  } else if (e.key.toLowerCase() === 'b' && !e.shiftKey && !e.altKey) {
    e.preventDefault();
    view(false);
    tree.show(!tree.shown, true);
  } else if (e.key.toLowerCase() === 'k' && !e.shiftKey && !e.altKey) {
    e.preventDefault();
    askHere();
  }
});
document.addEventListener('visibilitychange', pump);

for (const x of EXAMPLES) {
  const b = document.createElement('button');
  const name = document.createElement('b');
  const about = document.createElement('span');
  name.textContent = x.name;
  about.textContent = about.dataset.say = x.about;
  b.value = x.id;
  b.append(name, about);
  b.onclick = () => {
    $('menu').hidePopover();
    // 曲例のファイルも一緒に入れる。同じ場所に別の中身があれば、kept の下へ移して残しておく。隣に置くと、import dub のような行がそれも拾ってしまう
    const moved = [];
    for (const [path, text] of Object.entries(x.files ?? {})) {
      if (editor.files.has(path) && editor.files.get(path) !== text) {
        const to = free(`kept/${path}`, new Set([...editor.files.keys(), ...tree.folders]));
        editor.rename(path, to);
        tree.opened = tree.opened.map(p => (p === path ? to : p));
        moved.push(to);
      }
      if (!editor.files.has(path)) editor.add(path, text);
    }
    open('main');
    editor.replace(0, editor.text.length, x.code, [0, 0]); // Ctrl+Z で元の曲に戻せる
    $('editor').scrollTop = 0;
    evaluate('bar');
    save();
    if (moved.length) say(`Your own version of the file is kept as ${moved.join(', ')}`);
  };
  $('examples').append(b);
}

$('menu').addEventListener('beforetoggle', () =>
  $('menu').style.setProperty('--under', `${document.querySelector('header').offsetHeight}px`),
);

buildLook($('look'));
const reference = () =>
  buildReference($('ref'), s => {
    const c = $('code');
    c.focus({ preventScroll: true });
    const p = c.selectionEnd;
    editor.replace(p, p, (p && !/\s/.test(editor.text[p - 1]) ? ' ' : '') + s);
  });
reference();
buildLang($('lang'), () => {
  reference();
  stage(program);
  magnet.list();
  later();
  idle();
});

const kept = load();
editor.add('main', kept?.main || EXAMPLES[0].code);
for (const [p, text] of kept?.files ?? []) editor.add(p, text);
tree.folders = new Set(kept?.folders);
tree.shut = new Set(kept?.shut);
tree.opened = kept?.tabs ?? [];
edits.clear();
$('code').setSelectionRange(0, 0);
evaluate();
tree.show(
  !narrow.matches &&
    (() => {
      try {
        return localStorage.getItem('ferrode.tree') !== 'shut';
      } catch {
        return true;
      }
    })(),
);
if (kept?.at && kept.at !== 'main') open(kept.at);
document.fonts?.ready.then(() => editor.sync());
requestAnimationFrame(frame);
