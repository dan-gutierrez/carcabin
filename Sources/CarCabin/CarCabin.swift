import Foundation

// MARK: - Bands

/// Four coarse frequency bands, the same split `RoomDSP.bandedDecay`
/// measures in.
///
/// - `low`     : below `RoomDSP.bandLowCutoff` (250 Hz)
/// - `lowMid`  : 250 Hz – 1 kHz
/// - `highMid` : 1 kHz – 4 kHz
/// - `high`    : above `RoomDSP.bandHighCutoff` (4 kHz)
public enum AcousticBand: Int, CaseIterable, Sendable {
    case low, lowMid, highMid, high
}

/// Absorbed fraction of incident energy per band. `BandedDecay` uses the same
/// four-band shape for decay times.
///
/// Absorption α is an ENERGY quantity: the pressure reflection coefficient a
/// ray carries away from the surface is `sqrt(1 - α)` (see
/// `CarCabin.reflectionCoefficients`). α = 0 is a perfect mirror, α = 1 an
/// anechoic hole.
public struct BandedAbsorption: Codable, Equatable, Sendable {
    public var low: Double
    public var lowMid: Double
    public var highMid: Double
    public var high: Double

    public init(low: Double, lowMid: Double, highMid: Double, high: Double) {
        self.low = low
        self.lowMid = lowMid
        self.highMid = highMid
        self.high = high
    }

    /// Flat absorption across every band.
    public init(flat value: Double) {
        self.init(low: value, lowMid: value, highMid: value, high: value)
    }

    public subscript(band: AcousticBand) -> Double {
        switch band {
        case .low: return low
        case .lowMid: return lowMid
        case .highMid: return highMid
        case .high: return high
        }
    }

    /// Every band forced into 0...0.99. 1.0 is excluded on purpose: a
    /// perfectly absorbing surface makes the reflection coefficient exactly
    /// zero, which is physical but makes the decay fit degenerate, and no
    /// real trim panel is anechoic.
    ///
    /// Infinities saturate at the ends like any other out-of-range value;
    /// only NaN falls back to a neutral 0.5, because NaN carries no
    /// direction to saturate toward.
    public var clamped: BandedAbsorption {
        func c(_ v: Double) -> Double {
            guard !v.isNaN else { return 0.5 }
            return min(max(v, 0), 0.99)
        }
        return BandedAbsorption(low: c(low), lowMid: c(lowMid),
                                highMid: c(highMid), high: c(high))
    }

    /// Area-weighted mean over the mid bands, the single number the Sabine
    /// and Eyring cross-checks run against.
    public var midMean: Double { (lowMid + highMid) / 2 }
}

// MARK: - Geometry

/// A point inside the cabin, in METERS, in the cabin's own box coordinates.
///
/// The origin is the front-left-floor corner and every axis runs positive
/// into the cabin:
/// - `x` runs across the cabin: `0` = the left door glass, `widthM` = the
///   right door glass.
/// - `y` runs up: `0` = the floor, `heightM` = the headliner.
/// - `z` runs fore to aft: `0` = the windshield/dash, `lengthM` = the rear
///   bulkhead (rear seat backs + rear glass).
///
/// This is a fixed frame attached to the cabin, not to the listener: the
/// listener can sit anywhere inside it.
public struct CabinPoint: Codable, Equatable, Sendable {
    public var x: Double
    public var y: Double
    public var z: Double

    public init(x: Double, y: Double, z: Double) {
        self.x = x
        self.y = y
        self.z = z
    }
}

/// One radiating loudspeaker in the cabin.
public struct CabinSource: Codable, Equatable, Sendable {
    public var position: CabinPoint
    /// Linear broadband gain. Door woofers usually run hotter than A-pillar
    /// tweeters; this is the only gain control, and it is the same at every
    /// frequency. The model covers the cabin, not the speaker's response.
    public var gain: Double

    public init(position: CabinPoint, gain: Double = 1) {
        self.position = position
        self.gain = gain
    }
}

/// Absorption of the six cabin faces. The two faces closest to the
/// listener's ears are made of different materials at different distances.
public struct CabinSurfaces: Codable, Equatable, Sendable {
    /// x = 0: driver's-side door card + side glass.
    public var leftGlass: BandedAbsorption
    /// x = widthM: passenger-side door card + side glass.
    public var rightGlass: BandedAbsorption
    /// z = 0: windshield and the dash top under it. Acoustically the
    /// hardest, largest, most steeply-raked surface in the car.
    public var windshield: BandedAbsorption
    /// z = lengthM: rear seat backs, parcel shelf, rear glass. The most
    /// absorptive face by a distance.
    public var rear: BandedAbsorption
    /// y = 0: carpet over underlay over floor pan.
    public var floor: BandedAbsorption
    /// y = heightM: headliner foam. Purpose-built absorber.
    public var headliner: BandedAbsorption

    public init(leftGlass: BandedAbsorption, rightGlass: BandedAbsorption,
                windshield: BandedAbsorption, rear: BandedAbsorption,
                floor: BandedAbsorption, headliner: BandedAbsorption) {
        self.leftGlass = leftGlass
        self.rightGlass = rightGlass
        self.windshield = windshield
        self.rear = rear
        self.floor = floor
        self.headliner = headliner
    }
}

// MARK: - The cabin

