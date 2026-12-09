# Codictate - Architecture

## What Codictate does

Codictate is a local-first dictation app. The user presses a global keyboard shortcut, speaks into their microphone, and the transcribed (and optionally formatted) text is pasted wherever the cursor is. Everything runs on-device - no cloud services, no accounts, no analytics.

Supported platforms: macOS (Apple Silicon, macOS 13+) and Windows (x64, Windows 10+).

## Tech stack

| Layer | Technology |
|-------|-----------|
| Desktop framework | Electrobun (NOT Electron) |
| Main process runtime | Bun |
| Frontend | React 19, Vite, Tailwind CSS v4 |
| Animation | Motion (Framer Motion) |
| Data fetching | @tanstack/react-query |
| Speech-to-text | Whisper (including the Danish Edda), Danish hviske and Cohere Transcribe (all three via the `crispasr` ASR Harness), Danish ekko (RyeAI's ekko-v1-tiny via the `parakeet-cli` ASR Harness) and Parakeet (NVIDIA's Parakeet V3 and FluidVoice's Fluid Speech Pro: parakeet.cpp with Codictate's mmap patch on macOS, parakeet-rs/ONNX on Windows, both via CodictateParakeetHelper) |
| Formatting | llama.cpp running Qwen2.5 3B / Qwen3 4B, or Apple Intelligence (macOS 26+) |
| Native helpers | Swift (macOS), Rust (Windows) |

## Quick reference

| Command | Purpose |
|---------|---------|
| `bun run start` | Dev mode (macOS) |
| `bun run dev:hmr` | Dev with HMR (macOS) |
| `bun run start:windows` | Dev mode (Windows) |
| `bun run lint:fix` | ESLint fix |
| `bun run tsc` | Type-check both tsconfigs |
| `bun run test` | Run the hermetic test suite |
| `bun run test:manual` | Run the network and Benchmark Run archive opt-in suites |
| `bun run check:native:windows-helper` | Rust helper fmt / check / clippy / test (Windows host) |
| `bun run build:native:cli` | Build the `codictate` command-line client (Rust, host target) |
| `bun run check:native:cli` | Client fmt / clippy / test |
| `bun run release --local -m "notes"` | Release Stable + Canary, Mac built locally, CI builds Windows (`docs/RELEASING.md`) |

`CODICTATE_DATA_ROOT=/abs/dir bun run start` (dev builds only, ignored on stable and canary) moves all app data, `Documents/Codictate` and the macOS command-line socket under that dir, for a fresh-install run; point the client at it with `CODICTATE_DATA_DIR=/abs/dir/codictate`.

## Tests and CI

`bun run test` is `bun test` with no arguments: it discovers every `*.test.ts` in the repo. Those are hermetic tests - no process spawn, network, user state or webview - which is what lets them run on any platform. Durable filesystem adapters may use committed fixtures and isolated temporary directories; they must clean up the latter.

Opt-in suites (`*.manual.ts`, outside `bun test` and CI): `docs/agents/manual-test-suites.md` lists each one, what it needs, and when you must run it. Read it after changing a download URL, the Speech Model list, the Benchmark Run archive, File Transcription, a Speech Engine Adapter, the crispasr argv or version, `parakeet-cli`, the `codictate` client, or the Punctuation Restorer.

Run one test file with `bun test ./path/to/file.test.ts`. The leading `./` is required: without it `bun test` reads the argument as a name filter, matches nothing, and runs nothing.

`.github/workflows/ci.yml` runs `test`, `lint` and `tsc` on every push to `main` and every pull request, and runs `check:native:windows-helper` (which includes `cargo test` for the Rust matchers) on a Windows runner. The opt-in suites are not in CI by design.

New tests go in a `*.test.ts` beside the module they cover. Default tests must be hermetic: pure functions are preferred; durable filesystem adapters may read committed fixtures and use isolated temporary fixtures that are removed after the suite. They may not spawn processes, access the network or webview, read user state, or mutate repository state.

## Project structure

