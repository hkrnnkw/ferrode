// メニュー。外観と言語、書き出しと読み込み、早見表、曲例。

import { type Example, EXAMPLE_LESSONS, EXAMPLE_SONGS } from '../examples/index.ts';
import type { OnBroken } from '../src/dsp/protocol.ts';
import type { OnFull, Program } from '../src/lang/program.ts';
import { bundle, unbundle } from './bundle.ts';
import { type Downloads, borrow, isHosted, getMessage } from './claude.ts';
import { $, el } from './dom.ts';
import { exportWav, exportZip } from './export.ts';
import type { Kept } from './files.ts';
import { isAdrift } from './head.ts';
import { type Icon, ICONS } from './icons.ts';
import { buildLook } from './look.ts';
import { buildReference } from './reference.ts';
import { buildLang, formatKeys } from './say.ts';

interface Hooks {
  /** WAV にする曲。誤りがあれば、それを知らせて null */
  getSong: () => Program | null;
  /** 保存するファイル一式 */
  getState: () => Kept;
  /** ファイルを入れ、main があれば差し替える。notes は、終わった後に出す知らせ */
  bringIn: (main: string | null, files: Record<string, string>, notes?: string[]) => void;
  /** 早見表の項目を書き込む */
  insert: (text: string) => void;
  /** コードの中を探す欄を出す */
  find: () => void;
  /** 説明文の言語が変わった */
  relabel: () => void;
  onBroken: OnBroken;
  onFull: OnFull;
  say: (text: string) => void;
}

export class Menu {
  private readonly hooks: Hooks;
  private downloads: Downloads | null = null; // claude.ai のページでの保存先
  constructor(hooks: Hooks) {
    this.hooks = hooks;
    this.buildButtons();
    if (isHosted()) this.borrow();
    for (const [title, list] of [
      ['Example songs', EXAMPLE_SONGS],
      ['Lessons', EXAMPLE_LESSONS],
    ] satisfies [string, Example[]][])
      $('examples').append(el('h2', '', title), ...list.map(x => this.buildExample(x)));
    const showReference = () => buildReference($('ref'), hooks.insert);
    showReference();
    buildLook($('look'));
    buildLang($('lang'), () => {
      showReference();
      hooks.relabel();
    });
  }

  private buildButtons(): void {
    for (const [id, icon] of [
      ['shut', 'close'],
      ['wav', 'export'],
      ['save', 'export'],
      ['load', 'import'],
      ['seek', 'find'],
      ['help', 'book'],
    ] satisfies [string, Icon][])
      $(id).insertAdjacentHTML('afterbegin', ICONS[icon]);
    $('wav').onclick = () => {
      $('menu').hidePopover();
      void this.saveWav();
    };
    $('save').onclick = () => {
      $('menu').hidePopover();
      void this.saveZip();
    };
    $('load').onclick = () => {
      $('menu').hidePopover();
      $('pick').click();
    };
    $('pick').onchange = () => {
      const zip = $('pick').files?.[0];
      if (zip) void this.openZip(zip);
      $('pick').value = ''; // 同じファイルを、続けて選べるように
    };
    $('seek').onclick = () => this.hooks.find();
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
    $('menu').addEventListener('beforetoggle', e => {
      $('menu').style.setProperty('--under', `${$('head').offsetHeight}px`);
      // 文字盤が出ていると、メニューは見えている所の外に開く。文字盤をしまえば、窓は元の所へ戻る
      if (e.newState === 'open' && isAdrift() && document.activeElement instanceof HTMLElement)
        document.activeElement.blur();
    });
  }
  private buildExample({ id, name, about, code, files = {} }: Example): HTMLElement {
    const note = el('span', '', about);
    note.dataset.say = about;
    const b = el('button', '', el('b', '', name), note);
    b.value = id;
    b.onclick = () => {
      $('menu').hidePopover();
      this.hooks.bringIn(formatKeys(code), files); // 注釈に、キーの案内がある
    };
    return b;
  }

  /* ---------- 書き出しと読み込み ---------- */

  /** claude.ai のページで、保存先を借りる */
  private borrow(): void {
    document.body.classList.toggle('no-save', !!window.claude); // ふつうのサーバーに置いたものなら、そのまま保存できる
    if (!window.claude?.use) return;
    void borrow(window.claude.use('downloads')).then(d => {
      this.downloads = d;
      document.body.classList.toggle('no-save', !d);
    });
  }
  private async saveWav(): Promise<void> {
    const { getSong, say, onBroken, onFull } = this.hooks;
    const program = getSong();
    if (!program) return;
    $('wav').disabled = true;
    await exportWav(program, { downloads: this.downloads, say, onBroken, onFull });
    $('wav').disabled = false;
  }
  /** ファイル一式を ZIP にして保存する */
  saveZip(): Promise<void> {
    return exportZip(bundle(this.hooks.getState()), { downloads: this.downloads, say: this.hooks.say });
  }
  /** ZIP のファイルを入れる。main は Ctrl+Z で戻せ、ほかの同じ名前のファイルは kept へ残す */
  private async openZip(zip: Blob): Promise<void> {
    try {
      const { main, files, skipped } = await unbundle(new Uint8Array(await zip.arrayBuffer()));
      const done = main === null ? 'Files added' : 'Files opened';
      const left = `Left out, because the names cannot be used: ${skipped.join(', ')}`;
      this.hooks.bringIn(main, Object.fromEntries(files), skipped.length ? [done, left] : [done]);
    } catch (e) {
      this.hooks.say(`Could not open the files: ${getMessage(e)}`);
    }
  }
}