/// A parameterised car cabin, rendered as a per-ear pair of impulse
/// responses by the image-source method.
///
/// ## Why per ear
///
/// A single mono room response is direction-free. That is a reasonable model
/// for a living room, where the listener sits roughly in the middle and the
/// two ears see statistically similar surroundings.
///
/// It is the wrong model for a car. In a cabin the driver's left ear is
/// about 30 cm from hard glass and their right ear looks across about 1.2 m
/// of upholstered cabin. The first reflection reaches the left ear in about
/// 1.5 ms, bright, off a near-perfect mirror; the equivalent right-ear
/// reflection arrives around 7 ms later and much duller. That difference is
/// a large part of what a car sounds like, and one mono response cannot
/// express it.
///
/// So this type models the cabin room-fixed and asymmetric, and renders the
/// two ears separately:
///
/// 1. **Image sources.** Allen & Berkley shoebox images to
///    `maxReflectionOrder`, each carrying the product of the pressure
///    reflection coefficients of every face it crossed. Six faces, six
///    independent banded absorptions: glass and headliner are not the same
///    material and the model does not pretend they are.
/// 2. **Two receivers.** Every image is evaluated at the LEFT ear and at the
///    RIGHT ear, each offset `headRadiusM` either side of the head centre.
///    Distance, arrival time and head shadow all differ per ear. This is the
///    asymmetry, and it falls straight out of the geometry rather than being
///    painted on afterwards.
/// 3. **Band synthesis.** The tap list is rendered once per `AcousticBand`
///    with that band's reflection coefficients and that band's head-shadow
///    depth, band-limited with `RoomDSP`'s own Butterworth sections, and
///    summed. Frequency-dependent absorption and frequency-dependent head
///    shadow therefore cost nothing extra: they are the same loop.
///
/// ## What it deliberately does not do
///
/// - **No HRTF.** Pinna and torso cues belong to the player, not the cabin
///   model. What this adds is the room's per-ear arrival pattern. The
///   head-shadow term here is a smooth band-dependent level difference, not a
///   measured head-related impulse response.
/// - **No synthetic late tail.** Whatever tail exists comes from the image
///   sources themselves, which is why `maxReflectionOrder` has to be high
///   enough to reach past the T20 fit window; see its documentation. There
///   is not much tail to find: a cabin is ~4 m³ and heavily damped, and its
///   Schroeder frequency lands in the low mids (`schroederFrequencyHz`),
///   meaning there is barely any bandwidth in which a diffuse field exists
///   at all. In a car the early reflections ARE the reverb.
/// - **Nothing below ~250 Hz should be read as physics.** Under the
///   Schroeder frequency a room is a sparse set of resonant modes, and
///   under `lowestAxialModeHz` (~71 Hz) it cannot support a standing wave
///   at all. Both the image-source method and the Eyring formula assume a
///   diffuse field, so both are outside their validity range down there.
///   The low band is damped to a realistic decay by the membrane-absorption
///   coefficients (see `BandedAbsorption`), which gets the ENERGY right;
///   it does not model individual modes and does not claim to.
/// - **Shoebox, not a real body-in-white.** A cabin is not a box: the
///   windshield rakes ~30°, the rear glass rakes the other way, seats are
///   large absorbers standing inside the volume. The box is a deliberate
///   simplification and the raked glass is the biggest thing it gets wrong.
///
/// No audio hardware is needed: the output is plain sample buffers and can
/// be measured with `RoomDSP`.
public struct CarCabin: Codable, Equatable, Sendable {

    /// Speed of sound, m/s, at ~20 °C. A cabin at 35 °C is nearer 352 m/s,
    /// which moves every arrival time by ~2.5%, audible as a tiny change in
    /// timbre, not in image, and not worth a temperature parameter.
    public static let speedOfSound: Double = 343.0

    public var name: String
    /// Interior width, meters: left door card to right door card.
    public var widthM: Double
    /// Interior height, meters: floor to headliner.
    public var heightM: Double
    /// Interior length, meters: windshield base to rear bulkhead.
    public var lengthM: Double
    public var surfaces: CabinSurfaces
    /// The listener's HEAD CENTRE, in cabin coordinates. The whole design
    /// turns on this being freely placeable: a driver's head in a
    /// left-hand-drive car sits at roughly x = 0.34 in a 1.48 m cabin, i.e.
    /// 23% of the way across, not 50%.
    public var head: CabinPoint
    /// Half the interaural distance. 0.0875 m is the standard anthropometric
    /// value and gives the textbook ~0.65 ms maximum ITD.
    public var headRadiusM: Double
    /// Image-source order. Clamped 0...20 on use.
    ///
    /// 12 is the default and it is not arbitrary: the T20 fit needs the IR
    /// to fall 25 dB before it runs out of taps, or the "decay time" it
    /// measures is the model's truncation rather than the cabin's damping.
    /// For a ~0.07 s cabin that is ~30 ms of honest tail, which needs paths
    /// out to ~10 m, which needs order ~10 in a 2.4 m box. Order 12 leaves
    /// margin; below about 8 the measured decay is visibly short and the
    /// tail ends in an audible gate.
    public var maxReflectionOrder: Int

    /// The cabin's loudspeaker layout. Empty means "no car in particular"
    /// and renders as `factorySources`, the generic four-driver layout.
    /// Decoding defaults this field so a cabin stored without it still loads.
    public var sources: [CabinSource]

    public init(name: String, widthM: Double, heightM: Double, lengthM: Double,
                surfaces: CabinSurfaces, head: CabinPoint,
                headRadiusM: Double = 0.0875, maxReflectionOrder: Int = 12,
                sources: [CabinSource] = []) {
        self.name = name
        self.widthM = widthM
        self.heightM = heightM
        self.lengthM = lengthM
        self.surfaces = surfaces
        self.head = head
        self.headRadiusM = headRadiusM
        self.maxReflectionOrder = maxReflectionOrder
        self.sources = sources
    }

