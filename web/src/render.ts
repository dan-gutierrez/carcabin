/**
 * Image-source renderer and compensation EQ.
 *
 * The algorithms and constants mirror Sources/CarCabin/CarCabin.swift and
 * CabinEQ.swift, so the same cabin and seat render the same impulse response
 * here and in Swift.
 */

import {
  ACOUSTIC_BANDS,
  BAND_HIGH_CUTOFF_HZ,
  BAND_LOW_CUTOFF_HZ,
  BAND_MID_CUTOFF_HZ,
  SPEED_OF_SOUND,
  effectiveSources,
  reflectionCoefficients,
  shadowGain,
  type AcousticBand,
  type BandedAbsorption,
  type CabinPoint,
  type CabinSource,
  type CarCabin,
} from "./cabin.js";

export interface CabinImpulseResponse {
  /** Left-ear impulse response. */
  left: Float32Array;
  /** Right-ear impulse response, same length and shared normalisation. */
  right: Float32Array;
  sampleRate: number;
  /** Direct-path arrival at each ear, seconds. */
  directArrival: { left: number; right: number };
  /** Arrival of the earliest reflection after the direct path, seconds. */
  firstReflectionDelay: { left: number; right: number };
  /** Total image sources evaluated across both ears. */
  tapCount: number;
}

interface Tap {
  delaySamples: number;
  spreading: number;
  bx0: number;
  bx1: number;
  by0: number;
  by1: number;
  bz0: number;
  bz1: number;
  cosine: number;
  order: number;
}

/** Butterworth band filters (two cascaded RBJ biquads per edge). */
export function butterworthLowpass(x: Float32Array, cutoff: number, sampleRate: number): Float32Array {
  const y = biquad(x, lowpassCoeffs(cutoff, sampleRate, 0.5411961));
  return biquad(y, lowpassCoeffs(cutoff, sampleRate, 1.30656296));
}

export function butterworthHighpass(x: Float32Array, cutoff: number, sampleRate: number): Float32Array {
  const y = biquad(x, highpassCoeffs(cutoff, sampleRate, 0.5411961));
  return biquad(y, highpassCoeffs(cutoff, sampleRate, 1.30656296));
}

interface Coeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

function lowpassCoeffs(cutoff: number, sampleRate: number, q: number): Coeffs {
  const w = (2 * Math.PI * Math.min(cutoff, sampleRate * 0.49)) / sampleRate;
  const alpha = Math.sin(w) / (2 * q);
  const cw = Math.cos(w);
  const a0 = 1 + alpha;
  return {
    b0: (1 - cw) / 2 / a0,
    b1: (1 - cw) / a0,
    b2: (1 - cw) / 2 / a0,
    a1: (-2 * cw) / a0,
    a2: (1 - alpha) / a0,
  };
}

function highpassCoeffs(cutoff: number, sampleRate: number, q: number): Coeffs {
  const w = (2 * Math.PI * Math.min(cutoff, sampleRate * 0.49)) / sampleRate;
  const alpha = Math.sin(w) / (2 * q);
  const cw = Math.cos(w);
  const a0 = 1 + alpha;
  return {
    b0: (1 + cw) / 2 / a0,
    b1: -(1 + cw) / a0,
    b2: (1 + cw) / 2 / a0,
    a1: (-2 * cw) / a0,
    a2: (1 - alpha) / a0,
  };
}

function biquad(x: Float32Array, c: Coeffs): Float32Array {
  const out = new Float32Array(x.length);
  let z1 = 0;
  let z2 = 0;
  for (let i = 0; i < x.length; i++) {
    const input = x[i];
    const y = c.b0 * input + z1;
    z1 = c.b1 * input - c.a1 * y + z2;
    z2 = c.b2 * input - c.a2 * y;
    out[i] = y;
  }
  return out;
}

function tapsFor(
  cabin: CarCabin,
  source: CabinSource,
  ear: CabinPoint,
  earNormalX: number,
  sampleRate: number,
): Tap[] {
  const order = Math.min(Math.max(cabin.maxReflectionOrder, 0), 20);
  const dims = { x: cabin.widthM, y: cabin.heightM, z: cabin.lengthM };
  const s = source.position;
  const out: Tap[] = [];

  for (let px = 0; px <= 1; px++) {
    for (let py = 0; py <= 1; py++) {
      for (let pz = 0; pz <= 1; pz++) {
        const sx = (1 - 2 * px) * s.x;
        const sy = (1 - 2 * py) * s.y;
        const sz = (1 - 2 * pz) * s.z;
        for (let mx = -order; mx <= order; mx++) {
          const bx0 = Math.abs(mx - px);
          const bx1 = Math.abs(mx);
          if (bx0 + bx1 > order) continue;
          for (let my = -order; my <= order; my++) {
            const by0 = Math.abs(my - py);
            const by1 = Math.abs(my);
            if (bx0 + bx1 + by0 + by1 > order) continue;
            for (let mz = -order; mz <= order; mz++) {
              const bz0 = Math.abs(mz - pz);
              const bz1 = Math.abs(mz);
              const total = bx0 + bx1 + by0 + by1 + bz0 + bz1;
              if (total > order) continue;

              const ix = sx + 2 * mx * dims.x;
              const iy = sy + 2 * my * dims.y;
              const iz = sz + 2 * mz * dims.z;
              const dx = ix - ear.x;
              const dy = iy - ear.y;
              const dz = iz - ear.z;
              const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
              const distance = Math.max(d, 0.01);
              out.push({
                delaySamples: (distance / SPEED_OF_SOUND) * sampleRate,
                spreading: source.gain / distance,
                bx0,
                bx1,
                by0,
                by1,
                bz0,
                bz1,
                cosine: (dx / distance) * earNormalX,
                order: total,
              });
            }
          }
        }
      }
    }
  }
  return out;
}

