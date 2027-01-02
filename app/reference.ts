// 早見表。項目を押すと、カーソルの位置に書き込まれる。

import { SCALES } from '../src/lang/compile.ts';
import { PRELUDE } from '../src/lang/prelude.ts';
import { formatKeys, tr } from './say.ts';

/** [見出し, [書き方, 説明] の並び, 押しても書き込まないもの(キー)か] */
const S: [title: string, rows: [code: string, text: string][], plain?: boolean][] = [
  [
    'Keys',
    [
      ['Ctrl+Enter', 'Apply from the next bar'],
      ['Ctrl+Shift+Enter', 'Apply right away'],
      ['Ctrl+.', 'Play / stop'],
      ['Ctrl+Shift+.', 'Loop on / off. Click or drag the bar numbers to choose the bars'],
      ['Alt+↑ ↓', 'Nudge a number and hear it at once. Shift for 10×'],
      ['Alt+drag', 'Drag a number left or right'],
      ['Ctrl+/', 'Comment out the line'],
      ['Ctrl+F', 'Find in this file. Enter for the next match, Shift+Enter for the previous'],
      ['Ctrl+H', 'Find and replace'],
      ['Ctrl+I', 'Ask the AI for takes. On a track: variations. On a comment: a new track that fits it'],
      ['Hover', 'What a word means. On a touch screen, tap the word'],
      ['Ctrl+K Ctrl+I', 'What the word at the cursor means'],
      ['Tab / Enter', 'Accept a suggestion (↑↓ to choose, Esc to close)'],
      ['Ctrl+Space', 'Show suggestions. Search by meaning too, like | reverb'],
    ],
    true,
  ],
  [
    'Patterns: one line is one bar',
    [
      ['kick: x... x... | bd', 'x hits, X accents, . rests'],
      ['0 2 4 7', 'Scale degrees. 0 is the root, -1 one below'],
      ['c4 eb4 g#3', 'Note names'],
      ['[0 2]', 'Fit into one step'],
      ['[0,2,4]', 'Layer'],
      ['<0 3 5>', 'One per bar'],
      ['{0 3 5}', 'One at random each time'],
      ['0 _ _ 3', '_ holds the previous note'],
      ['0@3 1', 'Relative length'],
      ['bd*4  0/2', 'Faster / slower'],
      ['bd!3', 'Three in a row'],
      ['hh(5,8)', '5 hits spread over 8 steps'],
      ['hh?0.3', 'Plays 30% of the time'],
      ['0..7', '0 up to 7'],
    ],
  ],
  [
    'Moving values: in place of any number',
    [
      ['sine(200, 2000, 4)', 'There and back in 4 bars. Also tri saw square'],
      ['drift(0, 1, 2)', 'Slow drift'],
      ['rand(0, 1)', 'Random every time'],
    ],
  ],
  [
    'Transforms',
    [
      ['| fast 2', 'Twice as fast (slow is the opposite)'],
      ['| grid 16', 'Fix a step to 1/16, so patterns of different lengths drift'],
      ['| rev', 'Backwards'],
      ['| rhythm x..x..x.', 'Replace the rhythm'],
      ['| mask 1 1 0 1', 'Let through only on 1'],
      ['| every 4 (rev)', 'Only the last of every 4 bars'],
      ['| maybe 0.3 (fast 2)', 'Only on 30% of the notes'],
      ['| copy 1/8 (add 7)', 'Layer a delayed copy'],
      ['| sides (rev)', 'Transform the right side only'],
      ['| toward 0.5 (0 . 3 | acid)', 'Halfway to another pattern. Weak beats change first'],
      ['| chop 8 0 1 2*3 . 4 4 6 7', 'Cut the bar in 8 and play the slices in this order'],
      ['| density 0.4', 'More notes. Below 0, fewer'],
      ['| roll 2', 'Split each note in 2'],
      ['| swing 0.3', 'Delay the off-beat sixteenths'],
      ['| shift 1/16', 'Delay everything'],
      ['| prob 0.7', 'Keep 70%'],
      ['| add <0 3>', 'Add degrees. add 0,2,4 makes a chord'],
      ['| oct -1', 'Octaves'],
      ['| semi 1', 'Semitones'],
      ['| chord 3', 'Stack 3 notes in thirds'],
      ['| arp up 16', 'Unroll a chord. Also down updown random'],
      ['| scale d dorian', 'A scale for this line only'],
    ],
  ],
  [
    'Sound',
    [
      ['| gain 0.8 0.5', 'Volume'],
      ['| pan -0.5', 'Left / right'],
      ['| gate 0.5', 'How long each note is held'],
      ['| lpf 800 | res 0.5', 'Cut the highs / resonance'],
      ['| hpf 200', 'Cut the lows'],
      ['| tilt -0.4', 'Darker as a whole. Above 0, brighter'],
      ['| drive 0.5', 'Distortion'],
      ['| crush 0.5', 'Roughness'],
      ['| glide 0.08', 'Slide from the previous note (seconds)'],
      ['| room 0.3', 'Send to the reverb'],
      ['| echo 0.3', 'Send to the echo'],
      ['| duck kick 0.8 0.3', 'Dip whenever kick plays (depth, seconds)'],
    ],
  ],
  [
    'Make sounds and functions',
    [
      ['synth wave(cut=800) = saw(freq) | lpf(cut)', 'A sound. Set its arguments like | cut 400'],
      ['fn half(x, k=0.5) = x * k', 'A building block for synth and fn'],
      ['k = freq*2; sine(k)', 'Name a value along the way'],
      ['self', 'What the fn returned one sample ago'],
      ['prev(x)', 'x one sample ago'],
      ['delay(x, 0.25)', 'Delay in seconds. The third argument is the maximum (1 by default)'],
      ['fn lag(x, k) = self + (x - self) * k', 'The smallest filter'],
      ['noise * (t < 0.01)', '< and > give 1 or 0'],
    ],
  ],
  [
    'Effects and routing: for whole tracks',
    [
      ['| hall 0.4 size=0.8', 'Reverb. The number is the mix, then arguments'],
      ['| tape 0.4 steps=3', 'Echo timed in sixteenth notes'],
      ['| level 0.7', 'Volume after the fx'],
      ['rev: in | hall', 'A bus. Puts fx on whatever is sent to it'],
      ['| send rev 0.3', 'Keep playing and feed a bus too'],
      ['| to drums', 'Go to a bus instead of the output'],
      ['fx warm(k=0.3) = in | onepole(k) | tanh', 'Make an effect. in is the incoming sound'],
      ['pair(a, b)', 'Left and right. Also left right swap mono'],
      ['frac(pos*8)', 'pos is the position in bars. bar and beat are lengths in seconds'],
    ],
  ],
  [
    'Files',
    [
      ['import synths/lead', 'Bring in every synth, fn and fx the file defines'],
      ['import wob, half from synths/lead', 'Only these names'],
      ['import synths', 'Every file in the folder'],
    ],
  ],
  [
    'Global and song',
    [
      ['tempo 128', 'Beats per minute'],
      ['meter 7/8', 'Time signature'],
      ['scale a minor', 'Root and scale'],
      ['echo 3/16 0.5', 'Echo time and repeats'],
      ['room 0.7', 'Reverb length'],
      ['-kick: …', 'Start with - to mute, ! to solo'],
      ['scene a = kick hat', 'A scene. all -kick works too'],
      ['song a@4 b@8', 'Line up scenes by bars'],
    ],
  ],
];

