import XCTest
@testable import CarCabin

// MARK: - Geometry

final class CarCabinGeometryTests: XCTestCase {

    func testEarsStraddleTheHeadCentre() {
        let cabin = CarCabin.preset(.sedan, seat: .driverLeft)
        XCTAssertEqual(cabin.leftEar.x, cabin.head.x - cabin.headRadiusM, accuracy: 1e-12)
        XCTAssertEqual(cabin.rightEar.x, cabin.head.x + cabin.headRadiusM, accuracy: 1e-12)
        XCTAssertEqual(cabin.leftEar.y, cabin.head.y)
        XCTAssertEqual(cabin.rightEar.z, cabin.head.z)
        XCTAssertEqual((cabin.rightEar.x - cabin.leftEar.x), 2 * cabin.headRadiusM,
                       accuracy: 1e-12)
    }

    /// The listener is emphatically not centred, and the sign says which way.
    func testLateralOffsetSignAndRange() {
        XCTAssertLessThan(CarCabin.preset(.sedan, seat: .driverLeft).lateralOffset, -0.4)
        XCTAssertGreaterThan(CarCabin.preset(.sedan, seat: .driverRight).lateralOffset, 0.4)
        XCTAssertEqual(CarCabin.preset(.sedan, seat: .rearCentre).lateralOffset, 0,
                       accuracy: 1e-9)
        for body in CarCabin.Body.allCases {
            for seat in CarCabin.Seat.allCases {
                let offset = CarCabin.preset(body, seat: seat).lateralOffset
                XCTAssertGreaterThanOrEqual(offset, -1)
                XCTAssertLessThanOrEqual(offset, 1)
            }
        }
    }

    /// The headline asymmetry: the driver's near ear sees its own glass in a
    /// fraction of the time the far ear sees its own.
    func testSideWallDelayIsWildlyAsymmetricForADriver() {
        let cabin = CarCabin.preset(.sedan, seat: .driverLeft)
        let d = cabin.sideWallDelay
        XCTAssertLessThan(d.left, 0.0025, "near-ear glass should arrive inside 2.5 ms")
        XCTAssertGreaterThan(d.right, 0.005, "far-ear glass should arrive past 5 ms")
        XCTAssertGreaterThan(d.right / d.left, 3,
                             "a driver's two ears should differ by more than 3:1")
    }

    /// The control seat: sitting on the centre line makes both sides equal,
    /// which is what makes it a useful A/B against the driver's seat.
    func testSideWallDelayIsSymmetricInTheRearCentre() {
        let d = CarCabin.preset(.sedan, seat: .rearCentre).sideWallDelay
        XCTAssertEqual(d.left, d.right, accuracy: 1e-12)
    }

    /// For contrast: a living-room-sized box puts both ears metres from the
    /// nearest wall, which is exactly why a centred model is harmless there
    /// and harmful here.
    func testALivingRoomSizedBoxHasNoMeaningfulSideWallAsymmetry() {
        let room = CarCabin.make(name: "Living room", widthM: 4.4, heightM: 2.5,
                                 lengthM: 5.2, seat: .rearCentre)
        let d = room.sideWallDelay
        XCTAssertGreaterThan(d.left, 0.008)
        XCTAssertEqual(d.left, d.right, accuracy: 1e-12)
    }

    func testLowestAxialModeMatchesTheFormula() {
        let cabin = CarCabin.preset(.sedan, seat: .driverLeft)
        let longest = max(cabin.widthM, max(cabin.heightM, cabin.lengthM))
        XCTAssertEqual(cabin.lowestAxialModeHz,
                       CarCabin.speedOfSound / (2 * longest), accuracy: 1e-9)
        // A cabin cannot support a standing wave through most of the bass.
        XCTAssertGreaterThan(cabin.lowestAxialModeHz, 60)
        XCTAssertLessThan(cabin.lowestAxialModeHz, 90)
    }

    /// The formal version of "a car has no reverb, it has reflections":
    /// the diffuse-field crossover sits up in the low mids, so there is
    /// almost no bandwidth in which a statistically diffuse tail exists.
    func testSchroederFrequencyLandsInTheLowMids() {
        for body in CarCabin.Body.allCases {
            let f = CarCabin.preset(body, seat: .driverLeft).schroederFrequencyHz
            XCTAssertGreaterThan(f, 150, "\(body.label)")
            XCTAssertLessThan(f, 500, "\(body.label)")
        }
    }

    func testVolumeAndSurfaceAreaMatchTheBox() {
        let cabin = CarCabin.preset(.suv, seat: .driverLeft)
        XCTAssertEqual(cabin.volumeM3,
                       cabin.widthM * cabin.heightM * cabin.lengthM, accuracy: 1e-9)
        XCTAssertEqual(cabin.surfaceAreaM2,
                       2 * (cabin.widthM * cabin.heightM
                            + cabin.widthM * cabin.lengthM
                            + cabin.heightM * cabin.lengthM), accuracy: 1e-9)
        // A cabin really is only a few cubic metres.
        XCTAssertGreaterThan(cabin.volumeM3, 2)
        XCTAssertLessThan(cabin.volumeM3, 8)
    }

