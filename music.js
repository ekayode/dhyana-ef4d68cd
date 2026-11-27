/* Calm background music, made live on the phone (nothing to download, works offline).
   A low drone, slow pad chords in D major pentatonic and the odd soft chime, all through a gentle reverb.
   It fades in over 12 seconds and out over 8, and sits well under the voice and bells. */
const MUSIC = { on: false, nodes: [], timers: [], out: null, ctx: null };
const MZ = n => 440 * Math.pow(2, (n - 69) / 12); // MIDI note to Hz
const CHORDS = [[50, 57, 62, 66], [47, 54, 59, 62], [43, 50, 57, 59], [45, 52, 57, 61]]; // D, Bm, G(add9), A(sus)
const CHIMES = [74, 76, 78, 81, 83, 86];

function musicReverb(c) {
  const len = c.sampleRate * 4.5, buf = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) { const d = buf.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3) }
  const r = c.createConvolver(); r.buffer = buf; return r;
}
function musicStart(c, level = .18) {
  musicStop(0); if (!c) return;
  const out = c.createGain(), verb = musicReverb(c), wet = c.createGain(), dry = c.createGain();
  out.gain.setValueAtTime(0, c.currentTime); out.gain.linearRampToValueAtTime(level, c.currentTime + 12);
  wet.gain.value = .7; dry.gain.value = .45;
  out.connect(dry).connect(c.destination); out.connect(verb).connect(wet).connect(c.destination);
  Object.assign(MUSIC, { on: true, out, ctx: c, nodes: [out, verb, wet, dry], chord: 0 });
  // Drone: D and A, slightly detuned, through a filter that opens and closes very slowly.
  const lp = c.createBiquadFilter(), lfo = c.createOscillator(), lfoG = c.createGain();
  lp.type = "lowpass"; lp.frequency.value = 420; lfo.frequency.value = .03; lfoG.gain.value = 180;
  lfo.connect(lfoG).connect(lp.frequency); lp.connect(out); lfo.start();
  MUSIC.nodes.push(lp, lfo);
  [[38, -4], [38, 4], [45, 0]].forEach(([n, cents]) => {
    const o = c.createOscillator(), g = c.createGain(); o.type = "triangle"; o.frequency.value = MZ(n); o.detune.value = cents; g.gain.value = .32;
    o.connect(g).connect(lp); o.start(); MUSIC.nodes.push(o, g);
  });
  musicChord(); musicChime();
}
// A new chord every 14 seconds, each note swelling in over 5 and fading over 8.
function musicChord() {
  if (!MUSIC.on) return; const c = MUSIC.ctx, t = c.currentTime, notes = CHORDS[MUSIC.chord++ % CHORDS.length];
  const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 900; lp.connect(MUSIC.out);
  notes.forEach((n, i) => {
    const o = c.createOscillator(), g = c.createGain(); o.type = i % 2 ? "sine" : "triangle"; o.frequency.value = MZ(n); o.detune.value = (Math.random() - .5) * 8;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.09, t + 5); g.gain.setValueAtTime(.09, t + 12); g.gain.linearRampToValueAtTime(0, t + 20);
    o.connect(g).connect(lp); o.start(t); o.stop(t + 20.5);
  });
  MUSIC.timers.push(setTimeout(musicChord, 14000));
}
// A soft chime now and then, like a distant bowl.
function musicChime() {
  if (!MUSIC.on) return; const c = MUSIC.ctx, t = c.currentTime + .05, f = MZ(CHIMES[Math.floor(Math.random() * CHIMES.length)]);
  [[f, .05], [f * 2.76, .012]].forEach(([fr, v]) => {
    const o = c.createOscillator(), g = c.createGain(); o.type = "sine"; o.frequency.value = fr;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + .03); g.gain.exponentialRampToValueAtTime(.0001, t + 7);
    o.connect(g).connect(MUSIC.out); o.start(t); o.stop(t + 7.1);
  });
  MUSIC.timers.push(setTimeout(musicChime, 7000 + Math.random() * 11000));
}
function musicStop(fade = 8) {
  const { ctx: c, out, nodes, timers } = MUSIC; MUSIC.on = false; timers.forEach(clearTimeout);
  Object.assign(MUSIC, { nodes: [], timers: [], out: null, ctx: null });
  if (!c || !out) return;
  const end = () => nodes.forEach(n => { try { n.stop && n.stop() } catch (e) {} try { n.disconnect() } catch (e) {} });
  try { out.gain.cancelScheduledValues(c.currentTime); out.gain.setValueAtTime(out.gain.value, c.currentTime); out.gain.linearRampToValueAtTime(0, c.currentTime + Math.max(fade, .05)) } catch (e) {}
  setTimeout(end, fade * 1000 + 200);
}
