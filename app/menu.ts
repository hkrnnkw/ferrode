// メニュー。外観と言語、書き出しと読み込み、早見表、曲例。

import { type Example, EXAMPLES } from '../examples/index.ts';
import type { OnBroken } from '../src/dsp/protocol.ts';
import type { OnFull, Program } from '../src/lang/program.ts';
import { bundle, unbundle } from './bundle.ts';
import { type Downloads, borrow, hosted, messageOf } from './claude.ts';
import { $, el } from './dom.ts';
import { exportWav, exportZip } from './export.ts';
import type { Kept } from './files.ts';
import { type Icon, ICONS } from './icons.ts';
import { buildLook } from './look.ts';
import { buildReference } from './reference.ts';
import { buildLang, tr } from './say.ts';

interface Hooks {
  /** WAV にする曲。誤りがあれば、それを知らせて null */
  song: () => Program | null;
  /** 保存するファイル一式 */
  state: () => Kept;
  /** ファイルを入れ、main があれば差し替える。notes は、終わった後に出す知らせ */
  bringIn: (main: string | null, files: Record<string, string>, notes?: string[]) => void;
  /** 早見表の項目を書き込む */
  insert: (text: string) => void;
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
    this.buttons();
    if (hosted()) this.borrow();
    for (const x of EXAMPLES) $('examples').append(this.example(x));
    const reference = () => buildReference($('ref'), hooks.insert);
    reference();
    buildLook($('look'));
    buildLang($('lang'), () => {
      reference();
      hooks.relabel();
    });
  }

  private buttons(): void {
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
  }
  private example({ id, name, about, code, files = {} }: Example): HTMLElement {
    const note = el('span', '', about);
    note.dataset.say = about;
    const b = el('button', '', el('b', '', name), note);
    b.value = id;
    b.onclick = () => {
      $('menu').hidePopover();
      this.hooks.bringIn(code, files);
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
      if (!d) return;
      const s = $('wav').querySelector('span');
      if (!s) return;
      s.dataset.say = `${s.dataset.say || s.textContent}. Comes in a ZIP`;
      s.textContent = tr(s.dataset.say);
    });
  }
  private async saveWav(): Promise<void> {
    const { song, say, onBroken, onFull } = this.hooks;
    const program = song();
    if (!program) return;
    $('wav').disabled = true;
    await exportWav(program, { downloads: this.downloads, say, onBroken, onFull });
    $('wav').disabled = false;
  }
  /** ファイル一式を ZIP にして保存する */
  saveZip(): Promise<void> {
    return exportZip(bundle(this.hooks.state()), { downloads: this.downloads, say: this.hooks.say });
  }
  /** ZIP のファイルを入れる。main は Ctrl+Z で戻せ、ほかの同じ名前のファイルは kept へ残す */
  private async openZip(zip: Blob): Promise<void> {
    try {
      const { main, files, skipped } = await unbundle(new Uint8Array(await zip.arrayBuffer()));
      const done = main === null ? 'Files added' : 'Files opened. Ctrl+Z brings back the previous main';
      const left = `Left out, because the names cannot be used: ${skipped.join(', ')}`;
      this.hooks.bringIn(main, Object.fromEntries(files), skipped.length ? [done, left] : [done]);
    } catch (e) {
      this.hooks.say(`Could not open the files: ${messageOf(e)}`);
    }
  }
}
