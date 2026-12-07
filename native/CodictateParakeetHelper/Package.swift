// swift-tools-version: 6.2

import PackageDescription

let package = Package(
  name: "CodictateParakeetHelper",
  platforms: [.macOS(.v14)],
  products: [
    .executable(name: "CodictateParakeetHelper", targets: ["CodictateParakeetHelper"]),
  ],
  targets: [
    // parakeet.cpp (the Parakeet Speech Engine), built from the pinned source with our patch
    // by `scripts/pre-build.ts`, which also builds text-processing-rs for CNemoTextProcessing.
    // Both are static libraries in `Vendor/lib`; their modulemaps name them.
    .systemLibrary(
      name: "CParakeet",
      path: "Sources/CParakeet"
    ),
    .systemLibrary(
      name: "CNemoTextProcessing",
      path: "Sources/CNemoTextProcessing"
    ),
    .executableTarget(
      name: "CodictateParakeetHelper",
      dependencies: [
        "CParakeet",
        "CNemoTextProcessing",
      ],
      linkerSettings: [
        // The modulemaps link the libraries; only the search path is extra.
        .unsafeFlags(["-LVendor/lib"]),
        .linkedFramework("AVFoundation"),
        .linkedFramework("CoreAudio"),
        .linkedFramework("AppKit"),
        .linkedFramework("ApplicationServices"),
      ]
    ),
  ]
)
