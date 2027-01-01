// 外観の切り替え。選んだものは次に開いたときも残る。最初の一瞬の色は index.html の先頭で決める。

import { type Icon, ICONS } from './icons.ts';
import { recall, remember } from './storage.ts';

const KEY = 'ferrode.look';
const root = document.documentElement;
const LOOKS: [value: Icon, name: string, title: string][] = [
  ['auto', 'Auto', 'Follow this device'],
  ['light', 'Light', 'Light'],
  ['dark', 'Dark', 'Dark'],
];

export function buildLook(box: HTMLElement): void {
  let look = recall(KEY, 'temper.look', 'frond.look') ?? 'auto';
  let outer = root.dataset.outer || null; // outer は、このページを表示している側の指定
  const apply = () => {
    const want = look === 'auto' ? outer : look;
    if ((root.getAttribute('data-theme') || null) !== want) {
      if (want) root.dataset.theme = want;
      else root.removeAttribute('data-theme');
    }
    seen.takeRecords(); // 自分で変えた分は数えない
    for (const b of box.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.value === look));
  };
  // 表示している側があとから指定を変えたら覚えておき、ここで選んだ外観を優先する
  const seen = new MutationObserver(() => {
    outer = root.getAttribute('data-theme') || null;
    apply();
  });
  for (const [value, name, title] of LOOKS) {
    const b = document.createElement('button');
    const s = document.createElement('span');
    b.value = value;
    b.title = title;
    b.innerHTML = ICONS[value];
    s.textContent = name;
    b.append(s);
    b.onclick = () => {
      look = value;
      remember(KEY, value);
      apply();
    };
    box.append(b);
  }
  seen.observe(root, { attributeFilter: ['data-theme'] });
  apply();
}
