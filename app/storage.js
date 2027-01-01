// ブラウザの中への保存。保存できない環境でも演奏はできるので、失敗しても黙って進む。

import { pack, unpack } from './files.js';

const FILES = 'ferrode.files';
const ONE_FILE = ['ferrode.code', 'temper.code', 'frond.code', 'shirabe.code']; // ファイルが一つだったころや、前の名前で保存した曲も開く

/** 保存してある値。keys は今の名前から順に、前の名前まで。どれもなければ null */
export function recall(...keys) {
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

export function remember(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* 次に開いたときに残らないだけ */
  }
}

/** 保存してあるファイル一式。main の文字だけのこともある。何もなければ null */
export function loadFiles() {
  const kept = unpack(recall(FILES));
  if (kept) return kept;
  const main = ONE_FILE.map(k => recall(k)).find(v => v);
  return main ? { main } : null;
}
export const saveFiles = state => remember(FILES, pack(state));