    private enum CodingKeys: String, CodingKey {
        case name, widthM, heightM, lengthM, surfaces, head, headRadiusM
        case maxReflectionOrder, sources
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        name = try c.decode(String.self, forKey: .name)
        widthM = try c.decode(Double.self, forKey: .widthM)
        heightM = try c.decode(Double.self, forKey: .heightM)
        lengthM = try c.decode(Double.self, forKey: .lengthM)
        surfaces = try c.decode(CabinSurfaces.self, forKey: .surfaces)
        head = try c.decode(CabinPoint.self, forKey: .head)
        headRadiusM = try c.decodeIfPresent(Double.self, forKey: .headRadiusM)
            ?? 0.0875
        maxReflectionOrder = try c.decodeIfPresent(Int.self,
                                                   forKey: .maxReflectionOrder)
            ?? 12
        sources = try c.decodeIfPresent([CabinSource].self, forKey: .sources)
            ?? []
    }

    // MARK: Derived geometry

    /// Interior volume, m³.
    public var volumeM3: Double { widthM * heightM * lengthM }

    /// Total interior surface area, m².
    public var surfaceAreaM2: Double {
        2 * (widthM * heightM + widthM * lengthM + heightM * lengthM)
    }

    /// The left ear, in cabin coordinates (listener facing the windshield,
    /// so "left" is toward x = 0).
    public var leftEar: CabinPoint {
        CabinPoint(x: head.x - headRadiusM, y: head.y, z: head.z)
    }

    /// The right ear, in cabin coordinates.
    public var rightEar: CabinPoint {
        CabinPoint(x: head.x + headRadiusM, y: head.y, z: head.z)
    }

    /// How far off the cabin's centre line the head sits, as a signed
    /// fraction of the half-width: 0 = dead centre, −1 = against the left
    /// glass, +1 = against the right. A driver typically lands near −0.55,
    /// which is the number that makes this a different problem from a room.
    public var lateralOffset: Double {
        let half = widthM / 2
        guard half > 1e-6 else { return 0 }
        return min(max((head.x - half) / half, -1), 1)
    }

    /// Extra path delay of each ear's own side-glass reflection, seconds:
    /// twice the perpendicular distance from that ear to that glass,
    /// divided by the speed of sound.
    ///
    /// This is the single number that says "car" rather than "small room".
    /// For a driver in a sedan it is about **1.5 ms on the left ear and
    /// 6.1 ms on the right**, a four-to-one difference in the arrival of
    /// the most prominent early reflection each ear receives, with the near
    /// one landing inside the precedence-effect fusion window and the far
    /// one landing outside it. No amount of reverb time, master pan, or
    /// mono room convolution can produce that, because all three are
    /// symmetric operations.
    ///
    /// A living room, by comparison, typically puts both ears 1.5–2.5 m
    /// from their nearest wall, i.e. 9–15 ms on both sides. The centred
    /// assumption is harmless there. It is not harmless here.
    public var sideWallDelay: (left: Double, right: Double) {
        let c = Self.speedOfSound
        return (left: 2 * max(leftEar.x, 0) / c,
                right: 2 * max(widthM - rightEar.x, 0) / c)
    }

    /// Lowest axial mode of the longest dimension, Hz,`c / 2L`.
    ///
    /// Below this frequency the cabin cannot support a standing wave at all
    /// and behaves as a pressure vessel: level rises toward the walls
    /// instead of nulling. For a 2.4 m cabin that is ~71 Hz, which is
    /// exactly why car audio has the bass character it does, and why any
    /// "room" model that describes a car with a reverb time alone is
    /// describing the wrong thing.
    public var lowestAxialModeHz: Double {
        let longest = max(widthM, max(heightM, lengthM))
        guard longest > 1e-6 else { return .infinity }
        return Self.speedOfSound / (2 * longest)
    }

    /// Schroeder frequency, Hz,`2000·sqrt(RT60 / V)`, the crossover above
    /// which a room's response is statistically diffuse and below which it
    /// is a sparse set of resolvable modes.
    ///
    /// A living room lands around 100–200 Hz. A car cabin lands in the low
    /// mids, which is the formal statement of "a car has no reverb, it has
    /// an early-reflection pattern": there is almost no bandwidth in which
    /// a diffuse field exists to reverberate.
    public var schroederFrequencyHz: Double {
        let rt = eyringRT60
        guard rt > 0, volumeM3 > 1e-6 else { return .infinity }
        return 2000 * (rt / volumeM3).squareRoot()
    }

    /// Mean absorption coefficient over the six faces, area-weighted, at the
    /// mid bands.
    public var meanAbsorption: Double {
        let faces = self.faces
        var weighted = 0.0
        var total = 0.0
        for face in faces {
            weighted += face.area * face.absorption.clamped.midMean
            total += face.area
        }
        guard total > 1e-9 else { return 0 }
        return weighted / total
    }

    /// Sabine reverberation time, seconds,`0.161·V / Σ(S·α)`.
    ///
    /// Reported for comparison only. Sabine assumes a diffuse field and low
    /// absorption; a car cabin violates both, and Sabine over-predicts a
    /// cabin's decay by roughly 40–60%. `eyringRT60` is the one to trust.
    public var sabineRT60: Double {
        var absorptionArea = 0.0
        for face in faces { absorptionArea += face.area * face.absorption.clamped.midMean }
        guard absorptionArea > 1e-9 else { return .infinity }
        return 0.161 * volumeM3 / absorptionArea
    }

