// Downloads/builds binaries and models that are too large to commit to git.
// Everything is cached in vendors/ (gitignored) so it only runs once.
//
// - MicRecorder:       built from Swift via `bun run build:native` (Core Audio capture + device list)
// - llama-completion:  downloaded prebuilt from the pinned upstream llama.cpp release
// - crispasr:          downloaded prebuilt from the pinned CrispASR release (the default ASR Harness)
// - parakeet.cpp:      macOS: built from the pinned source with our patch, giving the static
//                      libraries CodictateParakeetHelper links and `parakeet-cli` (ekko's ASR
//                      Harness); Windows: `parakeet-cli` downloaded from the pinned release
// - ggml-silero-v6.2.0.bin: Silero VAD weights crispasr loads on the `-nt --vad` path (ADR-0010)
// - CodictateParakeetHelper: Swift + parakeet.cpp (C API) + NeMo ITN (text-processing-rs static lib)
// - ggml-large-v3-turbo-q5_0.bin: Whisper multilingual model from Hugging Face
//
// Prebuilt vs source build rationale: docs/adr/0001-vendor-binary-sourcing.md
//
// Dev setup: brew install cmake, Xcode + swift for the Parakeet helper (macOS builds
// parakeet.cpp from source for it and for parakeet-cli).

import { availableParallelism } from "os";
import { join } from "path";
import { existsSync, mkdirSync, chmodSync, copyFileSync, rmSync, readdirSync, readFileSync, writeFileSync, realpathSync } from "fs";
import {
  LLAMA_VERSION,
  LLAMA_RELEASE_BASE,
  LLAMA_MACOS_ARM64_ARCHIVE,
  LLAMA_WINDOWS_ARCHIVE,
  LLAMA_MACOS_DYLIBS,
  LLAMA_WINDOWS_DLLS,
  CRISPASR_VERSION,
  CRISPASR_RELEASE_BASE,
  CRISPASR_MACOS_ARCHIVE,
  CRISPASR_WINDOWS_ARCHIVE,
  CRISPASR_MACOS_DYLIBS,
  CRISPASR_WINDOWS_DLLS,
  PARAKEET_CPP_VERSION,
  PARAKEET_CPP_COMMIT,
  PARAKEET_CPP_REPO,
  PARAKEET_CPP_RELEASE_BASE,
  PARAKEET_CPP_PATCHES,
  PARAKEET_CPP_MACOS_CMAKE_ARGS,
  PARAKEET_CPP_STATIC_LIBS,
  PARAKEET_CLI_WINDOWS_ARCHIVE,
  PARAKEET_CPP_LICENSE_FILE,
  SILERO_VAD,
  SILERO_VAD_VENDOR_DIR,
  type VendorArchive,
} from "./vendor-manifest";
import { SPEECH_MODELS, whisperModelDownloadUrl } from "../src/shared/speech-models";
import { MACOS_PARAKEET_HELPER_NAMES } from "../src/shared/binary-manifest";

const VENDORS_DIR = "./vendors";

// Holds the bundled Whisper Speech Model only. Nothing from whisper.cpp is built here any
// more: crispasr is the Whisper ASR Harness and ships as a verified prebuilt archive.
const WHISPER_DIR = join(VENDORS_DIR, "whisper");
const WINDOWS_DIR = join(VENDORS_DIR, "windows");
const WINDOWS_TRAY_ICON = join(WINDOWS_DIR, "TrayIcon.ico");
const WINDOWS_VC_RUNTIME_DIR = join(WINDOWS_DIR, "vc-runtime");
const WINDOWS_VC_RUNTIME_DLLS = [
  "msvcp140.dll",
  "msvcp140_1.dll",
  "vcruntime140.dll",
  "vcruntime140_1.dll",
];
// Upstream llama.cpp (https://github.com/ggml-org/llama.cpp), pinned by build tag.
// Downloaded prebuilt on macOS arm64 and Windows x64; source build remains the fallback
// for platforms the release does not cover.
//
// Codictate previously used the PrismML fork for GGML_TYPE_Q2_0 ternary weights
// (Ternary-Bonsai-1.7B-Q2_0). Nothing shipping loads Q2_0, since both formatter models are
// Q4_K_M (src/bun/platform/runtime.ts), and upstream now publishes `llama-completion`
// itself, so there is no reason to stay on the fork. Reintroducing a ternary model would
// mean revisiting docs/adr/0001-vendor-binary-sourcing.md.
const LLAMA_DIR = join(VENDORS_DIR, "llama");
const LLAMA_BINARY_NAME = process.platform === "win32" ? "llama-completion.exe" : "llama-completion";
const LLAMA_BINARY = join(LLAMA_DIR, LLAMA_BINARY_NAME);
const LLAMA_BUILD_STAMP = join(LLAMA_DIR, "build-stamp.txt");
const LLAMA_HAS_PREBUILT =
  (process.platform === "darwin" && process.arch === "arm64") ||
  (process.platform === "win32" && process.arch === "x64");
const LLAMA_BUILD_SIGNATURE = [
  `version=${LLAMA_VERSION}`,
  `platform=${process.platform}`,
  `arch=${process.arch}`,
  `source=${LLAMA_HAS_PREBUILT ? "prebuilt" : "cmake"}`,
  `shared=${LLAMA_HAS_PREBUILT ? "on" : "off"}`,
  `native=${process.platform === "win32" ? "off" : "default"}`,
  `metal=${process.platform === "darwin" ? "on" : "off"}`,
  `vulkan=${process.platform === "win32" ? "on" : "off"}`,
].join("\n");

// crispasr, the default ASR Harness (docs/adr/0002-asr-harness-abstraction.md).
// Prebuilt only: there is no source build path, and the macOS asset is a single
// arm64 binary plus libc2pa_c.dylib.
const CRISPASR_DIR = join(VENDORS_DIR, "crispasr");
const CRISPASR_BINARY_NAME = process.platform === "win32" ? "crispasr.exe" : "crispasr";
const CRISPASR_BINARY = join(CRISPASR_DIR, CRISPASR_BINARY_NAME);
const CRISPASR_BUILD_STAMP = join(CRISPASR_DIR, "build-stamp.txt");
const CRISPASR_BUILD_SIGNATURE = [
  `version=${CRISPASR_VERSION}`,
  `platform=${process.platform}`,
  `arch=${process.arch}`,
  `variant=${process.platform === "win32" ? "vulkan" : "macos-arm64"}`,
].join("\n");

// parakeet-cli, the ekko Speech Engine's ASR Harness (docs/adr/0002-asr-harness-abstraction.md).
// The binary ships alone: no dylibs or DLLs beside it. Windows downloads the pinned prebuilt;
// macOS builds it from source together with the Parakeet helper's static libraries
// (`vendorParakeetCppFromSource`).
const PARAKEET_CLI_DIR = join(VENDORS_DIR, "parakeet-cli");
const PARAKEET_CLI_BINARY_NAME = process.platform === "win32" ? "parakeet-cli.exe" : "parakeet-cli";
const PARAKEET_CLI_BINARY = join(PARAKEET_CLI_DIR, PARAKEET_CLI_BINARY_NAME);
const PARAKEET_CLI_BUILD_STAMP = join(PARAKEET_CLI_DIR, "build-stamp.txt");
const PARAKEET_CLI_BUILD_SIGNATURE = [
  `version=${PARAKEET_CPP_VERSION}`,
  `platform=${process.platform}`,
  `arch=${process.arch}`,
  `variant=win-cpu-x64`,
].join("\n");

