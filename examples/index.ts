// 曲例。聴かせる曲(EXAMPLE_SONGS)と、書き方を一つずつ学ぶもの(EXAMPLE_LESSONS)に分ける。メニューにはこの順に並ぶ。

export interface Example {
  id: string;
  name: string;
  about: string;
  code: string;
  /** 曲と一緒に入れるファイル。場所と中身 */
  files?: Record<string, string>;
}

/** 聴かせる曲。題は曲名にし、ジャンルは about に書く */
export const EXAMPLE_SONGS: Example[] = [
  {
    id: 'night',
    name: 'Night drive',
    about: 'Acid techno. Patterns, sounds and moving values',
    code: `# Night drive. Ctrl+Enter applies from the next bar
tempo 128
scale a phrygian
echo 3/16 0.5

kick: x... x... x... x..x | bd | every 8 (mask 1 1 1 0)
clap: . x . x | cp | room 0.25 | gain 0.7
hat:  [. x]*4 | hh | gain 0.9 0.6 | swing 0.2 8
open_hat: [. . x .]*4 | oh | prob 0.7 | gain 0.35 | pan -0.3

# Values keep moving, even in the middle of a note
bass: <0 0 0 [0 1]> | rhythm x.xx.xx.x.xx.xX. | oct -2 {0 0 1} 0 0
  | acid | cut drift(150, 1400, 2) | gate 0.7 | glide 0.06
  | gain 0.75

chord: <0 0 5 6> | chord 3 | rhythm ..x..x.. ..x...x. | stab
  | lpf sine(700, 5000, 8) | echo 0.45 | room 0.3 | duck kick 0.7 0.25

air: <0 0 5 6> | add 0,4,8 | pad | cut sine(500, 2500, 16)
  | hpf 250 | gain 0.55 | room 0.5 | duck kick 0.9 0.35
`,
  },
  {
    id: 'garage',
    name: 'Last train',
    about: 'Two-step garage. Shuffled drums, dusty chords and an organ bass that answers them',
    code: `# UK garage after midnight. The chords move one note at a time
# and the bass answers the drums. Set every swing to 0 to hear what it does
tempo 132
scale g minor
room 0.6

# Organ bass. Small speakers hear the knock, big ones the octave below
synth knock(bite=3.6) =
  sine(freq, sine(freq*2)*bite*decay(0.6) + sine(freq)*1.2) + sine(freq*0.5)*1.1
  | drive(3.2) | amp(adsr(0.002, 0.5, 0.75, 0.05) * 0.5)
# Warp bass. Every note bends up into place
synth warp(cut=900) =
  f = ramp(freq*0.72, freq, 0.13);
  saw(f*pair(0.994, 1.006)) + square(f*0.5)*0.8
  | lpf(cut * (0.5 + 3*decay(0.6)), 0.55) | drive(3.5) | amp(adsr(0.004, 0.3, 0.85, 0.05) * 0.4)
# A dusty chord, wide and driven, bright only at the start
synth dusk(cut=700) =
  supersaw(freq*pair(0.997, 1.003), 0.28) + square(freq*pair(1.002, 0.998))*0.25
  | lpf(cut * (0.8 + 6*decay(0.4)*vel), 0.35) | drive(2.8) | amp(adsr(0.002, 0.7, 0.35, 0.12) * 0.3)
# The needle on an old record
synth dust = noise * (noise > 0.997) | bpf(3200, 0.2) | amp(adsr(0.2, 0.1, 1, 0.2) * 4)

drums: in | squash 0.35 | level 1.1
smoke: in | tape steps=3 feedback=0.6 | hall 0.5 size=0.8 | duck snare 0.4 0.2 | level 0.8

kick:  <[x... .... ..x. ....] [x... ...x ..x. ....]> | bd | tune 50 | length 0.5 | swing 0.26 | to drums
snare: .... X... .... X... | sd | tune 210 | length 0.34 | gain 1 | room 0.1
  | every 8 (chop 8 0 1 2 3 4 5 6*2 6*4)
clap:  .... x... .... x... | cp | shift 1/128 | gain 0.55 | room 0.2
ghost: <[...x .... .x.. ..x.] [...x ..x. .x.. ..xx]> | rim | tune 1250 | gain 0.3 | pan -0.35 | swing 0.26 | to drums
hat:   x.xx x.xx x.xx x.xx | hh | gain 0.55 0.2 0.32 | swing 0.26 | pan 0.15 | to drums
open:  ..x. ..x. ..x. ..x. | oh | length 0.22 | gain 0.42 | to drums
shake: xxxx xxxx xxxx xxxx | shaker | gain 0.4 0.16 0.3 0.22 | swing 0.26 | pan -0.2 | to drums

bass: <[0 . . 0 . . 7 . . . 0 _ . . 4 6] [-2 . . -2 . . 5 . . . -2 _ . -2 . -3]
  [-4 . . -4 . . 3 . . . -4 _ . . -4 -3] [-3 . . -3 . . 4 . . . -3 _ . 4 3 -1]>
  | oct -1 | knock | swing 0.26 | duck kick 0.75 0.14 | gain 0.85
bend: <. . . [. . . . . . . . 7 _ _ 6 4 _ 3 _]> | oct -1 | warp | swing 0.26 | send smoke 0.25 | gain 0.8
chords: <[-1,1,2,4] [-1,0,2,4] [-2,0,2,4] [-1,1,3,4]> | rhythm <[...x ..x. .... ....] [...x ..x. .... .x..]>
  | dusk | cut sine(700, 2200, 16) | gate 1.4 | hpf 180 | swing 0.26 | send smoke 0.35 | duck snare 0.3 0.1 | gain 1.15
air:  <-1 _ -3 _> | add 0,4,7 | pad | attack 0.8 | cut 1600 | hpf 300 | chorus 0.6 | duck kick 0.6 0.3 | gain 0.42
grit: 0 | dust | gain 0.5 | pan 0.3

scene intro = grit air chords shake
scene tease = grit air chords shake hat open clap
scene full  = all
scene strip = grit kick snare clap ghost shake bass bend

song intro@4 tease@4 full@16 strip@4 full@8
`,
  },
  {
    id: 'dnb',
    name: 'Undertow',
    about: 'Drum and bass. A deep sub with a growling bass talking over it',
    code: `# Drum and bass, stripped back. Two bars of question, two of answer.
# The sub holds the floor and the reese does the talking
tempo 174
scale f minor
room 0.7

# Two detuned saws that grind against each other, driven hard
synth reece(cut=600, grit=4) =
  grind = saw(freq*pair(0.991, 1.008)) + saw(freq*pair(1.006, 0.993)) + square(freq*1.001)*0.4;
  grind | lpf(cut, 0.3) | drive(grit) | lpf(cut*7 + 900) | amp(adsr(0.004, 0.2, 0.9, 0.05) * 0.4)
# One dark chord, made to be thrown into the echo
synth shard(cut=1100) =
  supersaw(freq*pair(0.996, 1.004), 0.3) + square(freq*0.5)*0.3
  | lpf(cut * (0.7 + 6*decay(0.35)), 0.4) | drive(2.5) | amp(perc(0.001, 0.9) * 0.4)
# Air pushed through a rising filter, one bar long
synth riser = noise*pair(1, 0.8) + noise*pair(0.8, 1) | bpf(300 + 6000*(t/bar)*(t/bar), 0.5) | amp(min(1, t/bar) * adsr(0.01, 0.1, 1, 0.02) * 0.7)

drums: in | squash 0.35 | level 1.2
depth: in | tape steps=3 feedback=0.62 | hall 0.55 size=0.9 | duck snare 0.5 0.2 | level 0.9

kick:  <[x... .... ..x. ....] [x... ..x. ..x. ....]> | bd | tune 54 | punch 6 | length 0.42 | to drums
snare: .... X... .... X... | sd | tune 200 | length 0.36 | snap 0.75 | gain 1 | room 0.08
ghost: <[..x. ...x .x.. ..x.] [..x. ...x .x.x ..xx]> | sd | tune 250 | length 0.13 | gain 0.2 0.14 0.26 | hpf 250 | swing 0.14 | to drums
hat:   x.xx x.xx x.xx x.xx | hh | gain 0.6 0.18 0.34 | swing 0.14 | to drums
ride:  ..x. ..x. ..x. ..x. | oh | tone 6200 | length 0.42 | gain 0.36 | pan 0.2 | to drums
roll:  <. . . . . . . [.... .... ..xx xxxx]> | sd | tune 215 | length 0.18 | gain 0.3 0.4 0.5 0.8 | to drums

sub: <[0 _ _ . . . 0 _ _ _ . . 0 _ 2 _] [-1 _ _ . . . -1 _ _ _ . . 0 _ 2 3]
  [0 _ _ . . . 0 _ _ _ . . 0 _ 2 _] [5 _ _ . . . 4 _ _ _ . . 2 _ 0 -1]>
  | oct -3 | sub | warm 2.2 | glide 0.04 | duck kick 0.9 0.13 | gain 0.8
talk: <[0 _ _ . . . 0 _ . 7 . . 0 _ 2 _] [-1 _ _ . . . -1 _ . 6 . . 0 _ 2 3]
  [0 _ _ . . . 0 _ . 7 . . 0 _ 2 _] [5 _ _ . . . 4 _ _ _ . 9 7 _ 4 2]>
  | oct -2 | reece | cut <[600 1300 2600 800] [700 1100 3600 1500]> | hpf 120 | glide 0.05
  | phaser 0.5 rate=0.35 | duck kick 0.8 0.13 | gain 0.8

stab:  <[...x .... .... ....] . [.... ..x. .... ....] .> | add <[-1,1,2,4] . [-1,0,2,4] .> | oct -1
  | shard | hpf 200 | send depth 0.6 | gain 1.1
fog:   <[-1,2,4] _ _ _ [-2,0,4] _ _ _> | oct -1 | pad | attack 1.5 | cut sine(700, 3400, 16)
  | hpf 250 | wide | duck snare 0.5 0.25 | gain 0.55
rise:  <. . . . . . . 0> | riser | send depth 0.3 | gain 0.5

scene intro = fog stab hat ride rise
scene build = fog stab hat ride ghost kick rise
scene drop  = all -fog -rise
scene wide  = all

song intro@8 build@8 drop@16 wide@16
`,
  },
  {
    id: 'jungle',
    name: 'Siren',
    about: 'Jungle. One drum break, sliced up over a deep dub bass',
    code: `# Jungle. One drum break lives on one line, so a single chop
# cuts kick, snare and ride together, the way a sampler would
tempo 165
scale a minor

# A dusty kit, played in a small loud room
synth thud(tune=54) =
  body = sine(ramp(tune*3.6, tune, 0.05)) * decay(0.42) + sine(tune*2) * decay(0.16) * 0.45;
  body + (noise | bpf(380, 0.2)) * decay(0.05) * 0.9 + (noise | hpf(2500)) * decay(0.008) * 0.5 | drive(3.4) | amp(perc(0.0005, 0.6) * 0.95)
synth slap(tune=186) =
  shell = sine(ramp(tune*1.8, tune, 0.025)) * decay(0.3) * 1.5 + sine(tune*1.51) * decay(0.3) * 0.6;
  wires = noise | hpf(900) | lpf(7500) | amp(decay(0.36));
  shell + wires * 0.9 + (noise | bpf(2600, 0.2)) * decay(0.03) * 1.5 | drive(3.4) | amp(perc(0.0004, 0.7))
synth flick = (noise | bpf(3100, 0.25)) * decay(0.14) + sine(236) * decay(0.08) * 0.5 | drive(1.6) | amp(perc(0.001, 0.2) * 0.3)
synth ping = (square(5210) + square(7043)*0.8 + noise*1.4) | bpf(7200, 0.2) | amp(perc(0.0005, 0.26) * 0.13)
synth crash = (square(4211) + square(6133) + noise*3*pair(1, 0.9)) | hpf(3600) | amp(perc(0.001, 1.9) * 0.15)
# Twelve gritty bits and a little too much level
fx sampler(push=2.6) = in + (in | delay(0.011) | lpf(3000))*0.25 | drive(push) | crush(9) | lpf(10000) | amp(0.72)
# The siren from a sound system
synth siren(rate=5) = square(freq * (1 + 0.35*tri(rate))) + sine(freq*0.5) | lpf(2600, 0.3) | amp(adsr(0.01, 0.1, 0.9, 0.05) * 0.16)

kit:  in | sampler | squash 0.4 | level 0.95
dub:  in | tape steps=3 feedback=0.66 | hall 0.5 size=0.85 | duck break 0.35 0.12 | level 0.9

break: <
  [[thud,ping] . [thud,ping] . [slap,ping] . ping flick ping flick [thud,ping] thud [slap,ping] . ping flick]
  [[thud,ping] . [thud,ping] . [slap,ping] . ping flick ping flick [thud,ping] thud [slap,ping] . ping flick]
  [[thud,ping] . [thud,ping] . [slap,ping] . ping flick ping flick [thud,ping] . ping . [slap,ping] flick]
  [ping flick [thud,ping] thud [slap,ping] . ping flick ping flick [thud,crash] . . . [slap,ping] flick]>
  | chop 8 0 <1 1 0 1> 2 <3 3 3 2*2> <4 0 4 4> <5 5 2 5> <6 2 6 6*3> <7 7 <2*3 7*4> 7>
  | swing 0.12 | to kit
under: x... .... ..x. .... | bd | tune 48 | length 0.4 | gain 0.75
rush:  <. . . . . . . [. . . . . . . . sd*8@8]> | tune saw(170, 460) | length 0.16 | gain saw(0.3, 0.9) | to kit
loop:  <[[thud,ping] . [thud,ping] . [slap,ping] . ping flick ping flick [thud,ping] thud [slap,ping] . ping flick]>
  | hpf 320 | swing 0.12 | send dub 0.18 | gain 0.95

bass: <[0 _ _ _ _ . . 0 _ . 2 _ _ . -3 _] [. . 0 _ _ _ _ _ . . -1 _ _ . -3 _]
  [-2 _ _ _ _ . . -2 _ . 0 _ _ . 2 _] [. . -3 _ _ _ _ _ . . -3 _ -1 _ 1 _]>
  | oct -2 | sub | warm 3.6 | glide 0.05 | duck break 0.5 0.08 | gain 0.9
skank: <[..x. ..x. ..x. ..x.] [..x. ..x. ..x. .xx.]> | stab | add <[0,2,4,6] [0,2,4,6] [-2,0,2,4] [-3,-1,1,4]>
  | cut 1100 | hpf 260 | send dub 0.45 | gain 0.85
mist:  <[0,4,6,8,9] _ [-2,2,4,6,7] [-3,1,3,4,6]> | pad | attack 0.9 | cut sine(700, 3000, 16) | hpf 240 | wide | duck under 0.4 0.2 | gain 0.5
horn:  <[. . . . . . . . 4 _ _ _ 4 _ . .] . . . . . [4 _ _ _ . . . . . . . .] .> | siren | rate <5 9 5 3> | send dub 0.5 | gain 1

scene intro = mist horn loop
scene build = mist horn loop skank under rush
scene drop  = all -loop
scene roll  = all -loop -mist
scene air   = mist horn skank bass

song intro@8 build@8 drop@16 air@4 roll@16
`,
  },
  {
    id: 'juke',
    name: 'Cold feet',
    about: 'Footwork at 160. Kicks in threes under chopped chords and a cold stab',
    code: `# Footwork at 160. The low drums run in threes, the clap waits for
# the last beat, and everything else is chopped to answer the feet
tempo 160
scale c minor
room 0.6

# A smoky electric piano. The bite fades first and leaves a dark body
synth soul(cut=1500) =
  f = freq * pair(0.9975, 1.0025);
  sine(f, sine(f)*(0.5 + 1.6*decay(0.25))) + saw(f)*0.3 + sine(f*0.5)*0.25
  | lpf(cut*(0.5 + 1.3*decay(0.18)), 0.1) | drive(1.5) | amp(adsr(0.003, 0.5, 0.55, 0.06) * 0.3)
# A cold, hollow stab. The pitch never bends; only the filter snaps shut
synth shard(cut=900, snap=0.11) =
  f = freq * pair(0.994, 1.006);
  pulse(f, 0.32) + saw(f*1.004)*0.7 + saw(freq*0.5)*0.6 + (noise | hpf(3000))*decay(0.012)*0.5
  | lpf(cut*(0.35 + 3.2*decay(snap)), 0.3) | drive(2.2) | amp(perc(0.0015, 0.32) * 0.75)
# 808 drum. The tail is a bass note
synth eight(tail=0.7) = sine(ramp(freq*3, freq, 0.03)) + sine(freq*2)*0.15*decay(0.1) | drive(2.8) | amp(perc(0.0008, tail) * 0.7)
fx sampler(push=2) = in | drive(push) | crush(9) | lpf(9000) | amp(0.65)

feet:  in | squash 0.3 | level 1
space: in | pingpong steps=3 feedback=0.5 | hall 0.4 size=0.7 | duck clap 0.4 0.2 | level 0.8

kick: <[x..x ..x. ..x. .x..] [x..x ..x. x..x ..x.] [x..x ..x. ..x. .x..] [x..x ..x. [xxx] [xxx]]>
  | bd | tune 52 | punch 6 | length 0.38 | to feet
tom:  <[. . . . . . . . . . 4 . 2 . 0 .] [. . . . . . . . . . . . [4 4 2] [2 0 0]]
  [. . . . 4 . . 2 . . 0 . . . . .] [. . [7 4 2] . . [4 2 0]]> | oct -2 | eight | tail 0.35 | pan sine(-0.4, 0.4, 2) | gain 0.6 | to feet
clap: <[.... .... .... x...] [.... .... .... x...] [.... .... .... x...] [.... .... .... x.xx]> | cp | length 0.4 | gain 1.2 | room 0.15
snap: <[.... .... .... x...] [.... ..x. .... x...]> | sd | tune 220 | length 0.24 | gain 1.1 | to feet
hat:  <[..x. ..x. ..x. ..x.] [..x. ..x. ..x. [xxx][xxx]]> | hh | gain 0.55 | pan 0.2 | to feet
tick: [x.x x.x x.x xxx] | rim | tune <1500 1900> | gain 0.6 0.35 0.5 | pan -0.3 | send space 0.15

low:  <[0 _ _ _ _ _ . . . . 0 _ . . . .] [-2 _ _ _ _ _ . . -2 _ _ . . . . .]
  [-3 _ _ _ _ _ . . . . -3 _ . . . .] [-1 _ _ _ _ _ . . -1 _ 0 _ 2 _ -1 _]> | oct -2 | sub | warm 2.6 | glide 0.03 | duck kick 0.75 0.12 | gain 0.75
soul: <[0,2,4,6,8] [-2,0,2,4,6] [-3,0,1,3,5] [-1,1,3,5,7]> | soul | hpf 210 | sampler
  | chop 16 0 1 2 <. 0> 0 1 <. 0*2> 0 1 2 . <0 0*3> 4 5 <6 .> <. 0*4> | duck kick 0.45 0.1 | send space 0.2 | gain 0.62
edge:  <[0 . . 0 . . 0 . . . 2 . . -1 . .] [0 . . 0 . . 0 . . -3 . . -1 . . .]
  [0 . . 0 . . 0 . . . 2 . . -1 . .] [0 . . 0 . . 4 . . 2 . . [0 0 0] -1 .]> | shard | cut sine(600, 1700, 8) | gain 0.9 0.6 0.75
  | hpf 160 | send space 0.35

scene intro  = soul edge tick
scene warm   = soul edge tick hat clap low
scene full   = all
scene battle = kick tom clap snap low edge
song intro@4 warm@4 full@16 battle@8 full@8
`,
  },
  {
    id: 'bass',
    name: 'Trapdoor',
    about: 'Half-time bass music. A growl that leaves holes around one heavy snare',
    code: `# Bass music at 140 that feels like 70. One heavy snare per bar, and
# a growl that leaves holes. rate is how many times it opens in a bar
tempo 140
scale f phrygian
room 0.8

# FM growl. The same slow wave opens the filter, the fold and the bite
synth growl(rate=4, open=5200, bite=3) =
  w = 0.5 + 0.5*sine(rate/bar, -pi/2);
  voice = sine(freq*pair(1, 1.003), sine(freq*2.003)*bite*w + sine(freq)*1.4) | fold(1.2 + 1.8*w);
  voice + saw(freq*pair(0.995, 1.005))*0.5
  | lpf(160 + open*w*w, 0.4) | drive(3.5) | amp(adsr(0.003, 0.1, 1, 0.03) * 0.4)
# A cold metal hit, a semitone away from comfort
synth shiver(cut=1800) =
  supersaw(freq*pair(0.997, 1.003), 0.35) + sine(freq*1.414, sine(freq*2.7)*2)*0.4
  | lpf(cut * (0.6 + 5*decay(0.35)), 0.45) | drive(3) | amp(perc(0.001, 1.1) * 0.35)
# A drop that falls through the floor
synth fall = sine(ramp(190, 30, 1.4)) | drive(2) | amp(perc(0.002, 2.6) * 0.8)

drums: in | squash 0.3 | level 1.2
cave:  in | tape steps=3 feedback=0.6 | hall 0.65 size=0.95 | duck snare 0.6 0.35 | level 0.9

kick:  <[x... .... .... ..x.] [x..x .... .... ....] [x... .... .... ..x.] [x..x ..x. .... .x..]>
  | bd | tune 46 | punch 6 | length 0.75 | to drums
snare: .... .... X... .... | sd | tune 178 | length 0.55 | snap 0.8 | gain 1.05 | send cave 0.12
clap:  .... .... x... .... | cp | tone 1100 | length 0.5 | gain 0.7 | room 0.2 | to drums
hat:   <[..x. ..x. ..x. ..xx] [..x. ..x. ..x. [xxx xxx]]> | hh | gain 0.5 0.35 0.42 | to drums
tick:  [x.x ..x x.. .xx] | rim | tune <900 1300 700> | gain 0.3 | pan sine(-0.6, 0.6, 2) | send cave 0.35
skip:  <[.... ..x. .... .x..] [...x .... .... ..x.]> | sd | tune 260 | length 0.12 | gain 0.24 | to drums

sub:   <[0 _ _ _ _ _ . . . . 0 _ _ _ . .] [0 _ _ . 1 _ _ _ . . . . -1 _ _ _]> | oct -3 | sub | warm 2.4
  | glide 0.06 | duck kick 0.9 0.2 | gain 0.8
growls: <[0 _ _ _ _ _ . . . . 0 _ . 7 . .] [. . . . 1 _ _ _ . . 0 . -1 _ _ _]
  [0 _ _ _ _ _ . . . . 0 _ . 7 . .] [0 . 0 . 1 _ _ _ . . 8 _ 7 _ 1 _]> | oct -2 | growl
  | rate <[8 8 16 12] [6 6 16 24] [4 8 16 12] [16 12 6 24]> | hpf 95 | duck kick 0.8 0.18 | gain 0.66
stab:  <[.... .... .... x...] . [..x. .... .... ....] .> | add <[0,1,4] . [0,2,5] .> | oct -1
  | shiver | hpf 200 | send cave 0.6 | gain 1.1
haze:  <0 _ 1 _> | add 0,4,7 | oct -1 | pad | attack 1.2 | cut drift(600, 2600, 2) | hpf 220 | wide | room 0.4 | gain 0.4
boom:  <0 . . . . . . .> | fall | room 0.3

scene intro = haze stab tick boom
scene build = haze stab tick hat kick clap
scene drop  = all -haze
scene low   = kick snare clap hat tick skip sub stab haze boom

song intro@4 build@4 drop@16 low@8 drop@8
`,
  },
  {
    id: 'niwa',
    name: 'Garden',
    about: 'Koto patterns of different lengths, drifting apart',
    code: `# grid gives every pattern the same stride, so patterns
# of different lengths drift against each other
tempo 84
scale d miyako
echo 1/4 0.55
room 0.85

koto1: 0 . 2 4 . 3 1 | grid 8 | koto | pan -0.35 | room 0.35
koto2: 7 . . 5 6 | grid 8 | koto | gain 0.6 | pan 0.4
  | echo 0.4 | room 0.4 | maybe 0.2 (roll 3)
low:   <0 _ 3 1> | oct -1 | koto | ring 4 | room 0.3
bells: {7 9 11 12}(3,8) | oct 1 | bell | prob 0.4
  | gain 0.35 | room 0.7 | echo 0.5
wind:  <0 3> | add 0,4 | pad | cut drift(300, 1600, 3) | gain 0.3 | room 0.8
drum:  x..... x..x.. | grid 12 | tom | tune 62 | room 0.4 | gain 0.8
`,
  },
];

