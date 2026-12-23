import { describe, expect, it } from "vitest";
import {
  BODIES,
  SEATS,
  clampAbsorption,
  compensationEQ,
  eyringRT60,
  factorySources,
  flatAbsorption,
  interauralCrossCorrelation,
  interauralLevelDifference,
  lateralOffset,
  leftEar,
  lowestAxialModeHz,
  meanAbsorption,
  preset,
  render,
  rightEar,
  sabineRT60,
  schroederFrequencyHz,
  shadowGain,
  sideWallDelay,
} from "../src/index";

describe("geometry", () => {
  it("places both ears one head radius either side of the head centre", () => {
    const cabin = preset("sedan", "driverLeft");
    const l = leftEar(cabin);
    const r = rightEar(cabin);
    expect(l.x).toBeCloseTo(cabin.head.x - cabin.headRadiusM, 12);
    expect(r.x).toBeCloseTo(cabin.head.x + cabin.headRadiusM, 12);
    expect(l.y).toBe(cabin.head.y);
    expect(r.z).toBe(cabin.head.z);
    expect(r.x - l.x).toBeCloseTo(2 * cabin.headRadiusM, 12);
  });

  it("keeps the listener off the centre line except in the rear centre", () => {
    expect(lateralOffset(preset("sedan", "driverLeft"))).toBeLessThan(-0.4);
    expect(lateralOffset(preset("sedan", "driverRight"))).toBeGreaterThan(0.4);
    expect(lateralOffset(preset("sedan", "rearCentre"))).toBeCloseTo(0, 9);
    for (const body of BODIES) {
      for (const seat of SEATS) {
        const offset = lateralOffset(preset(body, seat));
        expect(offset).toBeGreaterThanOrEqual(-1);
        expect(offset).toBeLessThanOrEqual(1);
      }
    }
  });

  it("gives a driver a much earlier near-glass reflection than far-glass", () => {
    const d = sideWallDelay(preset("sedan", "driverLeft"));
    expect(d.left).toBeLessThan(0.0025);
    expect(d.right).toBeGreaterThan(0.005);
    expect(d.right / d.left).toBeGreaterThan(3);
  });

  it("is symmetric in the rear centre", () => {
    const d = sideWallDelay(preset("sedan", "rearCentre"));
    expect(d.left).toBeCloseTo(d.right, 12);
  });

  it("computes the lowest axial mode from the longest dimension", () => {
    const cabin = preset("sedan", "driverLeft");
    const longest = Math.max(cabin.widthM, cabin.heightM, cabin.lengthM);
    expect(lowestAxialModeHz(cabin)).toBeCloseTo(343 / (2 * longest), 9);
  });

  it("puts the Schroeder frequency in the low mids for every body", () => {
    for (const body of BODIES) {
      const f = schroederFrequencyHz(preset(body, "driverLeft"));
      expect(f).toBeGreaterThan(150);
      expect(f).toBeLessThan(500);
    }
  });

  it("places every seat's ears inside the cabin", () => {
    for (const body of BODIES) {
      for (const seat of SEATS) {
        const c = preset(body, seat);
        for (const x of [c.head.x - c.headRadiusM, c.head.x + c.headRadiusM]) {
          expect(x).toBeGreaterThanOrEqual(0);
          expect(x).toBeLessThanOrEqual(c.widthM);
        }
      }
    }
  });
});

describe("materials and decay", () => {
  it("clamps absorption coefficients", () => {
    const bad = clampAbsorption({ low: NaN, lowMid: -3, highMid: 5, high: Infinity });
    expect(bad.low).toBe(0.5);
    expect(bad.lowMid).toBe(0);
    expect(bad.highMid).toBe(0.99);
    expect(bad.high).toBe(0.99);
    expect(clampAbsorption(flatAbsorption(-Infinity)).low).toBe(0);
  });

  it("keeps Eyring below Sabine and in the car range", () => {
    for (const body of BODIES) {
      const c = preset(body, "driverLeft");
      expect(meanAbsorption(c)).toBeGreaterThan(0.25);
      expect(eyringRT60(c)).toBeLessThan(sabineRT60(c));
      expect(eyringRT60(c)).toBeGreaterThan(0.04);
      expect(eyringRT60(c)).toBeLessThan(0.13);
    }
  });

  it("decays longer as the body gets bigger", () => {
    const ordered = ["compactHatch", "sedan", "wagon", "suv"] as const;
    let previous = 0;
    for (const body of ordered) {
      const rt = eyringRT60(preset(body, "driverLeft"));
      expect(rt).toBeGreaterThan(previous);
      previous = rt;
    }
  });
});

describe("head shadow", () => {
  it("is absent straight into the ear and deepest from the far side", () => {
    for (const band of ["low", "lowMid", "highMid", "high"] as const) {
      expect(shadowGain(1, band)).toBeCloseTo(1, 12);
      const far = shadowGain(-1, band);
      expect(far).toBeLessThanOrEqual(1);
      expect(far).toBeGreaterThanOrEqual(0);
    }
  });

  it("deepens with frequency", () => {
    const gains = (["low", "lowMid", "highMid", "high"] as const).map((b) => shadowGain(-1, b));
    for (let i = 1; i < gains.length; i++) expect(gains[i]).toBeLessThan(gains[i - 1]);
    expect(gains[0]).toBeGreaterThan(0.9);
    expect(gains[3]).toBeLessThan(0.35);
  });

  it("clamps out-of-range cosines", () => {
    expect(shadowGain(4, "high")).toBe(shadowGain(1, "high"));
    expect(shadowGain(-9, "high")).toBe(shadowGain(-1, "high"));
  });
});

