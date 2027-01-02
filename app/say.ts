// 説明文の言語。画面のもとの文は英語で書き、表示する直前にここで訳す。
// Play や Mute のような表のラベルは訳さない。訳すのは、マウスを重ねたときの説明や、下に出る知らせだけ。

import { JA } from './ja.ts';
import { recall, remember } from './storage.ts';

const KEY = 'ferrode.lang';
type Lang = 'ja' | 'en';
const LANGS: [value: Lang, name: string, title: string][] = [
  ['ja', '日本語', 'Show descriptions in Japanese'],
  ['en', 'English', 'Show descriptions in English'],
];
/** いまの言語。テストのようにページがなければ日本語。ブラウザの翻訳が書き換える lang 属性には頼らない */
export const getLang = (): Lang => (globalThis.document?.documentElement.dataset.says === 'en' ? 'en' : 'ja');
const speak = (to: Lang): void => void (document.documentElement.dataset.says = to);
if (globalThis.document) speak(recall(KEY, 'temper.lang', 'frond.lang') === 'en' ? 'en' : 'ja');

/** {0} のある文は、当てはまる形を探す。決まった文字の多いものから先に見る */
const FORMS = Object.entries(JA)
  .filter(([en]) => /\{\d\}/.test(en))
  .sort((a, b) => b[0].replace(/\{\d\}/g, '').length - a[0].replace(/\{\d\}/g, '').length)
  .map(([en, ja]): [form: RegExp, ja: string, ids: string[]] => {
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
export function toJa(s: string): string {
  if (!s) return s;
  if (Object.hasOwn(JA, s)) return JA[s];
  for (const [re, ja, ids] of FORMS) {
    const m = re.exec(s);
    if (m)
      return ja.replace(/\{(\. )?(\d)\}/g, (_, dot: string | undefined, i: string) =>
        toJa((dot ?? '') + m[ids.indexOf(i) + 1]),
      );
  }
  return s;
}

/** Mac や iPad か。そこでは、Ctrl の代わりに ⌘ を押し、Alt は ⌥ と書いてある */
export const MAC = /Mac/.test(globalThis.navigator?.userAgent ?? '');
/** キーの書き方を、使っている機械に合わせる。Mac でも Ctrl+Space は Ctrl のまま(⌘+Space は Spotlight が開く)、
 * Ctrl+H は ⌘+⌥+F(⌘+H はアプリを隠す) */
export const formatKeys = (s: string, mac = MAC): string =>
  mac
    ? s
        .replace(/Ctrl\+H\b/g, '⌘+⌥+F')
        .replace(/Ctrl\+(?!Space)/g, '⌘+')
        .replace(/Alt\+/g, '⌥+')
    : s;

/** 表示する文にする。利用者が書いた注釈も通るので、キーの書き方を変えるのは画面の文だけ */
export function tr(s: string): string {
  const said = getLang() === 'ja' ? toJa(s) : s;
  return Object.hasOwn(JA, s) ? formatKeys(said) : said;
}

/** 訳した文をつなぐ */
export const join = (list: (string | false | 0 | null | undefined)[]): string =>
  list.flatMap(s => (s ? tr(s) : [])).join(getLang() === 'ja' ? '。' : '. ');

/* マウスを重ねたときの説明(title)と読み上げの名前、空の欄の案内は、どこで付けてもここで訳す */
type Said = Partial<Record<(typeof NAMES)[number], { en: string; shown: string }>>;
const was = new WeakMap<Element, Said>();
const NAMES = ['title', 'aria-label', 'placeholder'] as const;
function dress(el: HTMLElement): void {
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
const DRESSED = '[title], [aria-label], [placeholder], [data-say]';
const dressAll = (root: Node) => {
  if (!(root instanceof HTMLElement)) return;
  if (root.matches(DRESSED)) dress(root);
  for (const el of root.querySelectorAll<HTMLElement>(DRESSED)) dress(el);
};

/** 言語を選ぶボタンを box に入れる。onChange は切り替えた後に呼ぶ */
export function buildLang(box: HTMLElement, onChange: () => void): void {
  const show = () => {
    document.documentElement.lang = getLang();
    for (const b of box.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.value === getLang()));
    dressAll(document.body);
  };
  for (const [value, name, title] of LANGS) {
    const b = document.createElement('button');
    b.value = value;
    b.textContent = name;
    b.title = title;
    b.lang = value;
    b.onclick = () => {
      speak(value);
      remember(KEY, value);
      show();
      onChange();
    };
    box.append(b);
  }
  show();
  new MutationObserver(list => {
    for (const m of list)
      if (m.type === 'attributes') dress(m.target as HTMLElement);
      else for (const n of m.addedNodes) dressAll(n);
  }).observe(document.body, { subtree: true, childList: true, attributeFilter: [...NAMES] });
}
