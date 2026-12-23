import {
  CabinPlayer,
  SEAT_LABELS,
  SEATS,
  effectiveSources,
  preset,
  speakerLevels,
  type Body,
  type CarCabin,
  type Seat,
  type SpeakerLevel,
} from "../src/index";
import {
  BODY_CHIPS,
  LANDSCAPE_MIN_WIDTH,
  SEAT_SHORT,
  UNITS_PER_M,
  bodyOutlineRect,
  cabinMap,
  drawnSeats,
  LEVEL_PILL_PAD_X,
  LEVEL_PILL_PAD_Y,
  levelFontSize,
  levelLabelPlacement,
  levelLabelRect,
  levelLabelText,
  orientationForWidth,
  seatButtonPositions,
  seatShapes,
  speakerShapes,
  type CabinMap,
  type DrawnSeat,
  type Orientation,
  type Rect,
  type SpeakerShape,
} from "./layout";

const SVG_NS = "http://www.w3.org/2000/svg";

const state: {
  body: Body;
  seat: Seat;
  playing: boolean;
  cabinOn: boolean;
  orientation: Orientation;
} = {
  body: "sedan",
  seat: "driverLeft",
  playing: false,
  cabinOn: true,
  orientation: orientationForWidth(window.innerWidth),
};

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

function clear(el: Element) {
  while (el.firstChild) el.removeChild(el.firstChild);
}

const svg = document.getElementById("car") as unknown as SVGSVGElement;
const page = document.querySelector<HTMLElement>(".page") as HTMLElement;
const shadowEl = svg.querySelector<SVGEllipseElement>(".ground-shadow") as SVGEllipseElement;
const wheelsEl = document.getElementById("wheels") as unknown as SVGGElement;
const bodyEl = document.getElementById("body") as unknown as SVGPathElement;
const sheenEl = document.getElementById("body-sheen") as unknown as SVGPathElement;
const sideGlassEl = document.getElementById("side-glass") as unknown as SVGGElement;
const floorEl = document.getElementById("cabin-floor") as unknown as SVGRectElement;
const glassEl = document.getElementById("glass") as unknown as SVGGElement;
const dashEl = document.getElementById("dash") as unknown as SVGGElement;
const pathsEl = document.getElementById("paths") as unknown as SVGGElement;
const seatsEl = document.getElementById("seats") as unknown as SVGGElement;
const speakersEl = document.getElementById("speakers") as unknown as SVGGElement;
const seatLayer = document.getElementById("seat-layer") as HTMLDivElement;
const seatReadout = document.getElementById("seat-readout") as HTMLParagraphElement;
const playBtn = document.getElementById("play") as HTMLButtonElement;
const cabinBtn = document.getElementById("cabin-toggle") as HTMLButtonElement;
const soundHint = document.getElementById("sound-hint") as HTMLParagraphElement;
const fileInput = document.getElementById("file") as HTMLInputElement;
const fileStatus = document.getElementById("file-status") as HTMLParagraphElement;

// --- Drawing --------------------------------------------------------------

function rectAttrs(r: Rect): Record<string, number> {
  return { x: r.x, y: r.y, width: r.width, height: r.height };
}

