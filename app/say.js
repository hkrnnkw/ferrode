// 説明文の言語。画面のもとの文は英語で書き、表示する直前にここで訳す。
// Play や Mute のような表のラベルは訳さない。訳すのは、マウスを重ねたときの説明や、下に出る知らせだけ。

import { JA } from './ja.js';

const KEY = 'ferrode.lang';
const LANGS = [
  ['ja', '日本語', 'Show descriptions in Japanese'],
  ['en', 'English', 'Show descriptions in English'],
];
export let lang = 'ja';
try {
  if ((localStorage.getItem(KEY) ?? localStorage.getItem('temper.lang') ?? localStorage.getItem('frond.lang')) === 'en')
    lang = 'en';
} catch {
  /* 保存できない環境では毎回日本語から */
}

/** {0} のある文は、当てはまる形を探す。決まった文字の多いものから先に見る */
const FORMS = Object.entries(JA)
  .filter(([en]) => /\{\d\}/.test(en))
  .sort((a, b) => b[0].replace(/\{\d\}/g, '').length - a[0].replace(/\{\d\}/g, '').length)
  .map(([en, ja]) => {
    const ids = [...en.matchAll(/\{(\d)\}/g)].map(m => m[1]);
    return [
      new RegExp(
        `^${en
          .split(/\{\d\}/)
          .map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
          .join('([^]*?)')}$`,
      ),
      ja,
      ids,
    ];
  });

/** 日本語にする。訳のない文はそのまま返す */
export function toJa(s) {
  if (!s) return s;
  if (Object.hasOwn(JA, s)) return JA[s];
  for (const [re, ja, ids] of FORMS) {
    const m = re.exec(s);
    if (m) return ja.replace(/\{(\. )?(\d)\}/g, (_, dot = '', i) => toJa(dot + m[ids.indexOf(i) + 1]));
  }
  return s;
}
export const tr = s => (lang === 'ja' ? toJa(s) : s);

/** 訳した文をつなぐ */
export const join = list =>
  list
    .filter(Boolean)
    .map(tr)
    .join(lang === 'ja' ? '。' : '. ');

/* マウスを重ねたときの説明(title)と読み上げの名前は、どこで付けてもここで訳す */
const was = new WeakMap();
const NAMES = ['title', 'aria-label'];
function dress(el) {
  for (const k of NAMES) {
    const now = el.getAttribute(k);
    if (now === null) continue;
    const kept = was.get(el) ?? {};
    const o = kept[k];
    const en = o && o.shown === now ? o.en : now;
    const shown = tr(en);
    was.set(el, { ...kept, [k]: { en, shown } });
    if (shown !== now) el.setAttribute(k, shown);
  }
  if (el.dataset.say !== undefined) {
    el.dataset.say ||= el.textContent;
    el.textContent = tr(el.dataset.say);
  }
}
const all = root => {
  if (root.matches?.('[title], [aria-label], [data-say]')) dress(root);
  for (const el of root.querySelectorAll?.('[title], [aria-label], [data-say]') ?? []) dress(el);
};

/** 言語を選ぶボタンを box に入れる。change は切り替えた後に呼ぶ */
export function buildLang(box, change) {
  const show = () => {
    document.documentElement.lang = lang;
    for (const b of box.children) b.setAttribute('aria-pressed', b.value === lang);
    all(document.body);
  };
  for (const [value, name, title] of LANGS) {
    const b = document.createElement('button');
    b.value = value;
    b.textContent = name;
    b.title = title;
    b.lang = value;
    b.onclick = () => {
      lang = value;
      try {
        localStorage.setItem(KEY, value);
      } catch {
        /* 同上 */
      }
      show();
      change();
    };
    box.append(b);
  }
  show();
  new MutationObserver(list => {
    for (const m of list)
      if (m.type === 'attributes') dress(m.target);
      else for (const n of m.addedNodes) all(n);
  }).observe(document.body, { subtree: true, childList: true, attributeFilter: NAMES });
}
