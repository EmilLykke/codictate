# Codictate domain glossary

Canonical terms for Codictate. Glossary only: no implementation details, no plans, no decisions. Architectural decisions live in `docs/adr/`, architecture in `AGENTS.md`.

## Dictation

**Dictation** - one complete cycle of the core user action: speech is captured from the microphone and turned into text. Started either by a Dictation Shortcut or from the command line. A Dictation started by its Shortcut places the text at the cursor; one started from the command line hands the text back to the command line, unless it asked for the text to be placed at the cursor instead.

**Command-Line Control** - the user's permission for the command line to start a Dictation or change what Codictate is doing. Separate from File Transcription and from reading Codictate's state, which never touch the microphone and need no permission.

**Dictation Plan** - the fully resolved description of what a single Dictation will do: which Speech Engine and Speech Model run it, in which Transcription Language, whether Translate to English applies, and whether it is a Live Transcription. A Dictation Plan is either runnable or blocked. Codictate never adapts a Dictation to an unrunnable state - it keeps the state runnable instead - so a blocked plan means something changed outside the app or no Speech Model is installed, and it names the reason rather than starting a Dictation that cannot do what was asked.

**Dictation Outcome** - what a finished Batch Dictation produced: the Raw Transcript, the text after Punctuation Restoration, the Dictionary and the Formatting Mode were applied, whether Punctuation Restoration ran, and a record of which Speech Engine and Transcription Language actually ran it. A Dictation Outcome is a value handed back to whatever started the Dictation; placing the text at the cursor is that caller's job, not the run's. Live Transcription produces no Dictation Outcome, because its Native Helper pastes the text itself and Codictate never sees it. See `docs/adr/0006-dictation-returns-an-outcome.md`.

**Dictation Shortcut** - the key combination that starts and ends a Dictation. Codictate has two independent slots: the primary shortcut (supports both Hold and Tap) and an optional second shortcut (Hold only).

**Preset** - one of the fixed, named key combinations Codictate offers in the shortcut picker. Codictate does not let a user invent arbitrary combinations; the offered set is curated. See `docs/adr/0003-shortcut-presets-over-capture.md`.

**Trigger Key** - the non-modifier key in a Preset (Space, Enter, F1). A Preset may have no Trigger Key, in which case the combination is modifier-only (Right Option alone, Fn alone, Ctrl+Win).

**Modifier** - Option/Alt, Control, Shift, Command/Win, or Fn. Left and right variants of the same Modifier are distinguishable and are never mixed within one Preset.

**Shortcut Family** - the grouping a Preset appears under in the picker: Option/Alt, Fn/Globe, Control, or Meta (Command on macOS, Win on Windows). A Preset that involves the Meta key groups under Meta whichever Modifier comes first, because Meta is the key a user scans for; every other Preset groups by its leading Modifier.

**Hold** - activation style where the user keeps the Dictation Shortcut pressed while speaking; releasing it ends the Dictation and pastes.

**Tap** (also **latch**) - activation style where a quick press and release starts a hands-free Dictation that continues until the shortcut is pressed a second time.

**Audio Ducking** - lowering what the user is listening to while a Dictation records, and bringing it back when the recording ends. How far it goes is the Duck Level (0 mutes, 100 leaves it unchanged), and it applies to Speakers (built-in, display and other wired outputs) and to Headphones (Bluetooth, USB and headsets) separately. A volume the user changes during the Dictation is theirs and is not put back.
_Avoid_: output ducking, dimming

**Microphone** - the input a Dictation records from. The one the user picked when it is connected; otherwise the built-in microphone, otherwise any connected microphone that is not Bluetooth, otherwise the system default. The user's pick is never overwritten by a fallback, so it is used again the moment it reconnects. See `docs/adr/0012-microphone-falls-back.md`.
_Avoid_: audio device, input device

## Speech

**Speech Engine** - the recognition system a Dictation is transcribed by, as the user sees it: Whisper, Parakeet, Cohere Transcribe, hviske, or ekko.

