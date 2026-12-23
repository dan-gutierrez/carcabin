/**
 * Cabin geometry, materials and presets.
 *
 * Coordinates are in meters in a frame fixed to the cabin: the origin is
 * the front-left-floor corner, x runs across the cabin from the left door
 * glass (0) to the right door glass (widthM), y runs up from the floor (0)
 * to the headliner (heightM), and z runs from the windshield (0) to the rear
 * bulkhead (lengthM).
 */

export type AcousticBand = "low" | "lowMid" | "highMid" | "high";

/** The four bands, in order from lowest to highest. */
export const ACOUSTIC_BANDS: readonly AcousticBand[] = [
  "low",
  "lowMid",
  "highMid",
  "high",
];

/** Band split corners in Hz, matching the Swift package. */
export const BAND_LOW_CUTOFF_HZ = 250;
export const BAND_MID_CUTOFF_HZ = 1000;
export const BAND_HIGH_CUTOFF_HZ = 4000;

/** Energy absorption coefficients, one per band. 0 reflects everything. */
export interface BandedAbsorption {
  low: number;
  lowMid: number;
  highMid: number;
  high: number;
}

export function flatAbsorption(value: number): BandedAbsorption {
  return { low: value, lowMid: value, highMid: value, high: value };
}

/**
 * Forces every band into 0...0.99. NaN becomes 0.5; infinities saturate.
 * 1.0 is excluded so the decay fit stays well defined.
 */
export function clampAbsorption(a: BandedAbsorption): BandedAbsorption {
  const c = (v: number) => (Number.isNaN(v) ? 0.5 : Math.min(Math.max(v, 0), 0.99));
  return { low: c(a.low), lowMid: c(a.lowMid), highMid: c(a.highMid), high: c(a.high) };
}

/** Mean of the two mid bands. */
export function midMean(a: BandedAbsorption): number {
  return (a.lowMid + a.highMid) / 2;
}

/** Absorption of the six cabin faces. */
export interface CabinSurfaces {
  /** x = 0: driver-side door card and side glass. */
  leftGlass: BandedAbsorption;
  /** x = widthM: passenger-side door card and side glass. */
  rightGlass: BandedAbsorption;
  /** z = 0: windshield and the dash top. */
  windshield: BandedAbsorption;
  /** z = lengthM: rear seat backs, parcel shelf and rear glass. */
  rear: BandedAbsorption;
  /** y = 0: carpet over underlay over the floor pan. */
  floor: BandedAbsorption;
  /** y = heightM: headliner. */
  headliner: BandedAbsorption;
}

/**
 * Material set. Low-band values are membrane absorption: panels backed by
 * air cavities absorb strongly in the bottom octaves. Estimates from published
 * automotive interior ranges, not measurements of a particular car.
 */
export const MATERIALS = {
  automotiveGlass: { low: 0.35, lowMid: 0.15, highMid: 0.06, high: 0.04 },
  doorCard: { low: 0.55, lowMid: 0.25, highMid: 0.18, high: 0.2 },
  doorAndGlass: { low: 0.45, lowMid: 0.2, highMid: 0.12, high: 0.12 },
  headliner: { low: 0.45, lowMid: 0.55, highMid: 0.78, high: 0.8 },
  carpetOverUnderlay: { low: 0.45, lowMid: 0.45, highMid: 0.6, high: 0.65 },
  rearSeatsAndGlass: { low: 0.5, lowMid: 0.65, highMid: 0.8, high: 0.78 },
  windshieldAndDash: { low: 0.4, lowMid: 0.18, highMid: 0.1, high: 0.12 },
} as const satisfies Record<string, BandedAbsorption>;

/** Standard passenger-car materials. */
export const STANDARD_SURFACES: CabinSurfaces = {
  leftGlass: MATERIALS.doorAndGlass,
  rightGlass: MATERIALS.doorAndGlass,
  windshield: MATERIALS.windshieldAndDash,
  rear: MATERIALS.rearSeatsAndGlass,
  floor: MATERIALS.carpetOverUnderlay,
  headliner: MATERIALS.headliner,
};

export interface CabinPoint {
  x: number;
  y: number;
  z: number;
}

/** One loudspeaker. `gain` is a linear broadband gain. */
export interface CabinSource {
  position: CabinPoint;
  gain: number;
}

export type Seat =
  | "driverLeft"
  | "driverRight"
  | "passengerLeft"
  | "passengerRight"
  | "rearCentre";

export const SEATS: readonly Seat[] = [
  "driverLeft",
  "driverRight",
  "passengerLeft",
  "passengerRight",
  "rearCentre",
];

export const SEAT_LABELS: Record<Seat, string> = {
  driverLeft: "Driver (left)",
  driverRight: "Driver (right)",
  passengerLeft: "Passenger (left)",
  passengerRight: "Passenger (right)",
  rearCentre: "Rear centre",
};

export type Body = "compactHatch" | "sedan" | "wagon" | "suv";

export const BODIES: readonly Body[] = ["compactHatch", "sedan", "wagon", "suv"];

