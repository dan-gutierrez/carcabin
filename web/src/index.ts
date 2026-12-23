/**
 * CarCabin: how music sounds from each seat in a car.
 *
 * This is a TypeScript port of the Swift package. It computes cabin
 * geometry, renders per-ear impulse responses with the image-source method,
 * measures them, and plays audio through them with the Web Audio API. The
 * library has no runtime dependencies; the player module is the only part
 * that touches the browser.
 */

export {
  ACOUSTIC_BANDS,
  BAND_LOW_CUTOFF_HZ,
  BAND_MID_CUTOFF_HZ,
  BAND_HIGH_CUTOFF_HZ,
  BODIES,
  BODY_SPECS,
  MATERIALS,
  SEATS,
  SEAT_LABELS,
  SHADOW_DEPTH,
  SPEED_OF_SOUND,
  STANDARD_SURFACES,
  clampAbsorption,
  effectiveSources,
  eyringRT60,
  factorySources,
  flatAbsorption,
  headPosition,
  lateralOffset,
  leftEar,
  lowestAxialModeHz,
  makeCabin,
  meanAbsorption,
  midMean,
  preset,
  reflectionCoefficients,
  rightEar,
  sabineRT60,
  schroederFrequencyHz,
  shadowGain,
  sideWallDelay,
  surfaceAreaM2,
  volumeM3,
  type AcousticBand,
  type BandedAbsorption,
  type Body,
  type BodySpec,
  type CabinOptions,
  type CabinPoint,
  type CabinSource,
  type CabinSurfaces,
  type CarCabin,
  type Seat,
} from "./cabin.js";

export {
  butterworthHighpass,
  butterworthLowpass,
  compensationEQ,
  render,
  EQ_MAX_BOOST_DB,
  EQ_MAX_CUT_DB,
  EQ_PROBE_HZ,
  EQ_STRENGTH,
  type CabinEQBand,
  type CabinImpulseResponse,
} from "./render.js";

export {
  OCTAVE_CENTRES,
  bandLevelDB,
  interauralCrossCorrelation,
  interauralLevelDifference,
  octaveBandLevels,
  speakerLevels,
  type SpeakerLevel,
} from "./analysis.js";

export { CabinPlayer, type CabinPlayerOptions } from "./player.js";