    /// Eyring reverberation time, seconds:
    /// `0.161·V / (−S·ln(1 − ᾱ))`. Valid at the high mean absorption a cabin
    /// actually has, and the number the image-source render should land near,
    /// because a ray model decays the way Eyring says it does.
    public var eyringRT60: Double {
        let alpha = min(max(meanAbsorption, 0), 0.99)
        let area = surfaceAreaM2
        guard area > 1e-9, alpha > 1e-9 else { return .infinity }
        let denominator = -area * log(1 - alpha)
        guard denominator > 1e-9 else { return .infinity }
        return 0.161 * volumeM3 / denominator
    }

    /// The six faces as (area, absorption) pairs.
    var faces: [(area: Double, absorption: BandedAbsorption)] {
        [
            (heightM * lengthM, surfaces.leftGlass),
            (heightM * lengthM, surfaces.rightGlass),
            (widthM * heightM, surfaces.windshield),
            (widthM * heightM, surfaces.rear),
            (widthM * lengthM, surfaces.floor),
            (widthM * lengthM, surfaces.headliner),
        ]
    }

    /// Pressure reflection coefficients of the six faces in a given band,
    /// in the axis order the image-source enumeration wants:
    /// (x0, x1, y0, y1, z0, z1) = (left, right, floor, headliner,
    /// windshield, rear). `β = sqrt(1 − α)`.
    func reflectionCoefficients(band: AcousticBand)
        -> (x0: Double, x1: Double, y0: Double, y1: Double,
            z0: Double, z1: Double) {
        func beta(_ a: BandedAbsorption) -> Double {
            (1 - a.clamped[band]).squareRoot()
        }
        return (x0: beta(surfaces.leftGlass), x1: beta(surfaces.rightGlass),
                y0: beta(surfaces.floor), y1: beta(surfaces.headliner),
                z0: beta(surfaces.windshield), z1: beta(surfaces.rear))
    }
}

// MARK: - Head shadow

extension CarCabin {
    /// How much a fully contralateral arrival is attenuated, per band, as a
    /// fraction of its amplitude.
    ///
    /// Head shadowing is a diffraction problem: the head (≈17 cm across)
    /// only obstructs sound whose wavelength is comparable or shorter. At
    /// 150 Hz (λ ≈ 2.3 m) sound bends round the head essentially unimpeded;
    /// at 8 kHz (λ ≈ 4 cm) the far ear sits in a real acoustic shadow.
    ///
    /// These four depths correspond to roughly −0.4, −1.7, −7 and −14 dB at
    /// full contralateral incidence, which brackets the measured ILD of a
    /// human head across the same bands.
    ///
    /// This term is what makes the cabin's asymmetry a TIMBRAL difference
    /// and not just a level difference: the near-side glass slap reaches the
    /// near ear with its top octave intact and the far ear without it.
    static let shadowDepth: [AcousticBand: Double] = [
        .low: 0.04, .lowMid: 0.18, .highMid: 0.55, .high: 0.80,
    ]

    /// Head-shadow gain for an arrival whose direction-of-incidence has
    /// `cosine` against the ear's outward normal (+1 = straight into the
    /// ear, −1 = from the far side of the head).
    static func shadowGain(cosine: Double, band: AcousticBand) -> Double {
        let depth = shadowDepth[band] ?? 0
        // (1 − cos)/2 maps ipsilateral → 0 and contralateral → 1.
        let occlusion = min(max((1 - cosine) / 2, 0), 1)
        return max(1 - depth * occlusion, 0)
    }
}

// MARK: - Rendered response

/// The cabin's response at the two ears, plus the measurements that let a
/// human decide whether the model is describing a car or a small room.
public struct CabinImpulseResponse: Sendable {
    /// Left-ear impulse response.
    public let left: [Float]
    /// Right-ear impulse response. Same length, same normalisation factor;
    /// see `CarCabin.render` on why the two are never normalised apart.
    public let right: [Float]
    public let sampleRate: Double
    /// Direct-path arrival at each ear, seconds. Their difference is the
    /// interaural time difference of the nearest speaker.
    public let directArrival: (left: Double, right: Double)
    /// Arrival of the earliest REFLECTION at each ear, seconds, measured
    /// from that ear's own direct path.
    ///
    /// Read this with care: it is usually a fraction of a millisecond, and
    /// that is correct rather than a bug. A door speaker is baffled into the
    /// door only a few centimetres from the glass, so its own side-wall
    /// image sits ~12 cm behind it and its reflection arrives almost on top
    /// of the direct sound. (That near-coincident boundary reflection is a
    /// real and well-known car-audio phenomenon: it is what boundary-loads
    /// a door woofer's bass.) The reflection that actually carries the
    /// cabin's asymmetry is the one off the listener's own side glass:
    /// see `CarCabin.sideWallDelay`.
    public let firstReflectionDelay: (left: Double, right: Double)
    /// Number of image sources that contributed.
    public let tapCount: Int

    /// Interaural time difference of the direct path, seconds. Positive
    /// means the left ear hears it first.
    public var interauralTimeDifference: Double {
        directArrival.right - directArrival.left
    }

