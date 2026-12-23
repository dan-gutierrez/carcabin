// swift-tools-version:5.9
import PackageDescription

let package = Package(
    name: "CarCabin",
    platforms: [.macOS(.v14)],
    products: [
        .library(name: "CarCabin", targets: ["CarCabin"]),
        .executable(name: "MakeFixtures", targets: ["MakeFixtures"]),
    ],
    targets: [
        .target(name: "CarCabin"),
        .executableTarget(
            name: "MakeFixtures",
            dependencies: ["CarCabin"]
        ),
        .testTarget(name: "CarCabinTests", dependencies: ["CarCabin"]),
    ]
)
