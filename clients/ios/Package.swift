// swift-tools-version: 5.9
import PackageDescription

// Run the host logic without an Apple SDK. The app and WebKit tests live in Muyu.xcodeproj.
let package = Package(
    name: "Muyu",
    targets: [
        .target(name: "Muyu", path: "Muyu/Host"),
        .testTarget(name: "MuyuTests", dependencies: ["Muyu"], path: "MuyuTests/Host"),
    ]
)