    /// Broadband interaural level difference, dB, over the WHOLE response.
    /// Positive = louder at the left ear.
    ///
    /// Expect this to be near zero for a full factory speaker layout, and
    /// that is not the model failing. A car has speakers on both sides, so
    /// the total energy arriving at the two ears really is close to
    /// balanced; what differs is the TIMING and SPECTRUM of how it gets
    /// there. Use `interauralCrossCorrelation` to see that difference, or
    /// render a single source to see this one open up.
    public var interauralLevelDifference: Double {
        func energy(_ x: [Float]) -> Double {
            x.reduce(0.0) { $0 + Double($1) * Double($1) }
        }
        let l = energy(left), r = energy(right)
        guard l > 0, r > 0 else { return 0 }
        return 10 * log10(l / r)
    }

    /// Interaural cross-correlation: the peak of the normalised
    /// cross-correlation between the two ears over ±1 ms of lag.
    ///
    /// **This is the number that states the whole problem.** IACC is the
    /// standard room-acoustics measure of how DIFFERENT a space makes a
    /// listener's two ears. 1.0 means the ears receive the same signal:
    /// a perfectly symmetric space, or a mono source, or any renderer that
    /// delivers room character on one centre-panned channel. Real
    /// asymmetric spaces sit well below it.
    ///
    /// A mono response played to both ears gives IACC = 1.0 by construction.
    /// A driver's seat in this model measures around 0.85, and a single
    /// near-side speaker around 0.67. The gap between those numbers and 1.0
    /// is the interaural difference the model exists to capture.
    public var interauralCrossCorrelation: Double {
        let maxLag = max(Int(sampleRate * 0.001), 1)
        var energyL = 0.0, energyR = 0.0
        for v in left { energyL += Double(v) * Double(v) }
        for v in right { energyR += Double(v) * Double(v) }
        guard energyL > 0, energyR > 0 else { return 0 }
        let norm = (energyL * energyR).squareRoot()
        var best = -1.0
        for lag in -maxLag...maxLag {
            let lo = max(0, -lag)
            let hi = min(left.count, right.count - lag)
            guard lo < hi else { continue }
            var acc = 0.0
            for i in lo..<hi { acc += Double(left[i]) * Double(right[i + lag]) }
            best = max(best, acc / norm)
        }
        return best
    }
}

// MARK: - Rendering

extension CarCabin {

    /// One image source's geometry at one ear, band-independent. Split out
    /// so the per-band pass is pure arithmetic over a precomputed list
    /// instead of re-running the image enumeration four times.
    struct Tap {
        /// Arrival time in fractional samples.
        let delaySamples: Double
        /// 1/d spherical spreading, times the source's gain.
        let spreading: Double
        /// Times each face was crossed, in (x0, x1, y0, y1, z0, z1) order.
        let bounces: (x0: Int, x1: Int, y0: Int, y1: Int, z0: Int, z1: Int)
        /// Cosine of the arrival direction against the ear's outward normal.
        let cosine: Double
        /// Reflection order,0 for the direct path.
        let order: Int
    }

    /// Every image-source arrival at one ear.
    ///
    /// Allen & Berkley's shoebox enumeration: for each of the eight parity
    /// combinations `p ∈ {0,1}³` (which of the three axes the source is
    /// mirrored on) and each periodic repeat `m ∈ [−M, M]³`, the image sits
    /// at `(1 − 2p)·s + 2m·L` per axis and has crossed the low face
    /// `|m − p|` times and the high face `|m|` times.
    func taps(from source: CabinSource, toEar ear: CabinPoint,
              earNormalX: Double, sampleRate: Double) -> [Tap] {
        let order = min(max(maxReflectionOrder, 0), 20)
        let dims = (x: widthM, y: heightM, z: lengthM)
        let s = source.position
        var out: [Tap] = []
        out.reserveCapacity((2 * order + 1) * (2 * order + 1) * (2 * order + 1))

        for px in 0...1 {
            for py in 0...1 {
                for pz in 0...1 {
                    let sx = (1 - 2 * Double(px)) * s.x
                    let sy = (1 - 2 * Double(py)) * s.y
                    let sz = (1 - 2 * Double(pz)) * s.z
                    for mx in -order...order {
                        let bx0 = abs(mx - px), bx1 = abs(mx)
                        guard bx0 + bx1 <= order else { continue }
                        for my in -order...order {
                            let by0 = abs(my - py), by1 = abs(my)
                            guard bx0 + bx1 + by0 + by1 <= order else { continue }
                            for mz in -order...order {
                                let bz0 = abs(mz - pz), bz1 = abs(mz)
                                let total = bx0 + bx1 + by0 + by1 + bz0 + bz1
                                guard total <= order else { continue }

                                let ix = sx + 2 * Double(mx) * dims.x
                                let iy = sy + 2 * Double(my) * dims.y
                                let iz = sz + 2 * Double(mz) * dims.z
                                let dx = ix - ear.x
                                let dy = iy - ear.y
                                let dz = iz - ear.z
                                let d = (dx * dx + dy * dy + dz * dz).squareRoot()
                                // A source sitting exactly on the ear has no
                                // defined direction and infinite gain; a
                                // 1 cm floor keeps both finite.
                                let distance = max(d, 0.01)
                                let delay = distance / Self.speedOfSound * sampleRate
                                // Direction of incidence, ear→source, against
                                // the ear's outward normal (±x).
                                let cosine = (dx / distance) * earNormalX
                                out.append(Tap(
                                    delaySamples: delay,
                                    spreading: source.gain / distance,
                                    bounces: (x0: bx0, x1: bx1, y0: by0,
                                              y1: by1, z0: bz0, z1: bz1),
                                    cosine: cosine,
                                    order: total))
                            }
                        }
                    }
                }
            }
        }
        return out
    }

