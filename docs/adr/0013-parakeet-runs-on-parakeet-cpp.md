# Parakeet runs on parakeet.cpp on macOS, from a patched source build

On macOS the Parakeet Speech Engine ran on FluidAudio, which compiles Parakeet's Core ML weights for the Neural Engine. That compile is a Parakeet Preparation: 12 to 19 s on the Mac, and 16.5 s inside the iPhone keyboard extension, and it is not paid once. It comes back after a system update, when another installed copy of Codictate (another release channel, a development build) has used the same weights, or when macOS frees disk space, and nothing can tell ahead of a load whether it will. Earlier workarounds (loading while the user speaks, one helper executable name per channel so channels stop evicting each other's compiled encoder) only hid it.

Parakeet now runs on parakeet.cpp inside the same Native Helper, `CodictateParakeetHelper`. The helper's commands (`transcribe`, `transcribe-session`, `stream`) and its stdout protocol are unchanged. The one contract change is the model argument: a `.gguf` file path instead of a Core ML directory. Windows keeps Parakeet on parakeet-rs and the ONNX weights for now (codictate#113).

Why:

- **No compile.** parakeet.cpp loads the GGUF in under a second, every time, with nothing to prepare. Parakeet Preparation is retired as a term and as a code path.
- **Memory.** Upstream parakeet.cpp copies the weights into its own buffers on load. Codictate's patch maps the GGUF and uses the mapped bytes in place (mmap, zero copy), which cuts the load peak from 1371 MB to 231 MB.
- **Accuracy is better, not worse.** Pooled WER over macOS FLEURS `da_dk`, `es_419`, `hu_hu` and LibriSpeech: FluidAudio Parakeet v3 9.46%, parakeet.cpp Parakeet V3 q4_k 8.74%, Fluid Speech Pro q4_k 7.71%.
- **A second Speech Model for free.** The same engine runs Fluid Speech Pro, FluidVoice's fine-tune of Parakeet TDT 0.6B v3, so Parakeet now has two Speech Models on macOS: Parakeet V3 (NVIDIA's original, Model ID `parakeet-tdt-0.6b-v3` kept so stored selections and Windows keep working) and Fluid Speech Pro (`fluid-speech-pro-q4_k`, macOS only for now, marked recommended for multilingual). Both come from Codictate Mirrors at pinned commits with a sha256 checked on download, and both can do everything Parakeet could: Batch Dictation, File Transcription, `codictate transcribe`, Live Transcription with both its sub-modes, automatic language and ITN.

## Considered Options

- **Keep FluidAudio.** Rejected. The Preparation is the problem and FluidAudio cannot remove it: the compile belongs to the Neural Engine, and every mitigation so far moved it around rather than away (`docs/research/PARAKEET_COLD_LOAD.md`). It also scored worse on the same clips.
- **Spawn `parakeet-cli` per call, as ekko does.** Rejected. It would reload the model for every Live Transcription partial, and the helper's microphone capture, VAD and paste would have to be rewritten around a process that cannot hold state between calls. Keeping parakeet.cpp inside the existing helper changes one argument and nothing a caller sees.
- **Unpatched parakeet.cpp.** Rejected on memory: a 1371 MB load peak for a model Codictate sells as light is a regression from FluidAudio, and Live Transcription keeps the helper loaded while the user dictates.
- **parakeet.cpp with Codictate's mmap patch, inside the helper (chosen).**

## Consequences

- **We maintain a patch.** The mmap/zero-copy change lives in Codictate's tree and is reapplied on every parakeet.cpp bump. There is no upstream PR, by choice.
- **parakeet.cpp is built from source on macOS.** This amends ADR-0001, which says nothing on the supported platforms is built from source: the patched library has no upstream release asset, so the macOS build compiles it. ekko's `parakeet-cli` (ADR-0002) stays a pinned prebuilt Vendor Binary.
- **Windows is unchanged for now.** The Windows helper still runs Parakeet V3 on parakeet-rs and ONNX, and Fluid Speech Pro is not offered there (codictate#113).
- **The engine id is `parakeet`.** The old id `whisperkit` (a misnomer from before FluidAudio) is gone. Stats rows written with it read back as `parakeet`; nothing else persisted it.
- **Migration on update.** A Mac that had Parakeet V3 installed has a Core ML folder (`models/parakeet-tdt-0.6b-v3`, or the older `-coreml` name) and no GGUF. That Speech Model reads as having an update pending rather than as deleted: the heal pass leaves the selection and Live Transcription alone instead of switching to Large V3 Turbo and announcing missing weights, a Dictation on it is blocked with `speech_model_update_pending` and says the new weights are downloading, and Codictate starts the GGUF download at launch, shown on the Models page like any download. Readiness says the same as the press, so Live Transcription is not shown as ready meanwhile. The launch download is not retried: if it fails or is cancelled, the press says so and asks the user to download Parakeet V3 again on the Models page. The old Core ML folder (about 500 MB) is deleted only once the GGUF is installed and its sha256 verified, or when the user deletes Parakeet V3.
- **Loading while the user speaks stays.** A Batch Dictation on Parakeet still spawns its helper when recording starts, and Live Transcription still opens the microphone before loading. The load is short now, but overlapping it with the speech costs nothing.