function drawBody(map: CabinMap, cabin: CarCabin) {
  const b = bodyOutlineRect(cabin, map);
  const across = Math.min(b.width, b.height);
  const rF = across * 0.34;
  const rR = across * 0.24;

  // Round corners with the front corners wider than the rear ones. The front
  // edge is the top in portrait and the left in landscape.
  let d: string;
  if (map.orientation === "portrait") {
    const { x, y, width: w, height: h } = b;
    d = [
      `M ${x} ${y + rF}`,
      `Q ${x} ${y} ${x + rF} ${y}`,
      `L ${x + w - rF} ${y}`,
      `Q ${x + w} ${y} ${x + w} ${y + rF}`,
      `L ${x + w} ${y + h - rR}`,
      `Q ${x + w} ${y + h} ${x + w - rR} ${y + h}`,
      `L ${x + rR} ${y + h}`,
      `Q ${x} ${y + h} ${x} ${y + h - rR}`,
      "Z",
    ].join(" ");
  } else {
    const { x, y, width: w, height: h } = b;
    d = [
      `M ${x + rR} ${y}`,
      `L ${x + w - rF} ${y}`,
      `Q ${x + w} ${y} ${x + w} ${y + rF}`,
      `L ${x + w} ${y + h - rF}`,
      `Q ${x + w} ${y + h} ${x + w - rF} ${y + h}`,
      `L ${x + rR} ${y + h}`,
      `Q ${x} ${y + h} ${x} ${y + h - rR}`,
      `L ${x} ${y + rR}`,
      `Q ${x} ${y} ${x + rR} ${y}`,
      "Z",
    ].join(" ");
  }
  bodyEl.setAttribute("d", d);

  // A thin highlight down the shoulder gives the body some depth.
  if (map.orientation === "portrait") {
    sheenEl.setAttribute(
      "d",
      `M ${b.x + b.width * 0.1} ${b.y + rF} Q ${b.x + b.width * 0.06} ${b.y + b.height * 0.5} ${b.x + b.width * 0.11} ${b.y + b.height - rR}`,
    );
  } else {
    // Landscape turns the portrait drawing a quarter turn counterclockwise,
    // so the left shoulder of the car is along the bottom edge.
    sheenEl.setAttribute(
      "d",
      `M ${b.x + rF} ${b.y + b.height * 0.88} Q ${b.x + b.width * 0.5} ${b.y + b.height * 0.93} ${b.x + b.width - rR} ${b.y + b.height * 0.87}`,
    );
  }

  // Four wheels, sitting just outside the body.
  clear(wheelsEl);
  const wheelT = 15;
  const wheelL = Math.min(62, Math.max(b.width, b.height) * 0.15);
  const front = 0.19;
  const rear = 0.79;
  if (map.orientation === "portrait") {
    const wheelXs = [b.x - wheelT + 5, b.x + b.width - 5];
    for (const fy of [front, rear]) {
      const wy = b.y + b.height * fy - wheelL / 2;
      for (const wx of wheelXs) {
        wheelsEl.appendChild(svgEl("rect", { class: "tyre", x: wx, y: wy, width: wheelT, height: wheelL, rx: 6 }));
        wheelsEl.appendChild(svgEl("rect", { class: "rim", x: wx + 4, y: wy + 12, width: wheelT - 8, height: wheelL - 24, rx: 3 }));
      }
    }
  } else {
    const wheelYs = [b.y - wheelT + 5, b.y + b.height - 5];
    for (const fx of [front, rear]) {
      const wx = b.x + b.width * fx - wheelL / 2;
      for (const wy of wheelYs) {
        wheelsEl.appendChild(svgEl("rect", { class: "tyre", x: wx, y: wy, width: wheelL, height: wheelT, rx: 6 }));
        wheelsEl.appendChild(svgEl("rect", { class: "rim", x: wx + 12, y: wy + 4, width: wheelL - 24, height: wheelT - 8, rx: 3 }));
      }
    }
  }

  // Ground shadow follows the body rectangle and sits under it.
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height / 2;
  const horizontal = b.width > b.height;
  shadowEl.setAttribute("cx", String(cx));
  shadowEl.setAttribute("cy", String(cy));
  shadowEl.setAttribute("rx", String(horizontal ? b.width * 0.54 : b.width * 0.6));
  shadowEl.setAttribute("ry", String(horizontal ? b.height * 0.6 : b.height * 0.54));
}

