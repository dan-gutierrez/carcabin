import Foundation

/// One band of a cabin's compensation curve: a peaking filter's centre
/// frequency, gain and Q.
public struct CabinEQBand: Codable, Equatable, Sendable {
    /// Biquad centre frequency, Hz.
    public var frequency: Double
    /// Peaking gain, dB. Negative = cut (the common case: cabins build bass).
    public var gainDB: Double
    /// Biquad Q.
    public var q: Double

    public init(frequency: Double, gainDB: Double, q: Double) {
        self.frequency = frequency
        self.gainDB = gainDB
        self.q = q
    }
}

extension CarCabin {

    // The curve is derived from the model rather than set by hand. A cabin
    // colours what its speakers play: bass builds (the box is too small to
    // lose energy down there) and the close side glass tilts the top. To
    // measure that coloration, the cabin's response is compared with the same
    // cabin in a near-anechoic box (every surface at 0.99 absorption), the
    // ratio at each probe frequency is the coloration, and a capped fraction
    // of its inverse becomes the correction. Gains are the same for both
    // channels: the stereo image comes from the cabin, not the curve.

    /// Probe frequencies, one per band: 100 / 500 / 2000 / 8000 Hz.
    public static let eqProbeHz: [Double] = [100, 500, 2000, 8000]

    /// A boost never exceeds +4 dB (a cabin suckout is mild), a cut never
    /// exceeds −6 dB (bass buildup is the big one). Correction strength is
    /// 60% of the measured coloration: a full inverse on a model-derived
    /// number is how "correction" becomes a new coloration.
    public static let eqMaxBoostDB = 4.0
    public static let eqMaxCutDB = 6.0
    public static let eqStrength = 0.6

    /// The compensation curve for this cabin at its listener position. Four
    /// bands, always: a cabin with nothing to correct returns four zero
    /// gains rather than an empty list. Gains under 0.25 dB are reported as
    /// zero.
    public func compensationEQ(sampleRate: Double = 48_000) -> [CabinEQBand] {
        guard let room = render(sampleRate: sampleRate),
              let flat = anechoicTwin.render(sampleRate: sampleRate)
        else {
            return Self.eqProbeHz.map {
                CabinEQBand(frequency: $0, gainDB: 0, q: 1)
            }
        }
        return Self.eqProbeHz.map { probe in
            // Both ears are summed before measuring: the EQ is stereo, so the
            // number it compensates is the pair's combined coloration.
            let colored = Self.probeMagnitude(room, hz: probe,
                                              sampleRate: sampleRate)
            let free = Self.probeMagnitude(flat, hz: probe,
                                           sampleRate: sampleRate)
            guard colored > 1e-9, free > 1e-9 else {
                return CabinEQBand(frequency: probe, gainDB: 0, q: 1)
            }
            let colorationDB = 20 * log10(colored / free)
            let gain = -colorationDB * Self.eqStrength
            let capped = min(max(gain, -Self.eqMaxCutDB), Self.eqMaxBoostDB)
            // Sub-0.25 dB corrections are reported as zero.
            return CabinEQBand(frequency: probe,
                               gainDB: abs(capped) < 0.25 ? 0 : capped,
                               q: 1.0)
        }
    }

    /// True when every band has zero gain.
    public static func eqIsIdentity(_ bands: [CabinEQBand]) -> Bool {
        bands.allSatisfy { $0.gainDB == 0 }
    }

    /// The same cabin with every surface at the model's maximum absorption,
    /// the reference the coloration measurement is taken against.
    private var anechoicTwin: CarCabin {
        var copy = self
        func flat() -> BandedAbsorption { BandedAbsorption(flat: 0.99) }
        copy.surfaces = CabinSurfaces(
            leftGlass: flat(),
            rightGlass: flat(),
            windshield: flat(),
            rear: flat(),
            floor: flat(),
            headliner: flat())
        return copy
    }

    /// Magnitude of the cabin's response at `hz`, both ears summed, measured
    /// with a Goertzel probe over the rendered IR. A DFT at a single bin,
    /// O(N) per probe, exact, and no FFT dependency for four bins.
    private static func probeMagnitude(_ ir: CabinImpulseResponse, hz: Double,
                                       sampleRate: Double) -> Double {
        func goertzel(_ h: [Float]) -> Double {
            let n = h.count
            let w = 2 * Double.pi * hz / sampleRate
            let coeff = 2 * cos(w)
            var (s0, s1, s2) = (0.0, 0.0, 0.0)
            for x in h {
                s0 = Double(x) + coeff * s1 - s2
                s2 = s1
                s1 = s0
            }
            return (s1 * s1 + s2 * s2 - coeff * s1 * s2).squareRoot()
                / Double(n)
        }
        return goertzel(ir.left) + goertzel(ir.right)
    }
}
