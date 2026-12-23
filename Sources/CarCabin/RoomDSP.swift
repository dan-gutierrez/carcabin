import Foundation

// MARK: - Banded decay model

/// Frequency-banded reverberation times (seconds), measured from an impulse
/// response. Four coarse bands:
/// - `low`     : below 250 Hz
/// - `lowMid`  : 250 Hz to 1 kHz
/// - `highMid` : 1 kHz to 4 kHz
/// - `high`    : above 4 kHz
public struct BandedDecay: Codable, Equatable, Sendable {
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

    /// The single decay time reported for the whole band: the mean of the
    /// two mid bands.
    public var midMean: Double { (lowMid + highMid) / 2 }
}

// MARK: - Room DSP (pure functions)

/// Offline analysis for impulse responses: band filters, noise-floor
/// truncation, and decay times (Schroeder backward integration with a T20
/// line fit), broadband and banded.
///
/// Everything operates on plain `[Float]`.
public enum RoomDSP {

    /// Band-split corner frequencies (Hz) for `bandedDecay`.
    public static let bandLowCutoff = 250.0
    public static let bandMidCutoff = 1_000.0
    public static let bandHighCutoff = 4_000.0

    // MARK: Decay analysis (Schroeder + T20)

    /// Broadband decay statistics from an impulse response.
    public struct DecayStats: Equatable, Sendable {
        /// T20-extrapolated reverberation time, clamped 0.1...3.0 s.
        public let rt60: Double
        /// r² of the −5...−25 dB line fit (1 = perfectly exponential).
        public let r2: Double
        /// How far (dB, positive) the energy-decay curve has fallen three
        /// quarters of the way through the IR, a dynamic-range check.
        public let rangeDB: Double
    }

    /// Schroeder backward integration and T20 line fit over the whole band.
    /// Returns nil when the IR never decays through −25 dB (too short, too
    /// noisy, or not a decay at all).
    public static func decayStats(
        impulseResponse: [Float], sampleRate: Double
    ) -> DecayStats? {
        guard sampleRate > 0 else { return nil }
        guard let dB = schroederDB(impulseResponse) else { return nil }
        guard let fit = t20Fit(schroederDB: dB, dt: 1 / sampleRate) else { return nil }
        let rangeDB = -dB[(dB.count * 3) / 4]
        return DecayStats(rt60: fit.rt60, r2: fit.r2, rangeDB: rangeDB)
    }

    /// Frequency-banded decay times from an impulse response: the IR is
    /// band-split with 4th-order Butterworth filters (cascaded biquads) at
    /// 250 Hz / 1 kHz / 4 kHz, and each band gets the same Schroeder + T20
    /// treatment as the broadband estimate.
    ///
    /// A band that never falls the 25 dB an honest T20 fit needs is filled
    /// from the broadband `decayStats.rt60`, or, if the broadband fit also
    /// fails, from the nearest band that did. Returns nil only when nothing
    /// decays honestly.
    public static func bandedDecay(
        impulseResponse ir: [Float], sampleRate: Double
    ) -> BandedDecay? {
        // The high band needs real content above 4 kHz to mean anything.
        guard sampleRate > 2.25 * bandHighCutoff, !ir.isEmpty else { return nil }
        let dt = 1 / sampleRate

        func bandRT(_ band: [Float]) -> Double? {
            guard let dB = schroederDB(band),
                  let fit = t20Fit(schroederDB: dB, dt: dt) else { return nil }
            return fit.rt60
        }

        let low = butterworthLowpass(ir, cutoff: bandLowCutoff, sampleRate: sampleRate)
        let lowMid = butterworthLowpass(
            butterworthHighpass(ir, cutoff: bandLowCutoff, sampleRate: sampleRate),
            cutoff: bandMidCutoff, sampleRate: sampleRate)
        let highMid = butterworthLowpass(
            butterworthHighpass(ir, cutoff: bandMidCutoff, sampleRate: sampleRate),
            cutoff: bandHighCutoff, sampleRate: sampleRate)
        let high = butterworthHighpass(ir, cutoff: bandHighCutoff, sampleRate: sampleRate)

        // Per-band fits; any of these may be nil for a dead band.
        let fits: [Double?] = [bandRT(low), bandRT(lowMid), bandRT(highMid), bandRT(high)]

        // Broadband anchor for dead bands. If even this fails, there is no
        // honest decay anywhere and the profile is meaningless.
        let broadband = decayStats(impulseResponse: ir, sampleRate: sampleRate)?.rt60
        guard broadband != nil || fits.contains(where: { $0 != nil }) else { return nil }

        // Fill a dead band from the broadband estimate, or (if that is also
        // missing) the closest band that did survive.
        func filled(_ i: Int) -> Double {
            if let v = fits[i] { return v }
            if let bb = broadband { return bb }
            var nearest: Double = 0
            var bestDist = Int.max
            for j in fits.indices where fits[j] != nil {
                let d = abs(j - i)
                if d < bestDist { bestDist = d; nearest = fits[j]! }
            }
            return nearest
        }

        return BandedDecay(low: filled(0), lowMid: filled(1),
                           highMid: filled(2), high: filled(3))
    }

