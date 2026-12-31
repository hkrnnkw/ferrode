// 外観の切り替え。選んだものは次に開いたときも残る。最初の一瞬の色は index.html の先頭で決める。

import { ICONS } from './icons.js';

const KEY = 'ferrode.look';
const root = document.documentElement;
const LOOKS = [
  ['auto', 'Auto', 'Follow this device'],
  ['light', 'Light', 'Light'],
  ['dark', 'Dark', 'Dark'],
];

export function buildLook(box) {
  let look = 'auto';
  let outer = root.dataset.outer || null; // outer は、このページを表示している側の指定
  try {
    look =
      localStorage.getItem(KEY) ?? localStorage.getItem('temper.look') ?? localStorage.getItem('frond.look') ?? 'auto';
  } catch {
    /* 保存できない環境では毎回 Auto から */
  }
  const apply = () => {
    const want = look === 'auto' ? outer : look;
    if ((root.getAttribute('data-theme') || null) !== want) {
      if (want) root.dataset.theme = want;
      else root.removeAttribute('data-theme');
    }
    seen.takeRecords(); // 自分で変えた分は数えない
    for (const b of box.children) b.setAttribute('aria-pressed', b.value === look);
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
      try {
        localStorage.setItem(KEY, value);
      } catch {
        /* 同上 */
      }
      apply();
    };
    box.append(b);
  }
  seen.observe(root, { attributeFilter: ['data-theme'] });
  apply();
}
