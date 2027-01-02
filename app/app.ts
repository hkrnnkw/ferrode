// 画面全体の配線。部品どうしを結び、画面の切り替えとキーを受け持つ。
//
//   flow      「書く・反映する・鳴らす」の流れ。いまの Program を持つ
//   work      書いている文字と、反映した文字
//   player    演奏の時計と音声の出口    glow     鳴っている音を、文字の上で光らせる
//   audition  文字を変えない試聴(AI の案と円の位置)
//   diagnosis 入力中の誤り            message  画面の下の知らせ
//   filing    ファイルの操作          tree     その一覧
//   score     上半分の譜面            magnet   上半分の磁石        split    上下の境
//   find      コードの中の検索と置換
//   lane      トラックのメニュー(切り分け・複製・削除)
//   parts     譜面の下の、新しいパートの帯
//   draft     磁石で寄せている文の下書き
//   head      上の段を、見えている所に留める
//   menu      書き出しと読み込み、早見表、曲例

import { EXAMPLE_LESSONS } from '../examples/index.ts';
import { formatBrokenNotice, formatFullNotice } from '../src/runtime/notice.ts';
import { F } from '../src/core/fraction.ts';
import { findOrigin } from '../src/lang/assist.ts';
import { parse } from '../src/lang/parser.ts';
import type { Program } from '../src/lang/program.ts';
import { filterByType } from '../src/lang/syntax.ts';
import { type Where, findLine, placeTake } from './ask.ts';
import { Alarm } from './alarm.ts';
import { Audition } from './audition.ts';
import { isHosted } from './claude.ts';
import { Connect } from './connect.ts';
import { makeAsk } from './errand.ts';
import { type Deed, LaneMenu, makeCopyName, duplicate, remove, listTracks } from './lane.ts';
import { askLent, fetchOffered } from './lent.ts';
import { makeSampler } from './service.ts';
import { Chop, readChop, editChop } from './chop.ts';
import { Diagnosis, filterIssuesAt } from './diagnosis.ts';
import { $ } from './dom.ts';
import { Draft } from './draft.ts';
import { Editor } from './editor.ts';
import { type Kept, addImport } from './files.ts';
import { Filing } from './filing.ts';
import { Find } from './find.ts';
import { Flow } from './flow.ts';
import { Glow } from './glow.ts';
import { pinHead } from './head.ts';
import { Hints } from './hints.ts';
import { ICONS } from './icons.ts';
import { Loop } from './loop.ts';
import { type Request, Magnet } from './magnet.ts';
import { Menu } from './menu.ts';
import { Message } from './message.ts';
import { Player } from './player.ts';
import { tr } from './say.ts';
import { Parts } from './parts.ts';
import { type Act, Score } from './score.ts';
import { Split } from './split.ts';
import { loadFiles, Opening, recall, remember, Vault } from './storage.ts';
import { Tree } from './tree.ts';
import { Work } from './work.ts';

const narrow = matchMedia('(max-width: 860px)');
const touch = matchMedia('(pointer: coarse)');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const quietly = { preventScroll: true };
const TREE = 'ferrode.tree'; // ファイルの一覧を出しているか

/* ---------- 部品 ---------- */

const editor = new Editor($('code'), $('paint'), {
  onEdit: (edits, path) => {
    if (path === 'main') glow.recordEdits(edits);
    save();
    diagnosis.schedule();
    showDue();
    draft.place();
    if (path === editor.path) find.refresh();
  },
  onKey: e => hints.handleKey(e) || find.escape(e),
  onScrub: () => flow.evaluate('now', true),
});
const glow = new Glow(editor);
const work = new Work(editor, () => flow.program);
const message = new Message($('msg'), editor, open);
const { say } = message;

const player = new Player({
  shouldHurry: () => magnet.touched,
  onBroken: reportBroken,
  onFull: reportFull,
  onDead: () => flow.handleDeath(),
});
const audition = new Audition({
  getApplied: () => work.applied,
  getProgram: () => flow.program,
  perform: text => flow.perform(text),
});

