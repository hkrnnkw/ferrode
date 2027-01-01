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
  const apply = (look: string) => {
    const want = look === 'auto' ? root.dataset.outer || null : look;
    if ((root.getAttribute('data-theme') || null) !== want) {
      if (want) root.dataset.theme = want;
      else root.removeAttribute('data-theme');
    }
    seen.takeRecords(); // 自分で変えた分は数えない
    for (const b of box.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.value === look));
  };
  // data-outer は、このページを表示している側の指定。あとから変わったら覚えておき、ここで選んだ外観を優先する
  const seen = new MutationObserver(() => {
    root.dataset.outer = root.getAttribute('data-theme') ?? '';
    apply(box.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.value ?? 'auto');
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
      remember(KEY, value);
      apply(value);
    };
    box.append(b);
  }
  seen.observe(root, { attributeFilter: ['data-theme'] });
  apply(recall(KEY, 'temper.look', 'frond.look') ?? 'auto');
}