function drawCabinShell(map: CabinMap, cabin: CarCabin) {
  const w = cabin.widthM;
  const l = cabin.lengthM;
  const floor = map.rect(0, w, 0, l);
  floorEl.setAttribute("x", String(floor.x));
  floorEl.setAttribute("y", String(floor.y));
  floorEl.setAttribute("width", String(floor.width));
  floorEl.setAttribute("height", String(floor.height));
  floorEl.setAttribute("rx", String(Math.min(30, w * UNITS_PER_M * 0.14)));

  clear(glassEl);
  const quad = (pts: [number, number][]) =>
    pts.map(([x, z], i) => `${i === 0 ? "M" : "L"} ${map.point(x, z).x} ${map.point(x, z).y}`).join(" ") + " Z";

  // Windshield: a curved band just ahead of the cabin front.
  const ws = [
    [w * 0.08, -0.02],
    [w * 0.92, -0.02],
    [w * 0.78, -0.16],
    [w * 0.22, -0.16],
  ] as [number, number][];
  glassEl.appendChild(svgEl("path", { d: quad(ws) }));
  // Rear glass: mirrored at the back.
  const rg = [
    [w * 0.1, l + 0.02],
    [w * 0.9, l + 0.02],
    [w * 0.82, l + 0.17],
    [w * 0.18, l + 0.17],
  ] as [number, number][];
  glassEl.appendChild(svgEl("path", { d: quad(rg) }));

  clear(sideGlassEl);
  // Side glass nests in the body margin along both doors. In both
  // orientations the window boxes follow the same map as everything else.
  for (const side of [0, w]) {
    for (const [z0, z1] of [
      [l * 0.16, l * 0.51],
      [l * 0.55, l * 0.9],
    ]) {
      if (map.orientation === "portrait") {
        const gx = side === 0 ? map.point(0, 0).x - 6 : map.point(w, 0).x - 1;
        const r = map.rect(0, 0, z0, z1);
        sideGlassEl.appendChild(svgEl("rect", { x: gx, y: r.y, width: 7, height: r.height, rx: 3.5 }));
      } else {
        const gy = side === 0 ? map.point(0, 0).y - 1 : map.point(w, 0).y - 6;
        const r = map.rect(0, 0, z0, z1);
        sideGlassEl.appendChild(svgEl("rect", { x: r.x, y: gy, width: r.width, height: 7, rx: 3.5 }));
      }
    }
  }

  clear(dashEl);
  const dashTop = 0.02;
  const dashBottom = Math.max(0.15, l * 0.16);
  const dash = map.rect(w * 0.06, w * 0.94, dashTop, dashBottom);
  dashEl.appendChild(svgEl("rect", { class: "dash-body", ...rectAttrs(dash), rx: 10 }));
  // Screen centred on the dash, laid out along the map's length axis.
  const screen = map.rect(w * 0.43, w * 0.57, dashTop + (dashBottom - dashTop) * 0.25, dashTop + (dashBottom - dashTop) * 0.65);
  dashEl.appendChild(svgEl("rect", { class: "dash-screen", ...rectAttrs(screen), rx: 3 }));
  // Steering wheel on the left-hand side, in front of the driver.
  const steer = map.point(w * 0.23, l * 0.12);
  dashEl.appendChild(svgEl("circle", { class: "steering", cx: steer.x, cy: steer.y, r: 9.5 }));
  dashEl.appendChild(svgEl("circle", { class: "steering-hub", cx: steer.x, cy: steer.y, r: 3 }));
  dashEl.appendChild(
    svgEl("path", {
      class: "steering-spoke",
      d: `M ${steer.x - 8} ${steer.y - 4} L ${steer.x} ${steer.y} L ${steer.x + 8} ${steer.y - 4} M ${steer.x} ${steer.y} L ${steer.x} ${steer.y + 8}`,
    }),
  );
}