function accumulate(
  taps: Tap[],
  beta: { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number },
  band: AcousticBand,
  frames: number,
): Float32Array {
  const out = new Float32Array(frames);
  for (const tap of taps) {
    // Same multiplication order as the Swift renderer.
    const reflection =
      Math.pow(beta.x0, tap.bx0) *
      Math.pow(beta.x1, tap.bx1) *
      Math.pow(beta.y0, tap.by0) *
      Math.pow(beta.y1, tap.by1) *
      Math.pow(beta.z0, tap.bz0) *
      Math.pow(beta.z1, tap.bz1);
    if (!(reflection > 1e-7)) continue;
    const amplitude = reflection * tap.spreading * shadowGain(tap.cosine, band);
    if (!Number.isFinite(amplitude) || amplitude === 0) continue;
    const position = tap.delaySamples;
    if (!(position >= 0 && position < frames - 1)) continue;
    const index = Math.floor(position);
    const frac = position - index;
    out[index] += amplitude * (1 - frac);
    out[index + 1] += amplitude * frac;
  }
  return out;
}

function bandLimited(
  x: Float32Array,
  band: AcousticBand,
  sampleRate: number,
): Float32Array {
  switch (band) {
    case "low":
      return butterworthLowpass(x, BAND_LOW_CUTOFF_HZ, sampleRate);
    case "lowMid":
      return butterworthLowpass(
        butterworthHighpass(x, BAND_LOW_CUTOFF_HZ, sampleRate),
        BAND_MID_CUTOFF_HZ,
        sampleRate,
      );
    case "highMid":
      return butterworthLowpass(
        butterworthHighpass(x, BAND_MID_CUTOFF_HZ, sampleRate),
        BAND_HIGH_CUTOFF_HZ,
        sampleRate,
      );
    case "high":
      return butterworthHighpass(x, BAND_HIGH_CUTOFF_HZ, sampleRate);
  }
}

/**
 * Renders the cabin's per-ear impulse responses.
 *
 * Both ears share one normalisation peak taken across the pair, so the
 * level difference between the ears is kept. Returns undefined for a
 * degenerate cabin (non-finite or small dimensions, bad sample rate, head
 * or ears outside the box).
 */