export interface BodySpec {
  label: string;
  widthM: number;
  heightM: number;
  lengthM: number;
}

/** Interior dimensions in meters, not exterior sizes. */
export const BODY_SPECS: Record<Body, BodySpec> = {
  compactHatch: { label: "Compact hatch", widthM: 1.38, heightM: 1.14, lengthM: 2.15 },
  sedan: { label: "Sedan", widthM: 1.48, heightM: 1.18, lengthM: 2.42 },
  wagon: { label: "Wagon", widthM: 1.5, heightM: 1.2, lengthM: 2.7 },
  suv: { label: "Large SUV", widthM: 1.58, heightM: 1.26, lengthM: 2.8 },
};

export interface CarCabin {
  name: string;
  widthM: number;
  heightM: number;
  lengthM: number;
  surfaces: CabinSurfaces;
  /** Head centre. */
  head: CabinPoint;
  /** Half the interaural distance in meters. */
  headRadiusM: number;
  /** Image-source order, clamped to 0...20 when rendering. */
  maxReflectionOrder: number;
  /** Custom speaker layout; empty means the factory layout. */
  sources: CabinSource[];
}

export const SPEED_OF_SOUND = 343.0;
export const DEFAULT_HEAD_RADIUS_M = 0.0875;
export const DEFAULT_MAX_REFLECTION_ORDER = 12;

/** Head centre for a seat, as fractions of the cabin box. */
export function headPosition(
  seat: Seat,
  widthM: number,
  heightM: number,
  lengthM: number,
): CabinPoint {
  let fx: number;
  let fz: number;
  switch (seat) {
    case "driverLeft":
    case "passengerLeft":
      fx = 0.23;
      fz = 0.4;
      break;
    case "driverRight":
    case "passengerRight":
      fx = 0.77;
      fz = 0.4;
      break;
    case "rearCentre":
      fx = 0.5;
      fz = 0.74;
      break;
  }
  return { x: widthM * fx, y: heightM * 0.62, z: lengthM * fz };
}

export interface CabinOptions {
  name?: string;
  surfaces?: CabinSurfaces;
  headRadiusM?: number;
  maxReflectionOrder?: number;
  sources?: CabinSource[];
}

/** Builds a cabin of the given interior size with the listener in `seat`. */
export function makeCabin(
  widthM: number,
  heightM: number,
  lengthM: number,
  seat: Seat,
  options: CabinOptions = {},
): CarCabin {
  return {
    name: options.name ?? `${widthM} x ${heightM} x ${lengthM} m, ${SEAT_LABELS[seat]}`,
    widthM,
    heightM,
    lengthM,
    surfaces: options.surfaces ?? STANDARD_SURFACES,
    head: headPosition(seat, widthM, heightM, lengthM),
    headRadiusM: options.headRadiusM ?? DEFAULT_HEAD_RADIUS_M,
    maxReflectionOrder: options.maxReflectionOrder ?? DEFAULT_MAX_REFLECTION_ORDER,
    sources: options.sources ?? [],
  };
}

/** A cabin of the given body class with the listener in `seat`. */
export function preset(body: Body, seat: Seat = "driverLeft"): CarCabin {
  const d = BODY_SPECS[body];
  return makeCabin(d.widthM, d.heightM, d.lengthM, seat, {
    name: `${d.label} · ${SEAT_LABELS[seat]}`,
  });
}

/** Left ear position in cabin coordinates. */
export function leftEar(cabin: CarCabin): CabinPoint {
  return { x: cabin.head.x - cabin.headRadiusM, y: cabin.head.y, z: cabin.head.z };
}

/** Right ear position in cabin coordinates. */
export function rightEar(cabin: CarCabin): CabinPoint {
  return { x: cabin.head.x + cabin.headRadiusM, y: cabin.head.y, z: cabin.head.z };
}

/**
 * Signed lateral offset of the head from the centre line as a fraction of
 * the half-width: 0 is centred, -1 against the left glass, +1 against the
 * right.
 */
export function lateralOffset(cabin: CarCabin): number {
  const half = cabin.widthM / 2;
  if (!(half > 1e-6)) return 0;
  return Math.min(Math.max((cabin.head.x - half) / half, -1), 1);
}

/**
 * Delay in seconds of each ear's own side-glass reflection: twice the
 * perpendicular distance from that ear to that glass, over the speed of sound.
 */
export function sideWallDelay(cabin: CarCabin): { left: number; right: number } {
  const c = SPEED_OF_SOUND;
  const l = leftEar(cabin);
  const r = rightEar(cabin);
  return {
    left: (2 * Math.max(l.x, 0)) / c,
    right: (2 * Math.max(cabin.widthM - r.x, 0)) / c,
  };
}

/** Lowest axial mode of the longest dimension, Hz. */
export function lowestAxialModeHz(cabin: CarCabin): number {
  const longest = Math.max(cabin.widthM, Math.max(cabin.heightM, cabin.lengthM));
  if (!(longest > 1e-6)) return Infinity;
  return SPEED_OF_SOUND / (2 * longest);
}