**Parakeet** - the Speech Engine running NVIDIA's Parakeet TDT architecture: on parakeet.cpp on macOS, and on parakeet-rs on Windows for now. Its Speech Models are Parakeet V3, NVIDIA's original multilingual weights, and Fluid Speech Pro, FluidVoice's fine-tune of them (macOS only for now). Both speak the same 25 European languages and can do everything Parakeet can. In the UI, bare "Parakeet" means NVIDIA's original alone; Fluid Speech Pro is always called by its own name.
_Avoid_: whisperkit, FluidAudio (the engine's old code id and its old runtime)

**Parakeet Speech Model** - any Quantization of Parakeet V3 or Fluid Speech Pro, the Speech Models the Parakeet Speech Engine runs. The q4_k of each is curated; the others are browse-only and macOS only.

**hviske** - the Danish-only Speech Engine, running the mirrored `syvai/hviske-v5-tiny` weights. A Speech Engine in its own right rather than a Whisper Speech Model, because its weights, its backend and its language support all differ. See `docs/adr/0004-hviske-danish-ungated.md`.

**Cohere Transcribe** - the Speech Engine running Cohere Labs' Transcribe 2 weights. Its Speech Models are Cohere Transcribe 2 and Cohere Transcribe 2 Nano, the smaller one. Both speak 14 languages (Arabic, Chinese, Dutch, English, French, German, Greek, Italian, Japanese, Korean, Polish, Portuguese, Spanish and Vietnamese) and no Nordic language, and they cannot Translate to English. Their Raw Transcript is always the clean one, without fillers, false starts or repeated words. hviske descends from an earlier Cohere release but is never called Cohere Transcribe, and it is not one of its Speech Models.
_Avoid_: Cohere (alone), cohere_v2 (the backend's code name)

**ekko** - the Danish-only Speech Engine running `RyeAI/ekko-v1-tiny`. Its own Speech Engine for the same reasons as hviske: its weights, its ASR Harness and its language support all differ from Whisper's. Though the model is a Parakeet architecture, it is never called Parakeet, which names the Parakeet Speech Engine, and it is not a Parakeet Speech Model. Its Raw Transcript has no punctuation or capitals, so Punctuation Restoration always follows it.

**Edda** - a Danish-only Whisper Speech Model: `danish-foundation-models/edda-v0.2`, a fine-tune of large-v3-turbo, converted to GGML by Codictate and served from a Mirror. Unlike hviske it is not its own Speech Engine, because its weights load on the default crispasr backend like any other Whisper Speech Model; only its language is pinned. See `docs/EDDA_MIRROR.md`.

**ASR Harness** - the specific binary and CLI contract used to execute a Speech Engine. There are two: `crispasr` executes Whisper, hviske and Cohere Transcribe, and `parakeet-cli` (parakeet.cpp) executes ekko. On macOS, parakeet.cpp also runs Parakeet, though inside the Parakeet Native Helper rather than as a Harness of its own. Harness is an internal concept and is never exposed to end users. See `docs/adr/0002-asr-harness-abstraction.md`.

**Speech Engine Adapter** - the uniform way Codictate asks any Speech Engine for a transcription, so that a caller does not need to know whether the answer comes from an ASR Harness or from a Native Helper. Covers Batch Dictation only: Live Transcription is a session rather than a question, so it is not asked through an Adapter.

**Transcription Request** - one question put to a Speech Engine Adapter: transcribe this audio, with these weights, in this language, translating or not. Deliberately narrower than a Dictation Plan, because the speech benchmark asks the same question without any of a Dictation's settings behind it.

**Transcription Result** - the answer to a Transcription Request: either a Raw Transcript, or a named reason the Speech Engine produced none. A Speech Engine that exits without transcribing is a failure with a reason, never an empty transcript treated as speech.

**Speech Model** - the weights a Speech Engine loads, identified by a Model ID (`large-v3-turbo-q5_0`). Distinct from the Speech Engine that runs it and the Harness that executes it. In code and in the persisted config the selection is `speechModelId`; `whisperModelId` was its name until it held hviske and Parakeet ids too, and survives only as a key an old config file is still read from.

**Quantization** - the precision variant of a Speech Model (`q4_k`, `q5_0`, `f16`). Different Quantizations of the same weights are separate Speech Models with separate Model IDs.

**Installed Speech Model** - a Speech Model whose weights are on the user's disk. Every one was chosen by the user, the first on first launch, and every one can be removed; the user may have none. _Avoid_: bundled, built-in, default model.

**Curated Speech Model** - a Speech Model Codictate offers in the main Settings list. Everything else is reachable only through the browse modal ("Browse all models" in Settings). Curation is a recommendation Codictate stands behind, not a capability difference.

**Transcription Language** - the language the user has fixed for recognition, or automatic detection.

**Detected Language** - the language the Speech Engine settled on when the Transcription Language is automatic. One per Dictation or File Transcription: a Dictation that switches language partway is still written in its Detected Language.

**Translate to English** - a mode where the Speech Engine outputs English regardless of the spoken language, rather than transcribing verbatim. Distinct from Transcription Language, which selects the input language.

**File Transcription** - transcribing an existing audio or video file with the File Transcription Settings, or with a Speech Model and Transcription Language the request names. Asked for from the command line or in Codictate's window. Not a Dictation: no Dictation Shortcut, no microphone, no Dictionary or Formatting Mode, and nothing is pasted; the result is the Raw Transcript after Punctuation Restoration where it applies, in English when Translate to English is on (from the command line, only when the request asks for it). File Transcriptions run one at a time, and never make a Dictation wait. Only those asked for in Codictate's window are kept in History; one asked for from the command line belongs to whoever asked.

**File Transcription Settings** - the Speech Model, Transcription Language and Translate to English choice that File Transcriptions use, chosen apart from the ones Dictations use. One from the command line takes only the Speech Model and Transcription Language from them; it translates only when asked. They start out as the Dictation's, so they differ only once the user picks otherwise. Kept runnable the same way: when the chosen Speech Model goes away, they fall back to the Dictation's.

**History** - the user's record of past Dictations and of File Transcriptions asked for in Codictate's window.

**Timed Transcript** - a Raw Transcript together with when each part of it was spoken in the file. Its text is always exactly the File Transcription's text, never a variant of it. Not every Speech Model can produce one. Avoid "segments" and "timestamps" when talking about the domain.

**Caption File** - an SRT or VTT file made from a Timed Transcript, for showing the words on screen alongside the audio or video.

**Caption** - one span of the transcript a Caption File shows on screen on its own, with when it appears and disappears. Its text is exactly that span of the File Transcription's text. Avoid "cue", "segment" and "subtitle" when talking about the domain.

**Words per Caption** - the most words one Caption may hold, or Automatic, where Captions are cut by length on screen alone. Chosen when saving a Transcript Export, not when transcribing, and remembered for the next one; from the command line it is Automatic unless the call asks for one. A Caption still ends early at the end of a sentence or a pause, so it can hold fewer. Where a Speech Model times only whole parts of the transcript, word times inside a part are estimated, so short Captions can drift from the speech.

**Transcript Export** - saving a File Transcription as a file in a folder the user picks, as text, as a Caption File, or as JSON. The file is named after the transcribed file, with a number added when that name is taken, so it never replaces a file. A Caption File, and the timing inside JSON, need a Timed Transcript.

**Processing Time** - how long a File Transcription took, from when Codictate began reading the file to when the transcript was ready. Time spent waiting behind other File Transcriptions does not count. Distinct from the audio's own length.

**Live Transcription** - a mode where the words appear at the cursor while the user is still speaking, rather than only after the Dictation ends. A word appears once it is settled and is never taken back. Requires a Parakeet Speech Model (either one), and a Transcription Language that Parakeet supports. Only a Dictation that places its text at the cursor can be a Live Transcription, since a Live Transcription produces no Dictation Outcome to hand back. Parakeet detects the spoken language itself, so the user does not choose one: the Transcription Language is automatic for the whole time a Parakeet Speech Model is selected. Previously labelled "Stream mode".

**Parakeet Preparation** (retired) - the seconds-long work of fitting Parakeet's weights to the device before they could transcribe, which Parakeet needed while it ran on the Neural Engine. Parakeet now loads in under a second with nothing to prepare, so the term names nothing current. A Dictation's Parakeet still starts loading when its recording starts, so the load overlaps the speech. See `docs/adr/0013-parakeet-runs-on-parakeet-cpp.md`.
_Avoid_: Cold Start

## Formatting

**Raw Transcript** - the text a Speech Engine produced, before any rewriting.

**Punctuation Restoration** - adding punctuation and capital letters to a Raw Transcript, never removing a capital and never changing, adding or removing any word. Danish only. Always applied to ekko-v1-tiny, whose Raw Transcript has neither; an opt-in for hviske only (the Add punctuation switch, off by default); never applied to Edda, whose own punctuation is already as good, or to any other Whisper Speech Model, which punctuate on their own, or to Live Transcription. It runs on the Raw Transcript before the brand table, the Dictionary and any Formatting Mode, and the Raw Transcript stays what the Speech Engine said. Not a Formatting Mode: it is not chosen per app and does not rewrite.

**Punctuation Model** - the weights that perform Punctuation Restoration (ekko-pnc). Distinct from a Speech Model, which recognises speech, and a Formatting Model, which rewrites text.

**Formatting Mode** - a named rewriting behaviour applied to a Raw Transcript before it is pasted (for example turning spoken words into an email). "Off" is a Formatting Mode.

**Formatting Backend** - what executes a Formatting Mode: llama.cpp running a local model, or Apple Intelligence on macOS 26+.

**Formatting Model** - the model the user selects to rewrite a transcript, such as Qwen or S1-mini by Superwhisper. Distinct from the Formatting Mode, which describes the requested writing behaviour, and the Speech Model, which recognises speech.

**Tone** - how casual or formal the rewritten text should read, chosen separately for each Formatting Mode (Messages, Slack, Document). Onboarding asks for one overall Tone and seeds each mode's Tone from it; the user can diverge per mode afterwards. Distinct from Writing Style.

**Writing Style** - the single, global casual-to-formal setting for the S1-mini Formatting Model. Applies across all Formatting Modes and has its own scale, so it is not interchangeable with a Tone.

## Distribution

**Vendor Binary** - a third-party executable Codictate ships and invokes as a subprocess (`crispasr`, `parakeet-cli`, `llama-completion`). Distinct from a **Native Helper**, which is a binary Codictate itself authors (`KeyListener`, `CodictateWindowsHelper`, `CodictateParakeetHelper`, `CodictateWindowHelper`, `CodictateObserverHelper`).

**Mirror** - a copy of a third-party Speech Model or Punctuation Model that Codictate hosts itself, so a download never depends on upstream: the repository is access-gated (hviske), it ships a format no ASR Harness reads, so the Mirror carries Codictate's conversion (Edda), or it could change or disappear under a shipped release (ekko-v1-tiny, ekko-pnc, and the curated Parakeet V3 and Fluid Speech Pro q4_k GGUF files Parakeet loads on macOS).

## Benchmarking

**Benchmark Run** - one named, timestamped execution of the speech benchmark, recorded as a single result file with the hardware it ran on.

**Benchmark Combination** - one (Harness, Speech Model, dataset, language) tuple. "Already benchmarked" is a property of a Combination, not of a Speech Model.

**Sample** - one utterance from a dataset. Sample count is recorded per Combination, so the same Combination can exist at different depths across Benchmark Runs.

**Sample Cursor** - how many of a dataset's ordered clips one Benchmark Combination has already been measured on, as an integer offset. Derived from the `sampleRange` each result leaf records, never hand-maintained. `--samples N` is a delta from it, so sessions accumulate and no clip is ever measured twice.

**Warmup Reservation** - the first three entries of every dataset's ordered manifest, replayed at the start of every (Speech Model, dataset) session to warm the model. Never scored, and never consumed by the Sample Cursor.

**Term Test** - a speech benchmark dataset of English and Danish sentences dense with brand and tech terms, scored on whether each term comes out with its exact spelling and casing. Its terms are split into Seen Terms and Unseen Terms, so a model that only memorised a list shows up as one.
_Avoid_: brand test, casing test

**Seen Term** - a Term Test term that also appears in training data for a model being trained to spell terms.

**Unseen Term** - a Term Test term that never appears in any training data. It measures whether a model learned to spell terms in general, not a fixed list.

**Candidate** - a local Speech Model file that is not in the catalog, measured by the speech benchmark under its own Model ID starting with `candidate-` (a Codictator training candidate). Its results never reach the published Benchmark Runs.
_Avoid_: test model, custom model

**Training Lexicon** - the versioned list of brand and tech terms that synthetic training scripts are written around. It holds every Seen Term and never an Unseen Term.
_Avoid_: word list, vocabulary

**Manifest Fingerprint** - a stable hash of a dataset's ordered clip-ID list, stored beside every recorded range. A Sample Cursor offset is meaningful only against the ordering it was recorded under, so a mismatch stops the Benchmark Run.
