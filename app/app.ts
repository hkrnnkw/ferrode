// 画面全体の配線。部品どうしを結び、「書く・反映する・鳴らす」の流れを受け持つ。
//
//   work      書いている文字と、反映した文字
//   player    演奏の時計と音声の出口
//   audition  文字を変えない試聴(Claude の案と円の位置)
//   diagnosis 入力中の誤りと説明      message  画面の下の知らせ
//   filing    ファイルの操作          tree     その一覧

import { brokenNotice } from '../src/runtime/notice.ts';
import { type Fraction, F } from '../src/core/fraction.ts';
import { analyze, origin } from '../src/lang/assist.ts';
import { parse } from '../src/lang/parser.ts';
import { Program } from '../src/lang/program.ts';
import { ofType } from '../src/lang/syntax.ts';
import type { Shown } from '../src/runtime/transport.ts';
import { type Example, EXAMPLES } from '../examples/index.ts';
import { lineOf, placeTake, splice } from './ask.ts';
import { Alarm } from './alarm.ts';
import { Audition } from './audition.ts';
import { bundle, unbundle } from './bundle.ts';
import { type Downloads, messageOf } from './claude.ts';
import { Chop, readChop, editChop } from './chop.ts';
import { Diagnosis } from './diagnosis.ts';
import { type Edit, Editor, follow, changes } from './editor.ts';
import { exportWav, exportZip } from './export.ts';
import { type Change, type Kept, addImport } from './files.ts';
import { Filing } from './filing.ts';
import { Hints } from './hints.ts';
import { type Icon, ICONS } from './icons.ts';
import { buildLook } from './look.ts';
import { Loop } from './loop.ts';
import { type Request, Magnet } from './magnet.ts';
import { Message } from './message.ts';
import { Player } from './player.ts';
import { buildReference } from './reference.ts';
import { tr, buildLang } from './say.ts';
import { Score } from './score.ts';
import { loadFiles, recall, remember, Vault } from './storage.ts';
import { Tree } from './tree.ts';
import { Work } from './work.ts';

/** 種類の決まっている部品。ほかは、ただの HTMLElement として扱う */
interface Parts {
  code: HTMLTextAreaElement;
  roll: HTMLCanvasElement;
  apply: HTMLButtonElement;
  wav: HTMLButtonElement;
  pick: HTMLInputElement;
}
const $ = <K extends string>(id: K) => document.getElementById(id) as K extends keyof Parts ? Parts[K] : HTMLElement;
const narrow = matchMedia('(max-width: 860px)');
const touch = matchMedia('(pointer: coarse)');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const quietly = { preventScroll: true };
const TREE = 'ferrode.tree'; // ファイルの一覧を出しているか

let program = new Program(); // いまの Program。止まっていても、譜面はこれを映す。最初の反映までは空
const edits = new Map<Program, Edit[]>(); // Program ごとの、反映後に入力された変更。光らせる場所を今の文字に合わせるため

/* ---------- 部品 ---------- */

const editor = new Editor($('code'), $('paint'), {
  onEdit: (e, path) => {
    if (path === 'main') for (const list of edits.values()) list.push(e);
    save();
    diagnosis.later();
    due();
  },
  onKey: e => hints.key(e),
  onScrub: () => evaluate('now', true),
});
const work = new Work(editor, () => program);
const message = new Message($('msg'), editor, {
  idle: 'Ctrl+Enter applies from the next bar  /  Alt+↑↓ on a number nudges it  /  Hover a word to see what it means',
  go: open,
});
const { say } = message;

const player = new Player({ hurry: () => magnet.touched, onBroken: broken });
const audition = new Audition({
  applied: () => work.applied,
  program: () => program,
  perform: text => perform(text, 'now'),
});

const score = new Score($('roll'), $('lanes'), press);
const chop = new Chop($('slices'), {
  read: name => {
    const st = work.track(name);
    return st && !program.tracks.get(name)?.bus ? { beats: program.beats, chop: readChop(st) } : null;
  },
  write: (name, slices) =>
    amend(src => {
      const st = ofType(parse(src).statements, 'track').find(s => s.name === name);
      return st && editChop(src, st, slices);
    }),
  say,
  onOpen: () => stage(program),
});
chop.onClose = name => lane(name, 'chop')?.focus();
const loop = new Loop($('loop'), $('ruler'), {
  here: () => Math.floor(position()),
  barAt: x => score.barAt(x),
  change: range => {
    player.setLoop(range);
    if (!range) say('Loop off');
    else if (range[1] - range[0] === 1) say(`Looping bar ${range[0] + 1}`);
    else say(`Looping bars ${range[0] + 1}–${range[1]}`);
  },
});