const REPO_ROOT = join(import.meta.dir, "..");
const PARAKEET_PKG = join(REPO_ROOT, "native", "CodictateParakeetHelper");
/** The pinned parakeet.cpp checkout (with ggml as its submodule) and its cmake build tree. */
const PARAKEET_CPP_SRC_DIR = join(REPO_ROOT, "vendors", "parakeet.cpp");
const PARAKEET_CPP_BUILD_DIR = join(REPO_ROOT, "vendors", "parakeet.cpp-build");
const PARAKEET_HELPER_LIB_DIR = join(PARAKEET_PKG, "Vendor", "lib");
/**
 * The committed copy of the pinned C API header the helper compiles against
 * (`Sources/CParakeet`). Committed so the package indexes without a pre-build run;
 * pre-build fails when it no longer matches the pinned source.
 */
const PARAKEET_CAPI_HEADER = join(PARAKEET_PKG, "Sources", "CParakeet", "include", "parakeet_capi.h");
const PARAKEET_DIR = join(VENDORS_DIR, "parakeet");
/**
 * The Swift product is `CodictateParakeetHelper`; it is vendored under the dev name so a run from
 * the checkout never takes stable's Neural Engine compile slot. electrobun.config.ts renames it
 * per channel when it copies it into the bundle (MACOS_PARAKEET_HELPER_NAMES).
 */
const PARAKEET_BINARY = join(PARAKEET_DIR, MACOS_PARAKEET_HELPER_NAMES.dev);
/** Where the helper was vendored before the per-channel names; removed so nothing runs it. */
const LEGACY_PARAKEET_BINARY = join(PARAKEET_DIR, MACOS_PARAKEET_HELPER_NAMES.stable);
const MAC_ICON_COMPOSER_EXPORT = join(
  import.meta.dir,
  "..",
  "src",
  "assets",
  "images",
  "MacAppIconFlat.svg",
);
const MAC_LEGACY_DOC_ICON = join(
  import.meta.dir,
  "..",
  "src",
  "assets",
  "images",
  "MacDocIcon.png",
);
const WINDOWS_APP_ICON = join(
  import.meta.dir,
  "..",
  "src",
  "assets",
  "images",
  "MacDocIcon.ico",
);
const MAC_ICONSET_DIR = join(import.meta.dir, "..", "icon.iconset");
const MAC_ICONSET_SIZES = [
  { size: 16, scale: 1 },
  { size: 16, scale: 2 },
  { size: 32, scale: 1 },
  { size: 32, scale: 2 },
  { size: 128, scale: 1 },
  { size: 128, scale: 2 },
  { size: 256, scale: 1 },
  { size: 256, scale: 2 },
  { size: 512, scale: 1 },
  { size: 512, scale: 2 },
];

const OBSERVER_PKG = join(import.meta.dir, "..", "native", "CodictateObserverHelper");
const OBSERVER_DIR = join(VENDORS_DIR, "observer");
const OBSERVER_BINARY = join(OBSERVER_DIR, "CodictateObserverHelper");
const TEXT_PROCESSING_RS_DIR = join(import.meta.dir, "..", "vendors", "text-processing-rs");
// Pinned like every other vendored dependency: a clone of HEAD builds whatever upstream
// pushed last. v0.2.2 is the version the Parakeet helper has been linking.
const TEXT_PROCESSING_RS_TAG = "v0.2.2";
const TEXT_PROCESSING_RS_COMMIT = "34a9b62d64d95844d1916774054909fccee88f9a";
const NEMO_STATIC_LIB = join(
  PARAKEET_PKG,
  "Vendor",
  "lib",
  "libtext_processing_rs.a",
);

function resolveCargoExecutable(): string {
  const which = Bun.spawnSync(["/usr/bin/which", "cargo"], { stdout: "pipe" });
  if (which.exitCode === 0) {
    const p = which.stdout.toString().trim();
    if (p) return p;
  }
  const home = process.env.HOME;
  const fallback = home ? join(home, ".cargo", "bin", "cargo") : "";
  if (fallback && existsSync(fallback)) return fallback;
  throw new Error(
    "[pre-build] cargo not found. Install Rust: https://rustup.rs",
  );
}

function commandExists(command: string): boolean {
  const checker = process.platform === "win32" ? "where" : "which";
  return Bun.spawnSync([checker, command], { stdout: "pipe", stderr: "pipe" }).exitCode === 0;
}

function resolveWindowsMasmCompiler(): string | null {
  if (process.platform !== "win32") return null;

  const where = Bun.spawnSync(["where", "ml64.exe"], {
    stdout: "pipe",
    stderr: "pipe",
  });
  if (where.exitCode === 0) {
    const path = where.stdout.toString().split(/\r?\n/)[0]?.trim();
    if (path && existsSync(path)) return path;
  }

  const programFilesX86 = process.env["ProgramFiles(x86)"];
  const vswherePath = programFilesX86
    ? join(programFilesX86, "Microsoft Visual Studio", "Installer", "vswhere.exe")
    : null;
  if (!vswherePath || !existsSync(vswherePath)) return null;

  const result = Bun.spawnSync(
    [
      vswherePath,
      "-latest",
      "-products",
      "*",
      "-requires",
      "Microsoft.VisualStudio.Component.VC.Tools.x86.x64",
      "-find",
      "VC\\Tools\\MSVC\\**\\bin\\Hostx64\\x64\\ml64.exe",
    ],
    { stdout: "pipe", stderr: "pipe" },
  );
  if (result.exitCode !== 0) return null;

  const path = result.stdout.toString().split(/\r?\n/)[0]?.trim();
  return path && existsSync(path) ? path : null;
}

function windowsMasmCmakeArgs(): string[] {
  if (process.platform !== "win32") return [];
  const compiler = resolveWindowsMasmCompiler();
  if (!compiler) {
    throw new Error(
      "[pre-build] ml64.exe not found. Install the MSVC x64/x86 build tools including MASM, then reopen the terminal.",
    );
  }
  return [`-DCMAKE_ASM_COMPILER=${compiler}`];
}