function drawSeats(shapes: DrawnSeat[]) {
  clear(seatsEl);
  for (const shape of shapes) {
    const selected = shape.seat === state.seat;
    const g = svgEl("g", { class: `seat${selected ? " selected" : ""}`, "data-seat": shape.seat });
    g.appendChild(svgEl("rect", { class: "seat-back", ...rectAttrs(shape.back), rx: 14 }));
    for (const hr of shape.headrests) {
      g.appendChild(svgEl("rect", { class: "seat-headrest", ...rectAttrs(hr), rx: 7 }));
    }
    seatsEl.appendChild(g);
  }

  // Highlight that sits exactly on the chosen seat's head position.
  const current = shapes.find((s) => s.seat === state.seat) ?? shapes[0];
  const glow = svgEl("circle", { id: "seat-glow", class: "seat-glow", r: 34, filter: "url(#glow-soft)" });
  const ring = svgEl("circle", { id: "seat-ring", class: "seat-ring", r: 20 });
  if (current) {
    glow.setAttribute("cx", String(current.x));
    glow.setAttribute("cy", String(current.y));
    ring.setAttribute("cx", String(current.x));
    ring.setAttribute("cy", String(current.y));
  }
  seatsEl.appendChild(glow);
  seatsEl.appendChild(ring);
}

function drawSpeakers(map: CabinMap, cabin: CarCabin, shapes: SpeakerShape[], levels: SpeakerLevel[]) {
  clear(speakersEl);
  shapes.forEach((shape, i) => {
    const level = levels[i];
    const g = svgEl("g", { class: "speaker", "data-index": shape.index });
    g.appendChild(svgEl("circle", { class: "speaker-cone", cx: shape.x, cy: shape.y, r: shape.radius }));
    g.appendChild(
      svgEl("circle", { class: "speaker-dot", cx: shape.x, cy: shape.y, r: shape.tweeter ? 1.4 : 2 }),
    );
    if (level) {
      const place = levelLabelPlacement(shape, cabin, map);
      const box = levelLabelRect(shape, level, cabin, map);
      g.appendChild(
        svgEl("rect", {
          class: "level-pill",
          x: box.x - LEVEL_PILL_PAD_X,
          y: box.y - LEVEL_PILL_PAD_Y,
          width: box.width + LEVEL_PILL_PAD_X * 2,
          height: box.height + LEVEL_PILL_PAD_Y * 2,
          rx: (box.height + LEVEL_PILL_PAD_Y * 2) / 2,
        }),
      );
      const label = svgEl("text", {
        class: "level-text",
        x: place.x,
        y: place.y,
        "text-anchor": place.anchor,
        "font-size": levelFontSize(map.orientation),
      });
      label.textContent = levelLabelText(level);
      g.appendChild(label);
    }
    speakersEl.appendChild(g);
  });
}

function drawPaths(
  cabin: CarCabin,
  seatShape: DrawnSeat | undefined,
  speakers: SpeakerShape[],
  levels: SpeakerLevel[],
) {
  clear(pathsEl);
  if (!seatShape) return;
  const tx = seatShape.x;
  const ty = seatShape.y;
  const sources = effectiveSources(cabin);
  levels.forEach((level, i) => {
    const shape = speakers[i];
    const source = sources[i];
    if (!shape || !source) return;
    const sx = shape.x;
    const sy = shape.y;
    // Thicker for louder speakers: -24 dB gives a thin line, 0 dB a full one.
    const pct = Math.max(0, Math.min(1, (level.levelDB + 24) / 24));
    const width = 0.8 + pct * 3.4;
    const mx = (sx + tx) / 2;
    const my = (sy + ty) / 2;
    const bend = Math.max(-30, Math.min(30, (tx - sx) * 0.12));
    const path = svgEl("path", {
      class: "path active",
      d: `M ${sx} ${sy} Q ${mx + bend} ${my} ${tx} ${ty}`,
      "stroke-width": width.toFixed(2),
      "data-index": i,
    });
    if (state.playing && state.cabinOn && !reduceMotion.matches) {
      path.classList.add("pulsing");
      path.style.animationDelay = `${(i * 0.13).toFixed(2)}s`;
    }
    pathsEl.appendChild(path);
  });
}

// --- Seat buttons over the drawing ---------------------------------------

const seatButtons = new Map<Seat, HTMLButtonElement>();