const tree = new Tree($('tree'), $('tabs'), {
  paths: () => [...editor.files.keys()],
  at: () => editor.path,
  marks: path => work.marks(path),
  within: dir => work.marksWithin(dir, tree.shut.has(dir)),
  say,
  save,
  shown: on => remember(TREE, on ? 'open' : 'shut'),
  open: (path, type) => {
    open(path);
    if (narrow.matches) tree.show(false);
    if (type && !touch.matches) $('code').focus(quietly); // 触る画面では、選んだだけで文字盤を出さない
  },
  create: path => {
    editor.add(path, '');
    open(path);
    $('code').focus(quietly);
    if (narrow.matches) tree.show(false);
  },
  rename: (from, to, folder) => filing.rename(from, to, folder),
  remove: (path, folder) => filing.remove(path, folder),
  bring: path => filing.bring(path),
});
const filing = new Filing({ editor, tree, work, message, open, save, changed, settle });

const magnet = new Magnet($('magnet'), $('pull'), {
  base: () => work.applied,
  files: () => work.appliedFiles,
  imported: () => work.imported,
  line: name => lineOf(work.applied, name),
  names: () => [...(audition.base ?? program).tracks.values()].filter(t => !t.bus).map(t => t.name),
  scene: () => program.sceneAt(bar()) || null,
  say,
  draw: () => ({ pos: position(), live: player.playing, program: audition.base ?? program }),
  hear: (text, name, where) => audition.hear(text, name, where),
  silent: name => {
    const t = name === null ? undefined : program.tracks.get(name);
    return !t || program.audible(t, bar()) ? null : (program.sceneAt(bar()) ?? '');
  },
  wake: () => {
    if (!player.playing) void play(audition.text ?? work.applied);
  },
  keep: (take, where) => {
    audition.drop();
    amend(src => placeTake(src, take, src === work.applied ? where : { ...where, after: null }));
    say('Written into the code. Ctrl+Z takes it back');
  },
  leave: () => {
    view(false);
    (magnet.name ? lane(magnet.name, 'spark') : $('lanes').querySelector<HTMLElement>('.out .spark'))?.focus(quietly);
  },
  lost: () => {
    document.body.classList.remove('claude');
    view(false);
  },
});

const alarm = new Alarm($('alarm'), {
  backup: () => void saveZip(),
  keep: () => alarm.show(vault.force(state())),
  other: () => location.reload(),
});

const hints = new Hints(editor, {
  analysis: () => work.analysis,
  issuesAt: pos => diagnosis.issuesAt(pos),
  bring: path => {
    const e = addImport(editor.text, path);
    if (!e) return;
    editor.replace(...e, null);
    say(`Added: import ${path}`);
  },
});
const diagnosis = new Diagnosis(editor, work, message, { hinting: () => hints.open, redraw: redrawTree });

/** 譜面の左にある、トラック name のボタン。刻みの幅のように同じ kind が並ぶ所は、value で選ぶ */
function lane(name: string, kind: string, value = ''): HTMLElement | null {
  return $('lanes').querySelector<HTMLElement>(`li[data-name="${name}"] .${kind}${value ? `[value="${value}"]` : ''}`);
}
/** いま聞こえている位置(小節)。止まっていれば、次に再生を始める所 */
function position(): number {
  return player.position ?? loop.range?.[0] ?? 0;
}
const bar = () => F(Math.floor(position()));

/** 譜面に曲を映す。切り分けの帯も、いまの文字に合わせ直す */
function stage(next: Program): void {
  chop.sync();
  const before = audition.base && magnet.moved && magnet.name ? { program: audition.base, name: magnet.name } : null;
  score.setProgram(next, chop, player.quiet, before);
}

/* ---------- 反映 ---------- */

/** 切り替える時。次の小節からか、すぐに */
type When = 'bar' | 'now';

let marked = ''; // 木に印を付けたときの、反映待ちのファイル
/** まだ反映していない変更があれば、Apply を青く灯す */
function due(redraw = false): void {
  $('apply').classList.toggle('due', work.waiting);
  const now = [...editor.pages.keys()].filter(p => work.unsaved(p)).join();
  if (redraw || now !== marked) redrawTree();
  marked = now;
}

