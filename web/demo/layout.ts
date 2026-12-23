/**
 * Pure geometry for the demo's top view of a car.
 *
 * Cabin coordinates are in metres: x runs across the cabin from the left
 * door to the right door, z runs from the windshield to the rear. `cabinMap`
 * turns a cabin position into SVG units for the two orientations the page
 * uses: upright with the front at the top (narrow screens) and lying down
 * with the front on the left (wide screens). Landscape is a rotation, not a
 * mirror, so left and right stay correct for the listener. Every seat,
 * speaker, sound path, label and button goes through that one mapping.
 */

import {
  effectiveSources,
  headPosition,
  type Body,
  type CarCabin,
  type Seat,
  type SpeakerLevel,
} from "../src/index";

export type Orientation = "portrait" | "landscape";

/** Width in CSS pixels at which the car turns to lie on its side. */
export const LANDSCAPE_MIN_WIDTH = 900;

/** SVG units per metre. Every car type is drawn at the same scale. */
export const UNITS_PER_M = 144;

/** Body thickness around the cabin interior, in metres. */
export const FRONT_MARGIN_M = 0.42;
export const REAR_MARGIN_M = 0.33;
export const SIDE_MARGIN_M = 0.23;

export const VIEW_SIZES: Record<Orientation, { width: number; height: number }> = {
  portrait: { width: 480, height: 640 },
  landscape: { width: 620, height: 380 },
};

/** Font size of the speaker level labels for one orientation, in SVG units.
 * The portrait drawing is shown smaller on a phone, so its labels are
 * proportionally larger. */
export function levelFontSize(orientation: Orientation): number {
  return orientation === "portrait" ? 15 : 10;
}

/** Gap between the body outline and the nearest edge of a level label. */
export const LABEL_OUTLINE_GAP = 8;

/** How far the wheels stick out past the body outline, in SVG units. */
export const WHEEL_OUTSET = 10;

/** Padding of the pill drawn behind a level label, in SVG units. */
export const LEVEL_PILL_PAD_X = 4;
export const LEVEL_PILL_PAD_Y = 3;

/** Distance from the body outline to the nearest edge of a level label's
 * text, beyond the wheels and with room for the pill around it. */
const LABEL_GAP = LABEL_OUTLINE_GAP + WHEEL_OUTSET + LEVEL_PILL_PAD_X + 2;

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CabinMap {
  orientation: Orientation;
  viewWidth: number;
  viewHeight: number;
  /** Maps a cabin position (x across, z along, in metres) to SVG units. */
  point(x: number, z: number): Point;
  /** Maps a cabin box, in any corner order, to an SVG rectangle. */
  rect(xa: number, xb: number, za: number, zb: number): Rect;
}

/** The drawing orientation for a viewport width. */
export function orientationForWidth(width: number): Orientation {
  return width >= LANDSCAPE_MIN_WIDTH ? "landscape" : "portrait";
}

/**
 * Builds the cabin-to-screen mapping for one car size and orientation.
 * Portrait keeps x to the right and z downward, so the front is at the top
 * and the left door on the left. Landscape is that drawing turned a quarter
 * turn counterclockwise: the front points left and the left door is at the
 * bottom, which is how a car facing left looks seen from above. Both are
 * pure rotations, so left and right stay correct for a listener in the car.
 */
export function cabinMap(
  widthM: number,
  lengthM: number,
  orientation: Orientation,
): CabinMap {
  const view = VIEW_SIZES[orientation];
  const cx = view.width / 2;
  const cy = view.height / 2;

  const point: CabinMap["point"] =
    orientation === "portrait"
      ? (x, z) => ({
          x: cx + (x - widthM / 2) * UNITS_PER_M,
          y: cy + (z - lengthM / 2) * UNITS_PER_M,
        })
      : (x, z) => ({
          x: cx + (z - lengthM / 2) * UNITS_PER_M,
          y: cy - (x - widthM / 2) * UNITS_PER_M,
        });

  return {
    orientation,
    viewWidth: view.width,
    viewHeight: view.height,
    point,
    rect: (xa, xb, za, zb) => {
      const a = point(xa, za);
      const b = point(xb, zb);
      return {
        x: Math.min(a.x, b.x),
        y: Math.min(a.y, b.y),
        width: Math.abs(b.x - a.x),
        height: Math.abs(b.y - a.y),
      };
    },
  };
}

