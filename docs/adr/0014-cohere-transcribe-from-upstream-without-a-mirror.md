# Cohere Transcribe is its own Speech Engine on crispasr, downloaded from upstream without a Mirror

Cohere Labs released Transcribe 2 and Transcribe 2 Nano on 2026-12-04 (codictate#118). crispasr v0.8.57 runs both through a new `cohere_v2` backend, and its maintainer publishes the GGUF files at `cstr/cohere-transcribe-2.0-GGUF` and `cstr/cohere-transcribe-2.0-nano-GGUF`. Codictate offers them as **Cohere Transcribe**, a Speech Engine of its own that the crispasr ASR Harness runs with `--backend cohere_v2`. Every Quantization upstream publishes is a Speech Model on desktop, and Nano q4_k is the one on iOS. The weights download straight from the upstream repos, pinned to a commit and to each file's sha256, with no Mirror.

## Considered Options

- **Whisper Speech Models with a per-model backend flag, the way Edda is a Whisper Speech Model.** Rejected. Edda loads on Whisper's own backend and only pins a language. Cohere's weights, backend and language set all differ from Whisper's, which is the same reason hviske and ekko became Speech Engines (ADR-0004).
- **Fold them into hviske's Speech Engine, since both are Cohere models on crispasr.** Rejected. hviske is Danish-only, on the older `cohere` backend, and named after its fine-tune. Transcribe 2 speaks 14 other languages and no Danish.
- **Mirror them, as every other third-party Speech Model is mirrored.** Not done now. A Mirror exists for three reasons (see Mirror in `GLOSSARY.md`): the source is gated, it needs a conversion, or it could change or disappear. The repos are not gated and need no conversion. Pinning the commit in the download URL and checking each file's sha256 already guard against a change; both repos changed on release day, so a change is the likely risk. That leaves only the risk that the repos are deleted, and they belong to the maintainer of the crispasr runtime Codictate already pins. Mirroring 13 files (about 13 GB) for that risk alone was not worth it.

## Consequences

- A deleted or rewritten upstream repo makes these Speech Models undownloadable until a Mirror is made. Installed weights keep working. `model-download-reachability.manual.ts` is how anyone finds out.
- crispasr moves to v0.8.57 on desktop and iOS together, and Whisper, Edda and hviske run on that build too. v0.8.57 turned `-dl` into a standalone language-ID command that ignores the VAD and loads its own `ggml-tiny.bin`, so Whisper's automatic language detection now runs as two steps (VAD export, then `-dl --lid-model` on the speech only); see `engines/language-detection.ts` and AGENTS.md.
- Cohere Transcribe always asks for the clean transcript (`--transcript-mode clean`), which drops fillers, false starts and repetitions. There is no setting for the verbatim one.
- The model does not report the language it detected, so a Cohere Transcribe run in automatic mode has no Detected Language.
- The curated Quantizations were benchmarked on 2026-12-08 (results `2026-12-08_15-00-50_2026-12-cohere-transcribe-2`): Transcribe 2 q4_k is the most accurate Codictate Speech Model on English and Spanish, at about six times Parakeet's time per second of audio and 1.5 GB of RAM.
