let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let enabled = true;

function ensure() {
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.16;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') void ctx.resume();
}

function tone(
  freq: number,
  dur: number,
  opts: { type?: OscillatorType; delay?: number; gain?: number; slideTo?: number } = {},
) {
  if (!enabled) return;
  ensure();
  if (!ctx || !master) return;
  const { type = 'square', delay = 0, gain = 1, slideTo } = opts;
  const t0 = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0001, gain), t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g);
  g.connect(master);
  osc.start(t0);
  osc.stop(t0 + dur + 0.03);
}

export const sfx = {
  get enabled() {
    return enabled;
  },
  unlock() {
    ensure();
  },
  toggle() {
    enabled = !enabled;
    if (enabled) {
      ensure();
      this.click();
    }
    return enabled;
  },
  coin() {
    tone(988, 0.07, { type: 'square' });
    tone(1319, 0.16, { type: 'square', delay: 0.07 });
  },
  click() {
    tone(660, 0.045, { type: 'square', gain: 0.6 });
  },
  blip() {
    tone(440, 0.04, { type: 'square', gain: 0.45 });
  },
  start() {
    [523, 659, 784, 1047].forEach((f, i) =>
      tone(f, 0.1, { type: 'square', delay: i * 0.09, gain: 0.7 }),
    );
  },
  win() {
    [523, 659, 784, 1047, 1319].forEach((f, i) =>
      tone(f, 0.14, { type: 'square', delay: i * 0.11, gain: 0.8 }),
    );
  },
  lose() {
    [392, 330, 262, 196].forEach((f, i) =>
      tone(f, 0.16, { type: 'square', delay: i * 0.12, gain: 0.8 }),
    );
  },
};
