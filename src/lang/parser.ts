// Ferrode の構文解析。文(行)ごとに独立して読むので、1 行の誤りが他の行を止めない。

import { getNewName, getStageRoot } from './names.ts';
import { guesses } from '../core/meter.ts';
import type {
  Arg,
  ImportSt,
  Item,
  Kind,
  Named,
  Node,
  Setting,
  Param,
  RawBind,
  RawCall,
  RawExpr,
  Range,
  Seq,
  Spot,
  Stack,
  Stage,
  Statement,
} from './syntax.ts';
import type { Operator } from '../dsp/protocol.ts';

interface Missing {
  name: string;
  kinds: readonly Kind[];
}
export class LangError extends Error {
  from: number;
  to: number;
  /** 誤りのあるトラックや定義。前の版を引き継ぐ相手になる */
  owner?: string | null;
  /** main のほかのファイルなら、その場所 */
  file?: string;
  /** 見つからなかった名前と、探した種類 */
  readonly missing?: Missing;
  constructor(message: string, from: number, to?: number, missing?: Missing) {
    super(message);
    this.missing = missing;
    this.from = from;
    this.to = Math.max(to ?? from + 1, from + 1);
  }
}

const NAME = /[\p{L}_][\p{L}\p{N}_]*/uy;
const NAMED = /([\p{L}_][\p{L}\p{N}_]*)=/uy;
const NUM = /-?(?:\d+(?:\.\d+)?|\.\d+)/y;
const NOTE = /([a-gA-G])([#b]?)(-?\d)(?![\p{L}\p{N}])/uy;
const GRID = /(?=\.*[xX])[xX.]{2,}(?![\p{L}\p{N}])/uy;
const PATH = /[\p{L}\p{N}_-]+(?:\/[\p{L}\p{N}_-]+)*/uy;
const SIGNALS = new Set(['sine', 'tri', 'saw', 'square', 'rand', 'drift']);
const SETTINGS = new Set(['tempo', 'meter', 'scale', 'echo', 'room', 'master']);

/** 表を引く。constructor のように、どの object も元から持つ名前を、表にあるものと取り違えない */
export const getEntry = <T>(table: Record<string, T>, name: string): T | undefined =>
  Object.hasOwn(table, name) ? table[name] : undefined;

/** 変換ごとの引数の読み方。名前は、構文木の中でのもの(names.ts) */
export const STAGES: Record<string, string[]> = {
  fast: ['num'],
  slow: ['num'],
  rev: [],
  ply: ['num'],
  step: ['num'],
  shift: ['num'],
  prob: ['num'],
  swing: ['num', 'num?'],
  chop: ['num', 'pat'],
  chord: ['num'],
  arp: ['word?', 'num?'],
  every: ['num', 'chain'],
  off: ['num', 'chain'],
  maybe: ['num', 'chain'],
  jux: ['chain'],
  toward: ['one', 'part'],
  density: ['one'],
  beat: ['pat'],
  mask: ['pat'],
  add: ['pat'],
  oct: ['pat'],
  semi: ['pat'],
  send: ['word', 'pat?'],
  to: ['word'],
  level: ['pat'],
  tilt: ['pat'],
  scale: ['word', 'word?'],
  duck: ['word', 'num?', 'num?'],
};

/** 音の並びではなく、トラックの通り道を変えるもの。fx もこの仲間 */
export const ROUTES: readonly string[] = ['send', 'to', 'level', 'duck', 'tilt'];

const PC: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
export const convertNoteToMidi = (l: string, acc: string, o: string) =>
  PC[l.toLowerCase()] + (acc === '#' ? 1 : acc === 'b' ? -1 : 0) + (Number(o) + 1) * 12;

// 読んだ木が高すぎると、後の計算でスタックがあふれるので、読む段階で止める
const DEEP = 100; // 括弧の入れ子
const TALL = 256; // 入れ子と、音に付けた修飾と、つなげた変換や計算を、合わせた高さ
// [[x!256]!256]!256 のように入れ子にすると、短い文字でも写しが掛け算で増えるので、これも読む段階で止める
const LONG = 16384; // 一つの文に並ぶ音や数。! で並べた写しも一つずつ数える

/** 自分で付けた名前。names.ts にある組み込みの名前より先に選ぶ。all は引数の名前も含む */
interface Taken {
  all: Set<string>;
  sounds: Set<string>;
}
const makeTaken = (): Taken => ({ all: new Set(), sounds: new Set() });

class Reader {
  readonly taken: Taken;
  readonly src: string;
  readonly end: number;
  pos: number;
  /** 空白と注釈を読み飛ばす前と後の位置 */
  tight = 0;
  skipped = -1;
  /** いま何段目の括弧の中か */
  private depth = 0;
  /** ここまでに読んだ木の高さ。並んだものは、いちばん高いものだけを数える */
  private height = 0;
  /** ここまでに並んだ数 */
  private count = 0;
  constructor(src: string, pos: number, end: number, taken: Taken) {
    this.taken = taken;
    this.src = src;
    this.pos = pos;
    this.end = end;
  }
  get ch(): string {
    return this.pos < this.end ? this.src[this.pos] : '';
  }
  skipWs(): this {
    if (this.pos !== this.skipped) this.tight = this.pos;
    while (this.pos < this.end) {
      const c = this.src[this.pos];
      if (/\s/.test(c)) this.pos++;
      else if (c === '#' && (this.pos === 0 || /\s/.test(this.src[this.pos - 1]))) {
        while (this.pos < this.end && this.src[this.pos] !== '\n') this.pos++;
      } else break;
    }
    this.skipped = this.pos;
    return this;
  }
  matchRe(r: RegExp): RegExpExecArray | null {
    r.lastIndex = this.pos;
    const m = r.exec(this.src);
    if (!m || this.pos + m[0].length > this.end) return null;
    this.pos += m[0].length;
    return m;
  }
  /** 空白と注釈を除いた、読み終わりの位置 */
  get done() {
    return this.pos === this.skipped ? this.tight : this.pos;
  }
  eat(c: string): boolean {
    if (this.ch === c) {
      this.pos++;
      return true;
    }
    return false;
  }
  expect(c: string, what?: string): void {
    this.skipWs();
    if (!this.eat(c)) this.fail(`Expected "${c}"${what ? ` ${what}` : ''}`);
  }
  fail(msg: string, from = this.pos, to = from + 1): never {
    throw new LangError(msg, from, Math.min(to, Math.max(this.end, from + 1)));
  }
  /** 括弧の中を読む。読み損じたら、この Reader はもう使わない */
  nest<T>(read: () => T): T {
    if (++this.depth > DEEP) this.fail(`This is nested more than ${DEEP} deep`);
    const made = read();
    this.depth--;
    return made;
  }
  /** 隣と並ぶものを読む。高さは足さず、高いほうをとる */
  readBeside<T>(read: () => T): T {
    const before = this.height;
    this.height = 0;
    const made = read();
    this.height = Math.max(before, this.height);
    return made;
  }
  /** 並びの一つを読む。写しを並べたら、中身もその数だけ増える */
  readLine(read: () => Item[]): Item[] {
    const from = this.pos;
    const before = this.count;
    this.count = 0;
    const made = this.readBeside(read);
    this.count = before + made.length * Math.max(1, this.count);
    if (this.count > LONG) this.fail(`A line goes up to ${LONG} steps, counting every repeat`, from, this.pos);
    return made;
  }
  /** 読んだものを、もう一段包む */
  wrap(from: number): void {
    if (++this.height > TALL) this.fail(`Nesting and chaining go up to ${TALL} steps in all`, from, this.pos);
  }
  readName(what: string): Spot {
    this.skipWs();
    const from = this.pos;
    const m = this.matchRe(NAME);
    if (!m) this.fail(`Expected ${what}`);
    return { v: m[0], from, to: this.pos };
  }
}

/* ---------- パターン ---------- */

const CLOSE: Record<string, string> = { '[': ']', '<': '>', '{': '}' };
const KIND: Record<string, 'group' | 'alt' | 'pick'> = { '[': 'group', '<': 'alt', '{': 'pick' };

/** カンマで重ねた並び */
function readStack(r: Reader, stop?: string): Seq | Stack {
  const from = r.pos;
  const items = [readSeq(r, stop)];
  while (r.eat(',')) items.push(readSeq(r, stop));
  return items.length === 1 ? items[0] : { k: 'stack', items, from, to: r.pos };
}

function readSeq(r: Reader, stop?: string): Seq {
  const items: Item[] = [];
  const start = r.skipWs().pos;
  for (;;) {
    r.skipWs();
    const c = r.ch;
    if (!c || c === ',' || c === '|' || c === ')' || c === stop) break;
    if (']>}'.includes(c)) r.fail(`"${c}" has no opening bracket`);
    NAMED.lastIndex = r.pos;
    if (NAMED.test(r.src)) break; // 名前付きの引数 size=0.9 が始まる
    const from = r.pos;
    const grid = r.matchRe(GRID);
    if (grid) {
      const steps = [...grid[0]].map((g, i): Item => ({
        node: g === '.' ? { k: 'rest' } : { k: 'hit', v: g === 'X' ? 1.3 : 1, from: from + i, to: from + i + 1 },
        w: 1,
      }));
      for (const step of r.readLine(() => steps)) items.push(step);
      if ('*/!@?('.includes(r.ch) && r.ch) r.fail('To repeat a run of x and ., wrap it in [ ]: [x..x]*2');
      continue;
    }
    if ((c === '.' && !/\d/.test(r.src[r.pos + 1] ?? '')) || c === '~') {
      r.pos++;
      items.push(...r.readLine(() => weigh(r, { k: 'rest' })));
      continue;
    }
    if (c === '_') {
      r.pos++;
      if (!items.length) r.fail('"_" holds the previous note, so it cannot come first', from);
      items[items.length - 1].w += 1;
      continue;
    }
    items.push(
      ...r.readLine(() => {
        const n0 = readAtom(r);
        return n0.k === 'range'
          ? n0.list.map((v): Item => ({ node: { k: 'num', v, from: n0.from, to: n0.to }, w: 1 }))
          : weigh(r, n0);
      }),
    );
  }
  return { k: 'seq', items, from: start, to: r.pos };
}

/** 音と、その重みと、並べる数 */
type Marked = { node: Node; w: number; copies: number };
/** 音 1 つに付く修飾 *n /n (k,n) ? @n !n を一つ読む。戻り値は、音に当てると変わる所を返す関数。なければ null */
function readMark(r: Reader): ((node: Node) => Partial<Marked>) | null {
  const from = r.pos;
  const k = r.eat('*') ? 'fast' : r.eat('/') ? 'slow' : null;
  if (k) {
    const arg = r.readBeside(() => readFactor(r));
    const to = r.pos;
    r.wrap(from);
    return node => ({ node: { k, node, arg, from: node.from, to } });
  }
  if (r.eat('@')) {
    const w = readPositive(r, '@');
    return () => ({ w });
  }
  if (r.eat('!')) {
    const copies = Math.round(readPositive(r, '!'));
    return () => ({ copies });
  }
  if (r.eat('?')) {
    const m = r.matchRe(NUM);
    r.wrap(from);
    return node => ({ node: { k: 'prob', node, x: m ? Number(m[0]) : 0.5 } });
  }
  if (!r.eat('(')) return null;
  const args: Node[] = [];
  do {
    r.skipWs();
    args.push(r.readBeside(() => readFactor(r)));
    r.skipWs();
  } while (r.eat(','));
  r.expect(')', 'to close (hits, steps)');
  if (args.length < 2) r.fail('Write it as (hits, steps), for example bd(3,8)', from, r.pos);
  r.wrap(from);
  return node => ({ node: { k: 'euclid', node, args } });
}
/** first に続く修飾をすべて読んで当てる */
function weigh(r: Reader, first: Node): Item[] {
  const marks: NonNullable<ReturnType<typeof readMark>>[] = [];
  for (;;) {
    const mark = readMark(r);
    if (!mark) break;
    marks.push(mark);
  }
  const { node, w, copies } = marks.reduce<Marked>((m, mark) => ({ ...m, ...mark(m.node) }), {
    node: first,
    w: 1,
    copies: 1,
  });
  if (copies > 256) r.fail('! goes up to 256');
  return Array.from({ length: copies }, () => ({ node, w }));
}

function readPositive(r: Reader, op: string): number {
  const from = r.pos;
  const m = r.matchRe(NUM);
  if (!m || Number(m[0]) <= 0) r.fail(`"${op}" needs a positive number after it`, from);
  return Number(m[0]);
}

function readFactor(r: Reader): Node {
  const from = r.pos;
  if (CLOSE[r.ch]) return readAtom(r) as Node; // 括弧で始まるので、a..b にはならない
  const m = r.matchRe(NUM);
  if (!m) r.fail('A number goes here', from);
  return { k: 'num', v: Number(m[0]), from, to: r.pos };
}

function readAtom(r: Reader): Node | Range {
  const from = r.pos;
  const open = r.ch;
  if (CLOSE[open]) {
    r.pos++;
    const body = r.nest(() => readStack(r, CLOSE[open]));
    r.skipWs();
    if (!r.eat(CLOSE[open])) r.fail(`"${open}" is not closed. Add "${CLOSE[open]}"`, from);
    r.wrap(from);
    return { k: KIND[open], body, from, to: r.pos };
  }
  const num = r.matchRe(NUM);
  if (num) {
    const v = Number(num[0]);
    if (r.src.startsWith('..', r.pos) && /[-\d]/.test(r.src[r.pos + 2] ?? '')) {
      r.pos += 2;
      const to = Number(r.matchRe(NUM)?.[0]);
      if (!Number.isInteger(v) || !Number.isInteger(to) || Math.abs(to - v) > 255)
        r.fail('A range a..b takes whole numbers, up to 256 of them', from, r.pos);
      const list = Array.from({ length: Math.abs(to - v) + 1 }, (_, i) => v + (to < v ? -i : i));
      return { k: 'range', list, from, to: r.pos };
    }
    return { k: 'num', v, from, to: r.pos };
  }
  const note = r.matchRe(NOTE);
  if (note) return { k: 'note', v: convertNoteToMidi(note[1], note[2], note[3]), from, to: r.pos };
  const name = r.matchRe(NAME);
  if (name) {
    const word = name[0];
    const v = r.taken.sounds.has(word) ? word : getNewName('signal', word);
    const to = r.pos;
    if (v === 'x' || v === 'X') return { k: 'hit', v: v === 'X' ? 1.3 : 1, from, to };
    if (SIGNALS.has(v) && !r.taken.sounds.has(word)) {
      const args: number[] = [];
      if (r.eat('(')) {
        do {
          r.skipWs();
          const f = r.pos;
          const n = r.matchRe(NUM);
          if (!n) r.fail(`${word}(low, high, bars) takes numbers`, f);
          args.push(Number(n[0]));
          r.skipWs();
        } while (r.eat(','));
        r.expect(')', `to close ${word}( )`);
      }
      return { k: 'signal', v, word, args, from, to: r.pos };
    }
    return { k: 'word', v, from, to };
  }
  r.fail(`"${open}" does not belong here`, from);
}

/* ---------- 変換の連なり ---------- */

/** ( ) で囲んだ中を読む */
function readWrapped<T>(r: Reader, missing: string, read: () => T): T {
  const from = r.pos;
  if (!r.eat('(')) r.fail(missing, from);
  const made = read();
  if (!r.eat(')')) r.fail('"(" is not closed', from);
  return made;
}
/** 変換 n の引数を一つ読む。kind は STAGES に書いた種類。なくてもよいものがなければ null */
function readArg(r: Reader, n: Spot, kind: string): Arg | null {
  const optional = kind.endsWith('?');
  const from = r.skipWs().pos;
  if (!r.ch || r.ch === '|' || r.ch === ')') {
    if (optional) return null;
    r.fail(`${n.v} needs an argument (${formatUsage(n.v)})`, n.from, n.to);
  }
  switch (kind.replace('?', '')) {
    case 'chain': {
      const missing = `Wrap the transform of ${n.v} in ( ) (${formatUsage(n.v)})`;
      return { k: 'chain', stages: readWrapped(r, missing, () => r.nest(() => readStages(r, ')'))) };
    }
    case 'part': // もう一つの並び。トラックの行と同じように、音の並びから始まる
      return readWrapped(r, `Wrap the other pattern of ${n.v} in ( ) (${formatUsage(n.v)})`, () => {
        const head = readStack(r, ')');
        return { k: 'part', head, stages: r.nest(() => readStages(r, ')')) };
      });
    case 'one': {
      // 数か、動く値を一つ
      const v = readAtom(r);
      if (v.k === 'range' || v.k === 'note' || v.k === 'word')
        r.fail(`${n.v} needs an amount from ${n.v === 'toward' ? 0 : -1} to 1 (${formatUsage(n.v)})`, from, r.pos);
      return v;
    }
    case 'word': {
      const w = r.matchRe(/[\p{L}_][\p{L}\p{N}_#]*/uy);
      if (w) return { k: 'word', v: w[0], from, to: r.pos };
      if (optional) return null;
      r.fail(`${n.v} needs a name (${formatUsage(n.v)})`, from);
    }
    case 'num': {
      const v = readFactor(r);
      return v.k === 'num' && r.eat('/') ? { ...v, v: v.v / readPositive(r, '/'), to: r.pos } : v;
    }
    default: {
      const p = readStack(r);
      if (p.items.length) return p;
      NAMED.lastIndex = r.pos;
      if (NAMED.test(r.src)) return null; // hall size=0.9 のように名前付きだけ
      r.fail(`${n.v} needs a value`, n.from, n.to);
    }
  }
}
/** 名前付きの引数 size=0.9 を、あるだけ読む */
function readNamed(r: Reader, n: Spot, name: string): Named[] {
  const named: Named[] = [];
  for (;;) {
    const from = r.skipWs().pos;
    const m = r.matchRe(NAMED);
    if (!m) return named;
    const to = r.pos - 1;
    if (Object.hasOwn(STAGES, name)) r.fail(`${n.v} takes no named arguments (${formatUsage(n.v)})`, from, to);
    if (named.some(a => a.name === m[1])) r.fail(`${m[1]} appears twice`, from, to);
    const at = r.skipWs().pos;
    if (!r.ch || '|)'.includes(r.ch)) r.fail(`${m[1]}= needs a value`, from, to);
    const [{ node }] = weigh(r, readAtom(r) as Node);
    named.push({ name: m[1], node, from, to, at });
  }
}
function readStages(r: Reader, stop?: string): Stage[] {
  const out: Stage[] = [];
  for (;;) {
    r.skipWs();
    if (!r.ch || r.ch === stop) return out;
    if (!r.eat('|') && !(stop && !out.length)) r.fail(`"${r.ch}" does not belong here. Transforms are joined with "|"`);
    const n = r.readName('a transform or sound after "|"');
    r.wrap(n.from); // 変換は前の全部を包むので、( ) の中の変換も足していく
    const name = r.taken.all.has(n.v) ? n.v : getStageRoot(n.v);
    const args = (getEntry(STAGES, name) ?? ['pat?']).flatMap(kind => readArg(r, n, kind) ?? []);
    const named = readNamed(r, n, name);
    out.push({ name, word: n.v, args, named, from: n.from, to: r.done, nameTo: n.to });
  }
}

const USAGE: Record<string, string> = {
  every: 'every 4 (rev)',
  copy: 'copy 1/8 (add 7)',
  maybe: 'maybe 0.3 (fast 2)',
  sides: 'sides (rev)',
  toward: 'toward 0.5 (0 . 3 | acid)',
  duck: 'duck kick 0.8',
  scale: 'scale a minor',
  send: 'send rev 0.3',
  to: 'to drums',
  level: 'level 0.8',
  tilt: 'tilt -0.4',
  density: 'density 0.4',
  rhythm: 'rhythm x..x..x.',
  add: 'add 0 3',
  grid: 'grid 16',
  swing: 'swing 0.3',
  arp: 'arp up 16',
  chop: 'chop 8 0 1 2 3 3 . 6 7',
};
const formatUsage = (n: string) => {
  const now = getNewName('stage', n);
  return `for example ${getEntry(USAGE, now) ?? `${now} 2`}`;
};

/* ---------- 音色の式 ---------- */

/** 名前はここでは解決しない。fn は後ろの行で定義されていてもよいので、compile で調べる */
function readExpr(r: Reader): RawExpr {
  const readPipe = (): RawExpr => {
    const first = compare();
    const rest: RawCall[] = [];
    while (r.skipWs().eat('|')) {
      const n = r.readName('a function name after "|"');
      rest.push(r.readBeside(() => readCall(n)));
      r.wrap(n.from);
    }
    return rest.reduce<RawExpr>((left, c) => ({ ...c, args: [left, ...c.args] }), first);
  };
  const readChain = (next: () => RawExpr, ops: Record<string, Operator>) => (): RawExpr => {
    const first = next();
    const rest: [Operator, RawExpr][] = [];
    while (ops[r.skipWs().ch]) {
      const from = r.pos;
      const op = ops[r.ch];
      r.pos++;
      rest.push([op, r.readBeside(next)]);
      r.wrap(from);
    }
    return rest.reduce((left, [op, right]) => ({ op, args: [left, right] }), first);
  };
  const readUnary = (): RawExpr => {
    r.skipWs();
    if (r.ch === '-' && !/[\d.]/.test(r.src[r.pos + 1] ?? '')) {
      const from = r.pos++;
      const arg = r.nest(readUnary);
      r.wrap(from);
      return { op: 'mul', args: [{ op: 'num', v: -1 }, arg] };
    }
    return readPrimary();
  };
  const readProduct = readChain(readUnary, { '*': 'mul', '/': 'div' });
  const readSum = readChain(readProduct, { '+': 'add', '-': 'sub' });
  const compare = readChain(readSum, { '<': 'lt', '>': 'gt' });
  const readCall = (n: Spot): RawCall => {
    const args: RawExpr[] = [];
    if (r.eat('(')) {
      r.skipWs();
      if (!r.eat(')')) {
        do args.push(r.readBeside(() => r.nest(readPipe)));
        while (r.skipWs().eat(','));
        r.expect(')', `to close ${n.v}( )`);
        r.wrap(n.from);
      }
    }
    return { op: 'call', v: n.v, args, from: n.from, to: n.to };
  };
  const readPrimary = (): RawExpr => {
    r.skipWs();
    const from = r.pos;
    if (r.eat('(')) {
      const e = r.nest(readPipe);
      r.expect(')', 'to close the expression');
      return e;
    }
    const m = r.matchRe(NUM);
    if (m) return { op: 'num', v: Number(m[0]) };
    const id = r.matchRe(NAME);
    if (!id) r.fail(r.ch ? `"${r.ch}" does not belong in an expression` : 'The expression is unfinished', from);
    const n = { v: id[0], from, to: r.pos };
    return r.ch === '(' ? readCall(n) : { op: 'name', v: n.v, from: n.from, to: n.to };
  };
  return readPipe();
}

/** 本体: 途中の値に名前を付ける「名前 = 式;」を好きなだけ並べ、最後に結果の式を書く */
function readBody(r: Reader): RawExpr {
  const binds: RawBind[] = [];
  for (;;) {
    r.skipWs();
    const from = r.pos;
    const m = r.matchRe(NAME);
    r.skipWs();
    if (!m || r.ch !== '=') {
      r.pos = from;
      break;
    }
    r.pos++;
    const expr = r.readBeside(() => readExpr(r));
    r.skipWs();
    if (!r.eat(';'))
      r.fail(
        `"${m[0]} = …" needs a ";" at the end, then the resulting expression`,
        r.ch ? r.pos : from,
        r.ch ? r.pos + 1 : from + m[0].length,
      );
    binds.push({ name: m[0], expr, from, to: from + m[0].length });
  }
  const body = readExpr(r);
  r.skipWs();
  if (r.ch) r.fail(r.ch === ';' ? 'No ";" after the last expression' : `"${r.ch}" does not belong here`);
  return binds.length ? { op: 'let', binds, body } : body;
}

function readDefault(r: Reader): number {
  const from = r.skipWs().pos;
  const v = r.matchRe(NUM);
  if (!v) r.fail('The default must be a number', from);
  return Number(v[0]);
}
/** 引数の並び (a, b=0.5)。synth と fx の引数には必ず初期値が要る */
function readParams(r: Reader, needDefault: boolean): Param[] {
  const params: Param[] = [];
  r.skipWs();
  if (!r.eat('(')) return params;
  while (!r.skipWs().eat(')')) {
    const p = r.readName('an argument name');
    r.skipWs();
    const value = r.eat('=') ? readDefault(r) : undefined;
    if (value === undefined && needDefault)
      r.fail(`The argument ${p.v} needs a default, for example ${p.v}=1`, p.from, p.to);
    if (value === undefined && params.some(q => q.value !== undefined))
      r.fail(`The argument ${p.v} has no default, so it goes before the ones that do`, p.from, p.to);
    if (params.some(q => q.name === p.v)) r.fail(`The argument ${p.v} appears twice`, p.from, p.to);
    params.push({ name: p.v, value, from: p.from, to: p.to });
    r.skipWs();
    if (!r.eat(',') && r.ch !== ')') r.fail('Separate arguments with ","');
  }
  return params;
}

const WORDY = 64; // これより長い名前には、打ち間違いの候補を探さない
/** 打ち間違いの候補 */
export function suggest(word: string, names: Iterable<string>): string {
  if (word.length > WORDY || guesses.dry) return '';
  const measureDist = (a: string, b: string) =>
    a.split('').reduce(
      (row, c, i) => {
        const next = [i + 1];
        for (let j = 1; j <= b.length; j++)
          next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + Number(c !== b[j - 1]));
        return next;
      },
      Array.from({ length: b.length + 1 }, (_, i) => i),
    )[b.length];
  const near = Math.max(1, Math.floor(word.length / 3));
  const close = [...names].filter(n => Math.abs(n.length - word.length) <= near);
  if (!guesses.runWithin(Infinity, () => guesses.spend(close.length * word.length ** 2))) return '';
  const best = close.map((n): [number, string] => [measureDist(word, n), n]).sort((a, b) => a[0] - b[0])[0];
  return best && best[0] <= near ? `. Did you mean "${best[1]}"?` : '';
}

/* ---------- 文 ---------- */

/** 行頭が字下げか「|」の行は、前の文の続き */
export function split(src: string): { from: number; end: number }[] {
  const out: { from: number; end: number }[] = [];
  for (const { 0: line, index } of src.matchAll(/[^\n]+/g)) {
    const end = index + line.length;
    if (!line.trim() || /^\s*#/.test(line)) continue;
    if (/^(\s|\|)/.test(line) && out.length) out[out.length - 1].end = end;
    else out.push({ from: end - line.trimStart().length, end });
  }
  return out;
}

/** import synths/lead(中の定義すべて)か、import wob, glass from synths/lead(選んで) */
function readImport(r: Reader): Pick<ImportSt, 'names' | 'path' | 'pathFrom' | 'pathTo'> {
  const readWord = (what: string): Spot => {
    r.skipWs();
    const from = r.pos;
    const m = r.matchRe(PATH);
    if (!m)
      r.fail(
        /["'{(]/.test(r.ch)
          ? 'Write the path as it is, without quotes or brackets: import synths/lead'
          : `Expected ${what}`,
        from,
      );
    return { v: m[0], from, to: r.pos };
  };
  const list = [readWord('a file after import, for example import synths/lead')];
  while (r.skipWs().eat(',')) list.push(readWord('a name after ","'));
  r.skipWs();
  const finish = (names: Spot[] | null, path: Spot) => {
    r.skipWs();
    if (r.ch) r.fail(`"${r.ch}" does not belong here`);
    return { names, path: path.v, pathFrom: path.from, pathTo: path.to };
  };
  if (!r.ch) {
    if (list.length > 1) r.fail('Expected from and a file after the names');
    return finish(null, list[0]);
  }
  const f = readWord('from');
  if (f.v !== 'from')
    r.fail('Put "," between names, then from and the file: import wob, glass from synths/lead', f.from, f.to);
  return finish(list, readWord('a file after from'));
}

const TRACK = /([-!]?)[ \t]*([\p{L}_][\p{L}\p{N}_]*)[ \t]*:/uy;

/** 誤りのある文が決めようとしていた、トラックか定義 */
function findOwner(r: Reader): string | null {
  const track = r.matchRe(TRACK);
  if (track) return track[2];
  const kind = r.skipWs().matchRe(NAME)?.[0];
  const name = kind && /^(synth|fn|fx)$/.test(kind) && r.skipWs().matchRe(NAME)?.[0];
  return name ? `${kind} ${name}` : null;
}

/** 一つのファイルの文字数の上限。1 行 50 字で 5000 行ほど */
export const LETTERS = 1 << 18;

/** 自分で付けた名前を集める。listBrought は、import が取り込む音色と fx を返す */
function collectTaken(statements: Statement[], errors: LangError[], listBrought: ListBrought): Taken {
  const taken = makeTaken();
  const add = (kind: string, name: string) => {
    taken.all.add(name);
    if (kind === 'synth') taken.sounds.add(name);
  };
  for (const st of statements)
    if (st.type === 'synth' || st.type === 'fx') {
      add(st.type, st.name);
      if (st.type === 'synth') for (const p of st.params) taken.all.add(p.name);
    } else if (st.type === 'import')
      for (const d of listBrought(st)) {
        add(d.kind, d.name);
        for (const p of d.params) taken.all.add(p);
      }
  for (const { owner } of errors) {
    const [kind, name] = owner?.split(' ') ?? [];
    if (name && kind !== 'fn') add(kind, name); // 書きかけの定義
  }
  return taken;
}
/** import が取り込む音色と fx。params は、音色の引数の名前 */
export type ListBrought = (st: ImportSt) => Iterable<{ kind: 'synth' | 'fx'; name: string; params: string[] }>;

export function parse(
  src: string,
  listBrought: ListBrought = () => [],
): { statements: Statement[]; errors: LangError[] } {
  const statements: Statement[] = [];
  const errors: LangError[] = [];
  if (src.length > LETTERS) {
    errors.push(new LangError(`This file is too long. A file goes up to ${LETTERS} characters`, 0, 1));
    return { statements, errors };
  }
  const lines = split(src).map(line => ({
    ...line,
    track: new Reader(src, line.from, line.end, makeTaken()).matchRe(TRACK) !== null,
  }));
  const readLine = ({ from, end }: { from: number; end: number }, taken: Taken): void => {
    const r: Reader = new Reader(src, from, end, taken);
    try {
      const m = r.matchRe(TRACK);
      if (m) {
        const nameFrom = from + m[0].indexOf(m[2]);
        const head = readStack(r);
        const headTo = r.done;
        const stages = readStages(r);
        statements.push({
          type: 'track',
          name: m[2],
          mute: m[1] === '-',
          solo: m[1] === '!',
          head,
          headTo,
          stages,
          from,
          to: end,
          nameFrom,
        });
        return;
      }
      const kw = r.readName('"name:" or a setting at the start of a line');
      if (kw.v === 'synth' || kw.v === 'fn' || kw.v === 'fx') {
        const n = r.readName(`a name after ${kw.v}`);
        const params = readParams(r, kw.v !== 'fn');
        r.expect('=', 'in the definition');
        statements.push({
          type: kw.v,
          name: n.v,
          params,
          body: readBody(r),
          from,
          to: end,
          nameFrom: n.from,
          nameTo: n.to,
        });
      } else if (kw.v === 'import') {
        statements.push({ type: 'import', ...readImport(r), from, to: end });
      } else if (kw.v === 'scene') {
        const n = r.readName('a scene name after scene');
        r.expect('=', 'in the scene');
        const items = [];
        while (r.skipWs().ch) {
          const neg = r.eat('-');
          items.push({ ...r.readName('a track name'), neg });
        }
        statements.push({ type: 'scene', name: n.v, items, from, to: end, nameFrom: n.from, nameTo: n.to });
      } else if (kw.v === 'song') {
        const body = readSeq(r);
        r.skipWs();
        if (r.ch || !body.items.length) r.fail('song takes a list of scenes, for example song intro@4 drop@8');
        statements.push({ type: 'song', body, from, to: end });
      } else if (SETTINGS.has(kw.v)) {
        const args: Setting[] = [];
        while (r.skipWs().ch) {
          const f = r.pos;
          const m2 = r.matchRe(NUM);
          if (m2) {
            const a: Setting = { v: Number(m2[0]), from: f, to: 0 };
            if (r.eat('/')) a.den = readPositive(r, '/');
            args.push({ ...a, to: r.pos });
          } else {
            const w = r.matchRe(/[\p{L}_][\p{L}\p{N}_#]*/uy);
            if (!w) r.fail(`"${r.ch}" does not belong here`);
            args.push({ v: w[0], from: f, to: r.pos });
          }
        }
        if (!args.length) r.fail(`${kw.v} needs a value`, kw.from, kw.to);
        statements.push({ type: 'set', key: kw.v, args, from, to: end });
      } else {
        r.fail(
          `A line cannot start with "${kw.v}". To play it, add a colon: ${kw.v}: x..x${suggest(kw.v, [...SETTINGS, 'synth', 'fn', 'fx', 'import', 'scene', 'song'])}`,
          kw.from,
          kw.to,
        );
      }
    } catch (e) {
      if (!(e instanceof LangError)) throw e;
      e.owner = findOwner(new Reader(src, from, end, taken));
      errors.push(e);
    }
  };
  // 自分で付けた名前が分かってからでないと、トラックの行は読めない
  const none = makeTaken();
  for (const line of lines) if (!line.track) readLine(line, none);
  const taken = collectTaken(statements, errors, listBrought);
  for (const line of lines) if (line.track) readLine(line, taken);
  statements.sort((a, b) => a.from - b.from);
  errors.sort((a, b) => a.from - b.from);
  return { statements, errors };
}