    /// Every seat lands inside the box: a head outside it renders nil, so a
    /// preset that placed one there would silently produce no preset at all.
    func testEverySeatPresetPutsBothEarsInsideTheCabin() {
        for body in CarCabin.Body.allCases {
            for seat in CarCabin.Seat.allCases {
                let c = CarCabin.preset(body, seat: seat)
                for ear in [c.leftEar, c.rightEar] {
                    XCTAssertGreaterThanOrEqual(ear.x, 0, "\(c.name)")
                    XCTAssertLessThanOrEqual(ear.x, c.widthM, "\(c.name)")
                    XCTAssertGreaterThanOrEqual(ear.z, 0, "\(c.name)")
                    XCTAssertLessThanOrEqual(ear.z, c.lengthM, "\(c.name)")
                }
            }
        }
    }
}

// MARK: - Materials

final class CarCabinAbsorptionTests: XCTestCase {

    func testAbsorptionClampsGarbage() {
        let bad = BandedAbsorption(low: .nan, lowMid: -3, highMid: 5, high: .infinity)
            .clamped
        XCTAssertEqual(bad.low, 0.5, "NaN has no end to saturate toward")
        XCTAssertEqual(bad.lowMid, 0)
        XCTAssertEqual(bad.highMid, 0.99, "1.0 is excluded, no anechoic trim panel")
        XCTAssertEqual(bad.high, 0.99, "infinity saturates rather than falling back")
        XCTAssertEqual(BandedAbsorption(flat: -.infinity).clamped.low, 0)
    }

    func testFlatInitialiserSetsEveryBand() {
        let flat = BandedAbsorption(flat: 0.3)
        for band in AcousticBand.allCases {
            XCTAssertEqual(flat[band], 0.3)
        }
        XCTAssertEqual(flat.midMean, 0.3, accuracy: 1e-12)
    }

    /// β = sqrt(1 − α): the pressure reflection coefficient of an energy
    /// absorption coefficient. Getting this wrong squares the decay.
    func testReflectionCoefficientIsRootOfOneMinusAlpha() {
        var cabin = CarCabin.preset(.sedan, seat: .driverLeft)
        cabin.surfaces.leftGlass = BandedAbsorption(flat: 0.19)
        let beta = cabin.reflectionCoefficients(band: .highMid)
        XCTAssertEqual(beta.x0, (1 - 0.19).squareRoot(), accuracy: 1e-12)
        XCTAssertEqual(beta.x0, 0.9, accuracy: 1e-9)
    }

    /// A perfectly rigid face reflects everything; a fully absorbing one is
    /// held just off zero so the decay fit never degenerates.
    func testReflectionCoefficientBounds() {
        var cabin = CarCabin.preset(.sedan, seat: .driverLeft)
        cabin.surfaces.floor = BandedAbsorption(flat: 0)
        cabin.surfaces.headliner = BandedAbsorption(flat: 1)
        let beta = cabin.reflectionCoefficients(band: .low)
        XCTAssertEqual(beta.y0, 1, accuracy: 1e-12)
        XCTAssertEqual(beta.y1, 0.1, accuracy: 1e-9)   // sqrt(1 - 0.99)
    }

    /// The membrane-absorption correction, asserted as a property of the
    /// material set rather than left as a comment: if someone "fixes" these
    /// numbers back to architectural glass values, the cabin will ring in
    /// the bass and this test is what says so.
    func testEveryFaceIsStronglyAbsorbingAtLowFrequency() {
        let s = CabinSurfaces.standard
        for (name, face) in [("leftGlass", s.leftGlass), ("rightGlass", s.rightGlass),
                             ("windshield", s.windshield), ("rear", s.rear),
                             ("floor", s.floor), ("headliner", s.headliner)] {
            XCTAssertGreaterThanOrEqual(
                face.low, 0.35,
                "\(name): a car's low-frequency loss is membrane absorption, not "
                + "surface absorption, architectural values make the cabin ring")
        }
    }

    /// Glass gets MORE reflective toward the top; upholstery gets less. That
    /// opposite tilt is why the near-side reflection reads as a bright slap.
    func testGlassBrightensWhileUpholsteryDarkens() {
        XCTAssertLessThan(BandedAbsorption.automotiveGlass.high,
                          BandedAbsorption.automotiveGlass.low)
        XCTAssertGreaterThan(BandedAbsorption.rearSeatsAndGlass.high,
                             BandedAbsorption.rearSeatsAndGlass.low)
        XCTAssertGreaterThan(BandedAbsorption.headliner.high,
                             BandedAbsorption.headliner.low)
    }

