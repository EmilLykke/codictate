#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
swiftc src/bun/utils/keyboard/KeyListener.swift -o src/bun/utils/keyboard/KeyListener \
  -target arm64-apple-macosx14.0
swiftc src/bun/utils/audio/MicRecorder.swift \
  -o src/bun/utils/audio/MicRecorder \
  -target arm64-apple-macosx14.0 \
  -framework AVFoundation \
  -framework AudioToolbox \
  -framework CoreAudio

WINDOW_HELPER_PKG="native/CodictateWindowHelper"
WINDOW_HELPER_VENDOR_DIR="vendors/window-helper"
WINDOW_HELPER_VENDOR_BIN="$WINDOW_HELPER_VENDOR_DIR/CodictateWindowHelper"

mkdir -p "$WINDOW_HELPER_VENDOR_DIR"
swift build -c release --package-path "$WINDOW_HELPER_PKG"
WINDOW_HELPER_BIN_DIR="$(swift build -c release --show-bin-path --package-path "$WINDOW_HELPER_PKG")"
cp "$WINDOW_HELPER_BIN_DIR/CodictateWindowHelper" "$WINDOW_HELPER_VENDOR_BIN"
chmod +x "$WINDOW_HELPER_VENDOR_BIN"

# Keep the vendored Observer helper fresh during normal dev/start flows.
OBSERVER_PKG="native/CodictateObserverHelper"
OBSERVER_VENDOR_DIR="vendors/observer"
OBSERVER_VENDOR_BIN="$OBSERVER_VENDOR_DIR/CodictateObserverHelper"

mkdir -p "$OBSERVER_VENDOR_DIR"
swift build -c release --package-path "$OBSERVER_PKG"
OBSERVER_BIN_DIR="$(swift build -c release --show-bin-path --package-path "$OBSERVER_PKG")"
cp "$OBSERVER_BIN_DIR/CodictateObserverHelper" "$OBSERVER_VENDOR_BIN"
chmod +x "$OBSERVER_VENDOR_BIN"

# Keep the vendored Parakeet helper fresh during normal dev/start flows.
# `electrobun` copies from `vendors/parakeet/CodictateParakeetHelperDev`, so relying
# only on `scripts/pre-build.ts` leaves a stale helper in the app bundle.
# Vendored under the dev name and renamed per channel when bundled
# (MACOS_PARAKEET_HELPER_NAMES in src/shared/binary-manifest.ts). macOS only; Windows
# keeps one name.
PARAKEET_PKG="native/CodictateParakeetHelper"
PARAKEET_VENDOR_DIR="vendors/parakeet"
PARAKEET_VENDOR_BIN="$PARAKEET_VENDOR_DIR/CodictateParakeetHelperDev"

mkdir -p "$PARAKEET_VENDOR_DIR"
# The helper links parakeet.cpp (built from the pinned, patched source) and NeMo ITN
# (text-processing-rs) as static libraries that pre-build puts in Vendor/lib
# (PARAKEET_CPP_STATIC_LIBS in scripts/vendor-manifest.ts). Any missing: build them.
PARAKEET_LIB_DIR="$PARAKEET_PKG/Vendor/lib"
for lib in libtext_processing_rs.a libparakeet.a libggml.a libggml-base.a libggml-cpu.a libggml-blas.a libggml-metal.a; do
  if [[ ! -f "$PARAKEET_LIB_DIR/$lib" ]]; then
    echo "$lib missing; running pre-build (parakeet.cpp + text-processing-rs + Parakeet helper)…"
    bun scripts/pre-build.ts --parakeet-only
    break
  fi
done
swift build -c release --package-path "$PARAKEET_PKG"
PARAKEET_BIN_DIR="$(swift build -c release --show-bin-path --package-path "$PARAKEET_PKG")"
cp "$PARAKEET_BIN_DIR/CodictateParakeetHelper" "$PARAKEET_VENDOR_BIN"
chmod +x "$PARAKEET_VENDOR_BIN"
# The pre-rename vendored copy would run in stable's compile slot.
rm -f "$PARAKEET_VENDOR_DIR/CodictateParakeetHelper"

# File Transcription's AVFoundation audio extraction (docs/CLI.md).
MEDIA_HELPER_VENDOR_DIR="vendors/media-helper"
mkdir -p "$MEDIA_HELPER_VENDOR_DIR"
swiftc -swift-version 5 -O native/CodictateMediaHelper/main.swift \
  -o "$MEDIA_HELPER_VENDOR_DIR/CodictateMediaHelper" \
  -target arm64-apple-macosx13.0 \
  -framework AVFoundation \
  -framework CoreMedia
