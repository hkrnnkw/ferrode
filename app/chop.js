// 譜面の上で小節を切り分ける。結果はトラックの行の末尾に「| chop 8 0 1 2*3 …」と書くだけで、
// 演奏の状態は常に文字の側にある。上半分は文字との行き来、下半分は帯の操作。

const natural = n => Array.from({ length: n }, (_, k) => ({ k, roll: 1 }));
const isNatural = s => s.every((x, i) => x && x.k === i && x.roll === 1);

/** 選べる切り方。4 拍子なら 4・8・16、7/8 拍子なら 7・14・28 */
export const grids = beats => {
  const b = Number.isInteger(beats) ? beats : Math.max(1, Math.round(beats * 2));
  return [b, b * 2, b * 4].filter(n => n <= 64);
};

/**
 * 文の中の chop を読む。slices は { k: 番号, roll: 連打の回数 } か null(無音)の列。
 * < > などを使って手で書いたものは、帯では表せないので slices が null になる
 */
export function readChop(st) {
  const stage = st.stages.findLast(s => s.name === 'chop');
  if (!stage) return null;
  const n = stage.args[0].k === 'num' ? stage.args[0].v : 0;
  const items = stage.args[1].k === 'seq' ? stage.args[1].items : [];
  const num = x => x?.k === 'num' && Number.isInteger(x.v);
  const slices = items.map(({ node, w }) => {
    if (w !== 1) return undefined;
    if (node.k === 'rest') return null;
    const [at, times] = node.k === 'fast' ? [node.node, node.arg] : [node, { k: 'num', v: 1 }];
    return num(at) && num(times) && at.v >= 0 && at.v < n && times.v >= 1 ? { k: at.v, roll: times.v } : undefined;
  });
  return { stage, n, slices: slices.length === n && n > 0 && !slices.includes(undefined) ? slices : null };
}

export const formatChop = s =>
  `chop ${s.length} ${s.map(x => (x ? `${x.k}${x.roll > 1 ? `*${x.roll}` : ''}` : '.')).join(' ')}`;

/** 刻みを変える。細かくするときは断片を割り、粗くするときは頭の断片を残す */
export function regrid(s, n) {
  const m = s.length;
  if (n % m === 0) {
    const f = n / m;
    return s.flatMap(x => Array.from({ length: f }, (_, i) => x && { k: x.k * f + i, roll: x.roll }));
  }
  if (m % n === 0) {
    const f = m / n;
    return Array.from({ length: n }, (_, i) => {
      const x = s[i * f];
      return x && { k: Math.floor(x.k / f), roll: x.roll };
    });
  }
  return natural(n);
}

/** トラックの文を slices に合わせる書き換え [from, to, 文字]。元の順のままなら chop を外す */
export function editChop(src, st, slices) {
  const old = readChop(st)?.stage;
  if (isNatural(slices)) {
    if (!old) return null;
    return [/\s*\|\s*$/.exec(src.slice(st.from, old.from)).index + st.from, old.to, ''];
  }
  if (old) return [old.from, old.to, formatChop(slices)];
  const last = st.stages.at(-1)?.to ?? st.headTo;
  return [last, last, `${src.slice(st.from, last).includes('\n') ? '\n  ' : ' '}| ${formatChop(slices)}`];
}

const STEP = 16; // 連打を一つ増やすのに、縦へ動かす長さ(px)
const ROLLS = 8;

/** 開いているトラックの下に出る帯。断片一つが、一つのボタンになる */
export class Chop {
  /** read(name) は { beats, chop } を返す。write(name, slices) は文字へ書き戻す。say(text) は下に知らせを出す */
  constructor(box, { read, write, say, onOpen }) {
    Object.assign(this, { box, read, write, say, onOpen, name: null, grid: 0, slices: null });
    box.setAttribute('role', 'group');
    box.addEventListener('pointerdown', e => this.down(e));
    box.addEventListener('pointermove', e => this.move(e));
    box.addEventListener('pointerup', e => this.up(e));
    box.addEventListener('pointercancel', () => {
      this.drag = null;
      this.show();
    });
    box.addEventListener('keydown', e => this.key(e));
    box.addEventListener('contextmenu', e => {
      if (this.drag) e.preventDefault();
    });
  }

  toggle(name) {
    this.name = this.name === name ? null : name;
    this.grid = 0;
    this.onOpen();
    if (this.name && this.slices)
      this.say('Click a slice to cut it  /  Drag sideways to swap, with Shift to copy  /  Drag up to roll');
    if (this.name && !this.slices) this.say('This chop is written by hand, so edit it in the code');
  }