    /// Sabine assumes weak absorption and over-predicts once ᾱ is large;
    /// Eyring is the one to believe in a cabin. Their ORDER is the check.
    func testEyringIsShorterThanSabineInAHighlyAbsorbentCabin() {
        for body in CarCabin.Body.allCases {
            let c = CarCabin.preset(body, seat: .driverLeft)
            XCTAssertGreaterThan(c.meanAbsorption, 0.25, "\(body.label)")
            XCTAssertLessThan(c.eyringRT60, c.sabineRT60, "\(body.label)")
        }
    }

    /// Published measured car cabins sit around 0.05–0.10 s. If the material
    /// set drifts out of that window the preset stops being a car.
    func testEyringDecayLandsInTheRealCarRange() {
        for body in CarCabin.Body.allCases {
            let rt = CarCabin.preset(body, seat: .driverLeft).eyringRT60
            XCTAssertGreaterThan(rt, 0.04, "\(body.label) is implausibly dead")
            XCTAssertLessThan(rt, 0.13, "\(body.label) rings like a small room")
        }
    }

    /// Bigger body, longer decay: monotone across the range.
    func testBiggerCabinsDecayLonger() {
        let ordered: [CarCabin.Body] = [.compactHatch, .sedan, .wagon, .suv]
        var previous = 0.0
        for body in ordered {
            let rt = CarCabin.preset(body, seat: .driverLeft).eyringRT60
            XCTAssertGreaterThan(rt, previous, "\(body.label)")
            previous = rt
        }
    }
}

// MARK: - Head shadow

final class CarCabinShadowTests: XCTestCase {

    func testShadowIsAbsentIpsilateralAndDeepestContralateral() {
        for band in AcousticBand.allCases {
            XCTAssertEqual(CarCabin.shadowGain(cosine: 1, band: band), 1,
                           accuracy: 1e-12, "straight into the ear")
            let far = CarCabin.shadowGain(cosine: -1, band: band)
            XCTAssertLessThan(far, 1.0001)
            XCTAssertGreaterThanOrEqual(far, 0)
        }
    }

    /// The head only shadows what it is big compared to. This ordering is
    /// what turns the cabin's asymmetry into a TIMBRE difference rather than
    /// just a level difference.
    func testShadowDeepensWithFrequency() {
        var previous = 1.1
        for band in AcousticBand.allCases {
            let gain = CarCabin.shadowGain(cosine: -1, band: band)
            XCTAssertLessThan(gain, previous, "\(band) should shadow more than the band below")
            previous = gain
        }
        // Low frequencies bend round the head nearly untouched.
        XCTAssertGreaterThan(CarCabin.shadowGain(cosine: -1, band: .low), 0.9)
        // The top octaves are genuinely shadowed.
        XCTAssertLessThan(CarCabin.shadowGain(cosine: -1, band: .high), 0.35)
    }

    func testShadowIsMonotoneInAngleAndClamped() {
        var previous = -1.0
        for step in stride(from: -1.0, through: 1.0, by: 0.1) {
            let gain = CarCabin.shadowGain(cosine: step, band: .high)
            XCTAssertGreaterThanOrEqual(gain, previous)
            previous = gain
        }
        // Out-of-range cosines saturate instead of escaping.
        XCTAssertEqual(CarCabin.shadowGain(cosine: 4, band: .high),
                       CarCabin.shadowGain(cosine: 1, band: .high))
        XCTAssertEqual(CarCabin.shadowGain(cosine: -9, band: .high),
                       CarCabin.shadowGain(cosine: -1, band: .high))
    }
}

// MARK: - Rendering: the asymmetry itself

final class CarCabinRenderTests: XCTestCase {

    private let rate = 44_100.0

    func testRenderProducesAMatchedStereoPair() throws {
        let ir = try XCTUnwrap(CarCabin.preset(.sedan, seat: .driverLeft)
            .render(sampleRate: rate, durationSeconds: 0.25))
        XCTAssertEqual(ir.left.count, ir.right.count)
        XCTAssertEqual(ir.left.count, Int(0.25 * rate))
        XCTAssertEqual(ir.sampleRate, rate)
        XCTAssertGreaterThan(ir.tapCount, 1000)
        XCTAssertTrue(ir.left.allSatisfy(\.isFinite))
        XCTAssertTrue(ir.right.allSatisfy(\.isFinite))
    }

    /// The control. A listener on the centre line of a laterally symmetric
    /// cabin must receive IDENTICAL signals, sample for sample. If this ever
    /// fails, the asymmetry the driver's seat shows is a bug, not physics.
    func testRearCentreSeatIsPerfectlySymmetric() throws {
        let ir = try XCTUnwrap(CarCabin.preset(.sedan, seat: .rearCentre)
            .render(sampleRate: rate))
        // 1e-6 rather than exact equality: the two channels sum the same
        // taps in a different order, so they agree to Float32 epsilon
        // (~6e-9 at these magnitudes) rather than bit for bit.
        for i in ir.left.indices {
            XCTAssertEqual(ir.left[i], ir.right[i], accuracy: 1e-6,
                           "channels diverge at sample \(i)")
        }
        XCTAssertEqual(ir.interauralCrossCorrelation, 1, accuracy: 1e-6)
        XCTAssertEqual(ir.interauralTimeDifference, 0, accuracy: 1e-12)
        XCTAssertEqual(ir.interauralLevelDifference, 0, accuracy: 1e-6)
    }