/** いま書いてある文字を反映する */
function evaluate(when: When = 'bar', quiet = false): void {
  const made = work.study();
  diagnosis.cancel();
  diagnosis.catchUp();
  work.take(made);
  due(true);
  program = made.program;
  edits.set(program, []);
  rebase();
  stage(program);
  const at = follows(program, when);
  let note = '';
  if (!quiet) {
    if (at === null) note = opening ? '' : 'Press Play to hear it';
    else note = when === 'now' ? 'Applied' : `Applies from bar ${at.valueOf() + 1}`;
  }
  diagnosis.report(made.errors, made.warnings, note);
}
/** 曲の側が変わったので、試聴を終えて円を中央に戻す */
function rebase(): void {
  audition.end();
  magnet.settle();
}

/** 演奏を next へ切り替える。戻り値は切り替わる小節 */
function follows(next: Program, when: When): Fraction | null {
  const at = player.swap(next, when);
  const live = new Set([next, ...player.programs]);
  for (const k of edits.keys()) if (!live.has(k)) edits.delete(k);
  return at;
}

/** エディタの文字とは別の text を鳴らす。光らせる場所は、エディタの文字との違いから割り出す */
function perform(text: string, when: When): void {
  program = analyze(text, program, work.appliedFiles).program;
  edits.set(program, changes(text, editor.read('main')));
  stage(program);
  follows(program, when);
}

/**
 * 画面の操作による書き換え。op(文字) は [from, to, 文字] か、当てはまらなければ null。
 * まだ反映していない書きかけがあれば、それはそのまま待たせて、この操作の分だけを鳴らす
 */
function amend(op: (src: string) => Change | null | undefined): void {
  const { waiting } = work;
  const e = op(editor.read('main'));
  const a = waiting ? op(work.applied) : null;
  if (!e) return;
  rewrite(...e);
  if (!waiting) {
    evaluate('now');
    return;
  }
  if (a) work.applied = splice(work.applied, a);
  rebase();
  perform(work.applied, 'now');
  due();
  say('Applied. Your other edits still wait for Apply');
}
/** 画面の操作で文字を書き換える。カーソルの位置と、操作していた場所は変えない */
function rewrite(from: number, to: number, s: string): void {
  const was = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const slot = was?.closest('#slices') ? was.dataset.i : undefined;
  const name = was?.closest<HTMLElement>('#lanes li')?.dataset.name;
  const kind = was?.className ?? '';
  const value = was instanceof HTMLButtonElement ? was.value : '';
  editor.write('main', from, to, s);
  if (slot) setTimeout(() => $('slices').querySelectorAll('button')[Number(slot)]?.focus(quietly));
  else if (name) setTimeout(() => lane(name, kind, value)?.focus(quietly));
}

/** 入力欄の外で Ctrl+Z を押したときも、画面の操作による書き換えを一つ戻して鳴らす */
function undo(): void {
  if (editor.undo('main')) evaluate('now');
}

/* ---------- 演奏 ---------- */

/** 音声の準備を待っている再生。待っていなければ null */
let opening: symbol | null = null;
/** text を渡すと、エディタの文字の代わりにそれを鳴らす(試聴) */
async function play(text: string | null = null): Promise<void> {
  if (player.playing) {
    stop();
    return;
  }
  // 鳴らすのは、押したときの文字。準備を待つ間に打った文字は、ふだんどおり Apply を待つ
  const made = text === null ? work.study() : analyze(text, program, work.appliedFiles);
  program = made.program;
  edits.clear();
  edits.set(program, text === null ? [] : changes(text, editor.read('main')));
  if (text === null) {
    work.take(made);
    due();
    rebase();
    diagnosis.report(made.errors, made.warnings, '');
  }
  stage(program);
  // 準備は終わらないこともあるので、もう一度押されたら頼み直す。始めるのは、先に終わった一つだけ
  const mine = (opening ??= Symbol());
  try {
    await player.open();
  } catch (e) {
    if (opening !== mine) return;
    opening = null;
    say(`Could not start audio: ${messageOf(e)}`);
    return;
  }
  if (opening !== mine) return;
  opening = null;
  score.clear();
  player.start(program, loop.range); // 待つ間に反映していれば、program はもう新しいもの
  showPlaying(true);
}
function stop(): void {
  player.stop();
  showPlaying(false);
  editor.mark('active', []);
}
function showPlaying(on: boolean): void {
  document.body.classList.toggle('on', on);
  $('play').setAttribute('aria-label', on ? 'Stop' : 'Play');
}