export function render(
  cabin: CarCabin,
  sampleRate: number,
  durationSeconds = 0.25,
  sources?: CabinSource[],
): CabinImpulseResponse | undefined {
  if (
    !(sampleRate > 0) ||
    !Number.isFinite(sampleRate) ||
    !(durationSeconds > 0) ||
    !Number.isFinite(durationSeconds) ||
    !(cabin.widthM > 0.05) ||
    !(cabin.heightM > 0.05) ||
    !(cabin.lengthM > 0.05) ||
    !Number.isFinite(cabin.widthM) ||
    !Number.isFinite(cabin.heightM) ||
    !Number.isFinite(cabin.lengthM) ||
    !(cabin.headRadiusM >= 0) ||
    !Number.isFinite(cabin.headRadiusM)
  ) {
    return undefined;
  }
  const ears = {
    left: { x: cabin.head.x - cabin.headRadiusM, y: cabin.head.y, z: cabin.head.z },
    right: { x: cabin.head.x + cabin.headRadiusM, y: cabin.head.y, z: cabin.head.z },
  };
  for (const p of [ears.left, ears.right, cabin.head]) {
    if (
      !Number.isFinite(p.x) ||
      !Number.isFinite(p.y) ||
      !Number.isFinite(p.z) ||
      p.x < 0 ||
      p.x > cabin.widthM ||
      p.y < 0 ||
      p.y > cabin.heightM ||
      p.z < 0 ||
      p.z > cabin.lengthM
    ) {
      return undefined;
    }
  }
  const speakers = sources && sources.length > 0 ? sources : effectiveSources(cabin);
  if (speakers.length === 0) return undefined;
  for (const speaker of speakers) {
    const p = speaker.position;
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z) || !Number.isFinite(speaker.gain)) {
      return undefined;
    }
  }

  const frames = Math.round(durationSeconds * sampleRate);
  if (frames <= 16) return undefined;

  const leftTaps: Tap[] = [];
  const rightTaps: Tap[] = [];
  for (const speaker of speakers) {
    leftTaps.push(...tapsFor(cabin, speaker, ears.left, -1, sampleRate));
    rightTaps.push(...tapsFor(cabin, speaker, ears.right, 1, sampleRate));
  }
  if (leftTaps.length === 0 || rightTaps.length === 0) return undefined;

  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  for (const band of ACOUSTIC_BANDS) {
    const beta = reflectionCoefficients(cabin, band);
    const l = bandLimited(accumulate(leftTaps, beta, band, frames), band, sampleRate);
    const r = bandLimited(accumulate(rightTaps, beta, band, frames), band, sampleRate);
    for (let i = 0; i < frames; i++) {
      left[i] += l[i];
      right[i] += r[i];
    }
  }

  let peak = 0;
  for (let i = 0; i < frames; i++) {
    peak = Math.max(peak, Math.max(Math.abs(left[i]), Math.abs(right[i])));
  }
  if (!(peak > 0) || !Number.isFinite(peak)) return undefined;
  const scale = 0.5 / peak;
  for (let i = 0; i < frames; i++) {
    left[i] *= scale;
    right[i] *= scale;
  }

  const directArrival = (taps: Tap[]) => {
    let best = Infinity;
    for (const t of taps) if (t.order === 0 && t.delaySamples < best) best = t.delaySamples;
    if (!Number.isFinite(best)) {
      for (const t of taps) if (t.delaySamples < best) best = t.delaySamples;
    }
    return Number.isFinite(best) ? best / sampleRate : 0;
  };
  const firstReflection = (taps: Tap[], direct: number) => {
    let first = Infinity;
    for (const t of taps) if (t.order > 0 && t.delaySamples < first) first = t.delaySamples;
    if (!Number.isFinite(first)) return 0;
    return Math.max(first / sampleRate - direct, 0);
  };
  const dl = directArrival(leftTaps);
  const dr = directArrival(rightTaps);

  return {
    left,
    right,
    sampleRate,
    directArrival: { left: dl, right: dr },
    firstReflectionDelay: {
      left: firstReflection(leftTaps, dl),
      right: firstReflection(rightTaps, dr),
    },
    tapCount: leftTaps.length + rightTaps.length,
  };
}

/** One band of a compensation curve: a peaking filter in dB. */
export interface CabinEQBand {
  frequency: number;
  gainDB: number;
  q: number;
}

/** Probe frequencies, one per band: 100 / 500 / 2000 / 8000 Hz. */
export const EQ_PROBE_HZ: readonly number[] = [100, 500, 2000, 8000];
export const EQ_MAX_BOOST_DB = 4.0;
export const EQ_MAX_CUT_DB = 6.0;
export const EQ_STRENGTH = 0.6;

function probeMagnitude(ir: CabinImpulseResponse, hz: number): number {
  const goertzel = (h: Float32Array) => {
    const n = h.length;
    const w = (2 * Math.PI * hz) / ir.sampleRate;
    const coeff = 2 * Math.cos(w);
    let s1 = 0;
    let s2 = 0;
    for (let i = 0; i < n; i++) {
      const s0 = h[i] + coeff * s1 - s2;
      s2 = s1;
      s1 = s0;
    }
    return Math.sqrt(s1 * s1 + s2 * s2 - coeff * s1 * s2) / n;
  };
  return goertzel(ir.left) + goertzel(ir.right);
}

/**
 * Compensation curve derived from the model: the cabin's response at each
 * probe frequency is compared with the same cabin at 0.99 absorption on every
 * face, and a capped 60% of the inverse of that coloration becomes the gain.
 * Always four bands; gains under 0.25 dB are reported as zero.
 */
export function compensationEQ(cabin: CarCabin, sampleRate = 48000): CabinEQBand[] {
  const room = render(cabin, sampleRate);
  const flatSurface = (): BandedAbsorption => ({ low: 0.99, lowMid: 0.99, highMid: 0.99, high: 0.99 });
  const anechoic: CarCabin = {
    ...cabin,
    surfaces: {
      leftGlass: flatSurface(),
      rightGlass: flatSurface(),
      windshield: flatSurface(),
      rear: flatSurface(),
      floor: flatSurface(),
      headliner: flatSurface(),
    },
  };
  const flat = render(anechoic, sampleRate);
  if (!room || !flat) {
    return EQ_PROBE_HZ.map((frequency) => ({ frequency, gainDB: 0, q: 1 }));
  }
  return EQ_PROBE_HZ.map((probe) => {
    const colored = probeMagnitude(room, probe);
    const free = probeMagnitude(flat, probe);
    if (!(colored > 1e-9) || !(free > 1e-9)) return { frequency: probe, gainDB: 0, q: 1 };
    const colorationDB = 20 * Math.log10(colored / free);
    const gain = -colorationDB * EQ_STRENGTH;
    const capped = Math.min(Math.max(gain, -EQ_MAX_CUT_DB), EQ_MAX_BOOST_DB);
    return { frequency: probe, gainDB: Math.abs(capped) < 0.25 ? 0 : capped, q: 1.0 };
  });
}