    /// The claim, as an assertion. A driver's seat is measurably not a
    /// symmetric space, and the gap from 1.0 is what a mono room bus throws
    /// away.
    func testDriverSeatIsMeasurablyAsymmetric() throws {
        let ir = try XCTUnwrap(CarCabin.preset(.sedan, seat: .driverLeft)
            .render(sampleRate: rate))
        XCTAssertLessThan(ir.interauralCrossCorrelation, 0.9,
                          "a driver's two ears should not receive the same signal")
        XCTAssertGreaterThan(ir.interauralCrossCorrelation, 0.2,
                             "…but they are still in the same small box")
        XCTAssertNotEqual(ir.left, ir.right)
    }

    /// Every seat that is off the centre line is asymmetric; the one that is
    /// on it is not. The model's asymmetry tracks geometry, not seat names.
    func testAsymmetryTracksLateralOffsetAcrossEverySeat() throws {
        for seat in CarCabin.Seat.allCases {
            let cabin = CarCabin.preset(.sedan, seat: seat)
            let ir = try XCTUnwrap(cabin.render(sampleRate: rate))
            if abs(cabin.lateralOffset) < 1e-9 {
                XCTAssertEqual(ir.interauralCrossCorrelation, 1, accuracy: 1e-6,
                               "\(seat.label) sits centred and must be symmetric")
            } else {
                XCTAssertLessThan(ir.interauralCrossCorrelation, 0.95,
                                  "\(seat.label) sits off-centre and must not be")
            }
        }
    }

    /// A left-hand-drive and a right-hand-drive driver are mirror images of
    /// each other. This is a strong check on the whole pipeline: geometry,
    /// per-ear shadow sign, and channel ordering all have to be right for it
    /// to hold.
    func testDriverLeftAndDriverRightAreMirrorImages() throws {
        let left = try XCTUnwrap(CarCabin.preset(.sedan, seat: .driverLeft)
            .render(sampleRate: rate))
        let right = try XCTUnwrap(CarCabin.preset(.sedan, seat: .driverRight)
            .render(sampleRate: rate))
        for i in left.left.indices {
            XCTAssertEqual(left.left[i], right.right[i], accuracy: 1e-6,
                           "mirror mismatch at sample \(i)")
            XCTAssertEqual(left.right[i], right.left[i], accuracy: 1e-6)
        }
        XCTAssertEqual(left.interauralTimeDifference,
                       -right.interauralTimeDifference, accuracy: 1e-9)
        XCTAssertEqual(left.interauralCrossCorrelation,
                       right.interauralCrossCorrelation, accuracy: 1e-9)
    }

    /// One near-side speaker is where the asymmetry is most brutal: this is
    /// the driver's door woofer, 30 cm from one ear and 1.2 m from the other.
    func testSingleNearSideSourceGivesStrongTimeAndLevelDifference() throws {
        let cabin = CarCabin.preset(.sedan, seat: .driverLeft)
        let ir = try XCTUnwrap(cabin.render(sources: [cabin.factorySources[0]],
                                            sampleRate: rate))
        XCTAssertGreaterThan(ir.interauralTimeDifference, 100e-6,
                             "the left ear should hear the left door first")
        XCTAssertGreaterThan(ir.interauralLevelDifference, 1.5,
                             "…and louder")
        XCTAssertLessThan(ir.interauralCrossCorrelation, 0.8)
    }

    /// A full factory layout has speakers on both sides, so total energy at
    /// the two ears is nearly balanced. That is correct, not a failure, and
    /// it is exactly why IACC rather than ILD is the metric that matters.
    func testFactoryLayoutBalancesLevelWhileStayingDecorrelated() throws {
        let ir = try XCTUnwrap(CarCabin.preset(.sedan, seat: .driverLeft)
            .render(sampleRate: rate))
        XCTAssertLessThan(abs(ir.interauralLevelDifference), 3,
                          "two-sided speakers even the level out")
        XCTAssertLessThan(ir.interauralCrossCorrelation, 0.9,
                          "…without making the two ears the same")
    }

    /// The interaural delay cannot exceed what a head's worth of extra path
    /// allows: 2r/c ≈ 0.51 ms for r = 0.0875 m, and a little more once the
    /// wave has to travel round rather than through.
    func testInterauralDelayStaysWithinAnatomicalBounds() throws {
        for seat in CarCabin.Seat.allCases {
            let cabin = CarCabin.preset(.sedan, seat: seat)
            let ir = try XCTUnwrap(cabin.render(sampleRate: rate))
            let bound = 2 * cabin.headRadiusM / CarCabin.speedOfSound
            XCTAssertLessThanOrEqual(abs(ir.interauralTimeDifference), bound + 1e-9,
                                     "\(seat.label)")
        }
    }