let warned = 0;
/** 発散した音を止めた知らせ。同じ音色が鳴るたびに呼ばれるので、表示は 1 秒に 1 回まで */
function broken(track: string, fx?: string): void {
  if (performance.now() - warned < 1000) return;
  warned = performance.now();
  say(brokenNotice(track, fx));
}

const asList = <T>(x: T | null): T[] => (x === null ? [] : [x]);
let lit = ''; // いま光らせている範囲
/** 鳴っている音の、コードの中での場所を光らせる */
function light(notes: Shown[]): void {
  const ranges = calm.matches
    ? []
    : notes.flatMap(e => e.loc.flatMap(l => asList(follow(l, edits.get(e.program) ?? []))));
  const key = ranges.join(';');
  if (editor.path !== 'main' || key === lit) return;
  lit = key;
  editor.mark('active', ranges);
}
function frame(): void {
  requestAnimationFrame(frame);
  const now = position();
  const heard = player.hear();
  if (heard) light(heard.notes);
  else lit = '';
  const pg = heard?.program ?? program;
  magnet.frame();
  const { firstChild, lastChild } = $('pos');
  if (firstChild) firstChild.nodeValue = `${Math.floor(now) + 1}`;
  if (lastChild) lastChild.textContent = `.${Math.floor((now % 1) * pg.beats) + 1}`;
  if (document.body.classList.contains('field')) return;
  const programAt = (c: number) => (c > now ? (player.transport?.current.program ?? pg) : pg);
  score.draw(now, heard?.wave ?? null, programAt, loop.range, loop.shown);
}

/* ---------- 譜面のボタン ---------- */

function press(name: string | undefined, kind: string, value: string): void {
  if (kind === 'hush') hush();
  else if (kind === 'spark') askFor({ name: name ?? null });
  else if (name === undefined) return;
  else if (kind === 'chop') chop.toggle(name);
  else if (kind === 'grid') {
    chop.setGrid(Number(value));
    lane(name, kind, value)?.focus(quietly);
  } else if (kind === 'clear') chop.clear();
  else toggle(name, kind);
}
function hush(): void {
  player.hush();
  stage(program);
  $('lanes').querySelector<HTMLElement>('.hush')?.focus(quietly);
  say(player.quiet ? 'Sound off. The music keeps running' : 'Sound on');
}
/** Mute と Solo は、行頭の - や ! を書き換える。演奏の状態は常に文字の側にある */
function toggle(name: string, kind: string): void {
  const mark = kind === 'mute' ? '-' : '!';
  amend(src => {
    const heads = src.matchAll(/^([-!]?)([ \t]*)([\p{L}_][\p{L}\p{N}_]*)(?=[ \t]*:)/gmu);
    const m = [...heads].find(x => x[3] === name);
    return m && [m.index, m.index + m[1].length, m[1] === mark ? '' : mark];
  });
}

/* ---------- ファイル ---------- */

/** 保存するもの */
function state(): Kept {
  return {
    main: editor.read('main'),
    files: editor.files,
    folders: [...tree.folders],
    tabs: tree.opened,
    shut: [...tree.shut],
    at: editor.path,
  };
}
function save(): void {
  alarm.show(vault.save(state()));
}
/** 名前を打っている間は、木を書き直さない */
function redrawTree(): void {
  if (!tree.edit) tree.draw();
}
/** ファイルが増えたり減ったりした後 */
function changed(): void {
  save();
  diagnosis.later();
  due(true);
}
/** 音の変わらない操作の後。ほかに待っている変更がなければ(quiet)、そのまま反映する */
function settle(quiet: boolean): void {
  if (quiet) {
    evaluate('now', true);
    return;
  }
  diagnosis.later();
  due(true);
}
/** ファイルを開く。from があれば、その場所へ移る */
function open(path: string, from?: number, to?: number): void {
  view(false);
  editor.open(path);
  lit = '';
  $('code').placeholder = path === 'main' ? '' : tr('Write synth, fn or fx here, then import this file from main');
  tree.reveal(editor.path);
  diagnosis.catchUp();
  if (from !== undefined) editor.goto(from, to);
  if (!message.offering) message.idle(); // 前のファイルでの知らせは、もう関係ない
  diagnosis.check(false);
  offerOut();
  save();
}
/** カーソルが定義の中にあるときだけ、別のファイルへ移すボタンを出す */
function offerOut(): void {
  $('out').hidden = !filing.definition;
}
document.addEventListener('selectionchange', () => {
  if (document.activeElement === $('code')) offerOut();
});
$('out').innerHTML = ICONS.out;
$('out').onclick = () => {
  filing.moveOut();
  offerOut();
};
/** Ctrl を押しながらのクリックで、その言葉が定義されている所を開く */
$('code').addEventListener('click', e => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  const o = origin(work.analysis, $('code').selectionStart);
  if (o) open(o.file ?? 'main', o.from, o.to);
});

