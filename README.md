# CarCabin

CarCabin simulates how music sounds from each seat in a car: speaker positions, distances, glass and seat reflections, cabin gain, both ears.

**[Try it in your browser](https://dan-gutierrez.github.io/carcabin/)**

![demo](docs/demo.png)

## What it does

A car cabin is not a small room with a centred listener. The driver's near ear sits about 30 cm from glass, so its first reflection arrives within a couple of milliseconds and stays bright. The far ear waits much longer and hears a duller reflection. CarCabin models that difference directly as a box with six absorbing faces, loudspeakers at chosen positions and a listener at a chosen seat, and renders one impulse response per ear.

It gives you:

- Four generic cabins: compact hatch, sedan, wagon and large SUV.
- Five listener positions: driver and passenger on either side, and rear centre.
- Per-ear impulse responses computed with the image-source method up to reflection order 12.
- A compensation EQ curve derived from the model itself.
- A small browser player that convolves audio with the two impulse responses using the Web Audio API.
- A demo page where you click a seat and hear a music loop, or your own song, from that seat. Nothing is uploaded.

The same model exists twice: as a Swift package and as a TypeScript library with no runtime dependencies. Both render the same impulse responses for the same cabin and seat.

## Install

### Swift

Add the package to your `Package.swift`:

```swift
.package(url: "https://github.com/dan-gutierrez/carcabin", from: "0.1.0")
```

Requires macOS 14 or later.

### Web

CarCabin is not published to npm. Work from a clone of the repository:

```sh
git clone https://github.com/dan-gutierrez/carcabin.git
cd carcabin/web
npm install
npm run build
```

`npm run build` writes the library as JavaScript plus type declarations in `web/dist/`; `package.json` points `main`, `module`, `types` and `exports` at those files. To use it from another project, point a dependency at the built folder, for example `npm install /path/to/carcabin/web`, or import `web/src/index.ts` during development. The library has no runtime dependencies, and the player module is the only part that needs a browser.

## Example: Swift

```swift
import CarCabin

let cabin = CarCabin.preset(.sedan, seat: .driverLeft)
let ir = cabin.render(sampleRate: 48_000, durationSeconds: 0.25)
if let ir {
    let left = ir.left              // left-ear impulse response
    let right = ir.right            // right-ear impulse response
    let iacc = ir.interauralCrossCorrelation
    let itd = ir.interauralTimeDifference   // seconds, positive if left hears first
    print(ir.tapCount, iacc, itd, left.count, right.count)
}

let eq = cabin.compensationEQ()     // four peaking bands
print(cabin.eyringRT60, cabin.sideWallDelay, eq.count)
```

## Example: TypeScript

```ts
import {
  preset,
  render,
  interauralCrossCorrelation,
  compensationEQ,
} from "./web/src/index";

const cabin = preset("sedan", "driverLeft");
const ir = render(cabin, 48000, 0.25);
if (ir) {
  console.log(ir.left, ir.right, ir.directArrival);
  console.log(interauralCrossCorrelation(ir));
}
console.log(compensationEQ(cabin, 48000));
```

## How it works

**Geometry.** Each cabin is a box with interior dimensions in metres. Coordinates run from the front-left-floor corner: x across the cabin, y up, z from the windshield toward the rear. A seat places the head centre at fixed fractions of the box. The two ears sit one head radius (0.0875 m) either side of it. Sound travels at 343 m/s.

**Image sources.** Reflections are enumerated with the Allen and Berkley shoebox method up to reflection order 12. Every image source carries the product of the pressure reflection coefficients of each face it crossed. Six faces (two side walls, windshield, rear, floor, headliner) each have their own absorption per band: below 250 Hz, 250 Hz to 1 kHz, 1 kHz to 4 kHz and above 4 kHz. The reflection coefficient is the square root of one minus the absorption.

**Two ears.** Every image source is evaluated at the left ear and the right ear separately. Distance, arrival time and head shadow differ per ear. The head shadow term is a smooth band-dependent level difference: small at low frequency, up to 0.8 amplitude attenuation for a fully far-side high-frequency arrival.

**Band synthesis.** The tap list is rendered once per band with that band's reflection coefficients and shadow depth, band-limited with 4th-order Butterworth filters at 250 Hz, 1 kHz and 4 kHz, then summed. Both ears share one normalisation peak taken across the pair, so the level difference between the ears is kept.

**Cabin gain.** Low-frequency absorption values are membrane values: panel cavities absorb strongly in the bottom octaves. Eyring and Sabine decay times and the Schroeder frequency are reported for comparison. The renderer does not add a synthetic late tail; the early reflections are the cabin's reverb.

**Compensation EQ.** The cabin's response is compared with the same cabin at maximum absorption on every face. A capped 60 percent of the inverse of the measured coloration becomes four peaking filter gains at 100, 500, 2000 and 8000 Hz.

**Web playback.** `CabinPlayer` renders the cabin's impulse response with the same code, loads it into a `ConvolverNode`, and puts four `BiquadFilterNode` peaking filters behind it for the compensation curve. An `AudioContext` is only resumed when you call `start()` from a user gesture.

**Shared fixtures.** `fixtures/cabins.json` holds the impulse responses and octave-band levels of every generic cabin and seat, written by `Sources/MakeFixtures/main.swift`. The TypeScript test suite compares its own band levels with the fixture within 0.5 dB per octave band.

## Run the demo

The demo page is in `web/demo/`. Run it with:

```sh
cd web
npm install
npm run dev
```

Open the address Vite prints. Or build a static page with `npm run build` (output in `web/demo-dist/`) and serve that folder with any static file server. The page works on a phone and on a desktop, respects reduced motion, is usable with a keyboard, and needs no server of its own. Everything stays in the browser, including any file you pick.

## Demo

Click a seat in the top view of the car to sit there. Press Play loop to hear a music loop made in code from that seat. The drawn speakers show their direct-path levels, and the thin sound paths run from each speaker to the chosen seat. Cabin on switches the cabin response on and off so you can compare. Use your own song picks an audio file in the browser; it is never uploaded.

## Limits

- The cabin is a shoebox. A real car has raked glass, a sloped roof, seats standing inside the volume and a non-rectangular floor. The box is a deliberate simplification.
- Below about 250 Hz the model should not be read as physics. Image sources and the Eyring formula assume a diffuse field. The low band is damped to a realistic decay but individual room modes are not modelled.
- No HRTF: pinna and torso cues are not included. The head shadow is a smooth band-dependent level difference, not a measured head-related impulse response.
- There is no synthetic late reverb tail; only image sources up to the chosen reflection order.
- Speaker positions use the generic factory layout (four speakers). The library accepts custom speaker layouts but does not include measured layouts of specific car models.
- Material absorption values are informed estimates from published automotive interior ranges, not measurements of a particular car.
- The TypeScript renderer is CPU work in the browser. Rendering a cabin takes on the order of tens of milliseconds; rendering many speakers or very high orders will be slower.
- The compensation EQ is derived from the model and its caps, not from measurements of your car.

## Tests

Swift:

```sh
swift test
```

Web:

```sh
cd web
npm install
npm test
npm run build
```

To regenerate the shared fixtures:

```sh
swift run MakeFixtures
```

## License

MIT. See [LICENSE](LICENSE).