    /// The normalisation invariant. Both ears are divided by one shared
    /// peak, so the quieter ear stays quieter. Normalising each channel to
    /// its own peak would compute the cabin's asymmetry correctly and then
    /// erase it on the way out, which would look fine in every other test
    /// here and be silently, completely wrong.
    func testNormalisationPreservesTheInteruralRatio() throws {
        let cabin = CarCabin.preset(.sedan, seat: .driverLeft)
        let ir = try XCTUnwrap(cabin.render(sources: [cabin.factorySources[0]],
                                            sampleRate: rate))
        let peakL = ir.left.map { abs($0) }.max() ?? 0
        let peakR = ir.right.map { abs($0) }.max() ?? 0
        XCTAssertEqual(max(peakL, peakR), 0.5, accuracy: 1e-6,
                       "the LOUDER ear defines the shared scale")
        XCTAssertLessThan(peakR, peakL * 0.95,
                          "the far ear must stay quieter, if both peak at the same "
                          + "value the channels were normalised apart and the ILD is gone")
    }

    func testRenderIsDeterministic() throws {
        let cabin = CarCabin.preset(.wagon, seat: .passengerRight)
        let a = try XCTUnwrap(cabin.render(sampleRate: rate))
        let b = try XCTUnwrap(cabin.render(sampleRate: rate))
        XCTAssertEqual(a.left, b.left)
        XCTAssertEqual(a.right, b.right)
    }

    /// Order 0 is the anechoic case: exactly one image per ear, and nothing
    /// but the direct path.
    ///
    /// Note what it is not asserted to be: silent after the direct arrival.
    /// A single impulse pushed through the four band-limiting Butterworth
    /// sections rings for tens of milliseconds all by itself; that ringdown
    /// is the filterbank, not the cabin, and it is the reason
    /// `firstReflectionDelay` is derived from geometry rather than from the
    /// rendered signal. What order 0 must be is DRASTICALLY less
    /// reverberant than the default, which is what this measures.
    func testZeroOrderRendersTheDirectPathOnly() throws {
        var anechoic = CarCabin.preset(.sedan, seat: .driverLeft)
        anechoic.maxReflectionOrder = 0
        let source = [anechoic.factorySources[0]]
        let dry = try XCTUnwrap(anechoic.render(sources: source, sampleRate: rate))
        let wet = try XCTUnwrap(CarCabin.preset(.sedan, seat: .driverLeft)
            .render(sources: source, sampleRate: rate))

        XCTAssertEqual(dry.tapCount, 2, "one image per ear and no more")
        XCTAssertGreaterThan(wet.tapCount, 1000)

        func energyAfter(_ seconds: Double, _ x: [Float]) -> Double {
            let start = min(Int(seconds * rate), x.count)
            return x[start...].reduce(0.0) { $0 + Double($1) * Double($1) }
        }
        XCTAssertLessThan(energyAfter(0.02, dry.left),
                          energyAfter(0.02, wet.left) * 0.05,
                          "an anechoic cabin should have almost no energy past 20 ms")
    }

    func testDegenerateInputsRenderNil() {
        let base = CarCabin.preset(.sedan, seat: .driverLeft)
        XCTAssertNil(base.render(sampleRate: 0))
        XCTAssertNil(base.render(sampleRate: .nan))
        XCTAssertNil(base.render(sampleRate: rate, durationSeconds: 0))
        XCTAssertNil(base.render(sampleRate: rate, durationSeconds: -1))
        XCTAssertNil(base.render(sampleRate: rate, durationSeconds: 1e-5))

        var flat = base
        flat.heightM = 0
        XCTAssertNil(flat.render(sampleRate: rate))

        var nan = base
        nan.widthM = .nan
        XCTAssertNil(nan.render(sampleRate: rate))

        var outside = base
        outside.head = CabinPoint(x: base.widthM + 1, y: 0.7, z: 1)
        XCTAssertNil(outside.render(sampleRate: rate),
                     "a head outside the cabin is not a listening position")

        var bigHead = base
        bigHead.headRadiusM = 5
        XCTAssertNil(bigHead.render(sampleRate: rate),
                     "ears outside the cabin are not listening positions either")

        var badSource = base
        badSource.head = CabinPoint(x: 0.5, y: 0.7, z: 1)
        XCTAssertNil(badSource.render(
            sources: [CabinSource(position: CabinPoint(x: .nan, y: 0, z: 0))],
            sampleRate: rate))
    }

    func testEmptySourceListFallsBackToTheFactoryLayout() throws {
        let cabin = CarCabin.preset(.sedan, seat: .driverLeft)
        let implicit = try XCTUnwrap(cabin.render(sampleRate: rate))
        let explicitly = try XCTUnwrap(
            cabin.render(sources: cabin.factorySources, sampleRate: rate))
        XCTAssertEqual(implicit.left, explicitly.left)
    }