```
src/
  bun/                          # Main process (Bun + Electrobun)
    index.ts                    # Entry point
    AppConfig/                  # Persistent app configuration
    command-line/               # The app side of the `codictate` command line: socket server, handlers (docs/CLI.md)
    command-line-install.ts     # Settings > Command Line: put `codictate` on PATH
    dictation/                  # The Batch Dictation pipeline (transcript -> Dictation Outcome), command-line Dictations
    file-transcription/         # The File Transcription queue, shared by the command line and the window
    window-file-transcriptions/ # The Transcribe page's side of the queue: file dialog, drop, results, History, Transcript Export
    platform/                   # Platform-specific code
      macos/                    #   macOS implementations
      windows/                  #   Windows implementations
      linux/                    #   Linux implementations (planned)
    setup-indicator-window.ts   # Recording indicator lifecycle
    setup-menu.ts               # App menu
    setup-recording.ts          # Dictation recording orchestration
    setup-tray.ts               # System tray
    setup-window.ts             # Main window
    utils/                      # Utilities (keyboard, audio, etc.)

  mainview/                     # React frontend (Vite-bundled)
    main.tsx                    # React entry
    App.tsx                     # Root component and routing
    index.css                   # Tailwind + theme tokens
    rpc.ts                      # Electrobun RPC bridge
    app-events.ts               # App-level event handling
    indicator/                  # Recording indicator webview
    components/
      Brand/                    # Branding (wordmark)
      Common/                   # Shared UI (Kbd, RecordingOrb, tooltips, etc.)
      Home/                     # Home screen
      Layout/                   # App layout shell
      MainContainer.tsx         # Main container component
      Onboarding/               # First-run onboarding
      Permissions/              # macOS permission prompts
      Settings/                 # Settings modal and sections

  shared/                       # Types and constants shared between bun and mainview
    types.ts                    # Core shared types
    platform.ts                 # Platform detection
    speech-models.ts            # Speech model definitions
    dictation-plan.ts           # Dictation Plan builder + shipped readiness (pure, no platform)
    settings-heal.ts            # Whole-object validation + the heal pass (pure, no platform)
    formatting-modes.ts         # Formatting mode definitions
    dictation-shortcut.ts       # Shortcut config types
    shortcut-options.ts         # Available shortcut options
    recording-duration-presets.ts
    transcription-languages.ts
    windows-helper-protocol.ts  # IPC protocol for Windows helper

native/
  CodictateWindowHelper/        # macOS: recording HUD (AppKit NSPanel)
  CodictateParakeetHelper/      # macOS: Parakeet ASR (parakeet.cpp, patched source build)
  CodictateObserverHelper/      # macOS: correction observer
  CodictateMediaHelper/         # macOS: AVFoundation audio/video decode for File Transcription
  CodictateWindowsHelper/       # Windows: keyboard hook + mic + indicator + Media Foundation decode (Rust)
  codictate-cli/                # macOS + Windows: the `codictate` command-line client (Rust)

scripts/
  pre-build.ts                  # Downloads vendor binaries (no Speech Model ships, ADR-0015)
  post-build.ts                 # App bundle patching + codesign
  vendor-manifest.ts            # Pinned vendor releases + the file lists shipped from them
  onnxruntime-bundle.ts         # ONNX Runtime files shipped from onnxruntime-node, and where the bundle needs them
  mirror-hviske.ts              # Maintainer-run: mirror the hviske GGUF weights
  mirror-edda.ts                # Maintainer-run: convert and mirror the Edda GGML weights
  mirror-ekko.ts                # Maintainer-run: mirror ekko-pnc and ekko-v1-tiny, byte copies
  release.sh                    # Version bump + tag push

entitlements/                   # Per-helper macOS entitlements plists (codesigning)

docs/
  INSTALL.md                    # User install guide
  FORMATTING.md                 # Formatting feature docs
  RELEASING.md                  # Maintainer release guide
  RECORDING_INDICATOR.md        # Recording HUD architecture
  MACOS_SIGNING_AND_NOTARIZATION.md
  HVISKE_MIRROR.md              # The published Danish hviske Mirror
  EDDA_MIRROR.md                # The Danish Edda Mirror (Codictate's own GGML conversion)
  EKKO_MIRROR.md                # The ekko Mirrors (ekko-pnc Punctuation Model, ekko-v1-tiny)
  AEROSPACE.md                  # AeroSpace window rule
  CLI.md                        # Contract of the `codictate` command line: commands, JSON, exit codes, wire protocol
    agents/                     # Agent reference, reached from this file
  adr/                          # Architecture decision records

vendors/                        # Pre-built vendor binaries (crispasr, llama-completion, etc.)
```

## Key architecture details

### Electrobun - not Electron

Electrobun uses the OS native webview instead of bundling Chromium. Import patterns:
- Main process: `import { ... } from "electrobun/bun"`
- Browser/webview: `import { ... } from "electrobun/view"`
- Bundled views loaded via `views://` URLs
- Views must be registered in `electrobun.config.ts`

Never reach for Electron APIs or patterns.

### App lifecycle

`exitOnLastWindowClosed: false` — closing the last window does not quit. The app lives in the system tray, so tray and menu code stay live with no window open.

### Recording indicator

A native floating HUD showing dictation state (ready / recording / transcribing). On macOS it's a Swift AppKit `NSPanel` (`CodictateWindowHelper`); on Windows it's a Win32 layered window inside `CodictateWindowsHelper` (Rust). Both communicate with the main Bun process over stdin/stdout JSON lines.