function syncMacAppIconArtifacts() {
  if (process.platform !== "darwin") return;

  const sourceVector = existsSync(MAC_ICON_COMPOSER_EXPORT)
    ? MAC_ICON_COMPOSER_EXPORT
    : MAC_LEGACY_DOC_ICON;

  if (!existsSync(sourceVector)) {
    throw new Error("[pre-build] Missing macOS app icon source asset");
  }

  const tempSourcePng = join(import.meta.dir, "..", ".tmp", "mac-app-icon-source.png");
  mkdirSync(join(import.meta.dir, "..", ".tmp"), { recursive: true });
  const rasterize = Bun.spawnSync(
    ["sips", "-s", "format", "png", sourceVector, "--out", tempSourcePng],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  if (rasterize.exitCode !== 0 || !existsSync(tempSourcePng)) {
    throw new Error(`[pre-build] Failed rasterizing macOS app icon source: ${sourceVector}`);
  }

  const sourcePng = readFileSync(tempSourcePng);

  // Keep the legacy flat PNG in sync because Electrobun and the Windows packaging
  // path still refer to MacDocIcon.* while the canonical macOS source is a
  // borderless square icon that lets macOS apply its own outer treatment.
  if (
    (!existsSync(MAC_LEGACY_DOC_ICON) ||
      !readFileSync(MAC_LEGACY_DOC_ICON).equals(sourcePng))
  ) {
    writeFileSync(MAC_LEGACY_DOC_ICON, sourcePng);
    console.log("[pre-build] Synced macOS flat icon source -> MacDocIcon.png");
  }

  mkdirSync(MAC_ICONSET_DIR, { recursive: true });

  for (const { size, scale } of MAC_ICONSET_SIZES) {
    const px = size * scale;
    const label =
      scale === 1
        ? `icon_${size}x${size}.png`
        : `icon_${size}x${size}@2x.png`;
    const outPath = join(MAC_ICONSET_DIR, label);
    const result = Bun.spawnSync(
      ["sips", "-z", String(px), String(px), tempSourcePng, "--out", outPath],
      { stdio: ["ignore", "ignore", "pipe"] },
    );
    if (result.exitCode !== 0) {
      throw new Error(`[pre-build] Failed generating ${label} from ${sourceVector}`);
    }
  }

  console.log("[pre-build] Refreshed icon.iconset from the canonical flat macOS icon source");
}

function syncWindowsAppIconFromIconset() {
  const iconEntries = [
    { file: join(MAC_ICONSET_DIR, "icon_16x16.png"), size: 16 },
    { file: join(MAC_ICONSET_DIR, "icon_32x32.png"), size: 32 },
    { file: join(MAC_ICONSET_DIR, "icon_128x128.png"), size: 128 },
    { file: join(MAC_ICONSET_DIR, "icon_256x256.png"), size: 256 },
  ].filter(({ file }) => existsSync(file));

  if (iconEntries.length === 0) {
    throw new Error("[pre-build] Missing icon.iconset PNGs for Windows app icon generation");
  }

  const images = iconEntries.map(({ file, size }) => ({
    size,
    png: readFileSync(file),
  }));
  const headerSize = 6 + images.length * 16;
  const directory = Buffer.alloc(headerSize);
  directory.writeUInt16LE(0, 0);
  directory.writeUInt16LE(1, 2);
  directory.writeUInt16LE(images.length, 4);

  let dataOffset = headerSize;
  const chunks: Buffer[] = [];

  for (const [index, image] of images.entries()) {
    const entryOffset = 6 + index * 16;
    directory.writeUInt8(image.size >= 256 ? 0 : image.size, entryOffset);
    directory.writeUInt8(image.size >= 256 ? 0 : image.size, entryOffset + 1);
    directory.writeUInt8(0, entryOffset + 2);
    directory.writeUInt8(0, entryOffset + 3);
    directory.writeUInt16LE(1, entryOffset + 4);
    directory.writeUInt16LE(32, entryOffset + 6);
    directory.writeUInt32LE(image.png.length, entryOffset + 8);
    directory.writeUInt32LE(dataOffset, entryOffset + 12);
    chunks.push(image.png);
    dataOffset += image.png.length;
  }

  writeFileSync(WINDOWS_APP_ICON, Buffer.concat([directory, ...chunks]));
  console.log("[pre-build] Regenerated MacDocIcon.ico from icon.iconset");
}

/**
 * Download `url` to `destPath` and fail unless its sha256 matches `expectedSha256`.
 * Hashing happens in-process (Bun.CryptoHasher) so no shasum/certutil is needed.
 */
async function downloadAndVerify(
  url: string,
  destPath: string,
  expectedSha256: string,
  label: string,
): Promise<void> {
  console.log(`[pre-build] Downloading ${label}...`);
  const result = Bun.spawnSync(
    [
      "curl",
      "--location",
      "--fail",
      "--retry", "3",
      "--retry-delay", "5",
      "--connect-timeout", "30",
      "--max-time", "900",
      "--progress-bar",
      "--output", destPath,
      url,
    ],
    { stdio: ["ignore", "inherit", "inherit"] },
  );
  if (result.exitCode !== 0) {
    rmSync(destPath, { force: true });
    throw new Error(`[pre-build] Failed to download ${label} from ${url}`);
  }

  const hasher = new Bun.CryptoHasher("sha256");
  hasher.update(readFileSync(destPath));
  const actual = hasher.digest("hex");
  if (actual !== expectedSha256) {
    rmSync(destPath, { force: true });
    throw new Error(
      `[pre-build] sha256 mismatch for ${label}\n  expected ${expectedSha256}\n  actual   ${actual}`,
    );
  }
  console.log(`[pre-build] ${label} sha256 verified`);
}

/**
 * Download a pinned release archive and unpack it into a fresh directory.
 * `tar -xf` handles both .tar.gz and .zip (bsdtar ships with macOS and Windows 10+).
 */
async function fetchVendorArchive(
  releaseBase: string,
  archive: VendorArchive,
  workDir: string,
): Promise<string> {
  mkdirSync(workDir, { recursive: true });
  const archivePath = join(workDir, archive.asset);
  await downloadAndVerify(
    `${releaseBase}/${archive.asset}`,
    archivePath,
    archive.sha256,
    archive.asset,
  );

  const extractDir = join(workDir, "extract");
  mkdirSync(extractDir, { recursive: true });
  const untar = Bun.spawnSync(["tar", "-xf", archivePath, "-C", extractDir], {
    stdio: ["ignore", "inherit", "inherit"],
  });
  if (untar.exitCode !== 0) {
    throw new Error(`[pre-build] Failed to unpack ${archive.asset}`);
  }
  rmSync(archivePath, { force: true });

  return archive.stripPrefix ? join(extractDir, archive.stripPrefix) : extractDir;
}

/**
 * Copy `names` from `sourceDir` into `destDir`, resolving symlinks so the result
 * is plain files. The release archives link e.g. libllama.0.dylib to a versioned
 * file; post-build.ts signs each entry it finds by name, so plain files keep the
 * signing pass from touching the same binary twice through two paths.
 */
function copyVendorFiles(
  sourceDir: string,
  destDir: string,
  names: string[],
  label: string,
): void {
  mkdirSync(destDir, { recursive: true });
  for (const name of names) {
    const source = join(sourceDir, name);
    if (!existsSync(source)) {
      throw new Error(
        `[pre-build] ${label} archive is missing ${name}: the pinned release layout changed`,
      );
    }
    copyFileSync(realpathSync(source), join(destDir, name));
  }
}

async function vendorLlamaBinaries() {
  if (
    existsSync(LLAMA_BINARY) &&
    existsSync(LLAMA_BUILD_STAMP) &&
    readFileSync(LLAMA_BUILD_STAMP, "utf8") === LLAMA_BUILD_SIGNATURE
  ) {
    console.log("[pre-build] llama-completion already vendored, skipping");
    return;
  }

  if (LLAMA_HAS_PREBUILT) {
    await downloadLlamaPrebuilt();
    return;
  }

  console.log(
    `[pre-build] No prebuilt llama-completion for ${process.platform}-${process.arch}, building from source`,
  );
  await buildLlamaFromSource();
}

/** Fetch the pinned prebuilt llama-completion plus the shared libraries it loads at runtime. */
async function downloadLlamaPrebuilt() {
  rmSync(LLAMA_DIR, { recursive: true, force: true });
  const workDir = join(VENDORS_DIR, ".llama-download");
  rmSync(workDir, { recursive: true, force: true });

  try {
    const isMac = process.platform === "darwin";
    const sourceDir = await fetchVendorArchive(
      LLAMA_RELEASE_BASE,
      isMac ? LLAMA_MACOS_ARM64_ARCHIVE : LLAMA_WINDOWS_ARCHIVE,
      workDir,
    );
    copyVendorFiles(
      sourceDir,
      LLAMA_DIR,
      [
        LLAMA_BINARY_NAME,
        ...(isMac ? LLAMA_MACOS_DYLIBS : LLAMA_WINDOWS_DLLS),
      ],
      "llama-completion",
    );
    if (isMac) chmodSync(LLAMA_BINARY, 0o755);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }

  writeFileSync(LLAMA_BUILD_STAMP, LLAMA_BUILD_SIGNATURE);
  console.log(`[pre-build] llama-completion ${LLAMA_VERSION} vendored from the prebuilt release`);
}

/** Fetch the pinned prebuilt crispasr binary plus the libraries it loads at runtime. */
async function vendorCrispasrBinaries() {
  if (
    existsSync(CRISPASR_BINARY) &&
    existsSync(CRISPASR_BUILD_STAMP) &&
    readFileSync(CRISPASR_BUILD_STAMP, "utf8") === CRISPASR_BUILD_SIGNATURE
  ) {
    console.log("[pre-build] crispasr already vendored, skipping");
    return;
  }

  if (process.platform !== "darwin" && process.platform !== "win32") {
    console.log(
      `[pre-build] No crispasr asset for ${process.platform}, skipping (that platform has no ASR Harness and cannot transcribe)`,
    );
    return;
  }

  rmSync(CRISPASR_DIR, { recursive: true, force: true });
  const workDir = join(VENDORS_DIR, ".crispasr-download");
  rmSync(workDir, { recursive: true, force: true });

  try {
    const isMac = process.platform === "darwin";
    const sourceDir = await fetchVendorArchive(
      CRISPASR_RELEASE_BASE,
      isMac ? CRISPASR_MACOS_ARCHIVE : CRISPASR_WINDOWS_ARCHIVE,
      workDir,
    );
    copyVendorFiles(
      sourceDir,
      CRISPASR_DIR,
      [
        CRISPASR_BINARY_NAME,
        ...(isMac ? CRISPASR_MACOS_DYLIBS : CRISPASR_WINDOWS_DLLS),
      ],
      "crispasr",
    );
    if (isMac) chmodSync(CRISPASR_BINARY, 0o755);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }

  writeFileSync(CRISPASR_BUILD_STAMP, CRISPASR_BUILD_SIGNATURE);
  console.log(`[pre-build] crispasr ${CRISPASR_VERSION} vendored from the prebuilt release`);
}

/**
 * `parakeet-cli` and parakeet.cpp's licence: built from source on macOS (with the Parakeet
 * helper's static libraries, one build), downloaded from the pinned release on Windows.
 */
async function vendorParakeetCliBinaries() {
  if (process.platform === "darwin") {
    await vendorParakeetCppFromSource();
    return;
  }

  if (
    existsSync(PARAKEET_CLI_BINARY) &&
    existsSync(PARAKEET_CLI_BUILD_STAMP) &&
    readFileSync(PARAKEET_CLI_BUILD_STAMP, "utf8") === PARAKEET_CLI_BUILD_SIGNATURE
  ) {
    console.log("[pre-build] parakeet-cli already vendored, skipping");
    return;
  }

  if (process.platform !== "win32") {
    console.log(
      `[pre-build] No parakeet-cli asset for ${process.platform}, skipping (that platform cannot run ekko)`,
    );
    return;
  }

  rmSync(PARAKEET_CLI_DIR, { recursive: true, force: true });
  const workDir = join(VENDORS_DIR, ".parakeet-cli-download");
  rmSync(workDir, { recursive: true, force: true });

  try {
    const sourceDir = await fetchVendorArchive(
      PARAKEET_CPP_RELEASE_BASE,
      PARAKEET_CLI_WINDOWS_ARCHIVE,
      workDir,
    );
    copyVendorFiles(
      sourceDir,
      PARAKEET_CLI_DIR,
      [PARAKEET_CLI_BINARY_NAME, PARAKEET_CPP_LICENSE_FILE],
      "parakeet-cli",
    );
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }

  writeFileSync(PARAKEET_CLI_BUILD_STAMP, PARAKEET_CLI_BUILD_SIGNATURE);
  console.log(`[pre-build] parakeet-cli ${PARAKEET_CPP_VERSION} vendored from the prebuilt release`);
}

/** The commit a git checkout has at HEAD, or null when `dir` is not one. */
function gitHeadCommit(dir: string): string | null {
  const head = Bun.spawnSync(["git", "rev-parse", "HEAD"], {
    cwd: dir,
    stdout: "pipe",
    stderr: "ignore",
  });
  return head.exitCode === 0 ? head.stdout.toString().trim() : null;
}

function runOrThrow(argv: string[], what: string, cwd?: string): void {
  const result = Bun.spawnSync(argv, { cwd, stdio: ["ignore", "inherit", "inherit"] });
  if (result.exitCode !== 0) throw new Error(`[pre-build] ${what} failed`);
}

/**
 * What the macOS parakeet.cpp build depends on: the pin, the bytes of every patch, the cmake
 * arguments and the C API header. Any change rebuilds; an unchanged signature skips the build.
 */
function parakeetCppSourceBuildSignature(): string {
  return [
    `version=${PARAKEET_CPP_VERSION}`,
    `commit=${PARAKEET_CPP_COMMIT}`,
    `platform=${process.platform}`,
    `arch=${process.arch}`,
    "variant=macos-metal-arm64-source",
    ...PARAKEET_CPP_PATCHES.map(
      (patch) => `patch=${patch}@${sha256OfFile(join(REPO_ROOT, patch))}`,
    ),
    `cmake=${PARAKEET_CPP_MACOS_CMAKE_ARGS.join(" ")}`,
    `libs=${PARAKEET_CPP_STATIC_LIBS.join(",")}`,
  ].join("\n");
}

function parakeetCppOutputsPresent(): boolean {
  return (
    existsSync(PARAKEET_CLI_BINARY) &&
    existsSync(join(PARAKEET_CLI_DIR, PARAKEET_CPP_LICENSE_FILE)) &&
    PARAKEET_CPP_STATIC_LIBS.every((lib) => existsSync(join(PARAKEET_HELPER_LIB_DIR, lib)))
  );
}

/** Clone the pinned parakeet.cpp (replacing a checkout at any other commit) with its ggml submodule. */
function ensureParakeetCppCheckout(): void {
  if (
    existsSync(PARAKEET_CPP_SRC_DIR) &&
    gitHeadCommit(PARAKEET_CPP_SRC_DIR) !== PARAKEET_CPP_COMMIT
  ) {
    console.log(`[pre-build] parakeet.cpp checkout is not at ${PARAKEET_CPP_VERSION}, re-cloning`);
    rmSync(PARAKEET_CPP_SRC_DIR, { recursive: true, force: true });
    rmSync(PARAKEET_CPP_BUILD_DIR, { recursive: true, force: true });
  }
  if (!existsSync(join(PARAKEET_CPP_SRC_DIR, "CMakeLists.txt"))) {
    console.log(`[pre-build] Cloning parakeet.cpp ${PARAKEET_CPP_VERSION}...`);
    rmSync(PARAKEET_CPP_SRC_DIR, { recursive: true, force: true });
    runOrThrow(
      [
        "git", "clone", "--quiet", "--depth", "1",
        "--branch", PARAKEET_CPP_VERSION,
        PARAKEET_CPP_REPO, PARAKEET_CPP_SRC_DIR,
      ],
      "git clone parakeet.cpp",
    );
    // A tag can be moved upstream; the commit is what is pinned.
    if (gitHeadCommit(PARAKEET_CPP_SRC_DIR) !== PARAKEET_CPP_COMMIT) {
      throw new Error(
        `[pre-build] parakeet.cpp ${PARAKEET_CPP_VERSION} no longer points at ${PARAKEET_CPP_COMMIT}`,
      );
    }
  }
  // Only ggml: ced.cpp and voice-detect.cpp are switched off. The submodule is checked out at
  // the commit the pinned tag records, never a branch tip.
  runOrThrow(
    ["git", "submodule", "update", "--init", "--depth", "1", "third_party/ggml"],
    "git submodule update (parakeet.cpp ggml)",
    PARAKEET_CPP_SRC_DIR,
  );
}

/**
 * Apply each Codictate patch to the pinned sources. A reused checkout is reset first: it may
 * hold an older version of a patch at the same commit, which neither applies forward nor
 * reverses cleanly. The reset stays in the parakeet.cpp tree, which is all the patches touch:
 * the build directory is elsewhere, and the ggml submodule keeps upstream's own patches,
 * which cmake configure applies idempotently (`scripts/apply_ggml_patches.sh`).
 */
function applyParakeetCppPatches(): void {
  runOrThrow(
    ["git", "reset", "--hard", "--quiet", "--no-recurse-submodules"],
    "git reset (parakeet.cpp)",
    PARAKEET_CPP_SRC_DIR,
  );
  runOrThrow(["git", "clean", "-fdq"], "git clean (parakeet.cpp)", PARAKEET_CPP_SRC_DIR);
  for (const patch of PARAKEET_CPP_PATCHES) {
    const patchPath = join(REPO_ROOT, patch);
    runOrThrow(["git", "apply", patchPath], `git apply ${patch}`, PARAKEET_CPP_SRC_DIR);
    console.log(`[pre-build] Applied ${patch}`);
  }
}

/**
 * macOS: build the pinned, patched parakeet.cpp once and vendor both things made from it:
 * the static libraries CodictateParakeetHelper links (`Vendor/lib`, like text-processing-rs)
 * and `parakeet-cli` for ekko (`vendors/parakeet-cli/`, with the licence). Skipped while the
 * stamp matches and every output is in place. Needs git, cmake and Xcode.
 */
async function vendorParakeetCppFromSource() {
  const signature = parakeetCppSourceBuildSignature();
  if (
    parakeetCppOutputsPresent() &&
    existsSync(PARAKEET_CLI_BUILD_STAMP) &&
    readFileSync(PARAKEET_CLI_BUILD_STAMP, "utf8") === signature
  ) {
    console.log("[pre-build] parakeet.cpp (helper libraries + parakeet-cli) already built, skipping");
    return;
  }

  if (Bun.spawnSync(["cmake", "--version"], { stdout: "pipe" }).exitCode !== 0) {
    throw new Error("[pre-build] cmake not found. Install it with: brew install cmake");
  }

  ensureParakeetCppCheckout();
  applyParakeetCppPatches();

  const pinnedHeader = join(PARAKEET_CPP_SRC_DIR, "include", "parakeet_capi.h");
  if (!readFileSync(pinnedHeader).equals(readFileSync(PARAKEET_CAPI_HEADER))) {
    throw new Error(
      `[pre-build] ${PARAKEET_CAPI_HEADER} differs from parakeet.cpp ${PARAKEET_CPP_VERSION}'s include/parakeet_capi.h. ` +
        "Copy the pinned header over it and review the helper against the API change.",
    );
  }

  // The stamp goes last, so a failed build is retried in full next time.
  rmSync(PARAKEET_CLI_BUILD_STAMP, { force: true });

  console.log(`[pre-build] Configuring parakeet.cpp ${PARAKEET_CPP_VERSION} (Metal, static, patched)...`);
  runOrThrow(
    [
      "cmake",
      "-S", PARAKEET_CPP_SRC_DIR,
      "-B", PARAKEET_CPP_BUILD_DIR,
      "-G", "Unix Makefiles",
      ...PARAKEET_CPP_MACOS_CMAKE_ARGS,
    ],
    "cmake configure (parakeet.cpp)",
  );

  const jobs = String(Math.max(1, availableParallelism?.() ?? 4));
  console.log(`[pre-build] Building parakeet.cpp (${jobs} cores, a few minutes the first time)...`);
  runOrThrow(
    [
      "cmake", "--build", PARAKEET_CPP_BUILD_DIR,
      "--config", "Release",
      "--target", "parakeet", "parakeet-cli",
      "-j", jobs,
    ],
    "cmake build (parakeet.cpp)",
  );

  mkdirSync(PARAKEET_HELPER_LIB_DIR, { recursive: true });
  for (const lib of PARAKEET_CPP_STATIC_LIBS) {
    const built = findFileRecursively(PARAKEET_CPP_BUILD_DIR, lib);
    if (!built) {
      throw new Error(`[pre-build] ${lib} not found after the parakeet.cpp build`);
    }
    copyFileSync(built, join(PARAKEET_HELPER_LIB_DIR, lib));
  }

  const builtCli = join(PARAKEET_CPP_BUILD_DIR, "examples", "cli", "parakeet-cli");
  if (!parakeetVendoredBinaryLooksExecutable(builtCli)) {
    throw new Error(`[pre-build] parakeet-cli not built at ${builtCli}`);
  }
  rmSync(PARAKEET_CLI_DIR, { recursive: true, force: true });
  mkdirSync(PARAKEET_CLI_DIR, { recursive: true });
  copyFileSync(builtCli, PARAKEET_CLI_BINARY);
  chmodSync(PARAKEET_CLI_BINARY, 0o755);
  copyFileSync(
    join(PARAKEET_CPP_SRC_DIR, PARAKEET_CPP_LICENSE_FILE),
    join(PARAKEET_CLI_DIR, PARAKEET_CPP_LICENSE_FILE),
  );

  writeFileSync(PARAKEET_CLI_BUILD_STAMP, signature);
  console.log(
    `[pre-build] parakeet.cpp ${PARAKEET_CPP_VERSION} built from source: helper libraries in ${PARAKEET_HELPER_LIB_DIR}, parakeet-cli in ${PARAKEET_CLI_DIR}`,
  );
}

async function buildLlamaFromSource() {
  const cmakeCheck = Bun.spawnSync(["cmake", "--version"], { stdout: "pipe" });
  if (cmakeCheck.exitCode !== 0) {
    throw new Error(
      process.platform === "win32"
        ? "[pre-build] cmake not found. Install it and ensure `cmake` is on PATH."
        : "[pre-build] cmake not found. Install it with: brew install cmake",
    );
  }

  if (process.platform === "win32" && !commandExists("glslc")) {
    throw new Error(
      "[pre-build] Vulkan GPU build requires the Vulkan SDK shader compiler (`glslc`). Install the LunarG Vulkan SDK and reopen your terminal so `glslc` is on PATH.",
    );
  }

  mkdirSync(LLAMA_DIR, { recursive: true });

  const sourceUrl = `https://github.com/ggml-org/llama.cpp/archive/refs/tags/${LLAMA_VERSION}.tar.gz`;
  const tarPath = join(LLAMA_DIR, "llama-src.tar.gz");
  const srcDir = join(LLAMA_DIR, "llama-src");
  const buildDir = join(LLAMA_DIR, "llama-build");

  console.log(`[pre-build] Downloading llama.cpp ${LLAMA_VERSION} source...`);
  const response = await fetch(sourceUrl);
  if (!response.ok) {
    throw new Error(`[pre-build] Failed to download llama.cpp source (HTTP ${response.status})`);
  }
  await Bun.write(tarPath, response);

  mkdirSync(srcDir, { recursive: true });
  Bun.spawnSync(["tar", "-xf", tarPath, "-C", srcDir, "--strip-components=1"], {
    stdio: ["ignore", "inherit", "inherit"],
  });
  rmSync(tarPath, { force: true });

  console.log("[pre-build] Configuring llama-completion (static, release)...");
  // llama-completion lives under tools/completion/. LLAMA_BUILD_TOOLS must be
  // ON so the whole tools/ subtree is included. LLAMA_CURL=OFF avoids a system
  // curl dependency. (The deprecated tools/cli/ also exists but is not llama-completion.)
  const configureArgs: string[] = [
    "cmake",
    "-S", srcDir,
    "-B", buildDir,
    ...(process.platform === "win32" ? ["-A", "x64"] : []),
    ...windowsMasmCmakeArgs(),
    "-DCMAKE_BUILD_TYPE=Release",
    "-DBUILD_SHARED_LIBS=OFF",
    ...(process.platform === "win32" ? ["-DGGML_NATIVE=OFF"] : []),
    "-DLLAMA_BUILD_TESTS=OFF",
    "-DLLAMA_BUILD_EXAMPLES=OFF",
    "-DLLAMA_BUILD_TOOLS=ON",
    "-DLLAMA_BUILD_SERVER=OFF",
    "-DLLAMA_BUILD_COMMON=ON",
    "-DLLAMA_CURL=OFF",
    // Block cpp-httplib from auto-linking the system OpenSSL (Homebrew on macOS).
    // Otherwise the resulting binary depends on /opt/homebrew/opt/openssl@3/...
    // which fails to load inside the packaged .app (Team ID mismatch).
    "-DCMAKE_DISABLE_FIND_PACKAGE_OpenSSL=TRUE",
  ];
  if (process.platform === "darwin") {
    configureArgs.push("-DGGML_METAL=ON", "-DGGML_METAL_EMBED_LIBRARY=ON");
  } else if (process.platform === "win32") {
    configureArgs.push("-DGGML_VULKAN=ON");
  }

  const configure = Bun.spawnSync(configureArgs, {
    stdio: ["ignore", "inherit", "inherit"],
  });
  if (configure.exitCode !== 0) {
    rmSync(srcDir, { recursive: true, force: true });
    rmSync(buildDir, { recursive: true, force: true });
    throw new Error("[pre-build] cmake configure (llama.cpp) failed");
  }

  const jobs = String(Math.max(1, availableParallelism?.() ?? 4));

  console.log(
    `[pre-build] Building llama-completion (${jobs} cores, ~5-10 min first time)...`,
  );
  const buildArgs = ["cmake", "--build", buildDir, "--config", "Release"];
  if (process.platform !== "win32") {
    buildArgs.push("--target", "llama-completion", "-j", jobs);
  } else {
    buildArgs.push("--target", "llama-completion");
  }
  const build = Bun.spawnSync(buildArgs, {
    stdio: ["ignore", "inherit", "inherit"],
  });
  if (build.exitCode !== 0) {
    rmSync(srcDir, { recursive: true, force: true });
    rmSync(buildDir, { recursive: true, force: true });
    throw new Error("[pre-build] llama-completion build failed");
  }

  const cliPath = findFileRecursively(buildDir, LLAMA_BINARY_NAME);
  if (!cliPath) {
    rmSync(srcDir, { recursive: true, force: true });
    rmSync(buildDir, { recursive: true, force: true });
    throw new Error("[pre-build] llama-completion binary not found after build");
  }

  copyFileSync(cliPath, LLAMA_BINARY);
  if (process.platform !== "win32") {
    chmodSync(LLAMA_BINARY, 0o755);
  }
  writeFileSync(LLAMA_BUILD_STAMP, LLAMA_BUILD_SIGNATURE);
  console.log("[pre-build] llama-completion built and vendored successfully");

  rmSync(srcDir, { recursive: true, force: true });
  rmSync(buildDir, { recursive: true, force: true });
}

function ensureWindowsTrayIcon() {
  if (process.platform !== "win32") return;
  const sourcePng = join(import.meta.dir, "..", "src", "assets", "images", "MacTrayIcon.png");
  if (!existsSync(sourcePng)) return;

  const png = readFileSync(sourcePng);
  if (png.length < 24 || png.toString("ascii", 1, 4) !== "PNG") {
    throw new Error("[pre-build] Invalid tray icon PNG");
  }

  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  mkdirSync(WINDOWS_DIR, { recursive: true });

  const header = Buffer.alloc(6 + 16);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(1, 4);
  header.writeUInt8(width >= 256 ? 0 : width, 6);
  header.writeUInt8(height >= 256 ? 0 : height, 7);
  header.writeUInt8(0, 8);
  header.writeUInt8(0, 9);
  header.writeUInt16LE(1, 10);
  header.writeUInt16LE(32, 12);
  header.writeUInt32LE(png.length, 14);
  header.writeUInt32LE(22, 18);

  writeFileSync(WINDOWS_TRAY_ICON, Buffer.concat([header, png]));
}

function ensureWindowsVcRuntimeDlls() {
  if (process.platform !== "win32") return;

  const windir = process.env.WINDIR ?? process.env.SystemRoot;
  const redistDir = process.env.VCToolsRedistDir;
  mkdirSync(WINDOWS_VC_RUNTIME_DIR, { recursive: true });

  for (const dll of WINDOWS_VC_RUNTIME_DLLS) {
    const candidates = [
      ...(windir ? [join(windir, "System32", dll)] : []),
      ...(redistDir
        ? [
            join(redistDir, "x64", "Microsoft.VC143.CRT", dll),
            join(redistDir, "x64", "Microsoft.VC142.CRT", dll),
          ]
        : []),
    ];
    const source = candidates.find((candidate) => existsSync(candidate));
    if (!source) {
      throw new Error(
        `[pre-build] Missing ${dll}. Install Microsoft Visual C++ Redistributable or Visual Studio Build Tools.`,
      );
    }
    copyFileSync(source, join(WINDOWS_VC_RUNTIME_DIR, dll));
  }

  console.log("[pre-build] Windows VC runtime DLLs vendored successfully");
}

function findFileRecursively(root: string, fileName: string): string | null {
  const stack = [root];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) continue;
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const fullPath = join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (entry.isFile() && entry.name === fileName) {
        return fullPath;
      }
    }
  }
  return null;
}