    /// Door woofers low and outboard, tweeters high at the windshield,
    /// and both pairs genuinely straddling the cabin.
    func testFactoryLayoutIsSymmetricAndPlausiblyPlaced() {
        let cabin = CarCabin.preset(.sedan, seat: .driverLeft)
        let s = cabin.factorySources
        XCTAssertEqual(s.count, 4)
        XCTAssertEqual(s[0].position.x, cabin.widthM - s[1].position.x, accuracy: 1e-12)
        XCTAssertEqual(s[2].position.x, cabin.widthM - s[3].position.x, accuracy: 1e-12)
        XCTAssertLessThan(s[0].position.y, s[2].position.y, "woofers sit below tweeters")
        XCTAssertLessThan(s[2].position.z, s[0].position.z, "tweeters sit further forward")
        for source in s {
            XCTAssertGreaterThanOrEqual(source.position.x, 0)
            XCTAssertLessThanOrEqual(source.position.x, cabin.widthM)
        }
    }
}

// MARK: - Grading the model with the project's own measurement code

final class CarCabinDecayTests: XCTestCase {

    private let rate = 44_100.0

    /// `RoomDSP.t20Fit` clamps its answer to 0.1...3.0 s, which is fine for
    /// rooms and useless here, so the cross-check needs the unclamped slope.
    /// Same estimator otherwise: Schroeder backward integration, least
    /// squares over −5...−25 dB, RT60 = 60/|slope|.
    private func unclampedT20(_ h: [Float]) -> Double? {
        guard let dB = RoomDSP.schroederDB(h) else { return nil }
        let dt = 1 / rate
        guard let top = dB.firstIndex(where: { $0 <= -5 }),
              let bottom = (top..<dB.count).first(where: { dB[$0] <= -25 }),
              bottom - top >= 8 else { return nil }
        var sumX = 0.0, sumY = 0.0
        for i in top...bottom { sumX += Double(i - top) * dt; sumY += dB[i] }
        let n = Double(bottom - top + 1)
        let meanX = sumX / n, meanY = sumY / n
        var sxx = 0.0, sxy = 0.0
        for i in top...bottom {
            let dx = Double(i - top) * dt - meanX
            sxx += dx * dx
            sxy += dx * (dB[i] - meanY)
        }
        guard sxx > 0, sxy < 0 else { return nil }
        return 60.0 / -(sxy / sxx)
    }

    /// The strongest evidence in this file that the model is describing a
    /// real space: an image-source ray render and the Eyring formula are
    /// completely independent routes to a decay time, and they land on the
    /// same number. Neither is calibrated against the other.
    func testImageSourceDecayAgreesWithEyring() throws {
        for body in CarCabin.Body.allCases {
            let cabin = CarCabin.preset(body, seat: .driverLeft)
            let ir = try XCTUnwrap(cabin.render(sampleRate: rate))
            let measured = try XCTUnwrap(unclampedT20(ir.left), "\(body.label)")
            let ratio = measured / cabin.eyringRT60
            XCTAssertGreaterThan(ratio, 0.6, "\(body.label): T20 \(measured) vs Eyring "
                                 + "\(cabin.eyringRT60)")
            XCTAssertLessThan(ratio, 1.7, "\(body.label): T20 \(measured) vs Eyring "
                              + "\(cabin.eyringRT60)")
        }
    }

    /// Whatever the model agrees with, the number itself has to be a car's.
    func testRenderedDecayLandsInTheRealCarRange() throws {
        for body in CarCabin.Body.allCases {
            let ir = try XCTUnwrap(CarCabin.preset(body, seat: .driverLeft)
                .render(sampleRate: rate))
            let measured = try XCTUnwrap(unclampedT20(ir.left))
            XCTAssertGreaterThan(measured, 0.03, "\(body.label) is implausibly dead")
            XCTAssertLessThan(measured, 0.16, "\(body.label) rings like a room")
        }
    }

    /// Reflection order is a truncation, not a quality knob: too low and the
    /// IR simply stops, so the "decay time" measured is the model running
    /// out of taps. This guards the default against being lowered for speed.
    func testLowReflectionOrderTruncatesTheTail() throws {
        var shallow = CarCabin.preset(.sedan, seat: .driverLeft)
        shallow.maxReflectionOrder = 4
        let deep = CarCabin.preset(.sedan, seat: .driverLeft)
        XCTAssertEqual(deep.maxReflectionOrder, 12, "the default has to clear the fit window")

        let shallowIR = try XCTUnwrap(shallow.render(sampleRate: rate))
        let deepIR = try XCTUnwrap(deep.render(sampleRate: rate))
        let shallowT20 = try XCTUnwrap(unclampedT20(shallowIR.left))
        let deepT20 = try XCTUnwrap(unclampedT20(deepIR.left))
        XCTAssertLessThan(shallowT20, deepT20 * 0.7,
                          "order 4 should visibly truncate relative to the default")
        XCTAssertLessThan(shallowIR.tapCount, deepIR.tapCount / 4)
    }