/** AI へ渡す、言葉の一覧 */
export const SHEET = S.slice(1)
  .map(([title, rows]) => `${title}\n${rows.map(([code, text]) => `  ${code}  : ${text}`).join('\n')}`)
  .join('\n\n');

/** 言語を切り替えたときは、もう一度呼ぶと作り直す */
export function buildReference(el: HTMLElement, insert: (text: string) => void): void {
  el.replaceChildren(...[...el.children].slice(0, 1));
  for (const [title, rows, plain] of S) {
    const h = document.createElement('h2');
    const dl = document.createElement('dl');
    h.textContent = tr(title);
    for (const [code, text] of rows) {
      const dt = document.createElement('dt');
      const dd = document.createElement('dd');
      if (plain) {
        const c = document.createElement('code');
        c.textContent = formatKeys(code);
        dt.append(c);
      } else {
        const b = document.createElement('button');
        b.textContent = code;
        b.onclick = () => insert(code.replace(' …', ' '));
        dt.append(b);
      }
      dd.textContent = tr(text);
      dl.append(dt, dd);
    }
    el.append(h, dl);
  }
  const sounds = [...PRELUDE.matchAll(/^synth (\w+)/gm)].map(m => m[1]);
  const effects = [...PRELUDE.matchAll(/^fx (\w+(?:\([^)]*\))?)/gm)].map(m => m[1]);
  const ep = document.createElement('p');
  const parts = [...PRELUDE.matchAll(/^fn (\w+\([^)]*\))/gm)].map(m => m[1]);
  const h = document.createElement('h2');
  const p = document.createElement('p');
  const sc = document.createElement('p');
  const fp = document.createElement('p');
  const det = document.createElement('details');
  h.textContent = tr('Library');
  p.textContent = tr(`Sounds:  ${sounds.join(' ')}`);
  ep.textContent = tr(`Effects:  ${effects.join(' ')}`);
  fp.textContent = tr(`Functions:  ${parts.join(' ')}`);
  sc.textContent = tr(`Scales:  ${Object.keys(SCALES).join(' ')}`);
  const sum = document.createElement('summary');
  const pre = document.createElement('pre');
  sum.textContent = tr('See how the built-in sounds and effects are written');
  pre.textContent = PRELUDE.trim();
  det.append(sum, pre);
  el.append(h, p, ep, fp, sc, det);
}