function parakeetVendoredBinaryLooksExecutable(path: string): boolean {
  if (!existsSync(path)) return false;
  const ft = Bun.spawnSync(["file", "-b", path], { stdout: "pipe" });
  const desc = ft.stdout.toString();
  // `find` previously picked `…/CodictateParakeetHelper.dSYM/.../CodictateParakeetHelper`
  // (a dSYM companion) → ENOEXEC at runtime. Require a real Mach-O executable.
  return (
    desc.includes("Mach-O") &&
    desc.includes("executable") &&
    !desc.includes("dSYM")
  );
}

/** Build FluidInference/text-processing-rs (NeMo ITN FFI) and place the static lib where Swift links it. */
async function vendorNemoTextProcessingStaticLib() {
  const cargo = resolveCargoExecutable();
  const cargoVersion = Bun.spawnSync([cargo, "--version"], { stdout: "pipe" });
  if (cargoVersion.exitCode !== 0) {
    throw new Error("[pre-build] cargo exists but does not run — check Rust install");
  }

  mkdirSync(join(import.meta.dir, "..", "vendors"), { recursive: true });

  // A checkout at any other commit (including an older unpinned clone of HEAD) is replaced,
  // so every machine links the same ITN code.
  if (
    existsSync(TEXT_PROCESSING_RS_DIR) &&
    gitHeadCommit(TEXT_PROCESSING_RS_DIR) !== TEXT_PROCESSING_RS_COMMIT
  ) {
    console.log(
      `[pre-build] text-processing-rs is not at ${TEXT_PROCESSING_RS_TAG}, re-cloning`,
    );
    rmSync(TEXT_PROCESSING_RS_DIR, { recursive: true, force: true });
  }

  if (!existsSync(join(TEXT_PROCESSING_RS_DIR, "Cargo.toml"))) {
    console.log(
      `[pre-build] Cloning FluidInference/text-processing-rs ${TEXT_PROCESSING_RS_TAG} (NeMo inverse text normalization)…`,
    );
    const clone = Bun.spawnSync(
      [
        "git",
        "clone",
        "--depth",
        "1",
        "--branch",
        TEXT_PROCESSING_RS_TAG,
        "https://github.com/FluidInference/text-processing-rs.git",
        TEXT_PROCESSING_RS_DIR,
      ],
      { stdio: ["ignore", "inherit", "inherit"] },
    );
    if (clone.exitCode !== 0) {
      throw new Error("[pre-build] git clone text-processing-rs failed");
    }
    // A tag can be moved upstream; the commit is what is pinned.
    if (gitHeadCommit(TEXT_PROCESSING_RS_DIR) !== TEXT_PROCESSING_RS_COMMIT) {
      throw new Error(
        `[pre-build] text-processing-rs ${TEXT_PROCESSING_RS_TAG} no longer points at ${TEXT_PROCESSING_RS_COMMIT}`,
      );
    }
  }

  console.log(
    "[pre-build] Building text-processing-rs (host target, release, ffi) for Parakeet ITN…",
  );
  const cargoBuild = Bun.spawnSync(
    [cargo, "build", "--release", "--features", "ffi"],
    {
      cwd: TEXT_PROCESSING_RS_DIR,
      stdio: ["ignore", "inherit", "inherit"],
    },
  );
  if (cargoBuild.exitCode !== 0) {
    throw new Error("[pre-build] cargo build text-processing-rs failed");
  }

  const builtLib = join(
    TEXT_PROCESSING_RS_DIR,
    "target",
    "release",
    "libtext_processing_rs.a",
  );
  if (!existsSync(builtLib)) {
    throw new Error(`[pre-build] Expected static lib at ${builtLib}`);
  }

  mkdirSync(join(PARAKEET_PKG, "Vendor", "lib"), { recursive: true });
  Bun.spawnSync(["cp", "-f", builtLib, NEMO_STATIC_LIB]);
  console.log("[pre-build] NeMo ITN static library ready for CodictateParakeetHelper link step");
}

