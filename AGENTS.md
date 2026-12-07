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
| Speech-to-text | Whisper (including the Danish Edda), Danish hviske (both via the `crispasr` ASR Harness), Danish ekko (RyeAI's ekko-v1-tiny via the `parakeet-cli` ASR Harness) and Parakeet (NVIDIA's Parakeet V3 and FluidVoice's Fluid Speech Pro: parakeet.cpp with Codictate's mmap patch on macOS, parakeet-rs/ONNX on Windows, both via CodictateParakeetHelper) |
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
| `bun run test:manual` | Run the two opt-in suites (network, Benchmark Run archive) |
| `bun run check:native:windows-helper` | Rust helper fmt / check / clippy / test (Windows host) |
| `bun run build:native:cli` | Build the `codictate` command-line client (Rust, host target) |
| `bun run check:native:cli` | Client fmt / clippy / test |

## Tests and CI

`bun run test` is `bun test` with no arguments: it discovers every `*.test.ts` in the repo. Those are hermetic tests - no process spawn, network, user state or webview - which is what lets them run on any platform. Durable filesystem adapters may use committed fixtures and isolated temporary directories; they must clean up the latter.

Two suites are deliberately outside that run and carry a `.manual.ts` suffix so `bun test` never discovers them:

| Suite | Why it is opt-in |
|-------|------------------|
| `src/bun/utils/whisper/model-download-reachability.manual.ts` | Live `fetch` against Hugging Face, the hviske and Edda Mirrors, the ekko-pnc Mirror (every pinned Punctuation Model file at its pinned size) and the ekko-v1-tiny Mirror (the GGUF at its pinned size, and every licence file the app bundles at its size). It also covers the Parakeet V3 and Fluid Speech Pro GGUF Mirrors at their pinned sizes. Flakes offline or behind a proxy, and it imports no Codictate download code. Run it after changing a download URL, the Speech Model list or the Punctuation Model's pinned table. |
| `benchmarks/stt/results-archive.manual.ts` | Pinned to the thirty-one committed Benchmark Runs, including an exact `runCount` and the Sample Cursors derived from them. A thirty-second archived run turns it red with nothing broken. Run it when the archive or the results read path moves, and update the pinned numbers in the same change. |
| `src/bun/file-transcription/file-transcription.manual.ts` | End-to-end File Transcription on this Mac, through the real queue in-process: spawns `say`, the Media Helper and real Speech Engines, one per installed engine kind (ekko's row also asserts punctuated text with a timed word under every part). Needs `bun run build:native`. `CODICTATE_FILE_TRANSCRIPTION_MODELS_DIR` points it at another models folder (Speech Models at their usual file names, ekko-pnc in its `ekko-pnc` folder) instead of the app's, so ekko runs without being installed. Not in `test:manual`; run it directly after changing File Transcription or the Speech Engine Adapters. |
| `src/bun/utils/whisper/engines/long-audio.manual.ts` | The long-audio check (ADR-0010): real crispasr on every installed curated Whisper Speech Model, Edda and hviske, and real `parakeet-cli` on ekko, over 60 s to 5 min English and Danish built from `benchmarks/datasets`, with pauses and, in the 90 s continuous clips, without. Asserts no utterance lost, short clips within one word of the old `-nt` argv, no foreign-script noise in Danish, sane times, and Translate to English; on the `timestamps` path also that the VAD loses no words the same argv without it hears, and that no transcript repeats the dictation prompt (ADR-0011); on `nt-vad` also that no cut loses words an uncut decode of the same utterance hears (gated on the clips with pauses, reported on the continuous ones), that no transcript repeats the prompt, and that a Danish clip with pauses keeps at least 2 sentence ends per 100 words (sentence ends and commas per 100 words are printed for every clip). A private real dictation, `benchmarks/datasets/local/edda-dictation-da-65s.wav`, runs for every Danish-capable model when it exists and is skipped silently when it does not. `CODICTATE_LONG_AUDIO_SLICE_SECONDS`, `CODICTATE_LONG_AUDIO_NT_BEAM=0` and `CODICTATE_LONG_AUDIO_NT_PROMPT=0` measure `nt-vad` at another cap, greedy, or without the prompt. Slow (minutes per Speech Model). Extra weights directories go in `CODICTATE_LONG_AUDIO_MODEL_DIRS`, and `CODICTATE_LONG_AUDIO_MODELS` picks the run, which may name any Whisper Speech Model, curated or not. It also runs an installed ekko (by default, or named in `CODICTATE_LONG_AUDIO_MODELS`) on the Danish clips through its own adapter, skipping with a message when `parakeet-cli` or ekko-pnc (an `ekko-pnc` folder under the models directory or a `CODICTATE_LONG_AUDIO_MODEL_DIRS` entry) is missing: no utterance lost, no words lost at the adapter's own cuts (gated on `da_2min` and `da_5min`, reported on `da_continuous_90s`), the foreign-script and Timed Transcript checks, and the sentence-end gate and the local dictation on the text after Punctuation Restoration. ekko's own checks: caption timing (per clip the p10, median and earliest first-word start against each utterance's speech start; `da_2min` and `da_5min` fail when p10 is earlier than -1.0 s) and memory (one `parakeet-cli` on each long clip's longest slice, peak RSS from Bun's `resourceUsage().maxRSS`, failing at 1 GB, skipped with a message when the value is missing or zero). The crispasr argv checks (legacy `-nt`, the VAD-loss check, prompt echo, Translate, auto-detect) do not run for ekko; the pure gates live in `long-audio-gates.ts`. Not in `test:manual`; run it before giving a Speech Model `whisperDecoding: 'timestamps'`, after changing the crispasr argv or version, and after changing the ekko adapter or `parakeet-cli`. |
| `src/bun/command-line/client-server.manual.ts` | The real `codictate` client against the real app side (server, session, handlers, File Transcription queue, model operations) over fake engines and a fake recording module, every command, asserted against docs/CLI.md. Spawns the client and signals it, macOS only. Needs `bun run build:native:cli`. Not in `test:manual`; run it directly after changing the client, the app side or docs/CLI.md. |
| `src/bun/utils/punctuation/ekko-pnc-parity.manual.ts` | The Punctuation Restorer on the real ekko-pnc weights (ONNX Runtime and the tokenizer), asserted byte-identical, tokens and text, to the Python reference in `fixtures/ekko-pnc-parity.json`; prints load time and per-sentence cost. Needs the weights at the pinned upstream revision in a local folder named by `CODICTATE_EKKO_PNC_MODEL_DIR`. Not in `test:manual`; run it after changing the port, the loader, `onnxruntime-node` or `@huggingface/tokenizers`, and after regenerating the fixture with `scripts/generate-pnc-parity-fixture.py` (Python 3.12.2, `ekko-stt==0.1.2`, `onnxruntime==1.30.0`). |

Run both with `bun run test:manual`, or one with `bun test ./benchmarks/stt/results-archive.manual.ts`. The leading `./` is required: without it `bun test` reads the argument as a name filter, matches nothing, and runs nothing.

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
  pre-build.ts                  # Downloads vendor binaries + Whisper model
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

- **Whisper**: the default engine. Runs under the default **ASR Harness**, `crispasr`, a prebuilt binary pinned and sha256-verified. The second Harness, `parakeet-cli` (parakeet.cpp v0.6.1, `vendors/parakeet-cli/`, `--parakeet-cli-only`), runs the ekko Speech Engine and nothing else. `whisper-cli` is retired: it is gone from the harness list, the app bundle and the build, along with the `CODICTATE_ASR_HARNESS` override. There is no fallback harness, so an unresolvable `crispasr` binary fails dictation loudly. Harness stays internal and is never exposed to users. See `docs/adr/0002-asr-harness-abstraction.md`.
- **Edda**: Danish only, `danish-foundation-models/edda-v0.2` (a large-v3-turbo fine-tune) converted to GGML by `scripts/mirror-edda.ts` and served from a Mirror. It is a Whisper Speech Model (`engine: 'whisper_cpp'`) on the default crispasr backend, not its own engine; what differs is the Mirror URL (`huggingFaceRepoId`), a sha256 checked on download, and the Danish pin, which `pinnedTranscriptionLanguageId` applies to hviske and Edda alike. Three Quantizations (f16, q8_0, q5_0) live in the browse modal, none curated. See `docs/EDDA_MIRROR.md`.
- **Parakeet**: runs via `CodictateParakeetHelper` on macOS and Windows; Linux has no helper yet (`getPlatformCapabilities().supportsStreamMode` in `src/bun/platform/runtime.ts` is the live answer). The engine ID is `parakeet` (`PARAKEET_ENGINE_ID`; compare against it rather than re-typing the literal). The old id `whisperkit` is gone; stats rows written with it read back as `parakeet` in `stats-manager.ts`, and nothing else persisted it. On macOS the helper runs **parakeet.cpp**, built from source with Codictate's mmap/zero-copy patch (load in under a second, no Neural Engine compile, load peak 231 MB instead of 1371 MB); on Windows it still runs parakeet-rs on the ONNX weights (`istupakov/parakeet-tdt-0.6b-v3-onnx`), unchanged until codictate#113. See `docs/adr/0013-parakeet-runs-on-parakeet-cpp.md`. Two Parakeet Speech Models, both curated, in the Settings "Parakeet Speech Models" section: **Parakeet V3** (`parakeet-tdt-0.6b-v3`, NVIDIA's original; on macOS the q4_k GGUF from the Mirror `emillykkegrann/parakeet-tdt-0.6b-v3-GGUF`, on Windows the ONNX files) and **Fluid Speech Pro** (`fluid-speech-pro-q4_k`, FluidVoice's fine-tune, CC BY 4.0, macOS only for now: `platforms: ['macos']`, `speechModelOfferedOn`; Mirror `emillykkegrann/fluid-speech-pro-GGUF`), marked "Recommended for multilingual" (`RECOMMENDED_MULTILINGUAL_SPEECH_MODEL_ID`). Each GGUF is pinned to a Mirror commit with a sha256 checked on download through the single-file path ekko and Edda use. Same capabilities for both (Batch Dictation, File Transcription, `codictate transcribe`, Live Transcription, automatic language, ITN on macOS). The helper's model argument is the `.gguf` file on macOS and the ONNX directory on Windows (`modelManager.getParakeetModelPath`, the request's `modelPath`); its commands and stdout protocol are otherwise unchanged. Bare "Parakeet" in the UI means NVIDIA's original only. On macOS each channel's helper still has its own executable name (`CodictateParakeetHelper`, `…Canary`, `…Dev`; `MACOS_PARAKEET_HELPER_NAMES` in `src/shared/binary-manifest.ts`), a leftover from the Neural Engine keeping one compiled encoder per process name; parakeet.cpp no longer needs it. It is one Swift product, vendored as `…Dev` and renamed when bundled. Windows keeps one name.
- **Live Transcription types only settled words, and never takes one back** (macOS, `native/CodictateParakeetHelper/Sources/CodictateParakeetHelper/LiveTranscription.swift`). About every 300 ms of new audio the helper re-transcribes a window of the open segment. A word is committed once two passes in a row agree on it, ignoring case and punctuation (LocalAgreement-2), and the passes have also heard the word after it, so a full stop written at the edge of the audio is never typed early. A pause (0.6 s of quiet) runs one pass that commits the words after the committed ones without waiting for the next word, the last one included, where the pass before it heard the same words (`LiveAgreement.settle`); from the first word they disagree on, the rest waits as before. The last word's trailing `.` `,` `?` `!` `;` `:` is held back, because a pass that hears quiet after a word tends to end the sentence there: the pass that commits the next words types the punctuation it writes after that word (no space before it, one space before the next word), or none, and the segment's end or the stop types the held one. After a pause pass that committed everything, regular passes stop until the user speaks again, and the segment's end runs no last pass. A pause pass that hears only a hum (Mm-hmm, Mm-mm: Parakeet's reading of a breath or click) commits nothing. Only committed words are pasted. Nothing is ever backspaced, and the helper has no delete path left, so a later pass that recapitalises or repunctuates a committed word is ignored. After each commit the window moves up to the quietest 100 ms about 4 s before the end of the committed words. A pass then costs about the same (~65 ms on an M4 Max) however long the user talks. The words that window repeats are dropped by matching the committed words' text near their time, since Parakeet's word times move by up to 0.3 s from one window to the next. A pass that agrees on nothing and skips the pending words does not replace them, for up to four passes: Parakeet V3 can go blank after a full stop. Three things run one last pass that types everything after the committed words: a segment's end (1.5 s of quiet), the 20 s window cap (cut at a pause) and the stop (the first SIGINT). A last pass that skips the pending words types them first. One that hears nothing new when no words are pending runs again on only the audio after the committed words. Live text stays raw: no ITN. Measured on the replay in codictate#117. The Windows helper still types the stable prefix of each partial and replaces the segment with its final pass when the segment ends (`native/CodictateWindowsHelper/src/asr/parakeet.rs`).
- **ekko**: Danish only, RyeAI's `RyeAI/ekko-v1-tiny` (derived from `nvidia/parakeet-rnnt-110m-da-dk`, but never called Parakeet anywhere a user sees it). Its own Speech Engine (`engine: 'ekko'`, `EKKO_ENGINE_ID`) on the `parakeet-cli` Harness, one process per Codictate slice (`src/bun/utils/whisper/engines/ekko-engine.ts`). The GGUF comes from its own Mirror, `emillykkegrann/ekko-v1-tiny-GGUF`, at a pinned commit with a sha256 checked on download (`docs/EKKO_MIRROR.md`); q5_0 only (`ekko-v1-tiny-q5_0`), in the browse modal between Edda and hviske, not curated. Its Raw Transcript is lowercase and unpunctuated, so it is always punctuated: the plan sets `punctuationRestoration` with no switch, and it counts as installed only with its GGUF and the Punctuation Model (ekko-pnc) both on disk (`modelManager.isModelAvailable`). Downloading it fetches the GGUF, then ekko-pnc when missing, as one download with one byte-weighted progress value; a failed ekko-pnc keeps the verified GGUF, so a retry fetches only ekko-pnc. Deleting it removes the GGUF only: ekko-pnc stays, since hviske's Add punctuation shares it. Pinned to Danish, no Translate to English, no Live Transcription, all from catalog flags with no ekko branch in the plan. 9.91 WER on all 927 FLEURS `da_dk` clips (Benchmark Run `2026-10-30_06-58-37_ekko-v1-tiny-danish`, which re-measured `2026-10-29_21-54-05_ekko-v1-tiny-danish`'s 9.93 after the slicing change below), scored on the Raw Transcript. ekko's slices are the `nt-vad` planner's with one ekko-only option, `pauseBelowSpeechDb: 35` (`EKKO_VAD_SLICE_OPTIONS`): room noise 35 dB or more under the recording's speech level is a pause, so a long noisy pause between sentences ends a slice. ekko-v1-tiny drops the first words of a sentence that follows a long pause inside one slice, and the recording-wide noise floor read about 7 s of louder room noise in `da_2min` as speech (#108). Edda's and every other crispasr slice stay on the defaults, pinned in `vad-slices.test.ts`. Built for both platforms; **no ekko Dictation has been run on Windows hardware** (`parakeet-cli` ran only on a Windows CI runner), so do not claim Windows support until someone runs it. Windows: needs the VC++ runtime incl. `vcomp140.dll` (`parakeet-cli.exe` imports MSVCP140, VCRUNTIME140, VCRUNTIME140_1 and VCOMP140; no pinned archive ships `vcomp140.dll`, and the runtime DLLs pre-build copies land in `native-helpers/`, not beside the exe in `native-helpers/parakeet-cli/`, so it relies on the VC++ Redistributable in System32, as crispasr already does); unverified on consumer Windows.
- **hviske**: Danish only, the mirrored `syvai/hviske-v5-tiny` GGUF weights. Runs on the same `crispasr` binary with `--backend cohere`, which is the only runtime that can read those weights. Ungated: no env var, no source-checkout requirement. All five Quantizations live in the browse modal ("Browse more models" in Settings) and none is curated, because a Danish-only model does not belong in the main list. Danish WER is measured now: the Benchmark Run `2026-08-18_08-17-28_hviske-vs-main-models` puts all five between 11.29 and 11.67 WER on FLEURS `da_dk`, which confirms syvai's identical-WER claim and beats every Whisper Speech Model ever measured on Danish, including Large V3 at 2.9 GB (12.67). `q5_0` is the recommended one in documentation, with `q4_k` for the smallest download; the old `f16` recommendation existed only to hedge the unverified claim and that reason is gone. Built for both platforms. The `cohere` backend is confirmed present in the shipped Windows binary (verified in the pinned `crispasr-windows-x86_64-vulkan.zip`, first for v0.8.29 and again for v0.8.41: `--backend` help lists `cohere`, and `CohereBackend` / `cohere_transcribe_ex` / `llm_build_cohere2_iswa` symbols are in `crispasr.exe` and `crispasr.dll`). What is still unverified is narrower: **no hviske Dictation has been run on Windows hardware**, so the end-to-end GGUF load, Vulkan device selection and output quality are unobserved. Do not upgrade that to a Windows support claim until someone runs it. See `docs/adr/0004-hviske-danish-ungated.md` and `docs/HVISKE_MIRROR.md`.

### Dictation resolution - no runtime fallbacks

A Dictation never adapts to an unrunnable state; the state is kept runnable instead. Do not add a fallback when a Speech Model, a Speech Engine capability or a Native Helper is unavailable - refuse the settings write, heal the config when availability changes, and do not offer the option in the UI.

- **One resolver.** `buildDictationPlan` in `src/shared/dictation-plan.ts` turns `(settings, availability snapshot)` into a **Dictation Plan** - a pure value, no `modelManager` and no `getPlatform`. Batch Dictation and Live Transcription are one union, discriminated by `mode`. `AppConfig.getDictationPlan()` is the caller for the Dictation Shortcut, once per press; `AppConfig.getDictationPlanFor()` is the same resolver with per-call overrides (Speech Model, Transcription Language, force Batch) for a command-line Dictation, and never writes settings; File Transcription resolves through it too (see below). The transcription path consumes the plan whole: `runDictation`, `startRecording` and `startParakeetStream` all take it and re-derive nothing. Never decide which Speech Model, Speech Engine, Transcription Language or crispasr backend runs anywhere else.
- **Runnable or blocked, nothing in between.** A blocked plan carries a reason from a closed union (`DictationBlockedReason`, ten members, each with a message in an exhaustive `Record` so a new failure mode cannot compile without one), starts no Dictation, and reaches four surfaces: an error chime, a tray error state, and the reason itself as a native notification when the main window is closed or an in-window banner when it is open. It also triggers the heal pass, so the next press works. There is no substitution and no silent drop. `assertParakeetStreamRuntimeReady` survives as the pre-spawn race check inside `startParakeetStream`, which now returns `{ status: 'blocked', plan }` instead of throwing an `Error` its caller discarded.
- **Enforced in three places.** `src/shared/settings-heal.ts` owns all three, as pure functions over `(settings, availability snapshot)`: `applyRunnableDictationPatch` validates the object a settings write would produce (a patch can be valid and its result invalid) and refuses a patch that asks for something unrunnable; `healDictationSettings` corrects the configuration on every availability change and at boot, because refusing to delete weights that happen to be selected is arguing with the user. `AppConfig` is the adapter: `updateTranscriptionSettings` for writes, `healRunnableSettings()` for `load()`, for a Speech Model download or delete, and for a blocked plan. The heal pass announces changes to the Speech Model selection, Translate to English, Live Transcription and Add punctuation in `AppSettings.healAnnouncements`, and corrects everything else in silence.
- **Stats record what ran.** `engineId` and `languageId` come from the plan, not from live config read after the run - the user can change either mid-transcription.
- **Readiness is computed in the main process** and shipped in the settings payload. `getDictationReadiness(settings, availability)` in `dictation-plan.ts` answers "can Translate to English / Live Transcription run right now" as plain serialisable data - a closed reason union plus the finished sentence to show - and `AppConfig.getSettings()` puts it in `AppSettings.dictationReadiness`. The heal pass asks the same function, so the UI and the correction cannot disagree. The webview renders it and derives nothing from raw availability. Live Transcription is ready with either Parakeet Speech Model installed and selected. The heal pass counts a Speech Model whose update is pending as installed (`countingPendingUpdatesAsInstalled`), so it switches nothing away; readiness reports a capability that would otherwise be ready as not ready with the press's reason, `speech_model_update_pending`, so the window never shows ready while every press is blocked.
- **Parakeet loads while the user speaks, never in the background.** Nothing loads Parakeet at launch, on selection or after a download. That rule came from the FluidAudio era, when a background load made every launch pay a 12-19 s Neural Engine compile (Parakeet Preparation, now retired: parakeet.cpp loads in under a second with nothing to compile); loading at record start still overlaps the load with the speech for free. A Batch Dictation on Parakeet spawns its helper in `transcribe-session` mode when recording starts (`startBatch` in `setup-recording.ts`, `src/bun/utils/whisper/engines/parakeet-session.ts`). When recording stops, `runDictation` puts the session on the Transcription Request (`ParakeetTranscriptionRequest.session`). The adapter sends the one `{id, audioPath}` line and reads the `final`, which carries the same text and `timing` as the one-shot `transcribe`; then stdin closes and the helper exits. A request the helper cannot answer (an unreadable WAV, a transcription that threw) gets an `error` line with its `id` instead, which fails that request with a typed reason, and the helper keeps reading stdin (both helpers, `src/shared/parakeet-session-protocol.ts`). If the load is still running at stop, the Dictation waits for it. The load is bounded from the spawn (`PARAKEET_SESSION_LOAD_TIMEOUT_MS`), so a wedged helper is killed even mid-recording. The transcription deadline starts when the request is sent, because a recording can last minutes. Every path that does not transcribe (cancel, Escape, a discarded or too-short recording, a recorder that failed to start, a throw before the engine ran) calls `discard()`, which kills the helper. App quit calls `killParakeetSessions()`. A session that died or failed to load fails the Dictation with a typed reason; there is no second spawn. File Transcription and `codictate transcribe` keep the one-shot `transcribe`, since they have no recording phase. Live Transcription already loaded while the user speaks: `startParakeetStream` spawns at once and both helpers open the microphone before loading the model, so a slow load never loses speech. Keep that order. Nothing persists a "prepared" flag (an old config's `parakeetCoreMlReady` is ignored and dropped on save).
- **ekko warms up in the background; Parakeet does not.** `src/bun/utils/whisper/ekko-warmup.ts` runs `parakeet-cli` once (`warmUpEkko` in `engines/ekko-engine.ts`: `ekkoSliceInvocation`, the one slice command the adapter, the benchmark's memory run and the long-audio check also use, on 0.5 s of 16 kHz silence in a temp directory, supervised for 60 s), so the first ekko Dictation does not pay `parakeet-cli`'s setup (about 6.5 s of Metal compile the first time on the Mac, then cached by macOS; about 0.3 s on Windows). Its triggers are the rules Parakeet's background load had before it moved to loading while the user speaks: launch, ekko becoming the Dictation's selection, and its download finishing, all through `AppConfig.observeRunnableDictationSettings` (each registration adds an observer; the Punctuation Model's warm-up and ekko's register separately). A settle that leaves ekko selected and available is not a trigger. Only while the Dictation Plan is runnable on ekko (GGUF and ekko-pnc on disk); a File Transcription selection starts nothing. One load in flight; a trigger that arrives during it is joined to it, and runs once more if that load fails. A failure is logged, not reported, and the next trigger tries again. App quit kills a load in flight (`ekkoWarmup.stop()` in `before-quit` and on exit). `transcribeWithEkko` waits for a load in flight first, bounded by `EKKO_WARMUP_WAIT_MS`. No "preparing" UI.
- **Punctuation Restoration is a plan field.** `RunnableDictationPlan.punctuationRestoration` is true for hviske with the global `addPunctuation` setting on and always for the ekko Speech Engine, never for Edda, any other Whisper Speech Model or a live plan. hviske with the switch on and the Punctuation Model (ekko-pnc) missing is the blocked reason `punctuation_model_not_installed`, and the heal pass turns the switch off whenever the Punctuation Model is not installed. The availability snapshot's `punctuationModelInstalled` comes from `isPunctuationModelInstalled` in `src/bun/utils/punctuation/punctuation-model-files.ts` (the pinned Mirror table: the runtime files with their sizes and sha256, each hash computed once per file state). Turning the "Add punctuation" switch on is `turnOnAddPunctuation` (`src/bun/utils/punctuation/add-punctuation-switch.ts`): it installs the Punctuation Model first when it is missing (`punctuation-model-install.ts`: every pinned file into `<dir>.tmp`, each hashed, then one rename, so a half-finished download never looks installed; one install per folder at a time, so an ekko download and the switch wait on each other instead of clobbering `<dir>.tmp`), and only then writes `addPunctuation: true`; turning it off is an ordinary settings write and keeps the files. The Punctuation Restorer is one per process (`appPunctuationRestorer()`), and `punctuation-warmup.ts` loads it in the background from `AppConfig.observeRunnableDictationSettings` whenever a Dictation or File Transcription with the current selections would restore punctuation.
- **The selection is `speechModelId`.** One name for it in `AppSettings`, in `TranscriptionSettingsPatch`, on `AppConfig` and in `main-config.json`. `whisperModelId` is gone except as a legacy key `persistedSpeechModelId` still reads from, because the field never held a whisper-only id - hviske and Parakeet selections live there too, and the Speech Engine comes from the catalog entry.
- **Availability is a question, not a write.** `modelManager.isModelAvailable` stats the disk and changes nothing. Its write work lives in `modelManager.reconcileInstalls()`, called at boot before the first availability read and again when a download finishes: on macOS it deletes a retired Parakeet Core ML folder (`models/parakeet-tdt-0.6b-v3`, or the older `-coreml` name, about 500 MB) once the verified GGUF is on disk. The Core ML download, the legacy-folder migration, the Core ML cleanup and the boot top-up are gone. Until the GGUF lands, a Speech Model whose old Core ML install is still on disk has an update pending (`modelManager.isModelUpdatePending`, carried as `DictationAvailability.isModelUpdatePending`, and to the window as `AppSettings.speechModelUpdatesPending`): the heal pass treats it as installed, so it keeps the selection and Live Transcription instead of switching to Large V3 Turbo, and a Dictation on it is blocked with `speech_model_update_pending`. Only a selected one blocks anything: `index.ts` starts its download at boot only when the Dictation's or the File Transcription's selection names it (`AppConfig.getSelectedSpeechModelIds`, `speechModelUpdatesToDownloadAtLaunch`), through the shared model operations with the requester `'app'` (progress on the Models page, no auto-select). One nobody selected keeps its old folder, blocks nothing, and shows Update on its Models page row; Update is the same download, and the window's request for a pending update counts as the app's, so it selects nothing either. Its row is not selectable while pending, and `applyRunnableDictationPatch` refuses it as a new selection (File Transcription and `codictate models use` already refuse weights that are not installed), so the press's `speech_model_update_pending` is only ever reached by a selection made before the update. The boot download runs once per launch; while no download of a pending update runs (it ended without installing, or never started), `modelManager.isModelUpdateNotDownloading` says so (`DictationAvailability.isModelUpdateNotDownloading`, `BlockedDictationPlan.updateNotDownloading`), and the press, readiness, File Transcription and the command line tell the user to press Update on the Models page instead of following a download. The row shows Remove while the update is pending, its download running included: `ModelOperations.remove` cancels the download and waits for the store to wind it down, then `deleteModel` removes the old folder, any partial GGUF `.tmp` and the GGUF, and the heal pass moves the selection with the usual notice. `codictate models remove` removes a pending install too. Do not put a write back into the predicate: it is asked 2-4 times per Dictation Plan build, once per model inside every `getSettings()`, and from the pre-spawn check on the Dictation hot path.
- The benchmark is outside all of this: no settings, no availability healing, no fallback semantics. It reuses the ASR Harness command builder, not the plan. Outside the plan does not mean frozen - `benchmarks/stt/runner.ts` is fixed like any other module - but do not give it a Dictation Plan, a settings read or a fallback.

See `docs/adr/0005-no-runtime-fallbacks-for-dictation.md`.

### Microphone and Audio Ducking

- **The Microphone is the one deliberate fallback.** `resolveMicrophone` in `src/shared/microphone.ts` picks it from the helper's `--list-devices` (stable id, transport, system default): the user's pick by id (name for old configs), else built-in, else any non-Bluetooth non-virtual mic, else the system default. The pick is never rewritten, and the helper index is never used to choose. Helpers are handed the stable id (`microphoneDeviceRef`). `MicRecorder record` opens that device through an input-only AUHAL and must never touch the system default input: not by switching it, and not through AVAudioEngine, whose input node opens the default input first and so flips AirPods into their call profile. See `docs/adr/0012-microphone-falls-back.md`.
- **Audio Ducking is its own helper command**, not part of any recorder: `src/bun/utils/audio/audio-ducking.ts` runs `<microphone helper> duck ...` beside every recording (batch and Live Transcription) and stops it when the recorder exits, before the stop chime. macOS lowers the default output's `VirtualMainVolume` (AirPods expose no main-element `VolumeScalar`); Windows lowers every other app's audio session and leaves Codictate's process tree alone. Both ramp over 40 ms, keep a volume the user moved, and write `run/audio-ducking.json` before lowering anything so `duck-restore` at boot can undo a killed helper.

### Command line (`codictate`)

A public command line for users, scripts, AI agents and other apps (Codiclens first): File Transcription, Dictation, status, Speech Models and Transcription Languages. The contract (commands, JSON events, exit codes, wire protocol, where the client lives) is `docs/CLI.md`; changing any of it is a breaking change for callers outside this repo. Why it is built this way: `docs/adr/0009-command-line-talks-to-the-running-app.md` (supersedes ADR-0008).

- **Thin client, everything in the app.** `native/codictate-cli` is one Rust executable for macOS and Windows, bundled at `Resources/app/bin/codictate(.exe)` by `electrobun.config.ts` and signed by `scripts/post-build.ts`. It parses arguments, starts the app hidden when it is not running, talks to it over a Unix socket (macOS) or named pipe (Windows) and maps the answer to an exit code. It holds no Codictate logic: never give it a model table or a settings read.
- **The app side** is `src/bun/command-line/`: transport, one session per connection (exactly one `result` or `error`, a disconnect is a cancel), handlers with injected deps. Protocol types live in `src/shared/command-line-protocol.ts`, checked against the JSON examples in docs/CLI.md. Starting the socket server is also the single-instance claim (`single-instance.ts`: a `flock`ed `run/<identifier>.lock` on Unix, the pipe name on Windows); a second instance never runs past it, and a fresh `run/<identifier>.hidden-launch` marker boots the app without its window.
- **Command-Line Control** (Settings > Command Line, off by default) gates every command that records the microphone or changes state. File Transcription and reads are never gated.
- **File Transcription is one queue** (`src/bun/file-transcription/`), shared by the command line and the Transcribe page: one job at a time, decode and engine at lowered OS priority so a Dictation never waits, cancellable. The Raw Transcript, after Punctuation Restoration when the plan asks for it (hviske with Add punctuation on and ekko always, through the Punctuation Restorer a Dictation uses, with the Timed Transcript rebuilt on the punctuated words or the whole result left unpunctuated): no Dictionary, Formatting Mode or brand table. `codictate dictate --raw` stays the Speech Engine's output. Only window jobs are kept in History. Decoding is `CodictateMediaHelper` on macOS and `CodictateWindowsHelper extract-audio` on Windows, same argv and exit codes.
- **Transcript Export picks a folder, and Codictate names the file.** The picker is Electrobun's `Utils.openFileDialog` in folder mode (NSOpenPanel on macOS, IFileOpenDialog with FOS_PICKFOLDERS on Windows), opened in the last export folder, else the transcribed file's folder, else home. There is no save dialog: Electrobun 1.18 has none, and an NSSavePanel shown from a helper process opened collapsed, with no folder browser. The file is named after the transcribed file (`transcriptExportFileName`); a taken name becomes `talk 2.srt`, `talk 3.srt` (`uniqueExportPath`), and the write is exclusive (`wx`), so an export never replaces a file. It is started by an RPC message, never awaited inside a request (#156).
- **A dropped file is uploaded over loopback HTTP.** Neither webview tells the page a dropped file's path, so the page `PUT`s the `File` to `http://127.0.0.1:<port>/dropped-files/<uploadId>` with a per-upload token from `beginDroppedFile` (`window-file-transcriptions/dropped-file-server.ts`, bound to 127.0.0.1 only, open only while a dropped file is being received), and the main process streams it into a temporary copy (`dropped-files.ts`). Not over RPC: Electrobun base64s and encrypts every message byte by byte in JS. The RPC chunks (`appendDroppedFileChunk`) are only the page's fallback when the request never gets through, kept until the upload is verified in a real WebView2.
- **A command-line Dictation is a Dictation.** It goes through the same recording path as the Dictation Shortcut (sounds, indicator, History, Stats); the outcome goes back to the command line unless it asked to paste. Printing forces a Batch Dictation, since a Live Transcription produces no outcome.
- **Timestamps, not `-nt`.** On the whisper backend `-nt` decodes in fixed 30 s windows and loses speech, so stock Whisper Speech Models run without it and Codictate reads the plain transcript and the Timed Transcript from the JSON file crispasr writes (`--no-prints -ojf -of <per-run temp dir>/transcript`, read from `transcript.json`), never from stdout: `-of -` does not reach a pipe on Windows or on the `--backend` paths. Never strip text out of printed output. Edda keeps `-nt` (it turns to noise without it), and so does any Whisper model that has not passed the long-audio check (large-v1, large-v2, large-v3, and the multilingual tiny and base, all listed in ADR-0010): that is the `nt-vad` path, and every Speech Model without `whisperDecoding` starts on it, so a new one is safe with no per-model work. With `-nt`, whisper.cpp skips the rest of a 30 s window after an early end-of-text, so Codictate cuts the recording itself (`src/bun/utils/whisper/engines/vad-slices.ts`: loudness scan, slices of 30 s or less ending at the longest pause, a pause over 1.5 s always ends a slice, 0.2 s padding, no overlap) and runs `--backend whisper -nt --vad-import <per-run dir>/slices.json -sns -bs 5` plus the same dictation `--prompt` as the timestamps path (below), with no `--vad`/`-vm`. A Speech Model whose long-audio check fails with the prompt opts out with `ntVadPrompt: false` in `speech-models.ts`. Speech Models are decoded the way their own card documents: for Edda that is no timestamps, 30 s windows, 5 beams and a prompt. Do not give that path a slice over 30 s (one Whisper window), and do not drop `-bs 5` (greedy loses an Edda utterance) or the prompt (without it Edda wrote no full stop in a 65 s dictation). Known and accepted: a cut inside a sentence, which only happens when the sentence gaps are under 98 ms, can drop a few words at the slice edge. See `docs/adr/0010-whisper-decodes-with-timestamps.md`. On trial: the timestamps path also passes `--vad -vm -vt 0.25` with the bundled Silero VAD weights (`vendors/silero-vad/`, binary id `silero-vad`; whisper.cpp's own VAD, no `--backend`; at 0.35 and above it clipped first words and dropped quiet speech, and the long-audio check now fails a model whose VAD loses words), `-bs 5` and a punctuated `--prompt` chosen by Transcription Language (Danish for `da`, English for `en` and translate, none otherwise), because Whisper otherwise ends a sentence at every pause. Under auto-detect the adapter first runs `crispasr -dl` (`buildLanguageDetectionCommand`) and decodes with the Detected Language pinned, so the prompt matches what was spoken (a Dictation detects while the user is still speaking, `dictation/language-while-recording.ts`, so only one with under 3 s of speech waits for it): Whisper writes the prompt's language over the detected one, and one English prompt for auto turned Danish Dictations into English translations. Never give a decode under `auto` a prompt. With the VAD the token times are wrong (whisper.cpp #4046), so that path's Timed Transcript has segment times and no words. See `docs/adr/0011-whisper-decodes-with-vad-beam-and-prompt.md`.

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

Defined in `src/mainview/index.css`:

```css
--font-sans: -apple-system, BlinkMacSystemFont, "Segoe UI", ...  /* Body text: the host UI font */
--font-brand: "Iceberg", "Iceland", ...                          /* Branding / display only */
--color-codictate-page         /* Page background (black) */
--color-codictate-canvas       /* Canvas background */
--color-codictate-foreground   /* Text color (white) */
--color-codictate-paper        /* Semi-transparent surface */
```

Body text is the host platform's UI font at a **16px** base, so use ordinary sizes. The scale-everything-up rule that applied while Iceland was the body font is gone: Iceland and Iceberg survive only in `--font-brand`, for branding and display. Sizes chosen against the old 23px base will look oversized.

## Agent skills

### Issue tracker

Issues live as GitHub issues in `EmilLykke/codictate`, managed with the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five canonical triage roles, using their default label strings. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