export interface DrawnSeat {
  seat: Seat;
  /** Seat centre (the head position) in SVG units. */
  x: number;
  y: number;
  /** Seat cushion box in SVG units. */
  back: Rect;
  /** Headrest boxes in SVG units, on the front edge of the seat. */
  headrests: Rect[];
}

/** The seats a car type draws. Every body draws two front seats and one rear bench. */
export function drawnSeats(_cabin: CarCabin): Seat[] {
  return ["driverLeft", "driverRight", "rearCentre"];
}

const SEAT_WIDTH_M = 0.48;
const SEAT_DEPTH_M = 0.6;
const HEADREST_DEPTH_M = 0.15;
const HEADREST_WIDTH_M = 0.3;

function seatBoxes(seat: Seat, map: CabinMap, cabin: CarCabin): { back: Rect; headrests: Rect[] } {
  const w = cabin.widthM;
  const l = cabin.lengthM;
  const head = headPosition(seat, w, cabin.heightM, l);

  if (seat === "rearCentre") {
    const x0 = w * 0.1;
    const x1 = w * 0.9;
    const zc = l * 0.74;
    const frontEdge = zc - SEAT_DEPTH_M / 2;
    const back = map.rect(x0, x1, zc - SEAT_DEPTH_M / 2, zc + SEAT_DEPTH_M / 2);
    const span = x1 - x0;
    const headrests = [0.2, 0.5, 0.8].map((frac) => {
      const cx = x0 + span * frac;
      return map.rect(
        cx - HEADREST_WIDTH_M / 2,
        cx + HEADREST_WIDTH_M / 2,
        frontEdge - HEADREST_DEPTH_M,
        frontEdge,
      );
    });
    return { back, headrests };
  }

  const zc = head.z;
  const frontEdge = zc - SEAT_DEPTH_M / 2;
  const back = map.rect(
    head.x - SEAT_WIDTH_M / 2,
    head.x + SEAT_WIDTH_M / 2,
    zc - SEAT_DEPTH_M / 2,
    zc + SEAT_DEPTH_M / 2,
  );
  const headrest = map.rect(
    head.x - HEADREST_WIDTH_M / 2,
    head.x + HEADREST_WIDTH_M / 2,
    frontEdge - HEADREST_DEPTH_M,
    frontEdge,
  );
  return { back, headrests: [headrest] };
}

/** Drawn seats with their screen position and boxes, all through `map`. */
export function seatShapes(cabin: CarCabin, map: CabinMap): DrawnSeat[] {
  return drawnSeats(cabin).map((seat) => {
    const head = headPosition(seat, cabin.widthM, cabin.heightM, cabin.lengthM);
    const p = map.point(head.x, head.z);
    const { back, headrests } = seatBoxes(seat, map, cabin);
    return { seat, x: p.x, y: p.y, back, headrests };
  });
}

/**
 * Screen position of each seat button as a percentage of the drawing, the
 * same point as the seat's drawn centre. Only seats the car draws get one.
 */
export function seatButtonPositions(
  cabin: CarCabin,
  map: CabinMap,
): { seat: Seat; leftPercent: number; topPercent: number }[] {
  return seatShapes(cabin, map).map((shape) => ({
    seat: shape.seat,
    leftPercent: (shape.x / map.viewWidth) * 100,
    topPercent: (shape.y / map.viewHeight) * 100,
  }));
}

export interface SpeakerShape {
  index: number;
  x: number;
  y: number;
  /** Radius of the speaker cone in SVG units. */
  radius: number;
  /** Cabin position in metres. */
  cabinX: number;
  cabinZ: number;
  /** True for the tweeter high on the pillar. */
  tweeter: boolean;
}

