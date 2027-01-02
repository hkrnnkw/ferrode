// 標準の音色。すべて Ferrode 自身の synth・fn・fx で書いてあるので、
// そのままエディタへ写して改造できる(同じ名前で書けば上書きになる)。
// 定義のすぐ上の注釈は、エディタでその名前の説明として表示される。

export const PRELUDE = `
# Functions (self = what this function returned one sample ago)

# Rises from 0 to 1, freq times a second
fn phasor(freq) = frac(self + freq/sr)
# Gentle low-pass. Smaller k is more muffled (0 to 1)
fn onepole(x, k) = self + (x - self)*k
# Smooth out sudden changes
fn smooth(x, time=0.02) = onepole(x, 1 - exp(-1/(time*sr)))
# Remove DC offset
fn dcblock(x) = x - prev(x) + self*0.995
# Resonate by repeating every time seconds. decay is how long it takes to fade
fn comb(x, time, decay=1) = fbdelay(x, time, pow(0.001, time/decay))
# Delay that feeds back, multiplied by gain
fn fbdelay(x, time, gain) = x + delay(self, time - 1/sr)*gain
# Smear in time without changing the tone. Used in reverb
fn allpass(x, time, gain=0.6) = v = fbdelay(x, time, gain); delay(v, time) - v*gain
# Used in phaser. k sets where it acts
fn phase1(x, k) = prev(x) + (self - x)*k
# Used in hall. Repeats that darken as they fade
fn room1(x, time, decay, damp) = x + onepole(delay(self, time - 1/sr, 0.2), 1 - damp)*pow(0.001, time/decay)

# Effects (in = the incoming sound, in stereo)

# Reverb of a large space
fx hall(size=0.6, damp=0.35) =
  x = in | hpf(120) | allpass(pair(0.0051, 0.0047)) | allpass(pair(0.0127, 0.0139));
  d = 0.3 + size*size*9;
  (room1(x, pair(0.0297, 0.0311), d, damp) - room1(x, pair(0.0371, 0.0359), d, damp) + room1(x, pair(0.0411, 0.0427), d, damp) - room1(x, pair(0.0437, 0.0453), d, damp)) * 0.32
# Echo that bounces left and right
fx pingpong(steps=3, feedback=0.55) = delay(pair(mono(in)*1.4, 0) + onepole(swap(self), 0.6)*feedback, bar*steps/16, 4)
# Tape echo that darkens and wobbles
fx tape(steps=4, feedback=0.5, wow=0.4) = delay(in + (self | onepole(0.35) | hpf(90) | tanh)*feedback, bar*steps/16*(1 + sine(0.7)*0.0015*wow), 4)
# Thicken with a drifting copy
fx chorus(depth=0.5, rate=0.6) = (in + delay(in, 0.012 + 0.005*depth*pair(sine(rate), sine(rate, 1.6)), 0.05)) * 0.7
# Sweeping, hollow movement
fx phaser(rate=0.25, depth=0.7) = k = 0.45 + 0.5*depth*pair(sine(rate), sine(rate, 0.8)); (in + (in | phase1(k) | phase1(k) | phase1(k) | phase1(k))) * 0.6
# Compressor. Evens out the volume and pushes the sound forward
fx squash(amount=0.5) = level = smooth(max(abs(left(in)), abs(right(in))), 0.015); edge = 0.35 - amount*0.3; in * pow(max(1, level/edge), -0.75) * (1 + amount*1.2)
# Heavy distortion
fx fuzz(amount=3) = in | drive(amount) | dcblock | amp(0.45)
# Ring like a pipe
fx pipe(hz=110, ring=0.6) = comb(in, 1/hz, ring) * 0.8
# Widen by delaying the right side slightly
fx wide(time=0.012) = pair(left(in), delay(right(in), time, 0.05))

# Drums

# Bass drum (kick)
synth bd(tune=48, punch=5, length=0.55) =
  click = (noise | hpf(2200) | amp(decay(0.014))) * 0.5 + sine(ramp(2600, 180, 0.012)) * decay(0.018) * 0.5;
  sine(ramp(tune*punch, tune, 0.055)) + sine(ramp(tune*punch*0.5, tune, 0.12)) * 0.35 + click | amp(perc(0.0005, length)) | drive(2.6) | amp(0.82)
# Snare drum
synth sd(tune=185, snap=0.6, length=0.32) =
  body = sine(ramp(tune*2.1, tune, 0.02)) * decay(length*1.1) * 1.2 + sine(ramp(tune*2.9, tune*1.72, 0.015)) * decay(length*0.7) * 0.6;
  crack = noise | bpf(3400, 0.2) | amp(decay(0.03) * 2.2);
  tail = noise | hpf(1500) | lpf(11000) | amp(decay(length*1.5) * 0.9);
  body + (crack + tail) * snap | drive(2.4) | amp(perc(0.0004, length*2.5) * 0.85)
# Hand clap
synth cp(tone=1300, length=0.34) =
  burst = max(decay(0.03), max((t > 0.011) * (t < 0.022), (t > 0.022) * decay(length*1.3))) * (1 - 0.6 * (t < 0.022) * frac(t/0.011));
  (noise | bpf(tone, 0.35)) + (noise | bpf(tone*2.4, 0.3)) * 0.5 | amp(burst * 2.4) | drive(1.8) | amp(perc(0.0005, length*2.5) * 0.75)
# Closed hi-hat. Short
synth hh(tone=8500, length=0.09) =
  metal = square(5437) + square(8123) * 0.8 + square(6791) * 0.7;
  noise * 0.8 + metal * 0.28 | hpf(tone, 0.25) | amp(perc(0.0004, length) * 1.15)
# Open hi-hat. Long
synth oh(tone=7500, length=0.5) =
  metal = square(5437) + square(8123) * 0.8 + square(6791) * 0.7;
  noise * 0.8 + metal * 0.28 | hpf(tone, 0.25) | amp(perc(0.0006, length) * 0.85)
# Rimshot. A hard click
synth rim(tune=1720) = (tri(tune) + sine(tune*0.27)) + (noise | hpf(3000)) * decay(0.006) | drive(1.8) | amp(perc(0.0004, 0.05) * 0.6)
# Tom. A round drum
synth tom(tune=110, length=0.4) = sine(ramp(tune*2.4, tune, 0.06)) + (noise | bpf(tune*9, 0.2)) * decay(0.03) | drive(2.2) | amp(perc(0.0005, length) * 0.7)
# Cowbell
synth cow(tune=540) = (square(tune) + square(tune*1.504)) | bpf(tune*1.7, 0.4) | amp(perc(0.001, 0.25) * 0.5)
# Shaker
synth shaker(length=0.09) = noise | bpf(6500, 0.3) | amp(perc(0.02, length) * 0.9)

# Bass

# Squelchy acid bass, in the style of the TB-303
synth acid(cut=350, squelch=0.75, sweep=2600, time=0.22) = saw(freq) | lpf(cut + sweep*decay(time)*vel, squelch) | drive(2.5) | amp(adsr(0.002, 0.3, 0.6, 0.04) * 0.55)
# Round sub bass
synth sub(warm=1.8) = sine(freq) + tri(freq)*0.25 + sine(freq*2)*0.2*decay(0.12) | drive(warm) | amp(adsr(0.003, 0.2, 0.88, 0.06) * 0.55)
# Thick, growling bass from detuned waves
synth reese(cut=700, detune=0.35) = supersaw(freq*pair(0.996, 1.004), detune) + sine(freq*0.5)*0.4 | lpf(cut, 0.25) | drive(2.6) | amp(adsr(0.005, 0.2, 0.9, 0.08) * 0.5)

# Melody and chords

# Short pluck. Used when no sound is chosen
synth pluck(cut=900, sweep=3500) = pulse(freq, 0.35 + sine(0.7)*0.1) | lpf(cut + sweep*decay(0.12), 0.25) | amp(perc(0.002, 0.5) * 0.4)
# Sustained sound for melodies
synth lead(cut=2800, vibrato=0.004) = saw(freq * (1 + sine(5.5)*vibrato) * pair(0.998, 1.002)) + square(freq*0.5)*0.3 | lpf(cut*(0.7 + 0.8*decay(0.2)), 0.25) | drive(1.6) | amp(adsr(0.004, 0.2, 0.75, 0.12) * 0.32)
# Slow, wide background sound
synth pad(cut=1200, detune=0.45, attack=0.3) = supersaw(freq*pair(0.998, 1.002), detune) | lpf(cut * (1 + sine(0.13)*0.3), 0.1) | amp(adsr(attack, 0.5, 0.8, 1.2) * 0.4)
# Short sound for chords
synth stab(cut=1500, sweep=3000) = supersaw(freq*pair(0.997, 1.003), 0.35) + square(freq)*0.2 | lpf(cut*0.5 + sweep*decay(0.25), 0.35) | drive(2) | amp(perc(0.001, 0.45) * 0.42)
# Electric piano
synth keys(tone=1.4) = sine(freq, sine(freq)*tone*decay(0.9) + sine(freq*14)*0.25*decay(0.06)) | amp(adsr(0.002, 1.2, 0.25, 0.25) * 0.42)
# Metallic, like a bell
synth bell(tone=2.2) = sine(freq, sine(freq*3.53)*tone*decay(1.2)) + sine(freq*2.01)*0.2*decay(0.4) | amp(perc(0.001, 1.6) * 0.32)
# Organ
synth organ(bright=0.4) = sine(freq*0.5)*0.5 + sine(freq) + sine(freq*2)*0.5 + sine(freq*3)*bright + sine(freq*4)*bright*0.6 | amp(adsr(0.01, 0.1, 0.9, 0.06) * 0.24)

# Strings (physical model of a plucked string)

# Koto, a Japanese zither
synth koto(bright=0.35, ring=2.4) = string(freq, bright, ring) + sine(freq)*decay(0.5)*0.12 | hpf(90) | amp(1.3)
# Shamisen, a Japanese lute
synth shami(bright=0.8, ring=0.7) = string(freq, bright, ring) + noise*decay(0.012)*0.3 | bpf(freq*3, 0.1) | drive(1.5) | amp(0.7)
`;
