// 言葉の辞書。エディタの説明と補完が使う。
// 標準の音色・fx・部品の説明は、ここではなく prelude.ts の定義の上に注釈として書いてある。
// 形: 名前: [書き方, 説明, 例(なくてもよい)]

/** [書き方, 説明, 例] */
export type Entry = [title: string, text: string, example?: string];

export const STAGE_WORDS: Record<string, Entry> = {
  fast: ['fast factor', 'Repeat the whole pattern that many times faster', '| fast 2'],
  slow: ['slow factor', 'Stretch the whole pattern. 2 makes one pass last two bars', '| slow 2'],
  rev: ['rev', 'Play each bar backwards', '| rev'],
  roll: ['roll times', 'Split each note into that many repeats', '| roll 2'],
  grid: [
    'grid division',
    'Fix every step to 1/division of a bar. Patterns that do not fill a bar drift against each other',
    '| grid 16',
  ],
  shift: ['shift bars', 'Delay the whole pattern', '| shift 1/16'],
  prob: ['prob chance', 'Keep each note with this chance and rest otherwise (0 to 1)', '| prob 0.7'],
  swing: ['swing amount division=16', 'Delay every other step for a shuffled feel (0 to 0.9)', '| swing 0.3'],
  chop: [
    'chop slices order',
    'Cut each bar into equal slices and play them in this order. . is silent, 2*3 rolls slice 2 three times',
    '| chop 8 0 1 2*3 . 4 4 6 7',
  ],
  chord: ['chord notes', 'Stack thirds into a chord', '| chord 3'],
  arp: ['arp order division', 'Play a chord one note at a time. Order: up down updown random', '| arp up 16'],
  every: ['every n (transform)', 'Transform only the last of every n bars', '| every 4 (rev)'],
  copy: ['copy bars (transform)', 'Layer a delayed, transformed copy over the original', '| copy 1/8 (add 7)'],
  maybe: ['maybe chance (transform)', 'Transform only the notes picked with this chance', '| maybe 0.3 (oct 1)'],
  sides: ['sides (transform)', 'Original on the left, transformed copy on the right', '| sides (rev)'],
  toward: [
    'toward amount (pattern)',
    'Swap notes for those of another pattern. 0 keeps this one, 1 is all the other. Weak beats change first',
    '| toward 0.5 (0 . 3 | acid)',
  ],
  rhythm: ['rhythm hits', 'Keep the pitches, replace the timing', '| rhythm x..x..x.'],
  mask: ['mask pattern', 'Let notes through on 1, hold them back on 0', '| mask 1 1 0 1'],
  add: ['add degrees', 'Add scale degrees. Separate with , to make a chord', '| add <0 3>'],
  oct: ['oct n', 'Move up or down by octaves', '| oct -1'],
  semi: ['semi n', 'Move up or down by semitones, leaving the scale', '| semi 1'],
  scale: ['scale root name', 'A scale for this track only', '| scale d dorian'],
  send: ['send bus amount=1', 'Keep playing here and also feed a bus', '| send rev 0.3'],
  to: ['to bus', 'Go to a bus instead of the main output', '| to drums'],
  tilt: [
    'tilt amount',
    'Darker below 0, brighter above. From -1 to 1. Works at once, even on notes already sounding',
    '| tilt -0.4',
  ],
  density: [
    'density amount',
    'More or fewer notes. From -1 to 1. Weak beats leave first, and gaps fill with quiet repeats',
    '| density 0.4',
  ],
  level: ['level volume', 'Volume after the fx. gain comes before them', '| level 0.8'],
  duck: [
    'duck track depth=0.8 seconds=0.3',
    'Dip each time the other track plays, then recover',
    '| duck kick 0.8 0.3',
  ],
};

export const PARAM_WORDS: Record<string, Entry> = {
  gain: ['gain volume', 'Volume of each note. 1 is unchanged', '| gain 0.8 0.5'],
  pan: ['pan position', 'Stereo position. -1 is left, 1 is right', '| pan -0.5'],
  gate: [
    'gate factor',
    'How long each note is held. Sounds that fade on their own, like bd and pluck, ring the same',
    '| gate 0.5',
  ],
  lpf: ['lpf frequency', 'Low-pass filter: remove everything above this many Hz', '| lpf 800'],
  res: ['res amount', 'Emphasise the edge of the lpf for a sharper character (0 to 1)', '| lpf 800 | res 0.5'],
  hpf: ['hpf frequency', 'High-pass filter: remove everything below this many Hz', '| hpf 200'],
  drive: ['drive amount', 'Distortion. Thickens the sound', '| drive 0.5'],
  crush: ['crush amount', 'Bit-crush for a rougher sound (0 to 1)', '| crush 0.5'],
  room: ['room amount', 'Send to the shared reverb. Its length is set by a room line', '| room 0.3'],
  echo: ['echo amount', 'Send to the shared echo. Its timing is set by an echo line', '| echo 0.3'],
  glide: ['glide seconds', 'Time to slide from the previous pitch', '| glide 0.08'],
};