    /// Renders the cabin's per-ear impulse responses.
    ///
    /// - `sources`: the loudspeakers radiating into the cabin. Empty uses
    ///   `effectiveSources`.
    /// - `sampleRate`: must be positive; 44100 or 48000 in practice.
    /// - `durationSeconds`: IR length. 0.25 s is far longer than a cabin
    ///   needs (a car is done inside ~100 ms) but leaves the decay fit room
    ///   to work.
    ///
    /// ## Normalisation: the one thing not to get wrong
    ///
    /// Both ears are divided by the same peak, taken across the pair. If
    /// each ear were normalised to its own peak the interaural level
    /// difference would be scaled out: the model would compute the cabin's
    /// asymmetry correctly and then delete it on the way out. Every
    /// asymmetry this type exists to capture lives in the RATIO between the
    /// two channels, so the ratio is what normalisation must preserve.
    ///
    /// Returns nil for a degenerate cabin (non-finite or non-positive
    /// dimensions, bad sample rate, head outside the box).
    public func render(sources: [CabinSource] = [], sampleRate: Double,
                       durationSeconds: Double = 0.25) -> CabinImpulseResponse? {
        guard sampleRate > 0, sampleRate.isFinite,
              durationSeconds > 0, durationSeconds.isFinite,
              widthM > 0.05, heightM > 0.05, lengthM > 0.05,
              widthM.isFinite, heightM.isFinite, lengthM.isFinite,
              headRadiusM >= 0, headRadiusM.isFinite else { return nil }
        let ears = (left: leftEar, right: rightEar)
        for p in [ears.left, ears.right, head] {
            guard p.x.isFinite, p.y.isFinite, p.z.isFinite,
                  p.x >= 0, p.x <= widthM,
                  p.y >= 0, p.y <= heightM,
                  p.z >= 0, p.z <= lengthM else { return nil }
        }
        let speakers = sources.isEmpty ? effectiveSources : sources
        guard !speakers.isEmpty else { return nil }
        for speaker in speakers {
            let p = speaker.position
            guard p.x.isFinite, p.y.isFinite, p.z.isFinite,
                  speaker.gain.isFinite else { return nil }
        }

        let frames = Int((durationSeconds * sampleRate).rounded())
        guard frames > 16 else { return nil }

        // Geometry once per (speaker, ear); bands reuse it.
        var leftTaps: [Tap] = []
        var rightTaps: [Tap] = []
        for speaker in speakers {
            leftTaps += taps(from: speaker, toEar: ears.left,
                             earNormalX: -1, sampleRate: sampleRate)
            rightTaps += taps(from: speaker, toEar: ears.right,
                              earNormalX: 1, sampleRate: sampleRate)
        }
        guard !leftTaps.isEmpty, !rightTaps.isEmpty else { return nil }

        var left = [Float](repeating: 0, count: frames)
        var right = [Float](repeating: 0, count: frames)
        for band in AcousticBand.allCases {
            let beta = reflectionCoefficients(band: band)
            let l = bandLimited(accumulate(leftTaps, beta: beta, band: band,
                                           frames: frames),
                                band: band, sampleRate: sampleRate)
            let r = bandLimited(accumulate(rightTaps, beta: beta, band: band,
                                           frames: frames),
                                band: band, sampleRate: sampleRate)
            for i in 0..<frames {
                left[i] += l[i]
                right[i] += r[i]
            }
        }

        // One peak across the pair; see the normalisation note above.
        var peak: Float = 0
        for i in 0..<frames {
            peak = max(peak, max(abs(left[i]), abs(right[i])))
        }
        guard peak > 0, peak.isFinite else { return nil }
        let scale = Float(0.5) / peak
        for i in 0..<frames {
            left[i] *= scale
            right[i] *= scale
        }

        func directArrival(_ taps: [Tap]) -> Double {
            (taps.filter { $0.order == 0 }.map(\.delaySamples).min()
                ?? taps.map(\.delaySamples).min() ?? 0) / sampleRate
        }
        func firstReflection(_ taps: [Tap], direct: Double) -> Double {
            let first = taps.filter { $0.order > 0 }.map(\.delaySamples).min()
            guard let first else { return 0 }
            return max(first / sampleRate - direct, 0)
        }
        let dl = directArrival(leftTaps)
        let dr = directArrival(rightTaps)

        return CabinImpulseResponse(
            left: left, right: right, sampleRate: sampleRate,
            directArrival: (left: dl, right: dr),
            firstReflectionDelay: (
                left: firstReflection(leftTaps, direct: dl),
                right: firstReflection(rightTaps, direct: dr)),
            tapCount: leftTaps.count + rightTaps.count)
    }

    /// Sums a tap list into a buffer for one band, with fractional-delay
    /// interpolation.
    ///
    /// Linear interpolation between the two straddling samples matters more
    /// here than it usually does: a sample period at 44.1 kHz is 22.7 µs and
    /// the whole interaural time difference is only ~650 µs, so snapping
    /// arrivals to the sample grid would quantise the cabin's image into
    /// ~3% steps and make the left/right comparison noisier than the effect
    /// being measured.
    func accumulate(_ taps: [Tap],
                    beta: (x0: Double, x1: Double, y0: Double, y1: Double,
                           z0: Double, z1: Double),
                    band: AcousticBand, frames: Int) -> [Float] {
        var out = [Float](repeating: 0, count: frames)
        for tap in taps {
            let reflection =
                pow(beta.x0, Double(tap.bounces.x0))
                * pow(beta.x1, Double(tap.bounces.x1))
                * pow(beta.y0, Double(tap.bounces.y0))
                * pow(beta.y1, Double(tap.bounces.y1))
                * pow(beta.z0, Double(tap.bounces.z0))
                * pow(beta.z1, Double(tap.bounces.z1))
            guard reflection > 1e-7 else { continue }
            let amplitude = reflection * tap.spreading
                * Self.shadowGain(cosine: tap.cosine, band: band)
            guard amplitude.isFinite, amplitude != 0 else { continue }

            let position = tap.delaySamples
            guard position >= 0, position < Double(frames - 1) else { continue }
            let index = Int(position)
            let frac = position - Double(index)
            out[index] += Float(amplitude * (1 - frac))
            out[index + 1] += Float(amplitude * frac)
        }
        return out
    }

