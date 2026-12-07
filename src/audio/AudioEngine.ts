/**
 * Fully procedural sound: every effect is synthesised with the Web Audio API,
 * so the game needs no audio files. Browsers only allow audio after a user
 * gesture, so `start()` is called from the title screen click.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private amb!: GainNode;
  private noise!: AudioBuffer;
  private pingTimer = 6;
  private creakTimer = 12;
  private scanOsc: OscillatorNode | null = null;
  private scanGain: GainNode | null = null;
  private volume = 0.8;
  /** 0..4 — station decline stage makes the ambience more unsettled. */
  stage = 0;

  get ready(): boolean {
    return !!this.ctx;
  }

  start(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 4;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(comp).connect(ctx.destination);
    this.sfx = ctx.createGain();
    this.sfx.gain.value = 0.9;
    this.sfx.connect(this.master);
    this.amb = ctx.createGain();
    this.amb.gain.value = 0;
    this.amb.connect(this.master);
    this.amb.gain.linearRampToValueAtTime(0.55, ctx.currentTime + 3);

    // 2s of brown noise, reused by every noisy effect.
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      d[i] = last * 3.5;
    }
    this.buildAmbience();
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  private noiseSource(loop = false): AudioBufferSourceNode {
    const src = this.ctx!.createBufferSource();
    src.buffer = this.noise;
    src.loop = loop;
    return src;
  }

  private buildAmbience(): void {
    const ctx = this.ctx!;
    // Deep hull drone: two detuned low oscillators through a lowpass.
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 140;
    const droneGain = ctx.createGain();
    droneGain.gain.value = 0.22;
    lp.connect(droneGain).connect(this.amb);
    for (const [f, type] of [
      [41, 'sawtooth'],
      [55.3, 'triangle'],
      [82.4, 'sine'],
    ] as const) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f;
      o.detune.value = (Math.random() - 0.5) * 12;
      const g = ctx.createGain();
      g.gain.value = type === 'sawtooth' ? 0.25 : 0.4;
      o.connect(g).connect(lp);
      o.start();
    }
    // Water mass: looping brown noise, slowly breathing.
    const water = this.noiseSource(true);
    const wf = ctx.createBiquadFilter();
    wf.type = 'lowpass';
    wf.frequency.value = 380;
    const wg = ctx.createGain();
    wg.gain.value = 0.35;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.18;
    lfo.connect(lfoGain).connect(wg.gain);
    lfo.start();
    water.connect(wf).connect(wg).connect(this.amb);
    water.start();
    // Electrical hum of the emergency lighting.
    const hum = ctx.createOscillator();
    hum.frequency.value = 120;
    const hg = ctx.createGain();
    hg.gain.value = 0.012;
    hum.connect(hg).connect(this.amb);
    hum.start();
  }

  update(dt: number): void {
    if (!this.ctx) return;
    this.pingTimer -= dt;
    if (this.pingTimer <= 0) {
      this.sonarPing();
      this.pingTimer = 13 + Math.random() * 8;
    }
    this.creakTimer -= dt;
    if (this.creakTimer <= 0) {
      this.creak();
      this.creakTimer = (18 + Math.random() * 18) / (1 + this.stage * 0.6);
    }
  }

  // ---- one-shots ----------------------------------------------------------

  private env(g: GainNode, t: number, attack: number, peak: number, decay: number): void {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  sonarPing(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(1180, t);
    o.frequency.exponentialRampToValueAtTime(1120, t + 1.5);
    const g = ctx.createGain();
    this.env(g, t, 0.01, 0.09, 1.6);
    const delay = ctx.createDelay(1.5);
    delay.delayTime.value = 0.42;
    const fb = ctx.createGain();
    fb.gain.value = 0.42;
    const lp = ctx.createBiquadFilter();
    lp.frequency.value = 1800;
    o.connect(g);
    g.connect(this.amb);
    g.connect(delay);
    delay.connect(lp).connect(fb).connect(delay);
    lp.connect(this.amb);
    o.start(t);
    o.stop(t + 2);
  }

  creak(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = this.noiseSource();
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 18;
    bp.frequency.setValueAtTime(180 + Math.random() * 120, t);
    bp.frequency.exponentialRampToValueAtTime(70 + Math.random() * 60, t + 1.8);
    const g = ctx.createGain();
    this.env(g, t, 0.3, 0.5 + this.stage * 0.15, 1.6);
    src.connect(bp).connect(g).connect(this.amb);
    src.start(t, Math.random());
    src.stop(t + 2.2);
  }

  footstep(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = this.noiseSource();
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 900 + Math.random() * 400;
    f.Q.value = 1.4;
    const g = ctx.createGain();
    this.env(g, t, 0.004, 0.22, 0.07);
    src.connect(f).connect(g).connect(this.sfx);
    src.start(t, Math.random() * 1.5);
    src.stop(t + 0.1);
    // metallic deck ring
    const o = ctx.createOscillator();
    o.frequency.value = 210 + Math.random() * 40;
    const og = ctx.createGain();
    this.env(og, t, 0.002, 0.03, 0.12);
    o.connect(og).connect(this.sfx);
    o.start(t);
    o.stop(t + 0.15);
  }

  dash(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = this.noiseSource();
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 2;
    f.frequency.setValueAtTime(400, t);
    f.frequency.exponentialRampToValueAtTime(2400, t + 0.18);
    const g = ctx.createGain();
    this.env(g, t, 0.02, 0.5, 0.22);
    src.connect(f).connect(g).connect(this.sfx);
    src.start(t, Math.random());
    src.stop(t + 0.3);
  }

  beep(freq = 880, dur = 0.08, vol = 0.12, type: OscillatorType = 'square'): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const g = ctx.createGain();
    this.env(g, t, 0.005, vol, dur);
    const lp = ctx.createBiquadFilter();
    lp.frequency.value = 3200;
    o.connect(lp).connect(g).connect(this.sfx);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  /**
   * Story stings. `warden`: a low detuned hit when WARDEN escalates; `peak`:
   * a slow sub-bass swell for a variant peak; `win`: a rising arpeggio when
   * WARDEN dies; `fail`: a falling, grinding line when the spike is rejected.
   */
  sting(kind: 'warden' | 'peak' | 'win' | 'fail'): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = kind === 'win' ? 2400 : kind === 'fail' ? 1100 : 420;
    lp.connect(this.sfx);
    const spec: Record<typeof kind, { f: number[]; step: number; dur: number; type: OscillatorType; vol: number }> = {
      warden: { f: [55, 58.3], step: 0, dur: 1.8, type: 'sawtooth', vol: 0.11 },
      peak: { f: [41, 43.6, 46.2], step: 0.35, dur: 2.6, type: 'sawtooth', vol: 0.1 },
      win: { f: [220, 277, 330, 440, 554], step: 0.16, dur: 1.4, type: 'triangle', vol: 0.07 },
      fail: { f: [330, 262, 196, 147, 98], step: 0.18, dur: 1.2, type: 'sawtooth', vol: 0.06 },
    };
    const sp = spec[kind];
    sp.f.forEach((f, i) => {
      const t = t0 + i * sp.step;
      const o = ctx.createOscillator();
      o.type = sp.type;
      o.frequency.setValueAtTime(f, t);
      if (kind === 'fail') o.frequency.exponentialRampToValueAtTime(f * 0.94, t + sp.dur);
      const g = ctx.createGain();
      this.env(g, t, kind === 'peak' ? 0.6 : 0.02, sp.vol, sp.dur);
      o.connect(g).connect(lp);
      o.start(t);
      o.stop(t + sp.dur + 0.7);
    });
  }

  /** WARDEN-09 on the PA: a two-note chime, then a low, even burble of syllables, band-passed like a speaker horn. */
  wardenVoice(syllables = 9): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime;
    this.beep(660, 0.12, 0.06, 'triangle');
    setTimeout(() => this.beep(495, 0.18, 0.06, 'triangle'), 150);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 900;
    bp.Q.value = 1.6;
    bp.connect(this.sfx);
    for (let i = 0; i < syllables; i++) {
      const t = t0 + 0.45 + i * 0.13;
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      // Flat delivery: almost no pitch movement, which is what makes it wrong.
      o.frequency.setValueAtTime(104 + (i % 3) * 3, t);
      const g = ctx.createGain();
      this.env(g, t, 0.01, 0.05, 0.09);
      o.connect(g).connect(bp);
      o.start(t);
      o.stop(t + 0.14);
    }
  }

  /** Per-character dialogue blip; pitch identifies the speaker. */
  blip(pitch: number): void {
    this.beep(pitch * (0.95 + Math.random() * 0.1), 0.035, 0.05, 'triangle');
  }

  uiMove(): void {
    this.beep(660, 0.04, 0.06, 'square');
  }

  uiConfirm(): void {
    this.beep(880, 0.06, 0.08, 'square');
    setTimeout(() => this.beep(1320, 0.08, 0.07, 'square'), 60);
  }

  deny(): void {
    this.beep(180, 0.18, 0.14, 'sawtooth');
    setTimeout(() => this.beep(140, 0.22, 0.12, 'sawtooth'), 120);
  }

  discovery(): void {
    [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => this.beep(f, 0.18, 0.06, 'triangle'), i * 90));
  }

  alarm(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(520, t + i * 0.5);
      o.frequency.linearRampToValueAtTime(380, t + i * 0.5 + 0.4);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t + i * 0.5);
      g.gain.exponentialRampToValueAtTime(0.1, t + i * 0.5 + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.5 + 0.42);
      const lp = ctx.createBiquadFilter();
      lp.frequency.value = 1400;
      o.connect(lp).connect(g).connect(this.sfx);
      o.start(t + i * 0.5);
      o.stop(t + i * 0.5 + 0.45);
    }
  }

  /** Big low impact: tether snapping, hull shudders. */
  impact(strength = 1): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(90, t);
    o.frequency.exponentialRampToValueAtTime(28, t + 1.2);
    const g = ctx.createGain();
    this.env(g, t, 0.01, 0.6 * strength, 1.4);
    o.connect(g).connect(this.sfx);
    o.start(t);
    o.stop(t + 1.6);
    const src = this.noiseSource();
    const lp = ctx.createBiquadFilter();
    lp.frequency.value = 600;
    const ng = ctx.createGain();
    this.env(ng, t, 0.01, 0.7 * strength, 1.8);
    src.connect(lp).connect(ng).connect(this.sfx);
    src.start(t);
    src.stop(t + 2);
  }

  steam(volume: number): void {
    if (!this.ctx || volume < 0.02) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = this.noiseSource();
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1800;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.35 * volume, t + 0.08);
    g.gain.setValueAtTime(0.35 * volume, t + 1.0);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.5);
    src.connect(hp).connect(g).connect(this.sfx);
    src.start(t, Math.random());
    src.stop(t + 1.6);
  }

  /** Electrical arc crackle from broken panels. */
  zap(volume: number): void {
    if (!this.ctx || volume < 0.03) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = this.noiseSource();
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2500;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    for (let i = 0; i < 5; i++) {
      const tt = t + i * 0.03 + Math.random() * 0.02;
      g.gain.setValueAtTime(0.3 * volume, tt);
      g.gain.setValueAtTime(0.0001, tt + 0.015);
    }
    src.connect(hp).connect(g).connect(this.sfx);
    src.start(t, Math.random());
    src.stop(t + 0.25);
  }

  hurt(): void {
    this.beep(240, 0.25, 0.15, 'sawtooth');
    this.impact(0.3);
  }

  setScanning(on: boolean): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    if (on && !this.scanOsc) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = 1400;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 7;
      const lg = ctx.createGain();
      lg.gain.value = 120;
      lfo.connect(lg).connect(o.frequency);
      const g = ctx.createGain();
      g.gain.value = 0;
      g.gain.setTargetAtTime(0.03, ctx.currentTime, 0.05);
      o.connect(g).connect(this.sfx);
      o.start();
      lfo.start();
      this.scanOsc = o;
      this.scanGain = g;
      (o as OscillatorNode & { _lfo?: OscillatorNode })._lfo = lfo;
    } else if (!on && this.scanOsc) {
      const o = this.scanOsc as OscillatorNode & { _lfo?: OscillatorNode };
      this.scanGain!.gain.setTargetAtTime(0, ctx.currentTime, 0.04);
      o.stop(ctx.currentTime + 0.2);
      o._lfo?.stop(ctx.currentTime + 0.2);
      this.scanOsc = null;
      this.scanGain = null;
    }
  }

  private weldNodes: { src: AudioBufferSourceNode; gain: GainNode; filter: BiquadFilterNode } | null = null;

  /** Continuous arc-welder crackle; brighter/louder while in the heat sweet zone. */
  setWelding(on: boolean, inZone = false): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    if (on && !this.weldNodes) {
      const src = this.noiseSource(true);
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 1.2;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(this.sfx);
      src.start();
      this.weldNodes = { src, gain, filter };
    }
    if (this.weldNodes) {
      const t = ctx.currentTime;
      // Random gating = crackle.
      const level = on ? (inZone ? 0.32 : 0.18) * (0.6 + Math.random() * 0.4) : 0;
      this.weldNodes.gain.gain.setTargetAtTime(level, t, 0.015);
      this.weldNodes.filter.frequency.setTargetAtTime(inZone ? 3200 : 1800, t, 0.05);
      if (!on) {
        const n = this.weldNodes;
        this.weldNodes = null;
        n.src.stop(t + 0.2);
      }
    }
  }

  overheat(): void {
    this.steam(0.6);
    this.beep(180, 0.3, 0.12, 'sawtooth');
  }

  /** Sharp electrical snap for arc pylons. */
  arc(volume: number): void {
    if (!this.ctx || volume < 0.03) return;
    this.zap(volume);
    this.beep(60, 0.25, 0.08 * volume, 'sawtooth');
  }

  doorOpen(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(70, t);
    o.frequency.linearRampToValueAtTime(140, t + 0.6);
    const g = ctx.createGain();
    this.env(g, t, 0.05, 0.12, 0.7);
    const lp = ctx.createBiquadFilter();
    lp.frequency.value = 500;
    o.connect(lp).connect(g).connect(this.sfx);
    o.start(t);
    o.stop(t + 0.9);
    setTimeout(() => this.impact(0.25), 650);
  }

  coreStart(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(30, t);
    o.frequency.exponentialRampToValueAtTime(110, t + 3);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.25, t + 2.5);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 4.5);
    const lp = ctx.createBiquadFilter();
    lp.frequency.value = 600;
    o.connect(lp).connect(g).connect(this.sfx);
    o.start(t);
    o.stop(t + 4.6);
    setTimeout(() => this.impact(1), 2600);
  }

  o2Alarm(): void {
    this.beep(1500, 0.06, 0.07, 'square');
    setTimeout(() => this.beep(1500, 0.06, 0.07, 'square'), 120);
  }

  itemGet(): void {
    [392, 523, 659, 784, 1046].forEach((f, i) => setTimeout(() => this.beep(f, i === 4 ? 0.4 : 0.12, 0.08, 'square'), i * 110));
  }

  /** A vitrel bite: two sharp glassy ticks. */
  nip(): void {
    this.beep(1900, 0.03, 0.05, 'triangle');
    setTimeout(() => this.beep(1350, 0.04, 0.045, 'triangle'), 45);
  }

  /** Filtered noise burst (shared by the M6 cues). */
  private burst(type: BiquadFilterType, from: number, to: number, peak: number, dur: number, delay = 0): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const src = this.noiseSource();
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ctx.createGain();
    this.env(g, t, 0.004, peak, dur);
    src.connect(f).connect(g).connect(this.sfx);
    src.start(t, Math.random() * 1.5);
    src.stop(t + dur + 0.05);
  }

  /** A falling sine (thumps, drops). */
  private drop(from: number, to: number, peak: number, dur: number, type: OscillatorType = 'sine', delay = 0): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ctx.createGain();
    this.env(g, t, 0.005, peak, dur);
    o.connect(g).connect(this.sfx);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  /** Harpoon: a pneumatic thunk and the line paying out. */
  harpoonFire(): void {
    this.drop(140, 45, 0.35, 0.22);
    this.burst('bandpass', 2600, 700, 0.22, 0.28);
  }

  /** Harpoon bolt punching through a creature: a wet, short crunch. */
  harpoonHit(): void {
    this.burst('lowpass', 1800, 240, 0.3, 0.12);
    this.drop(220, 90, 0.2, 0.1, 'triangle');
  }

  /** A thermopod bite in the dark: a dry clack of stilts and a crunch. */
  podBite(): void {
    for (let i = 0; i < 3; i++) this.burst('highpass', 3200, 2200, 0.16, 0.03, i * 0.035);
    this.burst('lowpass', 1200, 200, 0.28, 0.16, 0.1);
  }

  /** A thermopod flipping belly-up: a hollow plate knock. */
  podFlip(): void {
    this.drop(420, 160, 0.2, 0.14, 'triangle');
    this.burst('bandpass', 900, 500, 0.12, 0.1);
  }

  /** Thermopods scattering from the beam: a quick patter of stilts. */
  skitter(volume: number): void {
    if (volume < 0.03) return;
    for (let i = 0; i < 6; i++) this.burst('highpass', 4200, 3000, 0.08 * volume, 0.02, i * 0.03 + Math.random() * 0.02);
  }

  /** The visor cracking: a glassy snap and a thin ring. */
  visorCrack(hard: boolean): void {
    this.burst('highpass', 6000, 2500, hard ? 0.4 : 0.28, 0.09);
    this.drop(hard ? 2400 : 3100, hard ? 1500 : 2600, 0.06, hard ? 0.6 : 0.4, 'triangle', 0.02);
  }

  /** The visor patched at an O₂ station: sealant hiss and a settle. */
  visorPatch(): void {
    this.burst('highpass', 3000, 5000, 0.12, 0.45);
    this.beep(660, 0.06, 0.05, 'triangle');
  }

  /** Motion tracker contact: the classic soft rising ping. */
  trackerPing(): void {
    this.drop(1150, 1260, 0.05, 0.12, 'sine');
  }

  /** A med-pack: foam hiss, then two soft tones. */
  medpack(): void {
    this.burst('bandpass', 2400, 4200, 0.16, 0.35);
    this.beep(740, 0.1, 0.05, 'triangle');
    setTimeout(() => this.beep(988, 0.14, 0.05, 'triangle'), 110);
  }

  /** A weld spitting shut on a bulkhead (standoffs). */
  weldSeal(): void {
    this.zap(0.6);
    this.drop(90, 50, 0.3, 0.35);
  }

  /** Wading footstep: a low slosh instead of a metal ring. */
  splash(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = this.noiseSource();
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(1400, t);
    f.frequency.exponentialRampToValueAtTime(300, t + 0.25);
    const g = ctx.createGain();
    this.env(g, t, 0.01, 0.3, 0.25);
    src.connect(f).connect(g).connect(this.sfx);
    src.start(t, Math.random() * 1.5);
    src.stop(t + 0.3);
  }

  /** Vines recoiling from the lamp: a dry, quick rustle. */
  rustle(volume: number): void {
    if (!this.ctx || volume < 0.03) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = this.noiseSource();
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 3;
    f.frequency.setValueAtTime(3200, t);
    f.frequency.exponentialRampToValueAtTime(900, t + 0.35);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    for (let i = 0; i < 6; i++) {
      const tt = t + i * 0.05;
      g.gain.setValueAtTime(0.22 * volume * (1 - i / 7), tt);
      g.gain.setValueAtTime(0.02 * volume, tt + 0.03);
    }
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    src.connect(f).connect(g).connect(this.sfx);
    src.start(t, Math.random());
    src.stop(t + 0.45);
  }

  /** Spore pod bursting: a wet, muffled pop and a hiss. */
  puff(volume: number): void {
    if (!this.ctx || volume < 0.03) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(220, t);
    o.frequency.exponentialRampToValueAtTime(50, t + 0.15);
    const og = ctx.createGain();
    this.env(og, t, 0.005, 0.4 * volume, 0.18);
    o.connect(og).connect(this.sfx);
    o.start(t);
    o.stop(t + 0.22);
    const src = this.noiseSource();
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1800;
    const g = ctx.createGain();
    this.env(g, t + 0.04, 0.05, 0.18 * volume, 1.0);
    src.connect(f).connect(g).connect(this.sfx);
    src.start(t, Math.random());
    src.stop(t + 1.2);
  }

  /** Mag-Tether launch: a rising magnetic zip. */
  tetherFire(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(180, t);
    o.frequency.exponentialRampToValueAtTime(1400, t + 0.22);
    const g = ctx.createGain();
    this.env(g, t, 0.005, 0.07, 0.25);
    const lp = ctx.createBiquadFilter();
    lp.frequency.value = 2600;
    o.connect(lp).connect(g).connect(this.sfx);
    o.start(t);
    o.stop(t + 0.3);
  }

  /** Mag-Tether latching: heavy clank plus a magnetic buzz. */
  tetherLatch(): void {
    this.impact(0.22);
    this.beep(90, 0.18, 0.08, 'square');
    setTimeout(() => this.beep(1200, 0.05, 0.05, 'square'), 40);
  }

  scanTick(): void {
    this.beep(1760, 0.03, 0.05, 'sine');
  }
}
