// 曲を失いそうなときの知らせ。ほかの知らせに流されないよう、片が付くまで画面の下に残す。

import { el } from './dom.ts';
import type { Saved } from './storage.ts';

interface Hooks {
  /** ファイル一式を手元に保存する */
  backUp: () => void;
  /** このタブの中身で上書きする */
  keep: () => void;
  /** もう一方のタブの中身を開き直す */
  useOther: () => void;
}

const SAID = {
  clash: 'Another tab saved different files, so this tab is no longer being saved',
  failed: 'This browser cannot save your work. It will be lost when you close this tab',
};

export class Alarm {
  private readonly box: HTMLElement;
  private readonly hooks: Hooks;
  private state: Saved = 'saved';
  /** 保存できないと知った上で、続けている */
  private accepted = false;
  constructor(box: HTMLElement, hooks: Hooks) {
    this.box = box;
    this.hooks = hooks;
    addEventListener('beforeunload', e => {
      if (!box.hidden) e.preventDefault();
    });
  }

  /** 保存するたびに、結果を渡す */
  show(state: Saved): void {
    if (state === this.state) return;
    this.state = state;
    this.box.hidden = state === 'saved' || (state === 'failed' && this.accepted);
    if (state === 'saved') {
      this.box.replaceChildren();
      return;
    }
    const text = el('span');
    text.dataset.say = text.textContent = SAID[state];
    const makeButton = (label: string, title: string, act: () => void) => {
      const b = el('button', '', label);
      b.title = title;
      b.onclick = act;
      return b;
    };
    const choices =
      state === 'clash'
        ? [
            makeButton('Keep this tab', 'Overwrite what the other tab saved', () => {
              this.accepted = false; // 上書きできなければ、もう一度知らせる
              this.hooks.keep();
            }),
            makeButton('Use the other', 'Drop the changes in this tab and load what the other tab saved', () => {
              this.box.hidden = true; // 選んだ後なので、閉じてよいかは聞かない
              this.hooks.useOther();
            }),
          ]
        : [
            makeButton('Dismiss', 'Go on without saving', () => {
              this.accepted = true;
              this.box.hidden = true;
            }),
          ];
    const backup = makeButton('Save files', 'Every file in one ZIP', this.hooks.backUp);
    backup.className = 'backup';
    this.box.replaceChildren(text, backup, ...choices);
  }
}