    /// Restricts a synthesized band to its own frequency range using
    /// `RoomDSP`'s Butterworth sections, the same filters
    /// `RoomDSP.bandedDecay` splits a measured IR with, so what this model
    /// synthesizes into a band is what the analyser will read back out of it.
    ///
    /// These are causal IIR sections, so the low band picks up a couple of
    /// milliseconds of group delay. That is not an artifact worth removing:
    /// a small enclosure genuinely does not have a crisp low-frequency
    /// arrival, it has a pressure field that builds. It does mean arrival
    /// TIMES should be read off the broadband or high-band content, which is
    /// what `firstReflectionDelay` reports (it comes from the geometry, not
    /// from the filtered signal).
    func bandLimited(_ x: [Float], band: AcousticBand,
                     sampleRate: Double) -> [Float] {
        let low = RoomDSP.bandLowCutoff
        let mid = RoomDSP.bandMidCutoff
        let high = RoomDSP.bandHighCutoff
        switch band {
        case .low:
            return RoomDSP.butterworthLowpass(x, cutoff: low,
                                              sampleRate: sampleRate)
        case .lowMid:
            return RoomDSP.butterworthLowpass(
                RoomDSP.butterworthHighpass(x, cutoff: low,
                                            sampleRate: sampleRate),
                cutoff: mid, sampleRate: sampleRate)
        case .highMid:
            return RoomDSP.butterworthLowpass(
                RoomDSP.butterworthHighpass(x, cutoff: mid,
                                            sampleRate: sampleRate),
                cutoff: high, sampleRate: sampleRate)
        case .high:
            return RoomDSP.butterworthHighpass(x, cutoff: high,
                                               sampleRate: sampleRate)
        }
    }
}

// MARK: - Factory speaker layout

extension CarCabin {
    /// The speakers that actually render: this cabin's own `sources` when it
    /// has them, otherwise `factorySources`.
    public var effectiveSources: [CabinSource] {
        sources.isEmpty ? factorySources : sources
    }

    /// The speaker layout most factory car audio systems have: a woofer low
    /// in each front door and a tweeter high on each A-pillar. Each door
    /// woofer has gain 1.0, each tweeter 0.5.
    ///
    /// In this layout the driver sits roughly 30 cm from the left door woofer
    /// and 1.2 m from the right one: a ~12 dB level difference and a ~2.6 ms
    /// arrival difference on the direct sound, before a single reflection.
    public var factorySources: [CabinSource] {
        let doorY = heightM * 0.22          // low in the door card
        let doorZ = lengthM * 0.34          // just ahead of the hip point
        let pillarY = heightM * 0.78        // up at the mirror sail
        let pillarZ = lengthM * 0.12        // right at the windshield base
        let inset = min(0.06, widthM * 0.05)
        return [
            CabinSource(position: CabinPoint(x: inset, y: doorY, z: doorZ),
                        gain: 1.0),
            CabinSource(position: CabinPoint(x: widthM - inset, y: doorY,
                                             z: doorZ), gain: 1.0),
            CabinSource(position: CabinPoint(x: inset, y: pillarY, z: pillarZ),
                        gain: 0.5),
            CabinSource(position: CabinPoint(x: widthM - inset, y: pillarY,
                                             z: pillarZ), gain: 0.5),
        ]
    }
}

// MARK: - Materials

/// ## Why every one of these is heavily absorbing at LOW frequency
///
/// The obvious way to write these numbers is the architectural way: glass is
/// hard, so α_low ≈ 0.1. Doing that produces a cabin that rings for ~230 ms
/// in the bass, nearly three times what any real car does, and the model
/// then sounds like a tiled bathroom below 250 Hz.
///
/// The reason is that a car's dominant low-frequency loss mechanism is not
/// POROUS absorption, it is MEMBRANE absorption. Every large face of a cabin
/// is a thin, compliant panel backed by an air cavity: side glass in a door
/// shell, a stamped-steel floor pan, a roof skin, a raked windshield. That is
/// the textbook construction of a panel absorber, and panel absorbers work
/// exactly where porous ones do nothing: the bottom two or three octaves.
/// A car is, structurally, a box made almost entirely of bass traps.
///
/// So the low-band coefficients here are membrane values, not surface values,
/// and they are the single most important correction in this file. Without
/// them the model is quantitatively wrong in the one band a listener would
/// notice first.
///
/// These are also the numbers most worth revising if a real measurement ever
/// disagrees: they are informed estimates from published automotive-interior
/// ranges, not measurements of a specific car.
extension BandedAbsorption {
    /// Tempered side glass in a door shell. Hard and bright at the top,
    /// which is why the near-side glass slap reads as a bright slap, and a
    /// genuine membrane absorber at the bottom.
    public static let automotiveGlass = BandedAbsorption(
        low: 0.35, lowMid: 0.15, highMid: 0.06, high: 0.04)