const score = new Score($('roll'), $('lanes'), press);
const chop = new Chop($('slices'), {
  read: name => {
    const st = work.findTrack(name);
    return st && !flow.program.tracks.get(name)?.bus ? { beats: flow.program.beats, chop: readChop(st) } : null;
  },
  write: (name, slices) =>
    flow.amend(src => {
      const st = filterByType(parse(src).statements, 'track').find(s => s.name === name);
      return st && editChop(src, st, slices);
    }),
  say,
  onOpen: () => showProgram(flow.program),
});
chop.onClose = name => findLaneButton(name, 'more')?.focus();
new LaneMenu(runDeed, () => chop.name);
const loop = new Loop($('loop'), $('ruler'), {
  getHere: () => Math.floor(getPosition()),
  getBarAt: x => score.getBarAt(x),
  onChange: range => {
    player.setLoop(range);
    if (!range) say('Loop off');
    else if (range[1] - range[0] === 1) say(`Looping bar ${range[0] + 1}`);
    else say(`Looping bars ${range[0] + 1}–${range[1]}`);
  },
});

const tree = new Tree($('tree'), $('tabs'), {
  listPaths: () => [...editor.files.keys()],
  getPath: () => editor.path,
  getMarks: path => work.getMarks(path),
  getMarksWithin: dir => work.getMarksWithin(dir, tree.shut.has(dir)),
  say,
  save,
  onShow: on => remember(TREE, on ? 'open' : 'shut'),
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
const filing = new Filing({ editor, tree, work, message, open, save, onChange: handleChange, settle });

/** 反映待ちの文字の中では、注釈の次という場所は当てにできない */
const adjustWhere = (src: string, where: Where): Where => (src === work.applied ? where : { ...where, after: null });
const draft: Draft = new Draft(editor, {
  adjustWhere,
  getBase: () => work.applied,
  handleKey: e => hints.handleKey(e),
  onBegin: () => magnet.hush(),
  edit: code => magnet.edit(code),
  onCheck: () => magnet.guard(),
  onEdit: () => void magnet.handleEdit(),
  keep: () => magnet.keep(),
  say,
});
const magnet: Magnet = new Magnet($('magnet'), $('acts'), {
  getBase: () => work.applied,
  getFiles: () => work.appliedFiles,
  getImported: () => work.imported,
  findLine: name => findLine(work.applied, name),
  listNames: () => [...(audition.base ?? flow.program).tracks.values()].filter(t => !t.bus).map(t => t.name),
  getScene: () => flow.program.getSceneAt(getBar()) || null,
  say,
  getPlayback: () => ({ pos: getPosition(), live: player.playing, program: audition.base ?? flow.program }),
  hear: (text, name, where) => audition.hear(text, name, where),
  findSilentScene: name => {
    const t = name === null ? undefined : flow.program.tracks.get(name);
    return !t || flow.program.isAudible(t, getBar()) ? null : (flow.program.getSceneAt(getBar()) ?? '');
  },
  wake: () => {
    if (!player.playing) void flow.play(audition.text ?? work.applied);
  },
  keep: (take, where) => {
    audition.drop();
    flow.amend(src => placeTake(src, take, adjustWhere(src, where)));
    say('Written into the code');
  },
  leave: () => {
    setView(false);
    const from = magnet.adding ? findPartButton() : findLaneButton(magnet.name ?? '', 'magnet');
    // Part のボタンは、AI につないでいなければ隠れている
    (from?.offsetParent ? from : ($('lanes').querySelector<HTMLElement>('.magnet') ?? $('code'))).focus(quietly);
  },
  showDraft: (take, where) => draft.show(take, where),
  isStuck: () => draft.stuck,
  isWriting: () => draft.writing,
  onSettle: () => draft.settle(),
  look: name => draft.look(name),
  onLost: () => {
    connect.handleLost();
  },
  invite,
  onChange: () => parts.refresh(),
});
const parts: Parts = new Parts($('parts'), {
  getMagnet: () => magnet,
  onTurn: (open, had) => {
    showProgram(flow.program);
    if (open) $('lanes').querySelector('.out')?.scrollIntoView({ block: 'nearest' });
    else if (had && magnet.name) findLaneButton(magnet.name, 'magnet')?.focus(quietly);
  },
  onLeave: () => findPartButton()?.focus(quietly),
  mix: () => {
    magnet.plant();
    setView(true);
    magnet.me.focus(quietly);
  },
});

const alarm = new Alarm($('alarm'), {
  backUp: () => void menu.saveZip(),
  keep: () => alarm.show(vault.force(getState())),
  useOther: () => location.reload(),
});

const hints = new Hints(editor, {
  getAnalysis: () => work.analysis,
  findIssuesAt: pos => diagnosis.findIssuesAt(pos),
  bring: path => {
    const e = addImport(editor.text, path);
    if (!e) return;
    editor.replace(...e, null);
    say(`Added: import ${path}`);
  },
});
const find = new Find($('find'), editor, {
  reach: () => {
    $('menu').hidePopover();
    if (narrow.matches) tree.show(false);
    if (getComputedStyle($('desk')).visibility === 'hidden') $('shut').click(); // 狭い画面の早見表は、コードを隠す
  },
  onMove: () => {
    hints.dismiss();
    offerOut();
  },
  say,
});
/** 下書きを曲に入れたつもりで調べた結果 */
const studyDraft = () => work.suppose(draft.field.text);
hints.attach(draft.field, {
  getAnalysis: studyDraft,
  findIssuesAt: pos => filterIssuesAt(studyDraft(), pos),
});
const diagnosis = new Diagnosis(editor, work, message, { redraw: redrawTree });

const flow = new Flow(
  { editor, work, player, glow, diagnosis },
  {
    showProgram: next => {
      showProgram(next);
      setTimeout(() => opening.finish(), 500); // 譜面を描き終えるのを待つ
    },
    rebase: () => {
      audition.drop();
      const trial = magnet.settle(); // 円を中央に戻す
      return trial && audition.carry(flow.program, trial);
    },
    showDue,
    rewrite,
    onPlayingChange: on => {
      if (on) score.clear();
      document.body.classList.toggle('on', on);
      $('play').setAttribute('aria-label', on ? 'Stop' : 'Play');
    },
    getLoop: () => loop.range,
    say,
  },
);

/** 譜面の左にある、トラック name のボタン。刻みの幅のように同じ kind が並ぶ所は、value で選ぶ */
function findLaneButton(name: string, act: Act, value = ''): HTMLElement | null {
  return $('lanes').querySelector<HTMLElement>(
    `li[data-name="${name}"] [data-act="${act}"]${value ? `[value="${value}"]` : ''}`,
  );
}
const findPartButton = () => $('lanes').querySelector<HTMLElement>('.out .part');
/** いま聞こえている位置(小節)。止まっていれば、次に再生を始める所 */
function getPosition(): number {
  return player.position ?? loop.range?.[0] ?? 0;
}
const getBar = () => F(Math.floor(getPosition()));

/** 譜面に曲を映す。切り分けの帯も、いまの文字に合わせ直す */
function showProgram(next: Program): void {
  chop.sync();
  const { track } = magnet;
  const was = audition.base && magnet.differs && track ? { program: audition.base, name: track } : null;
  score.setProgram(next, chop, { quiet: player.quiet, adding: parts.open, was });
}

/* ---------- 書き換えと反映待ち ---------- */

/** まだ反映していない変更があれば、Apply を青く灯す */
function showDue(redraw = false): void {
  $('apply').classList.toggle('due', work.waiting);
  const changed = work.remark();
  if (redraw || changed) redrawTree();
}

/** 画面の操作で文字を書き換える。カーソルの位置と、操作していた場所は変えない */
function rewrite(from: number, to: number, s: string): void {
  const was = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const slot = was?.closest('#slices') ? was.dataset.i : undefined;
  const name = was?.closest<HTMLElement>('#lanes li')?.dataset.name;
  const act = was?.dataset.act as Act | undefined;
  const value = was instanceof HTMLButtonElement ? was.value : '';
  editor.write('main', from, to, s);
  if (slot) setTimeout(() => $('slices').querySelectorAll('button')[Number(slot)]?.focus(quietly));
  else if (name && act) setTimeout(() => findLaneButton(name, act, value)?.focus(quietly));
}

/* ---------- 演奏 ---------- */

/** 発散した音を止めた知らせ */
function reportBroken(track: string, fx?: string): void {
  message.saySeldom(formatBrokenNotice(track, fx));
}
/** 音が多すぎて、鳴らさない小節に来た知らせ */
function reportFull(track: string): void {
  message.saySeldom(formatFullNotice(track));
}

function drawFrame(): void {
  requestAnimationFrame(drawFrame);
  const now = getPosition();
  const heard = player.hear();
  if (heard) glow.show(calm.matches ? [] : heard.notes);
  else glow.forget();
  const pg = heard?.program ?? flow.program;
  magnet.drawFrame();
  const { firstChild, lastChild } = $('pos');
  const [bars, beats] = [`${Math.floor(now) + 1}`, `.${Math.floor((now % 1) * pg.beats) + 1}`];
  if (firstChild && firstChild.nodeValue !== bars) firstChild.nodeValue = bars;
  if (lastChild && lastChild.textContent !== beats) lastChild.textContent = beats;
  if (document.body.classList.contains('field')) return;
  const getProgramAt = (c: number) => (c > now ? (player.transport?.current.program ?? pg) : pg);
  score.draw(now, heard?.wave ?? null, getProgramAt, loop.range, loop.shown);
}

/* ---------- 譜面のボタン ---------- */

function press(name: string | undefined, act: Act, value: string): void {
  if (act === 'hush') hush();
  else if (act === 'part') parts.toggle();
  else if (name === undefined) return;
  else if (act === 'magnet') askFor({ name });
  else if (act === 'more')
    return; // 開け閉めは LaneMenu が受け持つ
  else if (act === 'grid') {
    chop.setGrid(Number(value));
    findLaneButton(name, act, value)?.focus(quietly);
  } else if (act === 'clear') chop.clear();
  else toggle(name, act);
}
/** トラックのメニューで選んだこと */
function runDeed(name: string, what: Deed): void {
  if (what === 'chop') {
    chop.toggle(name);
    findLaneButton(name, 'more')?.focus(quietly);
  } else if (what === 'duplicate') {
    // 反映待ちの文字と鳴っている文字の両方に書くので、どちらでも空いている名前にする
    const taken = [editor.read('main'), work.applied].flatMap(listTracks);
    const copy = makeCopyName(name, new Set([...taken, ...flow.program.tracks.keys()]));
    flow.amend(src => duplicate(src, name, copy));
  } else {
    const row = findLaneButton(name, 'more')?.closest('li');
    const near = [row?.nextElementSibling, row?.previousElementSibling].map(
      x => (x as HTMLElement | null)?.dataset.name,
    );
    flow.amend(src => remove(src, name));
    const next = near.map(n => n && findLaneButton(n, 'more')).find(Boolean);
    (next || $('lanes').querySelector<HTMLElement>('.hush'))?.focus(quietly);
  }
}
function hush(): void {
  player.hush();
  showProgram(flow.program);
  $('lanes').querySelector<HTMLElement>('[data-act="hush"]')?.focus(quietly);
  say(player.quiet ? 'Sound off' : 'Sound on');
}
/** Mute と Solo は、行頭の - や ! を書き換える。演奏の状態は常に文字の側にある */
function toggle(name: string, act: 'mute' | 'solo'): void {
  const mark = act === 'mute' ? '-' : '!';
  flow.amend(src => {
    const heads = src.matchAll(/^([-!]?)([ \t]*)([\p{L}_][\p{L}\p{N}_]*)(?=[ \t]*:)/gmu);
    const m = [...heads].find(x => x[3] === name);
    return m && [m.index, m.index + m[1].length, m[1] === mark ? '' : mark];
  });
}

/* ---------- ファイル ---------- */

/** 保存するもの */
function getState(): Kept {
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
  alarm.show(vault.save(getState()));
}
/** 名前を打っている間は、木を書き直さない */
function redrawTree(): void {
  if (!tree.edit) tree.draw();
}
/** ファイルが増えたり減ったりした後 */
function handleChange(): void {
  save();
  diagnosis.schedule();
  showDue(true);
}
/** 音の変わらない操作の後。ほかに待っている変更がなければ(quiet)、そのまま反映する */
function settle(quiet: boolean): void {
  if (quiet) {
    flow.evaluate('now', true);
    return;
  }
  diagnosis.schedule();
  showDue(true);
}
/** ファイルを開く。from があれば、その場所へ移る */
function open(path: string, from?: number, to?: number): void {
  editor.open(path);
  glow.forget();
  draft.place();
  find.turn();
  $('code').placeholder = path === 'main' ? '' : tr('Write synth, fn or fx here, then import this file from main');
  tree.reveal(editor.path);
  if (from !== undefined) editor.goto(from, to);
  if (!message.offering) message.hush(); // 前のファイルでの知らせは、もう関係ない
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
  const o = findOrigin(work.analysis, $('code').selectionStart);
  if (o) open(o.file ?? 'main', o.from, o.to);
});

/* ---------- 画面の切り替えと、AI への頼み ---------- */

/** 上半分を、on なら磁石、そうでなければ譜面にする。下のコードにも、演奏にも、寄せ方にも触らない */
function setView(on: boolean): void {
  document.body.classList.toggle('field', on);
  magnet.setView(on);
  score.fit();
}
function askFor(what: Request): void {
  setView(true);
  magnet.show(what);
  magnet.me.focus(quietly); // 続けて矢印で引き、Enter で頼める
}
/** AI につないでいないので、つなぐ所へ案内する */
function invite(): void {
  say('Connect an AI first');
  connect.open();
}
/** カーソルの場所から頼む。トラックの上なら変奏、注釈の上ならその注文に合う新しいパート */
function askHere(): void {
  if (!magnet.able) {
    invite();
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
    if (src !== work.applied) flow.evaluate('bar');
    askFor({ brief: note[1].slice(0, 300), after: eol });
    return;
  }
  const st = filterByType(work.analysis.statements, 'track').find(s => s.from <= caret && caret <= s.to);
  const track = st && flow.program.tracks.get(st.name);
  askFor(st && track && !track.bus ? { name: st.name } : {});
}

const connect = new Connect($('ai'), link => {
  magnet.lend(link === 'lent' ? askLent : link && makeAsk(makeSampler(link)));
  document.body.classList.toggle('ai', !!link);
  parts.refresh();
});
// 手元のサーバーは貸さない
if (isHosted()) void fetchOffered().then(model => connect.lend(model));

/* ---------- ボタンとキー ---------- */

$('play').onclick = () => flow.play();
$('apply').onclick = () => flow.evaluate('bar');
setView(false);
pinHead();
new Split($('split'), $('halves'), () => {
  // ResizeObserver を待つと、引いている間の一コマごとに絵が遅れる
  score.fit();
  magnet.fit();
  hints.dismiss();
});

/** Ctrl と一緒に押すキー。当てはまらなければ undefined */
function findShortcut({ key, code, shiftKey, altKey }: KeyboardEvent): (() => void) | undefined {
  if (key === 'Enter') return () => flow.evaluate(shiftKey ? 'now' : 'bar');
  if (shiftKey && (key === '>' || code === 'Period')) return () => loop.toggle();
  if (key === '.') return () => flow.play();
  if (shiftKey || altKey) return undefined;
  if (
    key.toLowerCase() === 'z' &&
    !document.activeElement?.matches('input:not([type=range]), textarea, [contenteditable]')
  )
    return () => flow.undo(); // コードの欄では editor.ts が、ほかの欄ではブラウザが受け持つ
  if (key.toLowerCase() === 'i')
    // 下書きを書いている間は、コードのカーソルの場所から頼まない。書いた文が消えてしまう
    return document.activeElement?.matches('[contenteditable]') ? () => undefined : askHere;
  if (key.toLowerCase() === 'b') return () => tree.show(!tree.shown, true);
  return undefined;
}
addEventListener('keydown', e => {
  if (e.defaultPrevented && e.target === $('code')) return; // 説明を出す Ctrl+I のように、コードの欄で使ったキー
  const act = (e.ctrlKey || e.metaKey) && findShortcut(e);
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
    showDue(true);
    diagnosis.cancel(); // 後から出る診断に、下の知らせを消させない
    diagnosis.check(true);
  } else {
    open('main');
    editor.replace(0, editor.text.length, main, [0, 0]); // Ctrl+Z で元の曲に戻せる
    $('editor').scrollTop = 0;
    flow.evaluate('bar');
    save();
  }
  const kept = moved.length ? [`Your own version of the file is kept as ${moved.join(', ')}`] : [];
  message.tell([...notes, ...kept]);
}
/** 早見表の項目を、カーソルの位置に書き込む */
function insert(s: string): void {
  $('code').focus(quietly);
  const p = $('code').selectionEnd;
  editor.replace(p, p, (p && !/\s/.test(editor.text[p - 1]) ? ' ' : '') + s);
}
const menu = new Menu({
  getSong: () => {
    const { program, errors, warnings } = work.held ? work.study() : work.whole;
    if (errors.length) diagnosis.report(errors, warnings, '');
    return errors.length ? null : program;
  },
  getState,
  bringIn,
  insert,
  find: () => find.open(),
  relabel: () => {
    showProgram(flow.program);
    magnet.list();
    diagnosis.schedule();
    message.clear();
  },
  onBroken: reportBroken,
  onFull: reportFull,
  say,
});

/* ---------- 始まり ---------- */

const kept = loadFiles();
editor.add('main', kept?.main ?? EXAMPLE_LESSONS[0].code); // 自分で空にした曲は、空のまま開く
for (const [p, text] of kept?.files ?? []) editor.add(p, text);
tree.folders = new Set(kept?.folders);
tree.shut = new Set(kept?.shut);
tree.opened = kept?.tabs ?? [];
const vault = new Vault(getState());
const opening = new Opening();
addEventListener('pagehide', () => {
  if (!work.held) opening.finish();
});
$('code').setSelectionRange(0, 0);
if (opening.stuck) {
  work.held = true;
  showDue(true);
} else flow.evaluate();
tree.show(!narrow.matches && recall(TREE) !== 'shut');
if (kept?.at && kept.at !== 'main') open(kept.at);
if (opening.stuck)
  say(
    'Ferrode did not finish opening last time, so your code is shown but not applied. Check it, then press Apply',
    true,
  );
// 知らせの後ろに隠れる行も、送れば見えるようにする
new ResizeObserver(([{ target }]) => {
  $('halves').style.setProperty('--foot', `${(target as HTMLElement).offsetHeight}px`);
  draft.place();
}).observe($('foot'));
void document.fonts?.ready.then(() => editor.sync());
requestAnimationFrame(drawFrame);