function faces(cabin: CarCabin): { area: number; absorption: BandedAbsorption }[] {
  const { widthM: w, heightM: h, lengthM: l, surfaces: s } = cabin;
  return [
    { area: h * l, absorption: s.leftGlass },
    { area: h * l, absorption: s.rightGlass },
    { area: w * h, absorption: s.windshield },
    { area: w * h, absorption: s.rear },
    { area: w * l, absorption: s.floor },
    { area: w * l, absorption: s.headliner },
  ];
}

export function surfaceAreaM2(cabin: CarCabin): number {
  const { widthM: w, heightM: h, lengthM: l } = cabin;
  return 2 * (w * h + w * l + h * l);
}

export function volumeM3(cabin: CarCabin): number {
  return cabin.widthM * cabin.heightM * cabin.lengthM;
}

/** Area-weighted mean mid-band absorption over the six faces. */
export function meanAbsorption(cabin: CarCabin): number {
  let weighted = 0;
  let total = 0;
  for (const face of faces(cabin)) {
    weighted += face.area * midMean(clampAbsorption(face.absorption));
    total += face.area;
  }
  if (!(total > 1e-9)) return 0;
  return weighted / total;
}

/** Sabine reverberation time, seconds. Over-predicts in a cabin. */
export function sabineRT60(cabin: CarCabin): number {
  let absorptionArea = 0;
  for (const face of faces(cabin)) {
    absorptionArea += face.area * midMean(clampAbsorption(face.absorption));
  }
  if (!(absorptionArea > 1e-9)) return Infinity;
  return (0.161 * volumeM3(cabin)) / absorptionArea;
}

/** Eyring reverberation time, seconds. The one that fits a cabin. */
export function eyringRT60(cabin: CarCabin): number {
  const alpha = Math.min(Math.max(meanAbsorption(cabin), 0), 0.99);
  const area = surfaceAreaM2(cabin);
  if (!(area > 1e-9) || !(alpha > 1e-9)) return Infinity;
  const denominator = -area * Math.log(1 - alpha);
  if (!(denominator > 1e-9)) return Infinity;
  return (0.161 * volumeM3(cabin)) / denominator;
}

/** Schroeder frequency, Hz: 2000 * sqrt(RT60 / V). */
export function schroederFrequencyHz(cabin: CarCabin): number {
  const rt = eyringRT60(cabin);
  const v = volumeM3(cabin);
  if (!(rt > 0) || !(v > 1e-6)) return Infinity;
  return 2000 * Math.sqrt(rt / v);
}

/**
 * The speaker layout most factory systems have: a woofer low in each front
 * door (gain 1.0) and a tweeter high on each A-pillar (gain 0.5).
 */
export function factorySources(cabin: CarCabin): CabinSource[] {
  const doorY = cabin.heightM * 0.22;
  const doorZ = cabin.lengthM * 0.34;
  const pillarY = cabin.heightM * 0.78;
  const pillarZ = cabin.lengthM * 0.12;
  const inset = Math.min(0.06, cabin.widthM * 0.05);
  return [
    { position: { x: inset, y: doorY, z: doorZ }, gain: 1.0 },
    { position: { x: cabin.widthM - inset, y: doorY, z: doorZ }, gain: 1.0 },
    { position: { x: inset, y: pillarY, z: pillarZ }, gain: 0.5 },
    { position: { x: cabin.widthM - inset, y: pillarY, z: pillarZ }, gain: 0.5 },
  ];
}

/** The cabin's own speakers if it has any, otherwise the factory layout. */
export function effectiveSources(cabin: CarCabin): CabinSource[] {
  return cabin.sources.length === 0 ? factorySources(cabin) : cabin.sources;
}

/** Pressure reflection coefficients of the six faces in one band. */
export function reflectionCoefficients(
  cabin: CarCabin,
  band: AcousticBand,
): { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number } {
  const beta = (a: BandedAbsorption) => Math.sqrt(1 - clampAbsorption(a)[band]);
  const s = cabin.surfaces;
  return {
    x0: beta(s.leftGlass),
    x1: beta(s.rightGlass),
    y0: beta(s.floor),
    y1: beta(s.headliner),
    z0: beta(s.windshield),
    z1: beta(s.rear),
  };
}

/** Amplitude attenuation of a fully contralateral arrival, per band. */
export const SHADOW_DEPTH: Record<AcousticBand, number> = {
  low: 0.04,
  lowMid: 0.18,
  highMid: 0.55,
  high: 0.8,
};

/**
 * Head-shadow gain for an arrival whose direction has the given cosine
 * against the ear's outward normal (+1 straight into the ear, -1 from the
 * far side of the head).
 */
export function shadowGain(cosine: number, band: AcousticBand): number {
  const depth = SHADOW_DEPTH[band] ?? 0;
  const occlusion = Math.min(Math.max((1 - cosine) / 2, 0), 1);
  return Math.max(1 - depth * occlusion, 0);
}