/* ---------- 画面の切り替えと、Claude への頼み ---------- */

/** on なら磁石、そうでなければ譜面とコード。演奏にも寄せ方にも触らない */
function view(on: boolean): void {
  document.body.classList.toggle('field', on);
  $('to-magnet').setAttribute('aria-pressed', String(on));
  $('to-score').setAttribute('aria-pressed', String(!on));
  if (on && !magnet.name && !magnet.asked && !magnet.brief)
    magnet.show({ name: [...program.tracks.values()].find(t => !t.bus)?.name ?? null });
  magnet.view(on);
  $('code').tabIndex = on ? -1 : 0;
  if (on && document.activeElement === $('code')) magnet.me.focus(quietly); // 見えない入力欄に、文字を打たせない
  if (!on) editor.sync();
}
function askFor(what: Request): void {
  view(true);
  magnet.show(what);
}
/** カーソルの場所から頼む。トラックの上なら変奏、注釈の上ならその注文に合う新しいパート */
function askHere(): void {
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
  const eol = src.indexOf('\n', caret) < 0 ? src.length : src.indexOf('\n', caret);
  const note = /^\s*#\s*(.+)/.exec(src.slice(src.lastIndexOf('\n', caret - 1) + 1, eol));
  if (note) {
    if (src !== work.applied) evaluate('bar');
    askFor({ brief: note[1].slice(0, 300), after: eol });
    return;
  }
  const st = ofType(work.analysis.statements, 'track').find(s => s.from <= caret && caret <= s.to);
  const track = st && program.tracks.get(st.name);
  askFor(st && track && !track.bus ? { name: st.name } : {});
}

/* ---------- 書き出し ---------- */

let downloads: Downloads | null = null; // claude.ai のページでの保存先
if (!['localhost', '127.0.0.1'].includes(location.hostname)) {
  $('wav').hidden = true;
  document.body.classList.toggle('no-save', !!window.claude); // ふつうのサーバーに置いたものなら、そのまま保存できる
  void window.claude?.use?.('downloads').then(d => {
    downloads = d;
    $('wav').hidden = !d;
    document.body.classList.toggle('no-save', !d);
    if (!d) return;
    const s = $('wav').querySelector('span');
    if (!s) return;
    s.dataset.say = `${s.dataset.say || s.textContent}. Comes in a ZIP`;
    s.textContent = tr(s.dataset.say);
  });
  void window.claude?.use?.('sample').then(s => {
    magnet.sample = s;
    document.body.classList.toggle('claude', !!s);
  });
}
async function exportNow(): Promise<void> {
  const made = work.whole;
  if (made.errors.length) {
    diagnosis.report(made.errors, made.warnings, '');
    return;
  }
  $('wav').disabled = true;
  await exportWav(made.program, { downloads, say, onBroken: broken });
  $('wav').disabled = false;
}

/** ファイル一式を ZIP にして保存する */
const saveZip = () => exportZip(bundle(state()), { downloads, say });
/** ZIP のファイルを入れる。main は Ctrl+Z で戻せ、ほかの同じ名前のファイルは kept へ残す */
async function openZip(zip: Blob): Promise<void> {
  try {
    const { main, files, skipped } = await unbundle(new Uint8Array(await zip.arrayBuffer()));
    const done = main === null ? 'Files added' : 'Files opened. Ctrl+Z brings back the previous main';
    const left = `Left out, because the names cannot be used: ${skipped.join(', ')}`;
    bringIn(main, Object.fromEntries(files), skipped.length ? [done, left] : [done]);
  } catch (e) {
    say(`Could not open the files: ${messageOf(e)}`);
  }
}

/* ---------- ボタンとキー ---------- */

$('play').onclick = () => play();
$('apply').onclick = () => evaluate('bar');
$('to-score').innerHTML = ICONS.score;
$('to-score').onclick = () => view(false);
$('to-magnet').innerHTML = ICONS.magnet;
$('to-magnet').onclick = () => view(true);
view(false);

for (const [id, icon] of [
  ['shut', 'close'],
  ['wav', 'export'],
  ['save', 'export'],
  ['load', 'import'],
  ['help', 'book'],
] satisfies [string, Icon][])
  $(id).insertAdjacentHTML('afterbegin', ICONS[icon]);
