import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { bandLevelDB, preset, render, type Body, type Seat } from "../src/index";

interface BandLevel {
  centreHz: number;
  ear: "left" | "right";
  levelDB: number;
}

interface FixtureEntry {
  body: Body;
  seat: Seat;
  label: string;
  widthM: number;
  heightM: number;
  lengthM: number;
  head: number[];
  left: number[];
  right: number[];
  directArrivalLeft: number;
  directArrivalRight: number;
  iacc: number;
  bandLevels: BandLevel[];
}

interface FixtureFile {
  sampleRate: number;
  durationSeconds: number;
  bandCentreHz: number[];
  toleranceDB: number;
  entries: FixtureEntry[];
}

const here = dirname(fileURLToPath(import.meta.url));
const fixture = JSON.parse(
  readFileSync(resolve(here, "../../fixtures/cabins.json"), "utf8"),
) as FixtureFile;

describe("shared fixtures", () => {
  it("were written with the stated tolerance", () => {
    expect(fixture.toleranceDB).toBe(0.5);
    expect(fixture.entries.length).toBeGreaterThan(0);
  });

  it("matches Swift octave-band levels for every cabin and seat", () => {
    for (const entry of fixture.entries) {
      const cabin = preset(entry.body, entry.seat);
      const ir = render(cabin, fixture.sampleRate, fixture.durationSeconds);
      expect(ir, `${entry.label}`).toBeDefined();
      if (!ir) continue;
      for (const band of entry.bandLevels) {
        const mine = bandLevelDB(ir[band.ear], band.centreHz, fixture.sampleRate);
        expect(
          Math.abs(mine - band.levelDB),
          `${entry.label} ${band.ear} ${band.centreHz} Hz`,
        ).toBeLessThanOrEqual(fixture.toleranceDB);
      }
      expect(Math.abs(ir.directArrival.left - entry.directArrivalLeft)).toBeLessThan(1e-6);
      expect(Math.abs(ir.directArrival.right - entry.directArrivalRight)).toBeLessThan(1e-6);
    }
  });
});