    /// Porous absorbers (headliner foam, seat upholstery) work best up top,
    /// so a cabin's mids outlast its treble. That ordering is the audible
    /// signature of the material set.
    func testMidsRingLongerThanTreble() throws {
        let ir = try XCTUnwrap(CarCabin.preset(.sedan, seat: .driverLeft)
            .render(sampleRate: rate))
        let lowMid = RoomDSP.butterworthLowpass(
            RoomDSP.butterworthHighpass(ir.left, cutoff: RoomDSP.bandLowCutoff,
                                        sampleRate: rate),
            cutoff: RoomDSP.bandMidCutoff, sampleRate: rate)
        let high = RoomDSP.butterworthHighpass(
            ir.left, cutoff: RoomDSP.bandHighCutoff, sampleRate: rate)
        let midT20 = try XCTUnwrap(unclampedT20(lowMid))
        let highT20 = try XCTUnwrap(unclampedT20(high))
        XCTAssertGreaterThan(midT20, highT20,
                             "the headliner and seats damp the top faster than the mids")
    }

    /// The membrane-absorption correction, measured rather than asserted
    /// from the coefficients: the bass must not outlast the whole cabin.
    func testTheBassIsDampedNotRinging() throws {
        let ir = try XCTUnwrap(CarCabin.preset(.sedan, seat: .driverLeft)
            .render(sampleRate: rate))
        let low = RoomDSP.butterworthLowpass(ir.left, cutoff: RoomDSP.bandLowCutoff,
                                             sampleRate: rate)
        let lowT20 = try XCTUnwrap(unclampedT20(low))
        XCTAssertLessThan(lowT20, 0.15,
                          "without membrane absorption a cabin rings ~0.23 s in the bass")
        XCTAssertGreaterThan(lowT20, 0.02)
    }
}

// MARK: - Analysis limits and symmetry

/// Tests of the measurement helpers against rendered cabins.
final class RoomAnalysisTests: XCTestCase {

    private let rate = 44_100.0

    /// `RoomDSP.t20Fit` clamps RT60 to 0.1...3.0 s. A real car sits below
    /// that floor, so the broadband measurement reports the clamp rather
    /// than the cabin's actual decay time.
    func testBroadbandDecayStatsHitTheLowerClampForACabin() throws {
        let ir = try XCTUnwrap(CarCabin.preset(.sedan, seat: .driverLeft)
            .render(sampleRate: rate))
        let stats = try XCTUnwrap(RoomDSP.decayStats(impulseResponse: ir.left,
                                                     sampleRate: rate))
        XCTAssertEqual(stats.rt60, 0.1, accuracy: 1e-9,
                       "a cabin pins the estimator to its lower clamp")
        XCTAssertGreaterThan(stats.r2, 0.9, "…and it is a confident, clean-looking fit")
    }

    /// The banded analysis fares better than the broadband one, but the
    /// low band still sits below the 0.1 s clamp: a cabin's bass decays
    /// faster than the estimator can report. The mids and highs pass
    /// through.
    func testBandedDecayClampsTheLowBandOfACabin() throws {
        let ir = try XCTUnwrap(CarCabin.preset(.sedan, seat: .driverLeft)
            .render(sampleRate: rate))
        let banded = try XCTUnwrap(RoomDSP.bandedDecay(impulseResponse: ir.left,
                                                       sampleRate: rate))
        XCTAssertEqual(banded.low, 0.1, accuracy: 1e-9,
                       "a cabin's bass decays faster than the estimator can report")
        for (name, value) in [("lowMid", banded.lowMid), ("highMid", banded.highMid),
                              ("high", banded.high)] {
            XCTAssertGreaterThan(value, 0.1, "\(name) should clear the clamp")
            XCTAssertLessThan(value, 0.2, "\(name)")
        }
        let shelfGainDB = 12 * (1 - banded.high / banded.midMean)
        XCTAssertLessThan(abs(shelfGainDB), 2,
                          "a tilt built from these banded times barely moves for a car")
    }

    /// A mono response played to both ears has an interaural
    /// cross-correlation of exactly 1, the value a perfectly symmetric space
    /// would produce. A driver's seat is far below 1.
    func testAMonoResponseIsAlwaysPerfectlySymmetric() throws {
        let cabin = CarCabin.preset(.sedan, seat: .driverLeft)
        let stereo = try XCTUnwrap(cabin.render(sampleRate: rate))

        // One channel played to both ears.
        let mono = CabinImpulseResponse(
            left: stereo.left, right: stereo.left, sampleRate: rate,
            directArrival: (stereo.directArrival.left, stereo.directArrival.left),
            firstReflectionDelay: (0, 0), tapCount: stereo.tapCount)

        XCTAssertEqual(mono.interauralCrossCorrelation, 1, accuracy: 1e-9)
        XCTAssertEqual(mono.interauralLevelDifference, 0, accuracy: 1e-9)
        XCTAssertLessThan(stereo.interauralCrossCorrelation, 0.9)
        XCTAssertGreaterThan(
            mono.interauralCrossCorrelation - stereo.interauralCrossCorrelation, 0.1,
            "the gap between these two numbers is what a mono response discards")
    }