export const SETTING_WORDS: Record<string, Entry> = {
  tempo: ['tempo bpm', 'Speed in beats per minute (20 to 400)', 'tempo 128'],
  meter: ['meter top/bottom', 'Time signature. Changes the length of a bar', 'meter 7/8'],
  scale: ['scale root name', 'Scale of the whole piece. Numbers in patterns count along it', 'scale a minor'],
  echo: [
    'echo time feedback=0.45',
    'Timing of the shared echo (1 is a whole note) and how strongly it repeats',
    'echo 3/16 0.5',
  ],
  room: ['room length', 'Length of the shared reverb (0 to 1)', 'room 0.7'],
  master: ['master volume', 'Overall volume (0 to 1.5)', 'master 0.8'],
};

export const KEYWORDS: Record<string, Entry> = {
  synth: [
    'synth name(arg=default) = expression',
    'Make a sound',
    'synth wave(cut=800) = saw(freq) | lpf(cut) | amp(perc)',
  ],
  fn: ['fn name(arg) = expression', 'Make a building block to use inside synth and fx', 'fn half(x, k=0.5) = x * k'],
  fx: [
    'fx name(arg=default) = expression',
    'Make an effect for a whole track. in is the incoming sound',
    'fx warm(k=0.3) = in | onepole(k) | tanh',
  ],
  import: [
    'import file  /  import name, name from file',
    'Bring in the synth, fn and fx another file defines. The name of a folder brings in every file inside it',
    'import synths/lead',
  ],
  scene: [
    'scene name = tracks …',
    'The set of tracks that play together. all and -name also work',
    'scene drop = all -pad',
  ],
  song: ['song scene@bars …', 'Line up scenes to form a song', 'song intro@4 drop@8'],
};

export const SIGNAL_WORDS: Record<string, Entry> = {
  sine: ['sine(low, high, bars)', 'A value that moves smoothly back and forth', 'sine(200, 2000, 4)'],
  tri: ['tri(low, high, bars)', 'A value that moves back and forth at constant speed', 'tri(0, 1, 2)'],
  saw: ['saw(low, high, bars)', 'A value that rises, then drops back', 'saw(0, 1, 4)'],
  square: ['square(low, high, bars)', 'A value that switches between high and low', 'square(0, 1, 1)'],
  rand: ['rand(low, high)', 'A new random value every time', 'rand(0.3, 1)'],
  drift: ['drift(low, high, bars)', 'A value that wanders slowly and unevenly', 'drift(200, 1200, 2)'],
};

/** 式の中の関数。書き方は引数の表から作るので、説明だけを書く */
export const FUNC_WORDS: Record<string, string> = {
  sine: 'Sine wave. Put another sine in phase for FM synthesis',
  saw: 'Sawtooth wave. Bright and thick',
  tri: 'Triangle wave. Soft',
  square: 'Square wave. Hollow',
  pulse: 'Square wave with variable width (0 to 1)',
  supersaw: 'Seven slightly detuned sawtooth waves',
  noise: 'White noise',
  hold: 'Jump to a random value rate times a second',
  string: 'Physical model of a plucked string. bright sets the tone, time the ring in seconds',
  prev: 'The value one sample ago',
  delay: 'Delay by time seconds. max is the longest delay and must be a plain number',
  lpf: 'Remove everything above cut (Hz). res adds character (0 to 1)',
  bpf: 'Keep only what is around cut (Hz)',
  hpf: 'Remove everything below cut (Hz)',
  adsr: 'Volume over time: attack, decay, sustain level, release',
  perc: 'Percussive volume: rises in a seconds, fades in d seconds',
  decay: 'Fall from 1 to 0 in time seconds',
  ramp: 'Move from one value to another in time seconds',
  amp: 'Multiply the volume',
  drive: 'Distort',
  tanh: 'Soft limit',
  fold: 'Fold the wave back on itself for more harmonics',
  crush: 'Round to coarse steps. Fewer bits, rougher sound',
  mix: 'Blend a and b. balance 0 is a, 1 is b',
  abs: 'Absolute value',
  min: 'The smaller of the two',
  max: 'The larger of the two',
  pow: 'a to the power of b',
  exp: 'e to the power of in',
  tan: 'Tangent',
  frac: 'Fractional part only. Useful for values that loop from 0 to 1',
  floor: 'Round down',
  pair: 'Different values for left and right',
  left: 'Left side only',
  right: 'Right side only',
  swap: 'Swap left and right',
  mono: 'Mix left and right into one',
};