function buildSeatButtons() {
  clear(seatLayer);
  seatButtons.clear();
  for (const seat of SEATS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "seat-btn";
    btn.setAttribute("role", "radio");
    btn.dataset.seat = seat;
    btn.setAttribute("aria-label", SEAT_LABELS[seat]);
    btn.textContent = SEAT_SHORT[seat];
    btn.addEventListener("click", () => selectSeat(seat));
    btn.addEventListener("keydown", (e) => {
      if (!["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp"].includes(e.key)) return;
      e.preventDefault();
      const drawn = drawnSeats(cabinForState());
      const order = SEATS.filter((s) => drawn.includes(s));
      const index = order.indexOf(state.seat);
      const dir = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1;
      const next = order[(index + dir + order.length) % order.length];
      if (!next) return;
      selectSeat(next);
      seatButtons.get(next)?.focus();
    });
    seatLayer.appendChild(btn);
    seatButtons.set(seat, btn);
  }
}

// --- State sync ----------------------------------------------------------

function cabinForState() {
  return preset(state.body, state.seat);
}

function syncSeatUI(map: CabinMap) {
  const cabin = cabinForState();
  const positions = seatButtonPositions(cabin, map);
  const drawn = new Set(positions.map((p) => p.seat));
  // Only seats the car type draws have a button, each on its own seat.
  for (const [seat, btn] of seatButtons) {
    btn.hidden = !drawn.has(seat);
    btn.style.display = drawn.has(seat) ? "" : "none";
    btn.setAttribute("aria-checked", seat === state.seat ? "true" : "false");
    btn.tabIndex = seat === state.seat ? 0 : -1;
  }
  for (const p of positions) {
    const btn = seatButtons.get(p.seat);
    if (!btn) continue;
    btn.style.left = `${p.leftPercent}%`;
    btn.style.top = `${p.topPercent}%`;
  }
  seatReadout.textContent = `${carLabel(state.body)} · ${SEAT_LABELS[state.seat]}`;
}

function carLabel(body: Body): string {
  return BODY_CHIPS.find((c) => c.body === body)?.label ?? body;
}

function drawAll() {
  const cabin = cabinForState();
  const map = cabinMap(cabin.widthM, cabin.lengthM, state.orientation);
  page.dataset.orientation = state.orientation;
  svg.setAttribute("viewBox", `0 0 ${map.viewWidth} ${map.viewHeight}`);

  const levels = speakerLevels(cabin);
  const shapes = seatShapes(cabin, map);
  const speakers = speakerShapes(cabin, map);
  drawBody(map, cabin);
  drawCabinShell(map, cabin);
  drawSeats(shapes);
  const current = shapes.find((s) => s.seat === state.seat) ?? shapes[0];
  drawPaths(cabin, current, speakers, levels);
  drawSpeakers(map, cabin, speakers, levels);
  syncSeatUI(map);
}

// --- Orientation ---------------------------------------------------------

const wideQuery = window.matchMedia(`(min-width: ${LANDSCAPE_MIN_WIDTH}px)`);
function applyOrientation() {
  const next = orientationForWidth(window.innerWidth);
  if (next === state.orientation) return;
  state.orientation = next;
  drawAll();
}
wideQuery.addEventListener("change", applyOrientation);
window.addEventListener("resize", applyOrientation);

// --- Body chips ----------------------------------------------------------

const bodyChips = Array.from(document.querySelectorAll<HTMLButtonElement>(".chip[data-body]"));
for (const chip of bodyChips) {
  chip.addEventListener("click", () => {
    const body = chip.dataset.body as Body;
    if (!body) return;
    state.body = body;
    // A seat the new body does not draw falls back to the driver seat.
    const drawn = drawnSeats(preset(state.body, state.seat));
    if (!drawn.includes(state.seat)) state.seat = "driverLeft";
    for (const other of bodyChips) other.setAttribute("aria-checked", other === chip ? "true" : "false");
    drawAll();
    applyCabin();
  });
}

// --- Player plumbing ----------------------------------------------------

let player: CabinPlayer | null = null;
let currentSource: AudioBufferSourceNode | null = null;
let loopBuffer: AudioBuffer | null = null;
let userBuffer: AudioBuffer | null = null;

function ensurePlayer(): CabinPlayer {
  if (!player) {
    player = new CabinPlayer(cabinForState(), { eq: true });
  }
  return player;
}