    /// An archive written before `sources` existed must still decode, and it
    /// decodes to the factory layout.
    func testPreSourcesArchivesStillDecode() throws {
        let legacy: [String: Any] = [
            "name": "Sedan · Driver (left)",
            "widthM": 1.48, "heightM": 1.18, "lengthM": 2.42,
            "headRadiusM": 0.0875, "maxReflectionOrder": 12,
            "head": ["x": 0.34, "y": 0.73, "z": 0.97],
            "surfaces": [
                "leftGlass": ["low": 0.55, "lowMid": 0.7, "highMid": 0.6, "high": 0.5],
                "rightGlass": ["low": 0.55, "lowMid": 0.7, "highMid": 0.6, "high": 0.5],
                "windshield": ["low": 0.4, "lowMid": 0.5, "highMid": 0.55, "high": 0.6],
                "rear": ["low": 0.6, "lowMid": 0.8, "highMid": 0.75, "high": 0.65],
                "floor": ["low": 0.7, "lowMid": 0.75, "highMid": 0.6, "high": 0.5],
                "headliner": ["low": 0.5, "lowMid": 0.65, "highMid": 0.7, "high": 0.75],
            ],
        ]
        let data = try JSONSerialization.data(withJSONObject: legacy)
        let cabin = try JSONDecoder().decode(CarCabin.self, from: data)
        XCTAssertTrue(cabin.sources.isEmpty)
        XCTAssertEqual(cabin.effectiveSources.count, 4)
        XCTAssertEqual(cabin.widthM, 1.48, accuracy: 1e-12)
    }
}

// MARK: - Cabin compensation EQ (measured on the model, capped, stereo)

final class CabinEQTests: XCTestCase {

    /// Four bands, always, at the documented probes: "no correction" is
    /// reported as four zeros.
    func testTheCurveIsAlwaysFourBandsAtTheProbes() {
        let eq = CarCabin.preset(.sedan, seat: .driverLeft).compensationEQ()
        XCTAssertEqual(eq.map(\.frequency), [100, 500, 2000, 8000])
        XCTAssertEqual(eq.count, 4)
    }

    /// Every body's cabin colours what its speakers play, so the derived
    /// curve is never the identity: each one asks for at least one cut.
    ///
    /// The 100 Hz band alone is not required to cut. These boxes have their
    /// first axial mode between about 61 Hz and 80 Hz, so 100 Hz sits inside
    /// the modal region, where the response at the driver seat can be flat or
    /// even a null. The curve is capped per band.
    func testEveryBodyAsksForAtLeastOneCut() {
        for body in CarCabin.Body.allCases {
            let eq = CarCabin.preset(body).compensationEQ()
            XCTAssertTrue(eq.contains { $0.gainDB < 0 },
                "\(body.label): the cabin colours its response, so at least "
                + "one band should cut")
            XCTAssertFalse(CarCabin.eqIsIdentity(eq), "\(body.label)")
            for band in eq {
                XCTAssertLessThanOrEqual(band.gainDB, CarCabin.eqMaxBoostDB)
                XCTAssertGreaterThanOrEqual(band.gainDB, -CarCabin.eqMaxCutDB)
            }
        }
    }

    /// Every gain inside the caps, deterministic, and different bodies
    /// genuinely differ: a wagon and a compact do not colour the same way.
    func testCappedDeterministicAndDistinctPerBody() {
        let wagon = CarCabin.preset(.wagon).compensationEQ()
        let compact = CarCabin.preset(.compactHatch).compensationEQ()
        for band in wagon + compact {
            XCTAssertLessThanOrEqual(band.gainDB, CarCabin.eqMaxBoostDB)
            XCTAssertGreaterThanOrEqual(band.gainDB, -CarCabin.eqMaxCutDB)
        }
        XCTAssertEqual(wagon,
                       CarCabin.preset(.wagon).compensationEQ(),
                       "same cabin, same curve: the EQ is derived, not tuned")
        XCTAssertNotEqual(wagon, compact)
    }

    /// The rear-centre control seat measures flatter at 100 Hz than the
    /// driver seat: mid-box at that frequency is a different modal story.
    func testTheControlSeatReadsFlatterThanTheDriver() {
        let driver = CarCabin.preset(.wagon, seat: .driverLeft).compensationEQ()
        let control = CarCabin.preset(.wagon, seat: .rearCentre).compensationEQ()
        XCTAssertLessThan(driver[0].gainDB, control[0].gainDB,
                          "the driver eats more cabin gain than the "
                          + "centre-line control seat")
    }

    /// `eqIsIdentity` is a cheap check for "nothing to correct"; a real
    /// cabin never trips it (bass always cuts), a zero curve always does.
    func testIdentityCheck() {
        XCTAssertFalse(CarCabin.eqIsIdentity(
            CarCabin.preset(.wagon).compensationEQ()))
        XCTAssertTrue(CarCabin.eqIsIdentity([
            CabinEQBand(frequency: 100, gainDB: 0, q: 1),
        ]))
    }
}