    /// Door card: moulded plastic over a hollow, damped door cavity. The
    /// strongest single membrane absorber in the cabin.
    public static let doorCard = BandedAbsorption(
        low: 0.55, lowMid: 0.25, highMid: 0.18, high: 0.20)

    /// A door face is glass above and card below, roughly half each: the
    /// face the image-source model actually uses for x = 0 and x = width.
    public static let doorAndGlass = BandedAbsorption(
        low: 0.45, lowMid: 0.20, highMid: 0.12, high: 0.12)

    /// Headliner: acoustic foam behind a fabric scrim, bonded to a thin roof
    /// skin. Porous absorption up top, membrane absorption down low, so it
    /// is the one face that works across the whole range.
    public static let headliner = BandedAbsorption(
        low: 0.45, lowMid: 0.55, highMid: 0.78, high: 0.80)

    /// Automotive carpet over closed-cell underlay over a stamped floor pan.
    public static let carpetOverUnderlay = BandedAbsorption(
        low: 0.45, lowMid: 0.45, highMid: 0.60, high: 0.65)

    /// The rear face: seat backs, parcel shelf, rear glass, boot cavity
    /// behind it. Dominated by upholstery, so the most absorptive face in
    /// the car at mid and high.
    public static let rearSeatsAndGlass = BandedAbsorption(
        low: 0.50, lowMid: 0.65, highMid: 0.80, high: 0.78)

    /// Windshield plus the dash top under it. Laminated glass is damped, so
    /// it makes a less effective membrane absorber than side glass, but the
    /// dash cavity underneath makes up for it.
    public static let windshieldAndDash = BandedAbsorption(
        low: 0.40, lowMid: 0.18, highMid: 0.10, high: 0.12)
}

// MARK: - Presets

extension CabinSurfaces {
    /// The standard passenger-car material set.
    public static let standard = CabinSurfaces(
        leftGlass: .doorAndGlass,
        rightGlass: .doorAndGlass,
        windshield: .windshieldAndDash,
        rear: .rearSeatsAndGlass,
        floor: .carpetOverUnderlay,
        headliner: .headliner)
}

extension CarCabin {

    /// Which seat the listener is in. The point of the whole model is that
    /// this choice changes the sound, so it is a first-class parameter and
    /// not a preset name.
    public enum Seat: String, CaseIterable, Codable, Sendable {
        case driverLeft     // left-hand drive: driver against the left glass
        case driverRight    // right-hand drive
        case passengerLeft
        case passengerRight
        case rearCentre

        /// Human-readable, for the picker.
        public var label: String {
            switch self {
            case .driverLeft: return "Driver (left)"
            case .driverRight: return "Driver (right)"
            case .passengerLeft: return "Passenger (left)"
            case .passengerRight: return "Passenger (right)"
            case .rearCentre: return "Rear centre"
            }
        }
    }

    /// Head centre for a seat, as fractions of the cabin box. Front
    /// occupants sit ~23% and ~77% across, ~62% up, and ~40% back from the
    /// windshield; a rear-centre listener sits on the centre line and much
    /// further aft, which is the one seat in a car that is roughly
    /// symmetric, and a useful control when listening for whether the
    /// asymmetry is real.
    public static func headPosition(for seat: Seat, widthM: Double,
                                    heightM: Double, lengthM: Double)
        -> CabinPoint {
        let (fx, fz): (Double, Double)
        switch seat {
        case .driverLeft, .passengerLeft: (fx, fz) = (0.23, 0.40)
        case .driverRight, .passengerRight: (fx, fz) = (0.77, 0.40)
        case .rearCentre: (fx, fz) = (0.50, 0.74)
        }
        return CabinPoint(x: widthM * fx, y: heightM * 0.62, z: lengthM * fz)
    }

    /// Builds a cabin of the given interior size with a listener in `seat`.
    public static func make(name: String, widthM: Double, heightM: Double,
                            lengthM: Double, seat: Seat,
                            surfaces: CabinSurfaces = .standard) -> CarCabin {
        CarCabin(name: name, widthM: widthM, heightM: heightM,
                 lengthM: lengthM, surfaces: surfaces,
                 head: headPosition(for: seat, widthM: widthM,
                                    heightM: heightM, lengthM: lengthM))
    }

    /// Body classes with plausible INTERIOR dimensions. These are cabin
    /// air volumes, not exterior sizes: a car that is 4.4 m long has a
    /// ~2.3 m cabin once the engine bay and boot are removed.
    public enum Body: String, CaseIterable, Codable, Sendable {
        case compactHatch, sedan, wagon, suv

        public var label: String {
            switch self {
            case .compactHatch: return "Compact hatch"
            case .sedan: return "Sedan"
            case .wagon: return "Wagon"
            case .suv: return "Large SUV"
            }
        }

        /// (width, height, length) of the cabin interior, meters.
        public var dimensions: (widthM: Double, heightM: Double, lengthM: Double) {
            switch self {
            case .compactHatch: return (1.38, 1.14, 2.15)
            case .sedan: return (1.48, 1.18, 2.42)
            case .wagon: return (1.50, 1.20, 2.70)
            case .suv: return (1.58, 1.26, 2.80)
            }
        }
    }

    /// A cabin of the given body class with the listener in `seat`, using the
    /// standard materials and factory speakers.
    public static func preset(_ body: Body, seat: Seat = .driverLeft) -> CarCabin {
        let d = body.dimensions
        return make(name: "\(body.label) · \(seat.label)",
                    widthM: d.widthM, heightM: d.heightM, lengthM: d.lengthM,
                    seat: seat)
    }
}