function applyCabin() {
  const cabin = cabinForState();
  if (player) {
    player.setCabin(cabin);
    player.setCabinOn(state.cabinOn);
  }
}

function setPulsing(on: boolean) {
  const paths = pathsEl.querySelectorAll<SVGPathElement>(".path");
  paths.forEach((p) => {
    const pulse = on && !reduceMotion.matches;
    p.classList.toggle("pulsing", pulse);
    p.style.animationDelay = pulse ? `${(Number(p.dataset.index ?? 0) * 0.13).toFixed(2)}s` : "";
  });
}

function ensureLoop(ctx: AudioContext): AudioBuffer {
  if (!loopBuffer) loopBuffer = synthesizeLoop(ctx);
  return loopBuffer;
}

async function playCurrent() {
  const p = ensurePlayer();
  await p.start();
  const ctx = p.context;
  const buffer = userBuffer ?? ensureLoop(ctx);
  currentSource?.stop();
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  p.connect(source);
  source.start();
  currentSource = source;
  state.playing = true;
  playBtn.setAttribute("aria-pressed", "true");
  playBtn.textContent = "Pause";
  setPulsing(state.cabinOn);
}

function pauseCurrent() {
  currentSource?.stop();
  currentSource = null;
  state.playing = false;
  playBtn.setAttribute("aria-pressed", "false");
  playBtn.textContent = userBuffer ? "Play song" : "Play loop";
  setPulsing(false);
}

playBtn.addEventListener("click", async () => {
  try {
    if (state.playing) pauseCurrent();
    else await playCurrent();
    soundHint.textContent = state.playing
      ? "Playing. Pick another seat to hear it from there."
      : "Paused.";
  } catch (err) {
    soundHint.textContent = "Audio could not start in this browser.";
    console.error(err);
  }
});

cabinBtn.addEventListener("click", () => {
  state.cabinOn = !state.cabinOn;
  cabinBtn.setAttribute("aria-pressed", state.cabinOn ? "true" : "false");
  cabinBtn.textContent = state.cabinOn ? "Cabin on" : "Cabin off";
  player?.setCabinOn(state.cabinOn);
  setPulsing(state.playing && state.cabinOn);
});

function selectSeat(seat: Seat) {
  state.seat = seat;
  drawAll();
  applyCabin();
}

// --- File picker --------------------------------------------------------

fileInput.addEventListener("change", async () => {
  const file = fileInput.files?.[0];
  if (!file) return;
  fileStatus.hidden = false;
  fileStatus.textContent = `Reading ${file.name} in this tab...`;
  try {
    const p = ensurePlayer();
    const bytes = await file.arrayBuffer();
    const decoded = await p.context.decodeAudioData(bytes);
    userBuffer = decoded;
    fileStatus.textContent = `${file.name}: ${formatDuration(decoded.duration)}. Played in this tab only, never uploaded.`;
    playBtn.textContent = state.playing ? "Pause" : "Play song";
    if (state.playing) await playCurrent();
  } catch (err) {
    userBuffer = null;
    fileStatus.textContent = "That file could not be decoded as audio in this browser.";
    console.error(err);
  }
});