async function vendorParakeetHelper() {
  if (
    existsSync(PARAKEET_BINARY) &&
    !parakeetVendoredBinaryLooksExecutable(PARAKEET_BINARY)
  ) {
    console.log(
      "[pre-build] Replacing invalid CodictateParakeetHelper (not a Mach-O executable — often a dSYM stub)",
    );
    Bun.spawnSync(["rm", "-f", PARAKEET_BINARY]);
  }

  const swiftCheck = Bun.spawnSync(["xcrun", "--find", "swift"], {
    stdout: "pipe",
  });
  if (swiftCheck.exitCode !== 0) {
    throw new Error(
      "[pre-build] Swift toolchain not found. Install Xcode and run: xcode-select --install",
    );
  }

  if (!existsSync(join(PARAKEET_PKG, "Package.swift"))) {
    throw new Error(
      `[pre-build] Missing ${PARAKEET_PKG}/Package.swift — cannot build Parakeet helper`,
    );
  }

  await vendorNemoTextProcessingStaticLib();
  await vendorParakeetCppFromSource();

  console.log(
    "[pre-build] Building CodictateParakeetHelper (Swift + parakeet.cpp + NeMo ITN)...",
  );
  const build = Bun.spawnSync(["swift", "build", "-c", "release"], {
    cwd: PARAKEET_PKG,
    stdio: ["ignore", "inherit", "inherit"],
  });
  if (build.exitCode !== 0) {
    throw new Error("[pre-build] swift build CodictateParakeetHelper failed");
  }

  const binPathRes = Bun.spawnSync(
    ["swift", "build", "-c", "release", "--show-bin-path"],
    { cwd: PARAKEET_PKG, stdout: "pipe" },
  );
  if (binPathRes.exitCode !== 0) {
    throw new Error("[pre-build] swift --show-bin-path failed");
  }
  const releaseDir = binPathRes.stdout.toString().trim();
  const built = join(releaseDir, "CodictateParakeetHelper");

  if (!existsSync(built)) {
    throw new Error(
      `[pre-build] CodictateParakeetHelper not at ${built} (swift build layout changed?)`,
    );
  }

  const verify = Bun.spawnSync(["file", "-b", built], { stdout: "pipe" });
  const verifyDesc = verify.stdout.toString();
  if (!verifyDesc.includes("Mach-O") || !verifyDesc.includes("executable")) {
    throw new Error(
      `[pre-build] Expected Mach-O executable at ${built}, got: ${verifyDesc.trim()}`,
    );
  }

  mkdirSync(PARAKEET_DIR, { recursive: true });
  Bun.spawnSync(["cp", built, PARAKEET_BINARY]);
  chmodSync(PARAKEET_BINARY, 0o755);
  rmSync(LEGACY_PARAKEET_BINARY, { force: true });
  console.log(
    `[pre-build] CodictateParakeetHelper vendored successfully as ${PARAKEET_BINARY}`,
  );
}