$('wav').onclick = () => {
  $('menu').hidePopover();
  void exportNow();
};
$('save').onclick = () => {
  $('menu').hidePopover();
  void saveZip();
};
$('load').onclick = () => {
  $('menu').hidePopover();
  $('pick').click();
};
$('pick').onchange = () => {
  const zip = $('pick').files?.[0];
  if (zip) void openZip(zip);
  $('pick').value = ''; // 同じファイルを、続けて選べるように
};
$('help').onclick = () => {
  const r = $('ref');
  r.hidden = !r.hidden;
  $('help').setAttribute('aria-pressed', String(!r.hidden));
  $('menu').hidePopover();
  if (!r.hidden) $('shut').focus();
};
$('shut').onclick = () => {
  $('help').click();
  $('more').focus();
};
$('menu').addEventListener('beforetoggle', () =>
  $('menu').style.setProperty('--under', `${document.querySelector('header')?.offsetHeight ?? 0}px`),
);

/** Ctrl と一緒に押すキー。当てはまらなければ undefined */
function shortcut({ key, code, shiftKey, altKey }: KeyboardEvent): (() => void) | undefined {
  if (key === 'Enter') return () => evaluate(shiftKey ? 'now' : 'bar');
  if (shiftKey && (key === '>' || code === 'Period')) return () => loop.toggle();
  if (key === '.') return () => play();
  if (shiftKey || altKey) return undefined;
  if (key.toLowerCase() === 'z' && document.activeElement !== $('code')) return undo; // 入力欄の中では editor.ts が受け持つ
  if (key.toLowerCase() === 'k') return askHere;
  if (key.toLowerCase() === 'b')
    return () => {
      view(false);
      tree.show(!tree.shown, true);
    };
  return undefined;
}
addEventListener('keydown', e => {
  const act = (e.ctrlKey || e.metaKey) && shortcut(e);
  if (!act) return;
  e.preventDefault();
  act();
});
document.addEventListener('visibilitychange', () => player.pump());

/* ---------- メニューの中身 ---------- */

/** ファイルを入れ、main があれば差し替える。notes は、終わった後に出す知らせ */
function bringIn(main: string | null, files: Record<string, string>, notes: string[] = []): void {
  const moved = filing.install(files);
  if (main === null) {
    save();
    due(true);
    diagnosis.cancel(); // 後から出る診断に、下の知らせを消させない
    diagnosis.check(true);
  } else {
    open('main');
    editor.replace(0, editor.text.length, main, [0, 0]); // Ctrl+Z で元の曲に戻せる
    $('editor').scrollTop = 0;
    evaluate('bar');
    save();
  }
  if (moved.length) notes = [...notes, `Your own version of the file is kept as ${moved.join(', ')}`];
  message.tell(notes);
}
function openExample({ code, files = {} }: Example): void {
  $('menu').hidePopover();
  bringIn(code, files);
}
for (const x of EXAMPLES) {
  const b = document.createElement('button');
  const name = document.createElement('b');
  const about = document.createElement('span');
  name.textContent = x.name;
  about.textContent = about.dataset.say = x.about;
  b.value = x.id;
  b.append(name, about);
  b.onclick = () => openExample(x);
  $('examples').append(b);
}

/** 早見表の項目を、カーソルの位置に書き込む */
function insert(s: string): void {
  $('code').focus(quietly);
  const p = $('code').selectionEnd;
  editor.replace(p, p, (p && !/\s/.test(editor.text[p - 1]) ? ' ' : '') + s);
}
const reference = () => buildReference($('ref'), insert);
reference();
buildLook($('look'));
buildLang($('lang'), () => {
  reference();
  stage(program);
  magnet.list();
  diagnosis.later();
  message.idle();
});

/* ---------- 始まり ---------- */

const kept = loadFiles();
editor.add('main', kept?.main || EXAMPLES[0].code);
for (const [p, text] of kept?.files ?? []) editor.add(p, text);
tree.folders = new Set(kept?.folders);
tree.shut = new Set(kept?.shut);
tree.opened = kept?.tabs ?? [];
const vault = new Vault(state());
edits.clear();
$('code').setSelectionRange(0, 0);
evaluate();
tree.show(!narrow.matches && recall(TREE) !== 'shut');
if (kept?.at && kept.at !== 'main') open(kept.at);
void document.fonts?.ready.then(() => editor.sync());
requestAnimationFrame(frame);