describe("rendering", () => {
  const rate = 44100;

  it("renders a matched stereo pair", () => {
    const ir = render(preset("sedan", "driverLeft"), rate, 0.25)!;
    expect(ir.left.length).toBe(ir.right.length);
    expect(ir.left.length).toBe(Math.round(0.25 * rate));
    expect(ir.tapCount).toBeGreaterThan(1000);
    expect(Math.abs(interauralLevelDifference(ir))).toBeLessThan(3);
  });

  it("is perfectly symmetric in the rear centre", () => {
    const ir = render(preset("sedan", "rearCentre"), rate)!;
    for (let i = 0; i < ir.left.length; i++) {
      expect(Math.abs(ir.left[i] - ir.right[i])).toBeLessThan(1e-6);
    }
    expect(interauralCrossCorrelation(ir)).toBeCloseTo(1, 6);
    expect(ir.directArrival.left - ir.directArrival.right).toBeCloseTo(0, 12);
    expect(interauralLevelDifference(ir)).toBeCloseTo(0, 5);
  });

  it("is measurably asymmetric in the driver seat", () => {
    const ir = render(preset("sedan", "driverLeft"), rate)!;
    const iacc = interauralCrossCorrelation(ir);
    expect(iacc).toBeLessThan(0.9);
    expect(iacc).toBeGreaterThan(0.2);
  });

  it("makes left and right hand drive mirror images", () => {
    const left = render(preset("sedan", "driverLeft"), rate)!;
    const right = render(preset("sedan", "driverRight"), rate)!;
    for (let i = 0; i < left.left.length; i++) {
      expect(Math.abs(left.left[i] - right.right[i])).toBeLessThan(1e-6);
      expect(Math.abs(left.right[i] - right.left[i])).toBeLessThan(1e-6);
    }
  });

  it("keeps the shared normalisation peak at 0.5", () => {
    const cabin = preset("sedan", "driverLeft");
    const ir = render(cabin, rate, 0.25, [factorySources(cabin)[0]])!;
    const peakL = ir.left.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    const peakR = ir.right.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    expect(Math.max(peakL, peakR)).toBeCloseTo(0.5, 6);
    expect(peakR).toBeLessThan(peakL * 0.95);
  });

  it("returns undefined for degenerate input", () => {
    const base = preset("sedan", "driverLeft");
    expect(render(base, 0)).toBeUndefined();
    expect(render(base, NaN)).toBeUndefined();
    expect(render(base, rate, 0)).toBeUndefined();
    expect(render(base, rate, 1e-5)).toBeUndefined();
    expect(render({ ...base, head: { x: base.widthM + 1, y: 0.7, z: 1 } }, rate)).toBeUndefined();
    expect(
      render(base, rate, 0.25, [{ position: { x: NaN, y: 0, z: 0 }, gain: 1 }]),
    ).toBeUndefined();
  });

  it("runs the factory layout when given no speakers", () => {
    const cabin = preset("sedan", "driverLeft");
    const implicit = render(cabin, rate)!;
    const explicit = render(cabin, rate, 0.25, factorySources(cabin))!;
    expect(implicit.left).toEqual(explicit.left);
  });
});

describe("compensation EQ", () => {
  it("returns four bands at the probe frequencies", () => {
    const eq = compensationEQ(preset("sedan", "driverLeft"), 48000);
    expect(eq.map((b) => b.frequency)).toEqual([100, 500, 2000, 8000]);
  });

  it("asks for at least one cut per body and stays within the caps", () => {
    // The 100 Hz band alone is not required to cut: these boxes have their
    // first axial mode between about 61 Hz and 80 Hz, so 100 Hz sits inside
    // the modal region, where the driver-seat response can be flat or null.
    for (const body of BODIES) {
      const eq = compensationEQ(preset(body, "driverLeft"), 48000);
      expect(eq.some((band) => band.gainDB < 0), body).toBe(true);
      for (const band of eq) {
        expect(band.gainDB).toBeLessThanOrEqual(4);
        expect(band.gainDB).toBeGreaterThanOrEqual(-6);
      }
    }
  });

  it("is deterministic and differs between bodies", () => {
    const a = compensationEQ(preset("wagon"), 48000);
    const b = compensationEQ(preset("wagon"), 48000);
    const c = compensationEQ(preset("compactHatch"), 48000);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });

  it("reads the rear centre flatter at 100 Hz than the driver", () => {
    const driver = compensationEQ(preset("wagon", "driverLeft"), 48000);
    const control = compensationEQ(preset("wagon", "rearCentre"), 48000);
    expect(driver[0].gainDB).toBeLessThan(control[0].gainDB);
  });
});
