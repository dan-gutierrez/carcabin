import { describe, expect, it } from "vitest";
import { BODIES, SEATS, effectiveSources, headPosition, preset, speakerLevels } from "../src/index";
import {
  LABEL_OUTLINE_GAP,
  LANDSCAPE_MIN_WIDTH,
  bodyOutlineRect,
  cabinMap,
  drawnSeats,
  levelLabelPlacement,
  levelLabelRect,
  orientationForWidth,
  rectsOverlap,
  seatButtonPositions,
  seatShapes,
  speakerShapes,
  type Orientation,
} from "../demo/layout";

const ORIENTATIONS: Orientation[] = ["portrait", "landscape"];

function mapFor(body: (typeof BODIES)[number], seat: (typeof SEATS)[number], orientation: Orientation) {
  const cabin = preset(body, seat);
  return { cabin, map: cabinMap(cabin.widthM, cabin.lengthM, orientation) };
}

describe("demo seat buttons", () => {
  it("exist only for seats the car type draws", () => {
    for (const body of BODIES) {
      const { cabin, map } = mapFor(body, "driverLeft", "portrait");
      const drawn = new Set(drawnSeats(cabin));
      const buttons = seatButtonPositions(cabin, map);
      expect(buttons.map((b) => b.seat).sort()).toEqual([...drawn].sort());
      for (const seat of SEATS) {
        if (!drawn.has(seat)) {
          expect(buttons.some((b) => b.seat === seat), `${body} ${seat}`).toBe(false);
        }
      }
    }
  });

  it("sits exactly on its drawn seat for every car type and orientation", () => {
    for (const body of BODIES) {
      for (const seat of SEATS) {
        for (const orientation of ORIENTATIONS) {
          const { cabin, map } = mapFor(body, seat, orientation);
          const buttons = seatButtonPositions(cabin, map);
          const shapes = seatShapes(cabin, map);
          const drawn = drawnSeats(cabin);
          for (const button of buttons) {
            expect(drawn, `${body} ${orientation}`).toContain(button.seat);
            const shape = shapes.find((s) => s.seat === button.seat)!;
            expect(Math.abs((button.leftPercent / 100) * map.viewWidth - shape.x)).toBeLessThan(1e-9);
            expect(Math.abs((button.topPercent / 100) * map.viewHeight - shape.y)).toBeLessThan(1e-9);
            // And that point is the model's head position for the seat.
            const head = headPosition(button.seat, cabin.widthM, cabin.heightM, cabin.lengthM);
            const p = map.point(head.x, head.z);
            expect(Math.abs(shape.x - p.x)).toBeLessThan(1e-9);
            expect(Math.abs(shape.y - p.y)).toBeLessThan(1e-9);
          }
          // Every button lies inside the drawing.
          for (const b of buttons) {
            expect(b.leftPercent).toBeGreaterThan(0);
            expect(b.leftPercent).toBeLessThan(100);
            expect(b.topPercent).toBeGreaterThan(0);
            expect(b.topPercent).toBeLessThan(100);
          }
        }
      }
    }
  });
});