    /// Schroeder energy-decay curve in dB: E(t) = Σ_{τ ≥ t} h²(τ), rendered
    /// as 10·log10(E(t)/E(0)). Monotonically non-increasing from 0 dB.
    /// Returns nil for silent input.
    public static func schroederDB(_ h: [Float]) -> [Double]? {
        guard !h.isEmpty else { return nil }
        var energy = [Double](repeating: 0, count: h.count)
        var acc = 0.0
        for i in stride(from: h.count - 1, through: 0, by: -1) {
            let s = Double(h[i])
            acc += s * s
            energy[i] = acc
        }
        guard acc > .ulpOfOne else { return nil }
        return energy.map { 10 * log10(max($0 / acc, 1e-12)) }
    }

    /// T20 line fit on a Schroeder curve: least squares over the −5...−25 dB
    /// segment, RT60 = 3 × the 20 dB fall time (60 / |slope|), clamped
    /// 0.1...3.0 s.
    static func t20Fit(
        schroederDB dB: [Double], dt: Double
    ) -> (rt60: Double, r2: Double)? {
        guard dt > 0, dB.count >= 16 else { return nil }
        guard let top = dB.firstIndex(where: { $0 <= -5 }) else { return nil }
        guard let bottom = (top..<dB.count).first(where: { dB[$0] <= -25 })
        else { return nil }
        let points = bottom - top + 1
        guard points >= 8 else { return nil }

        var sumX = 0.0, sumY = 0.0
        for i in top...bottom {
            sumX += Double(i - top) * dt
            sumY += dB[i]
        }
        let count = Double(points)
        let meanX = sumX / count
        let meanY = sumY / count
        var sxx = 0.0, sxy = 0.0, syy = 0.0
        for i in top...bottom {
            let dx = Double(i - top) * dt - meanX
            let dy = dB[i] - meanY
            sxx += dx * dx
            sxy += dx * dy
            syy += dy * dy
        }
        guard sxx > 0, syy > 0 else { return nil }
        let slope = sxy / sxx
        guard slope < 0 else { return nil }
        let r2 = (sxy * sxy) / (sxx * syy)
        return (rt60: min(max(60.0 / -slope, 0.1), 3.0), r2: r2)
    }

    // MARK: Butterworth band filters (cascaded RBJ biquads)

    /// 4th-order Butterworth low-pass: two cascaded biquads with the
    /// Butterworth Q pair (0.5412, 1.3066).
    public static func butterworthLowpass(
        _ x: [Float], cutoff: Double, sampleRate: Double
    ) -> [Float] {
        var y = Biquad.lowpass(cutoff: cutoff, sampleRate: sampleRate,
                               q: 0.54119610).apply(x)
        y = Biquad.lowpass(cutoff: cutoff, sampleRate: sampleRate,
                           q: 1.30656296).apply(y)
        return y
    }

    /// 4th-order Butterworth high-pass (same cascade).
    public static func butterworthHighpass(
        _ x: [Float], cutoff: Double, sampleRate: Double
    ) -> [Float] {
        var y = Biquad.highpass(cutoff: cutoff, sampleRate: sampleRate,
                                q: 0.54119610).apply(x)
        y = Biquad.highpass(cutoff: cutoff, sampleRate: sampleRate,
                            q: 1.30656296).apply(y)
        return y
    }

    /// One RBJ-cookbook biquad, run in Double (direct form II transposed)
    /// so long tails don't accumulate float error.
    struct Biquad {
        let b0, b1, b2, a1, a2: Double

        static func lowpass(cutoff: Double, sampleRate: Double, q: Double) -> Biquad {
            let w = 2 * Double.pi * min(cutoff, sampleRate * 0.49) / sampleRate
            let alpha = sin(w) / (2 * q)
            let cw = cos(w)
            let a0 = 1 + alpha
            return Biquad(b0: (1 - cw) / 2 / a0, b1: (1 - cw) / a0,
                          b2: (1 - cw) / 2 / a0,
                          a1: -2 * cw / a0, a2: (1 - alpha) / a0)
        }

        static func highpass(cutoff: Double, sampleRate: Double, q: Double) -> Biquad {
            let w = 2 * Double.pi * min(cutoff, sampleRate * 0.49) / sampleRate
            let alpha = sin(w) / (2 * q)
            let cw = cos(w)
            let a0 = 1 + alpha
            return Biquad(b0: (1 + cw) / 2 / a0, b1: -(1 + cw) / a0,
                          b2: (1 + cw) / 2 / a0,
                          a1: -2 * cw / a0, a2: (1 - alpha) / a0)
        }

        func apply(_ x: [Float]) -> [Float] {
            var out = [Float](repeating: 0, count: x.count)
            var z1 = 0.0, z2 = 0.0
            for i in 0..<x.count {
                let input = Double(x[i])
                let y = b0 * input + z1
                z1 = b1 * input - a1 * y + z2
                z2 = b2 * input - a2 * y
                out[i] = Float(y)
            }
            return out
        }
    }
}
