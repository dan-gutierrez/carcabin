/**
 * Measurements on rendered impulse responses: octave-band levels, interaural
 * differences, and per-speaker direct-path levels.
 */

import { factorySources, type CabinSource, type CarCabin } from "./cabin.js";
import type { CabinImpulseResponse } from "./render.js";

/** Octave-band centre frequencies used by the shared fixtures. */
export const OCTAVE_CENTRES: readonly number[] = [125, 250, 500, 1000, 2000, 4000, 8000];

function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  let j = 0;
  for (let i = 1; i < n; i++) {
    let bit = n >> 1;
    while ((j & bit) !== 0) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      let t = re[i];
      re[i] = re[j];
      re[j] = t;
      t = im[i];
      im[i] = im[j];
      im[j] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wRe = Math.cos(ang);
    const wIm = Math.sin(ang);
    for (let start = 0; start < n; start += len) {
      let uRe = 1;
      let uIm = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = start + k;
        const b = a + len / 2;
        const tRe = re[b] * uRe - im[b] * uIm;
        const tIm = re[b] * uIm + im[b] * uRe;
        re[b] = re[a] - tRe;
        im[b] = im[a] - tIm;
        re[a] += tRe;
        im[a] += tIm;
        const nextRe = uRe * wRe - uIm * wIm;
        uIm = uRe * wIm + uIm * wRe;
        uRe = nextRe;
      }
    }
  }
}

/**
 * Energy level in dB of `samples` in the octave band around `centreHz`
 * (centre / sqrt(2) to centre * sqrt(2)). The samples are zero-padded to the
 * next power of two before the FFT. Same definition as the Swift fixture
 * writer.
 */
export function bandLevelDB(samples: Float32Array, centreHz: number, sampleRate: number): number {
  let n = 1;
  while (n < samples.length) n <<= 1;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < samples.length; i++) re[i] = samples[i];
  fft(re, im);
  const lo = centreHz / Math.SQRT2;
  const hi = centreHz * Math.SQRT2;
  let energy = 0;
  for (let k = 1; k < n / 2; k++) {
    const f = (k * sampleRate) / n;
    if (f >= lo && f < hi) energy += re[k] * re[k] + im[k] * im[k];
  }
  return 10 * Math.log10(Math.max(energy, 1e-30));
}

/** Octave-band levels for both ears, left first. */
export function octaveBandLevels(
  ir: CabinImpulseResponse,
  centres: readonly number[] = OCTAVE_CENTRES,
): { centreHz: number; ear: "left" | "right"; levelDB: number }[] {
  const out: { centreHz: number; ear: "left" | "right"; levelDB: number }[] = [];
  for (const ear of ["left", "right"] as const) {
    const samples = ir[ear];
    for (const centreHz of centres) {
      out.push({ centreHz, ear, levelDB: bandLevelDB(samples, centreHz, ir.sampleRate) });
    }
  }
  return out;
}

/** Broadband level difference in dB; positive means louder at the left ear. */
export function interauralLevelDifference(ir: CabinImpulseResponse): number {
  let l = 0;
  let r = 0;
  for (let i = 0; i < ir.left.length; i++) {
    l += ir.left[i] * ir.left[i];
    r += ir.right[i] * ir.right[i];
  }
  if (!(l > 0) || !(r > 0)) return 0;
  return 10 * Math.log10(l / r);
}

/**
 * Peak normalised interaural cross-correlation over +/-1 ms of lag. 1.0 means
 * both ears receive the same signal.
 */
export function interauralCrossCorrelation(ir: CabinImpulseResponse): number {
  const maxLag = Math.max(Math.trunc(ir.sampleRate * 0.001), 1);
  let energyL = 0;
  let energyR = 0;
  for (const v of ir.left) energyL += v * v;
  for (const v of ir.right) energyR += v * v;
  if (!(energyL > 0) || !(energyR > 0)) return 0;
  const norm = Math.sqrt(energyL * energyR);
  let best = -1;
  const n = ir.left.length;
  for (let lag = -maxLag; lag <= maxLag; lag++) {
    const lo = Math.max(0, -lag);
    const hi = Math.min(n, n - lag);
    if (lo >= hi) continue;
    let acc = 0;
    for (let i = lo; i < hi; i++) acc += ir.left[i] * ir.right[i + lag];
    best = Math.max(best, acc / norm);
  }
  return best;
}

export interface SpeakerLevel {
  index: number;
  /** Direct-path level at the nearer ear, dB relative to the loudest speaker. */
  levelDB: number;
  /** Direct-path distance in meters to the nearer ear. */
  distanceM: number;
  /** The speaker's position in cabin meters. */
  position: { x: number; y: number; z: number };
}

/**
 * Direct-path level of each speaker at the nearer ear: the speaker's gain
 * divided by its distance to that ear, in dB relative to the loudest speaker.
 * Reflections are not included.
 */
export function speakerLevels(cabin: CarCabin): SpeakerLevel[] {
  const list: CabinSource[] = cabin.sources.length > 0 ? cabin.sources : factorySources(cabin);
  const ears = [cabin.head.x - cabin.headRadiusM, cabin.head.x + cabin.headRadiusM];
  const raw = list.map((source) => {
    const distanceM = Math.min(
      ...ears.map((ex) =>
        Math.hypot(source.position.x - ex, source.position.y - cabin.head.y, source.position.z - cabin.head.z),
      ),
    );
    return { source, distanceM, amplitude: source.gain / Math.max(distanceM, 0.01) };
  });
  const peak = Math.max(...raw.map((r) => r.amplitude), 1e-30);
  return raw.map((r, index) => ({
    index,
    levelDB: 20 * Math.log10(Math.max(r.amplitude, 1e-30) / peak),
    distanceM: r.distanceM,
    position: r.source.position,
  }));
}