/** 書き方を学ぶもの。題は学べることにし、やさしい順に並べる。先頭は、初めて開いたときにも出る */
export const EXAMPLE_LESSONS: Example[] = [
  {
    id: 'zero',
    name: 'First step',
    about: 'An almost empty page',
    code: `# x is a hit, . is a rest. This one line already plays
kick: x... x... x... x... | bd

# Numbers count along the scale. 0 is the root
# melody: 0 2 4 7 | pluck
`,
  },
  {
    id: 'kyoku',
    name: 'Song form',
    about: 'Building a whole song with scene and song',
    code: `# Scenes in a row make a song. Put # before the song line
# to hear every track at once
tempo 122
scale f minor

kick: bd*4
snare: . sd . [sd sd?] | room 0.15 | gain 0.8
hat:  hh*8 | gain 0.8 0.4 | swing 0.3 8
low:  <0 -2 3 -1>*8 | sub | oct -2 0 | gate 0.6 | duck kick 0.6 0.2
arp:  <0 -2 3 -1> | chord 4 | arp updown 16 | pluck
  | cut tri(400, 4000, 8) | echo 0.4 | sides (rev) | gain 0.7
bed:  <0 -2 3 -1> | chord 3 | pad | room 0.5 | duck kick 0.8 0.3
tune: <7 . 9 [11 9]> . [4 .] | keys | echo 0.5 | room 0.3

scene intro = arp bed
scene build = arp bed hat low
scene drop  = all -bed
scene pause = bed tune

song intro@4 build@4 drop@8 pause@4 drop@8
`,
  },
  {
    id: 'chop',
    name: 'Chopped break',
    about: 'Slices of a bar, cut, reordered and rolled',
    code: `# A drum break and a chord, cut into slices.
# Press the scissors next to a track, then click and drag the slices.
# What you do there is written into the chop on that line
tempo 168
scale f minor

kick:  x.x. .... ..xx .... | bd | chop 8 0 1 2 3 4 0*2 2 7
snare: .... x..x .x.. x..x | sd | gain 0.8 | chop 8 0 1 2 3 4 2 6*3 7
hat:   hh*16 | gain 0.7 0.3 0.5 0.3 | chop 8 0 1 2 3 . 5 6 7*4

# A held chord is only cut where the order changes
pad_cut: <0 0 -2 3> | chord 4 | stab | gate 1.2 | room 0.3
  | chop 16 0 1 2 3 . 0 1 . 8 9 . 0 1 2 . 0*2
low: <0 0 -2 3> | oct -2 | reese | duck kick 0.7 0.15 | gain 0.8
`,
  },
  {
    id: 'oto',
    name: 'Make a sound',
    about: 'Writing your own sounds with synth',
    code: `# Sounds are written in the same language.
# Try Alt+↑↓ or Alt+drag on a number
tempo 100
scale c dorian

synth wob(rate=3, open=1800, dirt=3) =
  saw(freq) + saw(freq*1.007) + square(freq*0.5)
  | lpf(120 + open * pow(sine(rate)*0.5 + 0.5, 2), 0.55)
  | drive(dirt)
  | amp(adsr(0.01, 0.1, 0.9, 0.1) * 0.4)

synth glass(ratio=2.76, bite=3) =
  sine(freq, sine(freq*ratio) * bite * decay(0.3))
  | amp(perc(0.002, 0.9) * 0.35)

kick:   x..x..x. ..x.x... | bd
snare:  ....X... ....X..x | sd | room 0.2
hat:    hh(7,16) | gain 0.8 0.5 0.6
wobble: <0 0 3 -1> | oct -2 | wob | rate <2 4 3 8> 6 | duck kick 0.5 0.15
drops:  0 4 7 9 11 | grid 6 | glass | ratio <2.76 1.41> | bite tri(1,6,4)
  | echo 0.5 | room 0.35 | sides (add 2)
`,
  },
  {
    id: 'gen',
    name: 'Strings from scratch',
    about: 'Feedback with fn and self',
    code: `# self is what the fn returned one sample ago.
# Delay a sound and feed it back, and it rings like a string or a pipe
tempo 92
scale e hirajoshi
echo 3/8 0.4

fn damp(x, k) = self + (x - self) * k

# A short burst of noise, going round a string 1/freq seconds long
fn wire(pitch, bright, ring) =
  pluck = noise * (t < 1/pitch) | damp(bright);
  pluck + damp(delay(self, 1/pitch - 1.6/sr, 0.05), 0.62) * exp(-6.9 / (pitch*ring))

synth twine(bright=0.4, ring=2.5) = wire(freq, bright, ring) | amp(perc(0.001, ring) * 1.3)

# Wobble the length of the delay and the string sings
synth bowed(depth=0.004, breath=0.02) =
  bow = noise * breath * adsr(0.3, 0.1, 1, 0.3);
  wire(freq * (1 + sine(5) * depth), 0.5, 4) + comb(bow, 1/freq, 1.5)
  | lpf(3000) | amp(adsr(0.05, 0.1, 0.9, 0.6) * 2)

high:  {0 2 4 5 7}*8 | prob 0.8 | twine | bright drift(0.15, 0.9, 2) | pan sine(-0.6, 0.6, 3)
  | room 0.3 | echo 0.3
low:   <0 0 3 -1> | oct -1 | rhythm x..x..x. | twine | ring 4 | gain 1.2
voice: <4 _ 2 [5 4]> | bowed | gain 0.7 | room 0.6
kick:  x.....x. ..x..... | bd | tune 42 | gain 0.8
`,
  },
  {
    id: 'oku',
    name: 'Depth',
    about: 'Effects and buses with fx, in and send',
    code: `# fx keep running over the whole track. Change numbers or the
# expression while it plays, and the echoes never break off
tempo 116
scale d dorian

# An echo that crosses sides and gets darker with every repeat
fx canyon(steps=3, back=0.6) =
  delay(in + (swap(self) | lpf(1600) | hpf(180)) * back, bar*steps/16, 4)

# Gate the volume in time. pos is the position in bars
fx stutter(depth=0.8, n=8) = in * (1 - depth*smooth(frac(pos*n) > 0.5, 0.004))

# A line that starts with in is a bus. It takes in whatever is sent to it
space: in | canyon back=0.7 | hall 0.6 size=0.8 | level 0.8 | duck kick 0.7 0.3
group: in | squash 0.5 | stutter <0 0 0 1>

kick:  x... x... x... x... | bd | gain 0.9
hat:   ..x. ..x. ..x. ..xx | hh | gain 0.5 | send space 0.15
rim:   .... x... .... x..x | rim | gain 0.6 | send space <0.2 0.7>
chord: <0 _ 3 -2> | chord 4 | rhythm ..x..... ..x.x... | stab | cut sine(500, 2400, 6)
  | send space 0.6 | to group
bass:  <0 0 3 -2> | oct -2 | rhythm x..x..x. | sub | gain 0.8
stars: {0 2 4 7 9}*4 | prob 0.4 | oct 1 | bell | gain 0.9 | to space
`,
  },
  {
    id: 'files',
    name: 'Dub kit',
    about: 'Dub techno. Its sounds and effects live in files of their own',
    code: `# The sounds and the echo live in the folder dub, on the left.
# Ctrl+click a name to open where it is written
tempo 122
scale f minor

import dub

kick:  x... x... x... x... | thud | gain 0.9
hat:   ..x. ..x. ..x. ..xx | tick | gain 1.1 0.8 | pan 0.2 -0.2
shake: x.xxx.xxx.xxx.xx | tick | tone 9800 | length 0.02 | gain rand(0.25, 0.55)
clap:  .... x... .... x... | cp | gain 0.7 | send space 0.12
chord: <0 0 -2 <3 4>> | chord 4 | rhythm ...x..x. ....x... | slab | cut drift(350, 1700, 4)
  | send space 0.65 | duck kick 0.5 0.2
bass:  <0 0 -2 <3 4>> | oct -2 | rhythm x..x..x. ..x.x..x | floor | duck kick 0.6 0.14
bell:  <7 . . [. 9]> | slab | cut 2600 | length 0.5 | gain 0.8 | send space 0.8

space: in | chamber steps=3 back=<0.62 0.62 0.62 0.74> | hall 0.3 size=0.8 | level 0.8
`,
    files: {
      'dub/drums': `# A round kick that drops fast and stays short
synth thud(tune=47, length=0.34) =
  sine(tune * (1 + 4*decay(0.028)))
  | drive(1.8)
  | amp(perc(0.001, length))

# A dry tick, half metal and half air
synth tick(tone=7600, length=0.045) =
  noise + square(tone*0.61)*0.5 + square(tone*0.87)*0.4
  | bpf(tone, 0.3)
  | amp(perc(0.001, length) * 0.7)
`,
      'dub/tones': `# Two saws, pulled apart to the left and the right
fn wide(pitch, spread=0.005) = pair(saw(pitch*(1 - spread)), saw(pitch*(1 + spread)))

# A short, dark stab. Move cut to open it
synth slab(cut=800, length=0.24) =
  wide(freq) + square(freq*0.5)*0.35
  | lpf(cut + 1900*decay(0.08), 0.35)
  | amp(perc(0.002, length) * 0.34)

# A sine for the floor, with just enough edge for small speakers
synth floor(edge=2.2) =
  sine(freq) + sine(freq*2)*0.25
  | drive(edge)
  | amp(adsr(0.004, 0.12, 0.7, 0.06) * 0.6)
`,
      'dub/space': `# Every repeat crosses to the other side and gets darker
fx chamber(steps=3, back=0.65, dark=1500) =
  delay(in + (swap(self) | lpf(dark) | hpf(240)) * back, bar*steps/16, 4)
`,
    },
  },
];

export const EXAMPLES: Example[] = [...EXAMPLE_SONGS, ...EXAMPLE_LESSONS];
