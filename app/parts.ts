// 新しいパートの帯。譜面のすぐ下に開き、役割を選ぶ、届いた案を聴き比べる、までを譜面のまま行う。
// 案も、選んだ案も、持ち主は磁石。ここでは同じものを一覧にして見せるので、途中で磁石へ移っても続きから引ける。

import { PARTS, TAKES } from './ask.ts';
import { type Dot, TURN, collectDots } from './dial.ts';
import { el } from './dom.ts';
import { ICONS } from './icons.ts';
import type { Magnet } from './magnet.ts';

interface Hooks {
  getMagnet: () => Magnet;
  /** 開いた・閉じた。had は、焦点が帯の中にあったか */
  onTurn: (open: boolean, had: boolean) => void;
  /** 利用者が自分で閉じた */
  onLeave: () => void;
  /** 磁石の画面で続ける */
  mix: () => void;
}

const WIDE = 200; // 絵の升。幅と高さ
const TALL = 24;
/** 案の音の並び。横が時間、縦が高さ。高さのない音は、強いほど背が高い */
export function drawPicture(dots: Dot[]): string {
  const midis = dots.filter(d => !d.flat).map(d => d.midi);
  const lo = Math.min(...midis);
  const room = Math.max(1, Math.max(...midis) - lo);
  const rects = dots.map(d => {
    const h = d.flat ? Math.max(5, Math.min(1, d.vel) * (TALL - 4)) : 4;
    const y = d.flat ? (TALL - h) / 2 : (1 - (d.midi - lo) / room) * (TALL - h);
    const w = d.flat ? 3 : Math.max(3, (d.d / TURN) * WIDE - 1);
    return `<rect x="${((d.t / TURN) * WIDE).toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}"/>`;
  });
  return `<svg viewBox="0 0 ${WIDE} ${TALL}" preserveAspectRatio="none" aria-hidden="true">${rects.join('')}</svg>`;
}

export class Parts {
  private readonly box: HTMLElement;
  private readonly hooks: Hooks;
  private shown = false;
  /** 案があっても、役割の一覧を出す */
  private again = false;
  /** 最後に並べたもの。同じなら並べ直さない */
  private drawn = '';

  constructor(box: HTMLElement, hooks: Hooks) {
    this.box = box;
    this.hooks = hooks;
    box.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      const { magnet } = this;
      if (magnet.differs) magnet.choose(null);
      else this.toggle();
    });
  }
  private get magnet(): Magnet {
    return this.hooks.getMagnet();
  }
  get open(): boolean {
    return this.shown;
  }

  /** 開く・閉じる。閉じても案は残り、開き直せば続きから選べる */
  toggle(): void {
    const { magnet } = this;
    if (this.shown) {
      if (magnet.differs) magnet.choose(null);
      this.turn(false);
      this.hooks.onLeave();
      return;
    }
    if (!magnet.adding || (!magnet.choices.takes.length && !magnet.busy)) magnet.show();
    this.again = false;
    this.turn(true);
    this.box.querySelector('button')?.focus({ preventScroll: true });
  }
  private turn(on: boolean): void {
    const had = this.box.contains(document.activeElement);
    this.shown = on;
    this.box.hidden = !on;
    this.drawn = '';
    this.refresh();
    this.hooks.onTurn(on, had);
  }

  /** 磁石の側が変わった。パートを残したか、トラックへ移ったか、頼めなくなったら閉じる */
  refresh(): void {
    if (!this.shown) return;
    const { magnet } = this;
    if (!magnet.adding || !magnet.able) {
      this.turn(false);
      return;
    }
    const { takes, at, asked, brief } = magnet.choices;
    const { busy } = magnet;
    const choosing = this.again || (!busy && !takes.length);
    const drawn = JSON.stringify([choosing, busy, asked, brief, takes.map(t => t.code), at]);
    if (drawn === this.drawn) return;
    this.drawn = drawn;
    const had = this.box.contains(document.activeElement)
      ? (document.activeElement as HTMLElement).dataset.key
      : undefined;
    this.box.replaceChildren(...(choosing ? this.buildRoles() : this.list()));
    if (had === undefined) return;
    const buttons = [...this.box.querySelectorAll('button')];
    (buttons.find(b => b.dataset.key === had) ?? buttons[0])?.focus({ preventScroll: true });
  }

  private buildRoles(): HTMLElement[] {
    const { busy, choices } = this.magnet;
    return PARTS.map(([label, wish]) => {
      const b = el('button', 'role', label);
      b.dataset.key = `role ${label}`;
      b.setAttribute('aria-pressed', String(busy && choices.asked === label));
      b.onclick = () => {
        const { magnet } = this;
        this.again = false;
        if (magnet.choices.at >= 0) magnet.choose(null); // 磁石の中央に置いた案も、ここで外れる
        if (magnet.choices.brief) magnet.show(); // 注釈から頼んだ内容を、役割の頼みに混ぜない
        void magnet.ask(label, wish);
      };
      return b;
    });
  }

  private list(): HTMLElement[] {
    const { magnet } = this;
    const { takes, at, asked, brief } = magnet.choices;
    const came = takes.filter(t => !t.mine).length;
    const busy = magnet.busy && came < TAKES; // そろった後は、答えの残りを待たせない
    const back = el('button', 'back');
    back.dataset.key = 'back';
    back.innerHTML = ICONS.back;
    back.append(el('span', '', brief || asked || ''));
    back.title = 'Choose another role';
    back.onclick = () => {
      this.again = true;
      this.refresh();
    };
    const cards = takes.map((t, i) => {
      const on = i === at;
      const b = el('button', 'take', el('b', '', t.name), el('span', '', t.note));
      b.insertAdjacentHTML('beforeend', drawPicture(collectDots(t.program, t.name, 0)));
      b.dataset.key = `take ${i}`;
      b.setAttribute('aria-label', `${t.name}: ${t.note}`);
      b.setAttribute('aria-pressed', String(on));
      b.onclick = () => magnet.choose(on ? null : i);
      return b;
    });
    // 待っている間は、これから届く案の場所を空けておき、届くたびに並びが動かないようにする
    const empty = busy ? Array.from({ length: TAKES - came }, () => el('i', 'empty')) : [];
    const again = el('button', 'again');
    again.dataset.key = 'again';
    again.innerHTML = ICONS.spark;
    again.append(el('span', '', 'Retake'));
    again.title = 'Ask the AI to think again and bring other takes';
    again.setAttribute('aria-label', 'Retake');
    again.setAttribute('aria-disabled', String(magnet.busy)); // disabled にすると、押した焦点が外れる
    again.onclick = () => void magnet.retry();
    const end = el('button', 'end');
    end.dataset.key = 'end';
    end.innerHTML = busy ? ICONS.close : ICONS.magnet;
    end.title = busy ? 'Stop asking' : 'Pull and mix the takes with the magnets';
    end.setAttribute('aria-label', end.title);
    end.onclick = () => (busy ? magnet.cancel() : this.hooks.mix());
    return [back, el('div', 'cards', ...cards, ...empty), again, end];
  }
}