export function speakerShapes(cabin: CarCabin, map: CabinMap): SpeakerShape[] {
  return effectiveSources(cabin).map((source, index) => {
    const p = map.point(source.position.x, source.position.z);
    const tweeter = source.position.y > cabin.heightM * 0.5;
    return {
      index,
      x: p.x,
      y: p.y,
      radius: tweeter ? 4.5 : 6,
      cabinX: source.position.x,
      cabinZ: source.position.z,
      tweeter,
    };
  });
}

/** The rectangle the body outline occupies, in SVG units. */
export function bodyOutlineRect(cabin: CarCabin, map: CabinMap): Rect {
  return map.rect(
    -SIDE_MARGIN_M,
    cabin.widthM + SIDE_MARGIN_M,
    -FRONT_MARGIN_M,
    cabin.lengthM + REAR_MARGIN_M,
  );
}

export interface LabelPlacement {
  x: number;
  y: number;
  anchor: "start" | "middle" | "end";
}

/**
 * Where a speaker's direct-path level label sits: just outside the body
 * outline on the speaker's side of the car, clear of the outline and the
 * wheels, with room for the pill drawn behind the text.
 */
export function levelLabelPlacement(
  speaker: SpeakerShape,
  cabin: CarCabin,
  map: CabinMap,
): LabelPlacement {
  const gap = LABEL_GAP;
  const size = levelFontSize(map.orientation);
  const ascent = size * 0.8;
  const descent = size * 0.2;
  const leftSide = speaker.cabinX < cabin.widthM / 2;
  if (map.orientation === "portrait") {
    const edge = map.point(
      leftSide ? -SIDE_MARGIN_M : cabin.widthM + SIDE_MARGIN_M,
      speaker.cabinZ,
    ).x;
    return {
      x: edge + (leftSide ? -gap : gap),
      y: speaker.y + size * 0.35,
      anchor: leftSide ? "end" : "start",
    };
  }
  // Landscape turns the portrait drawing a quarter turn counterclockwise:
  // the left side of the car is at the bottom and the right side at the top.
  // Labels sit below the outline on the left side of the car and above it
  // on the right side.
  const edge = map.point(
    leftSide ? -SIDE_MARGIN_M : cabin.widthM + SIDE_MARGIN_M,
    speaker.cabinZ,
  ).y;
  return {
    x: speaker.x,
    y: leftSide ? edge + gap + ascent : edge - gap - descent,
    anchor: "middle",
  };
}

/** Text of a level label, e.g. "-6 dB". */
export function levelLabelText(level: SpeakerLevel): string {
  const rounded = Math.round(level.levelDB);
  const sign = rounded < 0 ? "-" : "";
  return `${sign}${Math.abs(rounded)} dB`;
}

/** Estimated box of a level label, in SVG units. */
export function levelLabelRect(
  speaker: SpeakerShape,
  level: SpeakerLevel,
  cabin: CarCabin,
  map: CabinMap,
): Rect {
  const text = levelLabelText(level);
  const size = levelFontSize(map.orientation);
  const width = text.length * size * 0.62;
  const height = size;
  const p = levelLabelPlacement(speaker, cabin, map);
  const x = p.anchor === "end" ? p.x - width : p.anchor === "middle" ? p.x - width / 2 : p.x;
  return { x, y: p.y - height * 0.8, width, height };
}

/** True when two rectangles overlap or touch within `margin`. */
export function rectsOverlap(a: Rect, b: Rect, margin = 0): boolean {
  return (
    a.x < b.x + b.width + margin &&
    a.x + a.width + margin > b.x &&
    a.y < b.y + b.height + margin &&
    a.y + a.height + margin > b.y
  );
}

/** Short label for each seat, used on the seat buttons. */
export const SEAT_SHORT: Record<Seat, string> = {
  driverLeft: "FL",
  driverRight: "FR",
  passengerLeft: "RL",
  passengerRight: "RR",
  rearCentre: "R",
};

/** Car types shown as chips, in display order. */
export const BODY_CHIPS: { body: Body; label: string }[] = [
  { body: "compactHatch", label: "Compact" },
  { body: "sedan", label: "Sedan" },
  { body: "wagon", label: "Wagon" },
  { body: "suv", label: "SUV" },
];