function formatDuration(seconds: number): string {
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

// --- Synthesised music loop --------------------------------------------

/**
 * A four-bar loop made entirely in code: a bass line, a chord pad and a
 * soft kick. No recordings are used.
 */
function synthesizeLoop(ctx: AudioContext): AudioBuffer {
  const rate = ctx.sampleRate;
  const bpm = 104;
  const beat = 60 / bpm;
  const bars = 4;
  const duration = beat * 4 * bars;
  const length = Math.round(duration * rate);
  const buffer = ctx.createBuffer(2, length, rate);
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);

  // Chord roots (Hz) and a simple chord voicing per bar.
  const progression = [
    { root: 110.0, chord: [220.0, 261.63, 329.63] }, // A minor
    { root: 87.31, chord: [174.61, 220.0, 261.63] }, // F
    { root: 130.81, chord: [261.63, 329.63, 392.0] }, // C
    { root: 98.0, chord: [196.0, 246.94, 293.66] }, // G
  ];

  const addTone = (
    startSec: number,
    durSec: number,
    freq: number,
    gain: number,
    pan: number,
    kind: "bass" | "pad" | "pluck",
  ) => {
    const start = Math.round(startSec * rate);
    const n = Math.round(durSec * rate);
    const gl = Math.cos(((pan + 1) * Math.PI) / 4) * gain;
    const gr = Math.sin(((pan + 1) * Math.PI) / 4) * gain;
    let phase = 0;
    for (let i = 0; i < n && start + i < length; i++) {
      const t = i / rate;
      const env =
        kind === "bass"
          ? Math.min(1, t / 0.01) * Math.exp(-t / (durSec * 0.5))
          : kind === "pluck"
            ? Math.min(1, t / 0.004) * Math.exp(-t / 0.18)
            : Math.min(1, t / 0.25) * Math.min(1, (durSec - t) / 0.3);
      let sample: number;
      if (kind === "bass") {
        phase += (2 * Math.PI * freq) / rate;
        sample = Math.sin(phase) + 0.25 * Math.sin(2 * phase);
      } else if (kind === "pad") {
        phase += (2 * Math.PI * freq) / rate;
        sample = Math.sin(phase) + 0.35 * Math.sin(phase * 2.002) + 0.15 * Math.sin(phase * 3.0);
      } else {
        phase += (2 * Math.PI * freq) / rate;
        sample = Math.sin(phase) + 0.4 * Math.sin(2 * phase) + 0.2 * Math.sin(3 * phase);
      }
      const v = sample * env * 0.22;
      if (start + i >= 0) {
        left[start + i] += v * gl;
        right[start + i] += v * gr;
      }
    }
  };

  for (let bar = 0; bar < bars; bar++) {
    const barStart = bar * beat * 4;
    const { root, chord } = progression[bar % progression.length];
    // Pad chord across the bar.
    chord.forEach((f, i) => addTone(barStart, beat * 3.8, f, 0.35, i === 0 ? -0.35 : i === 1 ? 0.25 : 0.5, "pad"));
    // Bass: root on beats 1 and 3, fifth on the off beat.
    addTone(barStart, beat * 1.8, root, 0.9, 0, "bass");
    addTone(barStart + beat * 1.5, beat * 0.5, root * 1.5, 0.55, 0, "bass");
    addTone(barStart + beat * 2, beat * 1.8, root, 0.8, 0, "bass");
    addTone(barStart + beat * 3.5, beat * 0.5, root * 1.5, 0.5, 0, "bass");
    // Plucked arpeggio in eighths.
    for (let e = 0; e < 8; e++) {
      const f = chord[e % chord.length] * (e % 4 === 3 ? 2 : 1);
      addTone(barStart + (e * beat) / 2, 0.35, f, 0.32, e % 2 === 0 ? -0.55 : 0.55, "pluck");
    }
  }

  // Soft kick on each beat, mixed in with a pitch drop.
  for (let b = 0; b < bars * 4; b++) {
    const start = Math.round(b * beat * rate);
    const n = Math.round(0.18 * rate);
    let phase = 0;
    for (let i = 0; i < n && start + i < length; i++) {
      const t = i / rate;
      const f = 120 * Math.exp(-t / 0.03) + 45;
      phase += (2 * Math.PI * f) / rate;
      const env = Math.min(1, t / 0.002) * Math.exp(-t / 0.06);
      const v = Math.sin(phase) * env * 0.32;
      left[start + i] += v;
      right[start + i] += v;
    }
  }

  // Gentle fade at the loop boundary to avoid a click.
  const fade = Math.round(0.012 * rate);
  for (let i = 0; i < fade; i++) {
    const w = i / fade;
    left[length - fade + i] *= w;
    right[length - fade + i] *= w;
  }

  return buffer;
}

// --- Initial state ------------------------------------------------------

buildSeatButtons();
drawAll();