async function vendorObserverHelper() {
  if (existsSync(OBSERVER_BINARY)) {
    console.log("[pre-build] CodictateObserverHelper already vendored, skipping");
    return;
  }

  mkdirSync(OBSERVER_DIR, { recursive: true });

  if (!existsSync(join(OBSERVER_PKG, "Package.swift"))) {
    throw new Error(
      `[pre-build] Missing ${OBSERVER_PKG}/Package.swift — cannot build observer helper`,
    );
  }

  console.log("[pre-build] Building CodictateObserverHelper…");
  const build = Bun.spawnSync(["swift", "build", "-c", "release"], {
    cwd: OBSERVER_PKG,
    stdio: ["ignore", "inherit", "inherit"],
  });

  if (build.exitCode !== 0) {
    throw new Error("[pre-build] CodictateObserverHelper Swift build failed");
  }

  const binPathRes = Bun.spawnSync(
    ["swift", "build", "-c", "release", "--show-bin-path"],
    { cwd: OBSERVER_PKG, stdout: "pipe" },
  );
  const releaseDir = binPathRes.stdout.toString().trim();
  const built = join(releaseDir, "CodictateObserverHelper");

  if (!existsSync(built)) {
    throw new Error(
      `[pre-build] CodictateObserverHelper not at ${built} (swift build layout changed?)`,
    );
  }

  Bun.spawnSync(["cp", built, OBSERVER_BINARY]);
  chmodSync(OBSERVER_BINARY, 0o755);
  console.log("[pre-build] CodictateObserverHelper vendored successfully");
}