export const AMBIENT_WORDS: Record<string, string> = {
  freq: 'Pitch of the note (Hz)',
  vel: 'Strength of the note. x is 1, X is 1.3',
  t: 'Seconds since the note began. In fx, since the effect began',
  sr: 'Samples per second',
  pi: 'Pi',
  bar: 'Length of a bar in seconds',
  beat: 'Length of a beat in seconds',
  pos: 'Current position in bars. frac(pos*8) loops every eighth note',
  self: 'What this definition returned one sample ago. Starts at 0',
  in: 'The incoming sound, in stereo',
};

/** 音色や fx の引数でよく使う名前。定義した人の説明がなければこれを見せる */
export const ARG_WORDS: Record<string, string> = {
  tune: 'Pitch (Hz)',
  length: 'Length (seconds)',
  punch: 'How far the pitch jumps at the hit (factor)',
  snap: 'Amount of noise',
  tone: 'Brightness of the sound',
  cut: 'Brightness (Hz). Higher is more open',
  reso: 'Filter resonance (0 to 1)',
  squelch: 'How sharply the filter rings (0 to 1)',
  sweep: 'How far the brightness moves at the start (Hz)',
  time: 'Time (seconds)',
  warm: 'Amount of warm distortion',
  detune: 'Spread between the layered waves. Higher is thicker',
  vibrato: 'Pitch wobble',
  attack: 'Attack (seconds)',
  bright: 'Brightness (0 to 1)',
  ring: 'Ring (seconds)',
  size: 'Size of the space (0 to 1). Also lengthens the tail',
  damp: 'How muffled it gets (0 to 1)',
  steps: 'Time between repeats, in sixteenth notes',
  feedback: 'Strength of the repeats. Closer to 1 lasts longer',
  repeat: 'Strength of the repeats. Closer to 1 lasts longer',
  wow: 'Speed wobble',
  depth: 'Depth of the movement',
  rate: 'Speed of the movement (times per second)',
  amount: 'Strength of the effect',
  hz: 'Resonant pitch (Hz)',
};

export const SCALE_WORDS: Record<string, string> = {
  major: 'Bright',
  minor: 'Dark',
  harmonic: 'Minor with a raised seventh',
  dorian: 'Close to minor, a little brighter',
  phrygian: 'Dark, with a low second',
  lydian: 'Close to major, floating',
  mixolydian: 'Close to major, with a low seventh',
  locrian: 'Unstable',
  pentatonic: 'Five-note major. Hard to hit a wrong note',
  pentaminor: 'Five-note minor',
  blues: 'Blues',
  whole: 'Whole tones only. Dreamlike',
  chromatic: 'Every semitone',
  yo: 'Japanese folk songs',
  miyako: 'Japanese city style, for koto and shamisen',
  ritsu: 'Japanese court music',
  ryukyu: 'Okinawan',
  hirajoshi: 'A classic koto tuning',
  iwato: 'A koto tuning. Dark and tense',
};

export const ARP_WORDS: Record<string, string> = {
  up: 'Low to high',
  down: 'High to low',
  updown: 'Up, then down',
  random: 'Random order',
};

/** 並びの中の記号。長いものから順に調べる */
export const MARKS: [mark: string, text: string, example?: string][] = [
  ['x', 'One hit. X is accented, . is a rest. Characters written together divide the bar evenly', 'x..x..x.'],
  ['.', 'Rest', 'x . x .'],
  ['~', 'Rest', 'x ~ x ~'],
  ['_', 'Hold the previous note', '0 _ _ 3'],
  ['[', 'Fit into a single step. Separate with , to layer', '0 [2 4] 7'],
  ['<', 'One per bar, in order', '<0 3 5>'],
  ['{', 'Pick one at random each time', '{0 3 5}'],
  [',', 'Play at the same time', '[0,2,4]'],
  ['*', 'Repeat within the step', 'hh*8'],
  ['/', 'Stretch over several bars', '<0 3>/2'],
  ['@', 'Relative length', '0@3 1'],
  ['!', 'Repeat as separate steps', 'bd!3'],
  ['?', 'Play with this chance (half if omitted)', 'hh?0.3'],
  ['(', '(hits, steps) Spread the hits as evenly as possible', 'hh(5,8)'],
  ['|', 'Pass the left side to the transform or sound on the right', '0 3 | pluck | gain 0.5'],
];
