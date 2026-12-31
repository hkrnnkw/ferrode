// 画面の下の知らせ。一言、誤りと注意の一覧、言葉の説明、取り消しのボタンのどれか一つを出す。

import { tr, join } from './say.js';

const button = (cls, text = '') => {
  const b = document.createElement('button');
  b.className = cls;
  b.textContent = text;
  return b;
};

export class Message {
  /** idle は、何もないときの文。go(場所, from, to) は、一覧を押したとき */
  constructor(box, editor, { idle, go }) {
    Object.assign(this, { box, editor, go });
    box.dataset.idle = idle;
  }

  /** 押せるものを出しているか。その間は、ほかの知らせで上書きしない */
  get offering() {
    return !!this.box.querySelector('button');
  }

  say = text => {
    this.box.textContent = tr(text);
  };
  idle() {
    this.say(this.box.dataset.idle);
  }

  /** 誤り(errors)と注意(warnings)を most 個まで並べる。押すとその場所へ移る */
  list(errors, warnings, most, title) {
    const issues = [...errors.map(e => [e, 'bad']), ...warnings.map(w => [w, 'warn'])];
    const rows = issues.slice(0, most).map(([e, kind]) => this.issue(e, kind));
    if (issues.length > most) rows.at(-1).append(' ', tr(`(${issues.length - most} more)`));
    if (title) {
      const head = document.createElement('div');
      head.textContent = tr(title);
      rows.unshift(head);
    }
    this.box.replaceChildren(...rows);
  }
  issue(e, kind) {
    const file = e.file ?? 'main';
    const line = this.editor.read(file)?.slice(0, e.from).split('\n').length;
    const b = button(kind);
    const n = document.createElement('b');
    n.textContent = file === this.editor.path ? tr(`Line ${line}`) : `${file}:${line}`;
    b.append(n, tr(e.message));
    b.onclick = () => this.go(file, e.from, e.to);
    return b;
  }

  /** 言葉の説明。card がなければ、出ていた説明を片付ける */
  gloss(card) {
    if (!card) {
      if (this.box.querySelector('.gloss')) this.idle();
      return;
    }
    const p = document.createElement('span');
    const title = document.createElement('b');
    p.className = 'gloss';
    title.textContent = card.title;
    p.append(title, join([card.text, card.note]));
    this.box.replaceChildren(p);
  }

  /** 知らせに、取り消すボタンを添える */
  offerUndo(text, undo) {
    const b = button('undo', 'Undo');
    b.onclick = undo;
    this.say(text);
    this.box.append(b);
  }
}