const SILERO_VAD_DIR = join(VENDORS_DIR, SILERO_VAD_VENDOR_DIR);
const SILERO_VAD_PATH = join(SILERO_VAD_DIR, SILERO_VAD.name);

function sha256OfFile(path: string): string {
  const hasher = new Bun.CryptoHasher("sha256");
  hasher.update(readFileSync(path));
  return hasher.digest("hex");
}

/**
 * The Silero VAD weights crispasr loads with `--vad -vm` when a Whisper Speech Model keeps
 * `-nt` (Edda; ADR-0010). Shipped beside crispasr on every platform, so crispasr never fetches
 * them at runtime. Re-downloaded when the vendored copy does not match the pin.
 */
async function vendorSileroVad() {
  if (existsSync(SILERO_VAD_PATH) && sha256OfFile(SILERO_VAD_PATH) === SILERO_VAD.sha256) {
    console.log(`[pre-build] ${SILERO_VAD.name} already vendored, skipping`);
    return;
  }
  mkdirSync(SILERO_VAD_DIR, { recursive: true });
  await downloadAndVerify(SILERO_VAD.url, SILERO_VAD_PATH, SILERO_VAD.sha256, SILERO_VAD.name);
  console.log(`[pre-build] ${SILERO_VAD.name} vendored successfully`);
}