See `docs/RECORDING_INDICATOR.md` for full details.

### Speech engines

Whisper (with Edda), hviske and Cohere Transcribe run on the `crispasr` ASR Harness; ekko runs on `parakeet-cli`; Parakeet V3 and Fluid Speech Pro run in `CodictateParakeetHelper`. There is no fallback harness, and the Harness is never exposed to users. Compare Speech Engine IDs against their constants (`PARAKEET_ENGINE_ID`, `EKKO_ENGINE_ID`, `COHERE_ENGINE_ID`), never a re-typed literal. No ekko, hviske or Cohere Transcribe Dictation has run on Windows hardware: claim no Windows support for them until one has.

`docs/agents/speech-engines.md` has one section per Speech Engine: weights and Mirrors, Whisper decoding (timestamps vs `nt-vad`, VAD, prompt, language detection), Parakeet loading and Live Transcription, ekko slicing and warm-up, platform status. Read it before touching an engine adapter, a helper, a Harness argv, or a Speech Model's catalog entry.

### Dictation resolution - no runtime fallbacks

A Dictation never adapts to an unrunnable state; the state is kept runnable instead. Do not add a fallback when a Speech Model, a Speech Engine capability or a Native Helper is unavailable - refuse the settings write, heal the config when availability changes, and do not offer the option in the UI.

Every Speech Model, Speech Engine, Transcription Language and crispasr backend decision comes from `buildDictationPlan` in `src/shared/dictation-plan.ts`; the settings write check and the heal pass live in `src/shared/settings-heal.ts`. Read `docs/agents/dictation-resolution.md` before touching the plan, a blocked reason, the heal pass, readiness, or availability (`modelManager.isModelAvailable`, which only reads the disk).

### Microphone and Audio Ducking

The Microphone is the one deliberate fallback, and recording never touches the system default input. Read `docs/agents/microphone-and-audio-ducking.md` before changing microphone selection, a recorder or Audio Ducking.

### Command line (`codictate`)

A public command line for users, scripts, AI agents and other apps (Codiclens first): File Transcription, Dictation, status, Speech Models and Transcription Languages. The contract (commands, JSON events, exit codes, wire protocol, where the client lives) is `docs/CLI.md`; changing any of it is a breaking change for callers outside this repo. Why it is built this way: `docs/adr/0009-command-line-talks-to-the-running-app.md` (supersedes ADR-0008).

The Rust client holds no Codictate logic; everything runs in the app. Read `docs/agents/command-line.md` before changing the client, `src/bun/command-line/`, the File Transcription queue, Transcript Export, or file drop.

### Formatting pipeline

Raw transcription can be reformatted before pasting (e.g. turning spoken words into a structured email):
- **llama.cpp backend**: runs Qwen2.5 3B (~2 GB) or Qwen3 4B (~2.5 GB) locally via `llama-completion`
- **Apple Intelligence backend**: macOS 26+ only, uses on-device Apple Intelligence

## Platform parity

macOS and Windows are kept at equal feature maturity. Build every feature for both platforms in the same change: native helper (Swift and Rust), vendor binary (pick the equivalent Windows release asset), settings, and key labels. "Windows part comes later" means the task is unfinished, not that it shipped.

Key labels follow the host platform: Windows shows Ctrl / Alt / Win / Shift, never ⌘ or ⌥. Pre-existing gaps (Fn shortcuts on Windows) are exceptions to close, not precedents to copy.

## Domain language

`GLOSSARY.md` is the glossary for Codictate's domain terms (Dictation Shortcut, Speech Engine, ASR Harness, Formatting Mode, Vendor Binary, and so on). Use those terms in code and docs. Architectural decisions and their rejected alternatives live in `docs/adr/`.

## Frontend theme

Defined in `src/mainview/index.css`: `--font-sans` (body text, the host UI font), `--font-brand` (Iceberg/Iceland, branding and display only) and the colours `--color-codictate-page` (black page background), `-canvas`, `-foreground` (white text) and `-paper` (semi-transparent surface).

Body text is the host platform's UI font at a **16px** base, so use ordinary sizes. The scale-everything-up rule that applied while Iceland was the body font is gone: Iceland and Iceberg survive only in `--font-brand`, for branding and display. Sizes chosen against the old 23px base will look oversized.

## Agent skills

### Adding a Speech Model

A new Speech Model or Quantization ships through the `add-speech-model` skill (`.agents/skills/add-speech-model/SKILL.md`): the Mirror decision, both apps, verification, the Mac benchmark, the site and the blog post.

### Issue tracker

Issues live as GitHub issues in `EmilLykke/codictate`, managed with the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five canonical triage roles, using their default label strings. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