  /** 文字が変わるたびに、読み直して描き直す */
  sync() {
    const at = this.name && this.read(this.name);
    if (!at) {
      this.name = null;
      this.slices = null;
      this.box.hidden = true;
      return;
    }
    this.grids = grids(at.beats);
    if (at.chop) {
      this.slices = at.chop.slices;
      this.grid = at.chop.n;
      if (!this.grids.includes(this.grid)) this.grids = [...this.grids, this.grid].sort((a, b) => a - b);
    } else this.slices = natural((this.grid = this.grids.includes(this.grid) ? this.grid : this.grids[1]));
    this.box.hidden = false;
    this.box.setAttribute('aria-label', `Slices of ${this.name}`);
    this.show();
  }

  get edited() {
    return !this.slices || !isNatural(this.slices);
  }

  show(slices = this.slices) {
    const n = slices?.length ?? 0;
    if (this.box.childElementCount !== n)
      this.box.replaceChildren(
        ...Array.from({ length: n }, (_, i) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.dataset.i = i;
          b.append(document.createElement('b'), document.createElement('i'));
          return b;
        }),
      );
    this.box.classList.toggle('tight', n > 0 && this.box.clientWidth / n < 56);
    [...this.box.children].forEach((b, i) => {
      const x = slices[i];
      b.className = [
        x ? '' : 'cut',
        x && x.k !== i ? 'moved' : '',
        this.drag?.over === i && this.drag.i !== i ? 'over' : '',
        this.drag?.i === i ? 'held' : '',
      ]
        .filter(Boolean)
        .join(' ');
      b.firstChild.textContent = x ? x.k : '';
      b.lastChild.textContent = x?.roll > 1 ? `×${x.roll}` : '';
      b.setAttribute(
        'aria-label',
        `Place ${i}: ${x ? `slice ${x.k}${x.roll > 1 ? `, rolled ${x.roll} times` : ''}` : 'cut'}`,
      );
    });
  }

  /* 書き換えの三つの手。どれも新しい列を返す */
  cut(i) {
    return this.slices.with(i, this.slices[i] ? null : { k: i, roll: 1 });
  }
  swap(i, j, copy) {
    return copy ? this.slices.with(j, this.slices[i]) : this.slices.with(i, this.slices[j]).with(j, this.slices[i]);
  }
  roll(i, by) {
    const x = this.slices[i] ?? { k: i, roll: 1 };
    return this.slices.with(i, { ...x, roll: Math.max(1, Math.min(ROLLS, x.roll + by)) });
  }

  commit(slices) {
    if (JSON.stringify(slices) !== JSON.stringify(this.slices)) this.write(this.name, slices);
    this.show();
  }
  setGrid(n) {
    this.grid = n;
    if (this.slices && this.edited) this.commit(regrid(this.slices, n));
    else this.onOpen();
  }
  clear() {
    this.write(this.name, natural(this.slices?.length ?? this.grids[1]));
  }

  at(e) {
    const r = this.box.getBoundingClientRect();
    return Math.max(
      0,
      Math.min(this.slices.length - 1, Math.floor(((e.clientX - r.left) / r.width) * this.slices.length)),
    );
  }
  down(e) {
    const b = e.target.closest('button');
    if (!b || e.button) return;
    this.box.setPointerCapture(e.pointerId);
    this.drag = { i: Number(b.dataset.i), x: e.clientX, y: e.clientY, way: null };
    b.focus({ preventScroll: true });
  }
  move(e) {
    const d = this.drag;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.way && Math.hypot(dx, dy) > 7) d.way = Math.abs(dx) > Math.abs(dy) ? 'swap' : 'roll'; // 先に動いた向きで、手を決める
    if (d.way === 'swap') {
      d.over = this.at(e);
      this.show();
    }
    if (d.way === 'roll') this.show(this.roll(d.i, Math.round(-dy / STEP)));
  }
  up(e) {
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    if (!d.way) this.commit(this.cut(d.i));
    else if (d.way === 'swap') this.commit(this.swap(d.i, this.at(e), e.shiftKey));
    else this.commit(this.roll(d.i, Math.round((d.y - e.clientY) / STEP)));
  }
  key(e) {
    const i = Number(e.target.dataset.i);
    const n = this.slices?.length;
    if (!n || Number.isNaN(i) || e.ctrlKey || e.metaKey) return;
    const side = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    const up = { ArrowUp: 1, ArrowDown: -1 }[e.key];
    if (e.key === 'Escape') {
      const name = this.name;
      this.toggle(name);
      this.onClose?.(name);
    } else if (e.key === 'Enter' || e.key === ' ') this.commit(this.cut(i));
    else if (up) this.commit(this.roll(i, up));
    else if (side) {
      const j = (i + side + n) % n;
      if (e.altKey) this.commit(this.swap(i, j, e.shiftKey));
      this.box.children[j]?.focus();
    } else return;
    e.preventDefault();
  }
}