const MODEL_NAME = "ggml-large-v3-turbo-q5_0.bin";
const MODEL_PATH = join(WHISPER_DIR, MODEL_NAME);

async function vendorWhisperModel() {
  if (existsSync(MODEL_PATH)) {
    console.log(`[pre-build] ${MODEL_NAME} already vendored, skipping`);
    return;
  }

  // The catalog entry carries the pinned revision's sha256, so the bundled copy is checked
  // against the same bytes a user download of this Speech Model is.
  const sha256 = SPEECH_MODELS.find((model) => model.artifactName === MODEL_NAME)?.sha256;
  if (!sha256) {
    throw new Error(`[pre-build] No sha256 for ${MODEL_NAME} in src/shared/speech-models.ts`);
  }

  mkdirSync(WHISPER_DIR, { recursive: true });
  await downloadAndVerify(whisperModelDownloadUrl(MODEL_NAME), MODEL_PATH, sha256, MODEL_NAME);

  console.log(`[pre-build] ${MODEL_NAME} vendored successfully`);
}

// Single-target flags are handled before the per-platform branches, because those
// branches exit. Vendoring one binary must work the same on macOS and Windows:
// the binary manifest's remediation points users at `--crispasr-only` and
// `--parakeet-cli-only` on both.
if (process.argv.includes("--llama-only")) {
  await vendorLlamaBinaries();
  console.log("[pre-build] llama-completion ready");
  process.exit(0);
}

if (process.argv.includes("--crispasr-only")) {
  await vendorCrispasrBinaries();
  await vendorSileroVad();
  console.log("[pre-build] crispasr ready");
  process.exit(0);
}

if (process.argv.includes("--parakeet-cli-only")) {
  await vendorParakeetCliBinaries();
  console.log("[pre-build] parakeet-cli ready");
  process.exit(0);
}

if (process.argv.includes("--parakeet-only")) {
  if (process.platform !== "darwin") {
    console.error(
      "[pre-build] --parakeet-only is macOS only: CodictateParakeetHelper is a Swift package.",
    );
    process.exit(1);
  }
  await vendorParakeetHelper();
  console.log("[pre-build] Parakeet helper (+ parakeet.cpp, parakeet-cli, NeMo ITN) ready");
  process.exit(0);
}

if (process.platform === "win32") {
  ensureWindowsTrayIcon();
  ensureWindowsVcRuntimeDlls();
  syncWindowsAppIconFromIconset();
  await vendorLlamaBinaries();
  await vendorCrispasrBinaries();
  await vendorSileroVad();
  await vendorParakeetCliBinaries();
  await vendorWhisperModel();
  console.log("[pre-build] Windows dependencies ready");
  process.exit(0);
}

if (process.platform === "linux") {
  await vendorLlamaBinaries();
  // Prints the "no crispasr asset" skip rather than leaving a Linux build silently
  // without any ASR Harness now that the whisper.cpp source build is gone.
  await vendorCrispasrBinaries();
  await vendorSileroVad();
  await vendorParakeetCliBinaries();
  await vendorWhisperModel();
  console.log("[pre-build] Linux dependencies ready");
  process.exit(0);
}

if (process.platform !== "darwin") {
  console.warn(
    "[pre-build] unsupported platform, skipping",
  );
  process.exit(0);
}

syncMacAppIconArtifacts();
syncWindowsAppIconFromIconset();

await vendorLlamaBinaries();
await vendorCrispasrBinaries();
await vendorSileroVad();
await vendorParakeetCliBinaries();
await vendorParakeetHelper();
await vendorObserverHelper();
await vendorWhisperModel();

console.log("[pre-build] All dependencies ready");
