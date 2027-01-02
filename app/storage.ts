// ブラウザの中への保存。保存できない環境でも演奏はできるので、失敗しても止めない。

import { type Kept, pack, unpack } from './files.ts';

const FILES = 'ferrode.files';
const ONE_FILE = ['ferrode.code', 'temper.code', 'frond.code', 'shirabe.code']; // ファイルが一つだったころや、前の名前で保存した曲も開く

/** 保存してある値。keys は今の名前から順に、前の名前まで。どれもなければ null */
export function recall(...keys: string[]): string | null {
  try {
    for (const k of keys) {
      const v = localStorage.getItem(k);
      if (v !== null) return v;
    }
  } catch {
    /* 毎回、初めの状態から */
  }
  return null;
}

/** 戻り値は、保存できたか */
export function remember(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false; // 次に開いたときに残らないだけ
  }
}

/** 保存した値を消す */
export function forget(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    /* 保存もできていない */
  }
}

/** 保存してあるファイル一式。main の文字だけのこともある。何もなければ null */
export function loadFiles(): (Partial<Kept> & { main: string }) | null {
  const json = recall(FILES);
  const kept = json === null ? null : unpack(json);
  if (kept) return kept;
  const main = ONE_FILE.map(k => recall(k)).find(v => v);
  return main ? { main } : null;
}

const OPENING = 'ferrode.opening';
const FROZEN = 5000; // 印がこれより古ければ、固まったとみなす(ミリ秒)。新しければ、別のタブが開いている途中かもしれない
/** 開いている途中だという印。曲を反映し終える前に固まると残るので、次に開いたときに分かる */
export class Opening {
  /** 前に開いたとき、固まったか */
  readonly stuck: boolean;
  private marked = true;
  constructor(now = Date.now()) {
    const was = recall(OPENING);
    this.stuck = was !== null && !(Math.abs(now - Number(was)) < FROZEN);
    if (!this.stuck) remember(OPENING, String(now));
  }
  /** 無事に反映し終えた */
  finish(): void {
    if (this.marked) forget(OPENING);
    this.marked = false;
  }
}

/** 曲の中身。開いているタブのように、失っても困らないものは含めない */
const serializeContent = ({ main, files, folders }: Kept): string =>
  JSON.stringify([main, [...files].sort(([a], [b]) => (a < b ? -1 : 1)), folders.toSorted()]);

/** 保存の結果。clash は、別のタブが別の中身を保存していたので、上書きせずに止めた */
export type Saved = 'saved' | 'failed' | 'clash';

/** ファイル一式の保存。同じものを二つのタブで開いていても、もう一方の変更を黙って消さない */
export class Vault {
  /** このタブが最後に見た、保存の中身 */
  private seen = recall(FILES);
  /** そのときの、このタブの状態 */
  private base: Kept;
  /** loadFiles で読んだすぐ後に作る */
  constructor(base: Kept) {
    this.base = base;
  }

  save(state: Kept): Saved {
    const now = recall(FILES);
    if (now !== this.seen) {
      const other = now === null ? null : unpack(now);
      const theirs = other && serializeContent(other);
      if (theirs !== null && theirs !== serializeContent(this.base) && theirs !== serializeContent(state))
        // このタブで何も書いていなければ、失うものはない。もう一方の保存を残す
        return serializeContent(state) === serializeContent(this.base) ? 'saved' : 'clash';
    }
    const json = pack(state);
    if (!remember(FILES, json)) return serializeContent(state) === serializeContent(this.base) ? 'saved' : 'failed';
    this.seen = json;
    this.base = state;
    return 'saved';
  }
  /** いまあるほかのタブの保存を、上書きしてよいものとして保存する。書き込めなくても、選んだことは覚えておく */
  force(state: Kept): Saved {
    const now = recall(FILES);
    this.seen = now;
    this.base = (now === null ? null : unpack(now)) ?? this.base;
    return this.save(state);
  }
}
