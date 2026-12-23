/**
 * Web Audio playback of a cabin.
 *
 * A stereo input is convolved with the cabin's left and right impulse
 * responses through a ConvolverNode and optionally sent through a chain of
 * four peaking filters built from the compensation curve. Sound only starts
 * when `start` is called from a user gesture.
 */

import { type CabinImpulseResponse, type CabinEQBand, render, compensationEQ } from "./render.js";
import type { CarCabin } from "./cabin.js";

export interface CabinPlayerOptions {
  /** Sample rate to render the impulse response at. Defaults to the context's. */
  sampleRate?: number;
  /** Impulse response length in seconds. Defaults to 0.25. */
  durationSeconds?: number;
  /** Whether the compensations curve starts switched on. Defaults to false. */
  eq?: boolean;
}

/**
 * Plays audio through a cabin's impulse response.
 *
 * An AudioContext is created on construction but stays suspended until
 * `start` is called from a click or key press.
 */
export class CabinPlayer {
  readonly context: AudioContext;
  private dry: GainNode;
  private wet: GainNode;
  private bypass: GainNode;
  private convolver: ConvolverNode;
  private eqFilters: BiquadFilterNode[] = [];
  private cabin: CarCabin;
  private started = false;

  constructor(cabin: CarCabin, options: CabinPlayerOptions = {}) {
    const Ctor: typeof AudioContext =
      window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.context = new Ctor({ sampleRate: options.sampleRate });
    this.cabin = cabin;

    this.dry = this.context.createGain();
    this.dry.gain.value = 1;

    // The cabin path: convolver then four peaking filters in series.
    this.convolver = this.context.createConvolver();
    this.convolver.normalize = false;
    this.wet = this.context.createGain();
    this.wet.gain.value = options.eq ? 1 : 0;

    let tail: AudioNode = this.convolver;
    for (let i = 0; i < 4; i++) {
      const f = this.context.createBiquadFilter();
      f.type = "peaking";
      f.frequency.value = 1000;
      f.Q.value = 1;
      f.gain.value = 0;
      tail.connect(f);
      this.eqFilters.push(f);
      tail = f;
    }
    tail.connect(this.wet);

    // Bypass path for when the cabin is switched off.
    this.bypass = this.context.createGain();
    this.bypass.gain.value = options.eq ? 0 : 1;
    this.dry.connect(this.bypass);
    this.bypass.connect(this.context.destination);
    this.wet.connect(this.context.destination);

    this.setCabin(cabin, options.sampleRate, options.durationSeconds);
  }

  /**
   * Replaces the cabin and re-renders its impulse response and compensation
   * curve. Safe to call while playing.
   */
  setCabin(cabin: CarCabin, sampleRate?: number, durationSeconds?: number): void {
    this.cabin = cabin;
    const rate = sampleRate ?? this.context.sampleRate;
    const ir: CabinImpulseResponse | undefined = render(cabin, rate, durationSeconds ?? 0.25);
    if (!ir) {
      this.convolver.buffer = emptyStereo(this.context, rate);
      return;
    }
    const buffer = this.context.createBuffer(2, ir.left.length, rate);
    // Copy into buffers backed by a plain ArrayBuffer; copyToChannel does
    // not accept the wider ArrayBufferLike view the renderer returns.
    buffer.copyToChannel(new Float32Array(ir.left), 0);
    buffer.copyToChannel(new Float32Array(ir.right), 1);
    this.convolver.buffer = buffer;

    const eq: CabinEQBand[] = compensationEQ(cabin, rate);
    eq.forEach((band, i) => {
      const f = this.eqFilters[i];
      f.frequency.value = band.frequency;
      f.Q.value = band.q;
      f.gain.value = band.gainDB;
    });
  }

  /** Switches the cabin convolution and compensation curve on or off. */
  setCabinOn(on: boolean): void {
    const now = this.context.currentTime;
    this.wet.gain.setTargetAtTime(on ? 1 : 0, now, 0.02);
    this.bypass.gain.setTargetAtTime(on ? 0 : 1, now, 0.02);
  }

  /** Connects a source node to the player. */
  connect(source: AudioNode): void {
    source.connect(this.dry);
    source.connect(this.convolver);
  }

  /** Resumes audio. Call from a click or key press. */
  async start(): Promise<void> {
    this.started = true;
    if (this.context.state !== "running") await this.context.resume();
  }

  /** True once `start` has been called. */
  get isStarted(): boolean {
    return this.started;
  }

  /** The cabin currently playing. */
  get currentCabin(): CarCabin {
    return this.cabin;
  }

  /** Stops and releases audio resources. */
  async close(): Promise<void> {
    await this.context.close();
  }
}

function emptyStereo(ctx: AudioContext, rate: number): AudioBuffer {
  return ctx.createBuffer(2, Math.max(1, Math.round(0.01 * rate)), rate);
}