describe("demo orientation mapping", () => {
  it("turns to landscape from 900 px", () => {
    expect(orientationForWidth(375)).toBe("portrait");
    expect(orientationForWidth(LANDSCAPE_MIN_WIDTH - 1)).toBe("portrait");
    expect(orientationForWidth(LANDSCAPE_MIN_WIDTH)).toBe("landscape");
    expect(orientationForWidth(1280)).toBe("landscape");
  });

  it("is a rotation, so left and right stay correct for the listener", () => {
    for (const body of BODIES) {
      const portrait = mapFor(body, "driverLeft", "portrait").map;
      const landscape = mapFor(body, "driverLeft", "landscape").map;
      const cabin = preset(body, "driverLeft");
      const w = cabin.widthM;
      const l = cabin.lengthM;

      // Driver's left ear is on the left of the cabin, closer to the left glass.
      const driverEar = portrait.point(w * 0.23 - cabin.headRadiusM, l * 0.4);
      const driver = portrait.point(w * 0.23, l * 0.4);
      expect(driverEar.x).toBeLessThan(driver.x);

      // Portrait: front at the top, left on the left.
      expect(portrait.point(0, 0).y).toBeLessThan(portrait.point(0, l).y);
      expect(portrait.point(0, l / 2).x).toBeLessThan(portrait.point(w, l / 2).x);

      // Landscape: front on the left, left door at the bottom, the way a car
      // facing left looks seen from above.
      expect(landscape.point(0, 0).x).toBeLessThan(landscape.point(0, l).x);
      expect(landscape.point(0, l / 2).y).toBeGreaterThan(landscape.point(w, l / 2).y);
    }
  });

  it("keeps the front left speaker on the driver's left in both orientations", () => {
    for (const body of BODIES) {
      const cabin = preset(body, "driverLeft");
      const sources = effectiveSources(cabin);
      // Factory layout: first woofer is in the left front door.
      const frontLeft = sources[0].position;
      const frontRight = sources[1].position;
      expect(frontLeft.x).toBeLessThan(frontRight.x);

      for (const orientation of ORIENTATIONS) {
        const map = cabinMap(cabin.widthM, cabin.lengthM, orientation);
        const left = map.point(frontLeft.x, frontLeft.z);
        const right = map.point(frontRight.x, frontRight.z);
        const seat = seatShapes(cabin, map).find((s) => s.seat === "driverLeft")!;
        if (orientation === "portrait") {
          // Left speaker is left of the driver, right speaker right of them.
          expect(left.x).toBeLessThan(seat.x);
          expect(right.x).toBeGreaterThan(seat.x);
          // Front speakers sit ahead of (above) the driver.
          expect(left.y).toBeLessThan(seat.y);
        } else {
          // Front is on the left. A car facing left seen from above has its
          // left side at the bottom, so the left speaker is below the driver
          // and the right speaker above.
          expect(left.x).toBeLessThan(seat.x);
          expect(left.y).toBeGreaterThan(seat.y);
          expect(right.y).toBeLessThan(seat.y);
        }
      }
    }
  });

  it("uses the same map for seats and speakers", () => {
    for (const body of BODIES) {
      for (const orientation of ORIENTATIONS) {
        const { cabin, map } = mapFor(body, "rearCentre", orientation);
        for (const shape of seatShapes(cabin, map)) {
          const head = headPosition(shape.seat, cabin.widthM, cabin.heightM, cabin.lengthM);
          const expected = map.point(head.x, head.z);
          expect(shape.x).toBe(expected.x);
          expect(shape.y).toBe(expected.y);
        }
        const speakers = speakerShapes(cabin, map);
        effectiveSources(cabin).forEach((source, i) => {
          const expected = map.point(source.position.x, source.position.z);
          expect(speakers[i].x).toBe(expected.x);
          expect(speakers[i].y).toBe(expected.y);
        });
      }
    }
  });

  it("keeps one scale in both orientations", () => {
    for (const body of BODIES) {
      const cabin = preset(body, "driverLeft");
      const a = cabinMap(cabin.widthM, cabin.lengthM, "portrait").point(0.2, 0.4);
      const b = cabinMap(cabin.widthM, cabin.lengthM, "portrait").point(0.2, 0.4 + 0.5);
      const c = cabinMap(cabin.widthM, cabin.lengthM, "landscape").point(0.2, 0.4);
      const d = cabinMap(cabin.widthM, cabin.lengthM, "landscape").point(0.2, 0.4 + 0.5);
      expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeCloseTo(Math.hypot(d.x - c.x, d.y - c.y), 9);
    }
  });
});

describe("demo level labels", () => {
  it("sit clear of the car outline for every car type and orientation", () => {
    for (const body of BODIES) {
      for (const orientation of ORIENTATIONS) {
        const { cabin, map } = mapFor(body, "driverLeft", orientation);
        const outline = bodyOutlineRect(cabin, map);
        const levels = speakerLevels(cabin);
        const speakers = speakerShapes(cabin, map);
        for (let i = 0; i < speakers.length; i++) {
          const place = levelLabelPlacement(speakers[i], cabin, map);
          const label = levelLabelRect(speakers[i], levels[i], cabin, map);
          expect(rectsOverlap(label, outline), `${body} ${orientation} speaker ${i}`).toBe(false);

          // And the label's nearest edge is at least the stated gap away.
          const dx = Math.max(outline.x - (label.x + label.width), label.x - (outline.x + outline.width), 0);
          const dy = Math.max(outline.y - (label.y + label.height), label.y - (outline.y + outline.height), 0);
          expect(Math.max(dx, dy)).toBeGreaterThanOrEqual(LABEL_OUTLINE_GAP - 0.01);
          expect(place.anchor).toBeDefined();
        }
      }
    }
  });

  it("stay inside the view box", () => {
    for (const body of BODIES) {
      for (const orientation of ORIENTATIONS) {
        for (const seat of SEATS) {
          const { cabin, map } = mapFor(body, seat, orientation);
          const levels = speakerLevels(cabin);
          const speakers = speakerShapes(cabin, map);
          for (let i = 0; i < speakers.length; i++) {
            const label = levelLabelRect(speakers[i], levels[i], cabin, map);
            expect(label.x, `${body} ${orientation} ${seat}`).toBeGreaterThanOrEqual(0);
            expect(label.y).toBeGreaterThanOrEqual(0);
            expect(label.x + label.width).toBeLessThanOrEqual(map.viewWidth);
            expect(label.y + label.height).toBeLessThanOrEqual(map.viewHeight);
          }
        }
      }
    }
  });
});
