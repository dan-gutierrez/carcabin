import Foundation
import CarCabin

// Writes fixtures/cabins.json: the impulse responses of every generic cabin
// and seat at 48 kHz, and the octave-band levels the web version must agree
// with. Run with: swift run MakeFixtures

let sampleRate = 48_000.0
let durationSeconds = 0.25
let bandCentres = [125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0]

// Energy and level of `samples` around a centre frequency, measured with an
// FFT. `samples` is zero-padded to the next power of two; the band spans
// 1/sqrt(2) to sqrt(2) times the centre.
func bandLevelDB(_ samples: [Float], centre: Double) -> Double {
    var n = 1
    while n < samples.count { n <<= 1 }
    var re = [Double](repeating: 0, count: n)
    var im = [Double](repeating: 0, count: n)
    for i in 0..<samples.count {
        re[i] = Double(samples[i])
        im[i] = 0
    }
    // Iterative radix-2 FFT.
    var j = 0
    for i in 1..<n {
        var bit = n >> 1
        while j & bit != 0 {
            j ^= bit
            bit >>= 1
        }
        j ^= bit
        if i < j {
            re.swapAt(i, j)
            im.swapAt(i, j)
        }
    }
    var len = 2
    while len <= n {
        let ang = -2 * Double.pi / Double(len)
        let wRe = cos(ang), wIm = sin(ang)
        stride(from: 0, to: n, by: len).forEach { start in
            var uRe = 1.0, uIm = 0.0
            for k in 0..<(len / 2) {
                let a = start + k, b = a + len / 2
                let tRe = re[b] * uRe - im[b] * uIm
                let tIm = re[b] * uIm + im[b] * uRe
                re[b] = re[a] - tRe
                im[b] = im[a] - tIm
                re[a] += tRe
                im[a] += tIm
                let nextRe = uRe * wRe - uIm * wIm
                uIm = uRe * wIm + uIm * wRe
                uRe = nextRe
            }
        }
        len <<= 1
    }
    let lo = centre / (2.0).squareRoot()
    let hi = centre * (2.0).squareRoot()
    var energy = 0.0
    for k in 1..<(n / 2) {
        let f = Double(k) * sampleRate / Double(n)
        if f >= lo && f < hi {
            energy += re[k] * re[k] + im[k] * im[k]
        }
    }
    return 10 * log10(max(energy, 1e-30))
}

struct BandLevels: Codable {
    let centreHz: Double
    let ear: String
    let levelDB: Double
}

struct FixtureEntry: Codable {
    let body: String
    let seat: String
    let label: String
    let widthM: Double
    let heightM: Double
    let lengthM: Double
    let head: [Double]
    let left: [Float]
    let right: [Float]
    let directArrivalLeft: Double
    let directArrivalRight: Double
    let iacc: Double
    let bandLevels: [BandLevels]
}

struct FixtureFile: Codable {
    let sampleRate: Double
    let durationSeconds: Double
    let bandCentreHz: [Double]
    let toleranceDB: Double
    let entries: [FixtureEntry]
}

var entries: [FixtureEntry] = []
for body in CarCabin.Body.allCases {
    for seat in CarCabin.Seat.allCases {
        let cabin = CarCabin.preset(body, seat: seat)
        guard let ir = cabin.render(sampleRate: sampleRate,
                                    durationSeconds: durationSeconds) else {
            fatalError("render failed for \(body.rawValue) \(seat.rawValue)")
        }
        var levels: [BandLevels] = []
        for ear in ["left", "right"] {
            let samples = ear == "left" ? ir.left : ir.right
            for centre in bandCentres {
                levels.append(BandLevels(centreHz: centre, ear: ear,
                                         levelDB: bandLevelDB(samples, centre: centre)))
            }
        }
        entries.append(FixtureEntry(
            body: body.rawValue, seat: seat.rawValue, label: cabin.name,
            widthM: cabin.widthM, heightM: cabin.heightM, lengthM: cabin.lengthM,
            head: [cabin.head.x, cabin.head.y, cabin.head.z],
            left: ir.left, right: ir.right,
            directArrivalLeft: ir.directArrival.left,
            directArrivalRight: ir.directArrival.right,
            iacc: ir.interauralCrossCorrelation,
            bandLevels: levels))
    }
}

let file = FixtureFile(sampleRate: sampleRate, durationSeconds: durationSeconds,
                       bandCentreHz: bandCentres, toleranceDB: 0.5, entries: entries)
let encoder = JSONEncoder()
encoder.outputFormatting = [.sortedKeys]
let data = try encoder.encode(file)
let out = URL(fileURLWithPath: "fixtures/cabins.json")
try FileManager.default.createDirectory(at: out.deletingLastPathComponent(),
                                        withIntermediateDirectories: true)
try data.write(to: out)
print("wrote \(out.path) (\(entries.count) entries, \(data.count) bytes)")
