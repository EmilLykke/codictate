/**
 * Speech model catalog: whisper.cpp GGML files (stock Whisper and the Danish Edda), the
 * Parakeet Speech Models (Quantizations of Parakeet V3 and Fluid Speech Pro: GGUF for
 * parakeet.cpp on macOS, Parakeet V3 as ONNX on Windows), Cohere Transcribe (crispasr cohere_v2 backend), hviske
 * (Danish, crispasr cohere backend) and ekko.
 */

import {
  COHERE_TRANSCRIBE_CRISPASR_BACKEND,
  HVISKE_CRISPASR_BACKEND,
  type CrispasrBackendId,
} from './asr-harness'
import type { PlatformRuntime } from './platform'
import { TRANSCRIPTION_LANGUAGE_OPTIONS } from './transcription-languages'

/**
 * Speech Engine ids.
 *
 * `hviske` is its own Engine rather than a `whisper_cpp` entry, because the Engine id
 * is what every consumer in the codebase keys download shape, runtime path and UI
 * grouping off:
 *
 * - hviske weights are GGUF files that only crispasr's `cohere` backend can load.
 *   whisper.cpp and llama.cpp cannot read them, so they are not whisper.cpp weights in
 *   any usable sense.
 * - They come from a Mirror repo, not from `ggerganov/whisper.cpp`, so the
 *   `whisperModelDownloadUrl` builder that every `whisper_cpp` model uses would
 *   produce a dead URL.
 * - Every existing `engine === 'whisper_cpp'` filter (TRANSLATE_CAPABLE_MODEL_IDS in
 *   dictation-plan.ts, the Settings model list) would otherwise pick hviske up
 *   silently. A separate id keeps it out of all of them by construction, and the surfaces
 *   that *should* offer hviske name it explicitly instead - see BROWSABLE_SPEECH_MODELS.
 *
 * Reusing `parakeet` would be worse still: that id routes to the Parakeet native
 * helper. Note that Engine stays distinct from ASR Harness - that hviske has to run
 * under crispasr is a Harness fact, expressed in src/shared/asr-harness.ts and in the
 * transcription path, not in this id.
 *
 * `ekko` is its own Engine for the same reasons as hviske: its GGUF weights load only in the
 * `parakeet-cli` Harness, they come from their own Mirror, and no `whisper_cpp` filter may
 * pick them up. It is RyeAI's Danish ekko-v1-tiny, and never "Parakeet": that name belongs to
 * the `parakeet` engine.
 *
 * `parakeet` runs NVIDIA's Parakeet architecture in `CodictateParakeetHelper`: on parakeet.cpp
 * on macOS (ADR-0013), on parakeet-rs on Windows. It used to be called `whisperkit`, a
 * misnomer from before the helper ran FluidAudio; only stats rows written then still say so.
 *
 * `cohere` is Cohere Transcribe (ADR-0014): Cohere Labs' Transcribe 2 weights, which load only
 * under crispasr's `cohere_v2` backend. Its own Engine for hviske's reasons (weights, backend
 * and language set all differ from Whisper's), and not hviske's either: hviske is Danish only,
 * on the older `cohere` backend, and named after its fine-tune.
 */
export type SpeechEngineId =
  'whisper_cpp' | 'parakeet' | 'cohere' | 'hviske' | 'ekko'

export type SpeechModelModeSupport = 'normal' | 'stream' | 'both'

/** European-language set aligned with Parakeet TDT v3 multilingual (25 locales we expose in Settings). */
const PARAKEET_V3_TRANSCRIPTION_LANGUAGE_IDS = [
  'en',
  'es',
  'fr',
  'de',
  'it',
  'pt',
  'pl',
  'nl',
  'ru',
  'cs',
  'el',
  'fi',
  'sv',
  'da',
  'ro',
  'hu',
  'sk',
  'hr',
  'sl',
  'bg',
  'uk',
  'et',
  'lv',
  'lt',
  'ca',
] as const

/**
 * Mirror repo for the hviske weights. `syvai/hviske-v5-tiny` is `gated: manual`, so the
 * app cannot download from upstream on a user's behalf; this repo is public and ungated,
 * and carries all five Quantizations. Re-mirroring is a maintainer job:
 * `scripts/mirror-hviske.ts`, see docs/HVISKE_MIRROR.md.
 */
export const HVISKE_MIRROR_REPO_ID = 'emillykkegrann/hviske-v5-tiny-GGUF'

/**
 * The Mirror commit hviske downloads from, rather than `main`: its head on 2026-08-17, a
 * README edit on top of the commit that uploaded all five Quantizations. Each entry's
 * `sha256` is the LFS hash at this commit. Moving it means re-reading all five.
 */
export const HVISKE_MIRROR_REVISION = '146389ba4a6b3731d7a4463d6a4c3e4353d77651'

/**
 * Mirror repo for Parakeet V3 on macOS: NVIDIA's `nvidia/parakeet-tdt-0.6b-v3` converted to a
 * q4_k GGUF that parakeet.cpp loads (ADR-0013). Windows does not use it: it downloads the ONNX
 * weights parakeet-rs reads (model-manager.ts).
 */
export const PARAKEET_V3_MIRROR_REPO_ID =
  'emillykkegrann/parakeet-tdt-0.6b-v3-GGUF'

/** The Parakeet V3 Mirror commit the GGUF downloads from; the entry's `sha256` is its LFS hash there. */
export const PARAKEET_V3_MIRROR_REVISION =
  'd1e2ec131332baa54db03d7ced1bf6c633210c39'

/**
 * Mirror repo for Fluid Speech Pro: FluidVoice's fine-tune of Parakeet TDT 0.6B v3 as a q4_k
 * GGUF (CC BY 4.0). macOS only for now.
 */
export const FLUID_SPEECH_PRO_MIRROR_REPO_ID =
  'emillykkegrann/fluid-speech-pro-GGUF'

/** The Fluid Speech Pro Mirror commit the GGUF downloads from; the entry's `sha256` is its LFS hash there. */
export const FLUID_SPEECH_PRO_MIRROR_REVISION =
  'c59a820aaa793c7ef5d65b2d80f64d941c6f6f51'

/**
 * parakeet.cpp's own GGUF repo, where mudler publishes NVIDIA's Parakeet TDT 0.6B v3 converted
 * for parakeet.cpp in every Quantization (the Parakeet V3 Mirror is a byte copy of its q4_k).
 * The browse-only Parakeet V3 Quantizations download from it directly, with no Mirror, on
 * ADR-0014's terms: not gated, no conversion, and the commit and each file's sha256 pin the
 * bytes. Its files are named `tdt-0.6b-v3-<quant>.gguf`, so each entry sets
 * `huggingFaceFileName` and installs under its Model ID.
 */
export const PARAKEET_CPP_GGUF_REPO_ID = 'mudler/parakeet-cpp-gguf'

/** The commit the Parakeet V3 Quantizations download from; each entry's `sha256` is its LFS hash there. */
export const PARAKEET_CPP_GGUF_REVISION =
  '07a08a3a405d20c5434b9a1442f6e6cf571f57ad'

/**
 * FluidVoice's own GGUF repo for Fluid Speech Pro (CC BY 4.0). The browse-only q8_0 and f32
 * download from it directly, with no Mirror, on ADR-0014's terms.
 */
export const FLUID_SPEECH_PRO_UPSTREAM_REPO_ID =
  'FluidVoice-Labs/fluid-speech-pro-gguf'

/** The commit Fluid Speech Pro's q8_0 and f32 download from; each entry's `sha256` is its LFS hash there. */
export const FLUID_SPEECH_PRO_UPSTREAM_REVISION =
  'fee970d9ac83f6d236632d39b67cbec12f5a9020'

/** hviske is Danish-only, so a run pins `--language da` rather than auto-detecting. */
export const HVISKE_TRANSCRIPTION_LANGUAGE_ID = 'da'

/**
 * Mirror repo for the Edda v0.2 GGML weights. `danish-foundation-models/edda-v0.2` ships
 * fp16 safetensors only, which no ASR Harness reads, so Codictate converts them and hosts
 * the result. Re-mirroring is a maintainer job: `scripts/mirror-edda.ts`, see
 * docs/EDDA_MIRROR.md.
 */
export const EDDA_MIRROR_REPO_ID = 'emillykkegrann/edda-v0.2-GGML'

/**
 * The Mirror commit Edda downloads from, rather than `main`: its head on 2026-10-08. Each
 * entry's `sha256` is the LFS hash at this commit. Moving it means re-reading all three.
 */
export const EDDA_MIRROR_REVISION = 'a0b269db8f95e94a483a913e36ae1420e58d6819'

/** Edda v0.2 is a Danish fine-tune, so a run pins `--language da` like hviske. */
export const EDDA_TRANSCRIPTION_LANGUAGE_ID = 'da'

/**
 * Mirror repo for the ekko-v1-tiny GGUF: a byte-for-byte copy of `RyeAI/ekko-v1-tiny`'s
 * q5_0 file, hosted so a shipped release does not depend on the upstream staying unchanged.
 * Re-mirroring is a maintainer job: `scripts/mirror-ekko.ts`, see docs/EKKO_MIRROR.md.
 */
export const EKKO_V1_TINY_MIRROR_REPO_ID = 'emillykkegrann/ekko-v1-tiny-GGUF'

/**
 * The Mirror commit ekko downloads from, rather than `main`: published 2026-10-29. The
 * entry's `sha256` is the GGUF's LFS hash at this commit. Moving it means re-reading it.
 */
export const EKKO_V1_TINY_MIRROR_REVISION =
  'd60b91ae714fdccf4ecd7a9f22a06b349c87ffc1'

/** ekko-v1-tiny is Danish only, so a run is pinned to Danish (parakeet-cli takes no language). */
export const EKKO_TRANSCRIPTION_LANGUAGE_ID = 'da'

/**
 * Cohere Transcribe 2's GGUF repo, published by crispasr's maintainer. Downloaded from directly,
 * with no Mirror (ADR-0014): not gated, no conversion, and the commit and each file's sha256
 * pin the bytes.
 */
export const COHERE_TRANSCRIBE_2_REPO_ID = 'cstr/cohere-transcribe-2.0-GGUF'

/** The commit Cohere Transcribe 2 downloads from; each entry's `sha256` is its LFS hash there. */
export const COHERE_TRANSCRIBE_2_REVISION =
  '2965d8452a2b9f951439f66bc287ec469a4118af'

/** Cohere Transcribe 2 Nano's GGUF repo, from the same publisher and on the same terms. */
export const COHERE_TRANSCRIBE_2_NANO_REPO_ID =
  'cstr/cohere-transcribe-2.0-nano-GGUF'

/** The commit Cohere Transcribe 2 Nano downloads from; each entry's `sha256` is its LFS hash there. */
export const COHERE_TRANSCRIBE_2_NANO_REVISION =
  '9a191d6b52e9f34aeb69411cb801c0ec4931f857'

/**
 * The 14 languages Cohere Transcribe speaks (model card): Arabic, Chinese, Dutch, English,
 * French, German, Greek, Italian, Japanese, Korean, Polish, Portuguese, Spanish and Vietnamese.
 * No Danish or any other Nordic language. Chinese is both Mandarin ids, which share crispasr's
 * `zh`, so 15 ids name 14 languages.
 */
const COHERE_TRANSCRIBE_TRANSCRIPTION_LANGUAGE_IDS = [
  'ar',
  'de',
  'el',
  'en',
  'es',
  'fr',
  'it',
  'ja',
  'ko',
  'nl',
  'pl',
  'pt',
  'vi',
  'zh-cn',
  'zh-tw',
] as const

/**
 * How crispasr decodes a Whisper Speech Model (ADR-0010).
 * - `timestamps`: no `-nt`, with whisper.cpp's own VAD, beam search and a prompt (ADR-0011);
 *   Raw Transcript and Timed Transcript (segment times, no words) come from crispasr's JSON.
 * - `nt-vad`: `-nt` with `--backend whisper`, decoding the slices Codictate cut at pauses
 *   (`--vad-import`, issue #83); no Timed Transcript.
 */
export type WhisperDecoding = 'timestamps' | 'nt-vad'

export interface SpeechModel {
  id: string
  engine: SpeechEngineId
  modeSupport: SpeechModelModeSupport
  /**
   * The file under the models root: a ggml or GGUF file name, and its name in the download
   * repo unless `huggingFaceFileName` says otherwise. Parakeet V3 on Windows is the
   * exception: it installs the ONNX directory model-manager.ts names instead.
   */
  artifactName: string
  downloadSizeMB: number
  peakRamMB: number
  label: string
  description: string
  /** Always visible in the model picker (not just browse modal). */
  curated?: boolean
  translationSupport: boolean
  /**
   * Hugging Face repo for downloadable models. Unset for the stock whisper.cpp weights,
   * which come from `ggerganov/whisper.cpp`; set on a single-file Speech Model it names the
   * Mirror, or the upstream repo (ADR-0014), the file downloads from instead.
   */
  huggingFaceRepoId?: string
  /**
   * The file's name in `huggingFaceRepoId`, where it differs from `artifactName`: the file is
   * downloaded under this name and installed under `artifactName`. The Parakeet V3
   * Quantizations from parakeet.cpp's repo, which names them `tdt-0.6b-v3-<quant>.gguf`.
   */
  huggingFaceFileName?: string
  /**
   * Hugging Face commit the download is fetched from, rather than `main`, for every Mirror
   * file. The commit id names the whole file tree, so nothing pushed to the repo later can
   * reach a download. A revision alone is not trusted: every Mirror file carries `sha256` too.
   */
  huggingFaceRevision?: string
  /**
   * Expected sha256 of the downloaded file, lowercase hex, so a download that differs from
   * the pinned bytes is refused rather than installed. Set on every single-file Speech
   * Model: Edda, which Codictate produced itself; hviske, read from the Mirror's LFS
   * metadata at `HVISKE_MIRROR_REVISION`; the Parakeet GGUFs and ekko, read from their
   * Mirrors' or upstream repos' LFS metadata; and the stock Whisper weights, read from the LFS metadata of
   * `WHISPER_CPP_MODELS_REVISION`. On Windows Parakeet V3's ONNX files are checked against
   * their own table in model-manager.ts instead.
   */
  sha256?: string
  /**
   * The platforms this Speech Model is offered on; absent means every platform. A Speech
   * Model left out on a platform reads as not installed there, cannot be downloaded, and is
   * not listed (`speechModelOfferedOn`).
   */
  platforms?: readonly PlatformRuntime[]
  /** Transcription language ids (from transcription-languages) Parakeet v3 supports; empty = use Whisper rules */
  supportedTranscriptionLanguageIds?: readonly string[]
  /**
   * `whisper_cpp` only. `timestamps` only after the Speech Model passed the long-audio check
   * (src/bun/utils/whisper/engines/long-audio.manual.ts); absent means `nt-vad`, Edda's path.
   * Flip it here and nowhere else.
   */
  whisperDecoding?: WhisperDecoding
  /**
   * `nt-vad` only. `false` decodes without the dictation `--prompt` (ADR-0011), for a Speech
   * Model whose long-audio check fails with it; absent means the prompt, by the same rule as
   * `timestamps`. Read by `ntVadPromptForModel`.
   */
  ntVadPrompt?: false
}

export const SPEECH_MODELS: SpeechModel[] = [
  // ── Curated models (always visible in picker) ──────────────────────
  //
  // ── Parakeet ────────────────────────────────────────────────────────
  //
  // The two curated Speech Models on the Parakeet Speech Engine (ADR-0013); more Quantizations
  // of both follow, browse-only. On macOS both curated ones are q4_k GGUFs
  // that parakeet.cpp loads in `CodictateParakeetHelper`; on Windows Parakeet V3 is still the
  // ONNX weights parakeet-rs reads (model-manager.ts), and Fluid Speech Pro is not offered.
  //
  // `downloadSizeMB` is the GGUF in MiB (675200864 and 675201184 bytes). `peakRamMB` is the
  // helper's load peak on macOS with Codictate's mmap patch to parakeet.cpp (ADR-0013).
  // Accuracy, macOS, FLEURS da/es/hu plus LibriSpeech pooled WER: Parakeet V3 q4_k 8.74,
  // Fluid Speech Pro q4_k 7.71 (FluidAudio's Core ML Parakeet v3 measured 9.46).
  {
    id: 'parakeet-tdt-0.6b-v3',
    engine: 'parakeet',
    modeSupport: 'both',
    artifactName: 'parakeet-tdt-0.6b-v3-q4_k.gguf',
    downloadSizeMB: 644,
    peakRamMB: 231,
    label: 'Parakeet V3',
    description: 'NVIDIA model · 25 European languages, fastest',
    curated: true,
    translationSupport: false,
    huggingFaceRepoId: PARAKEET_V3_MIRROR_REPO_ID,
    huggingFaceRevision: PARAKEET_V3_MIRROR_REVISION,
    sha256: '993d73feb4206dadda865ab25bd64b50c48dc4d013c3bf6126a721f28b1d5ee8',
    supportedTranscriptionLanguageIds: PARAKEET_V3_TRANSCRIPTION_LANGUAGE_IDS,
  },
  {
    id: 'fluid-speech-pro-q4_k',
    engine: 'parakeet',
    modeSupport: 'both',
    artifactName: 'fluid-speech-pro-q4_k.gguf',
    downloadSizeMB: 644,
    peakRamMB: 231,
    label: 'Fluid Speech Pro',
    description:
      "FluidVoice's Parakeet fine-tune · 25 European languages, most accurate",
    curated: true,
    translationSupport: false,
    huggingFaceRepoId: FLUID_SPEECH_PRO_MIRROR_REPO_ID,
    huggingFaceRevision: FLUID_SPEECH_PRO_MIRROR_REVISION,
    sha256: 'b903c2e271de38a7275561ec782bf653a846eb6f4b06c5f6aa437958c50d2fae',
    supportedTranscriptionLanguageIds: PARAKEET_V3_TRANSCRIPTION_LANGUAGE_IDS,
    platforms: ['macos'],
  },

  // ── Parakeet, browse-only Quantizations (macOS) ─────────────────────
  //
  // The other Quantizations of the same two models, for parakeet.cpp on macOS only (Windows
  // runs Parakeet V3 as ONNX and has no GGUF path). Not curated: they live in the browse
  // modal, and the Settings "Parakeet Speech Models" section lists them once installed or
  // downloading. Downloaded from upstream at a pinned commit with a sha256 per file, no Mirror
  // (ADR-0014's reasoning): Parakeet V3's from parakeet.cpp's repo, renamed to the Model ID on
  // install, Fluid Speech Pro's from FluidVoice's. Never an update pending: no Core ML install
  // ever stood for them.
  //
  // `downloadSizeMB` is the file in MiB. `peakRamMB` is an estimate until a Benchmark Run
  // measures them: q4_k's measured 231 MB scaled by file size. Not benchmarked for accuracy.
  {
    id: 'parakeet-tdt-0.6b-v3-f16',
    engine: 'parakeet',
    modeSupport: 'both',
    artifactName: 'parakeet-tdt-0.6b-v3-f16.gguf',
    downloadSizeMB: 1374,
    peakRamMB: 493,
    label: 'Parakeet V3 F16',
    description:
      'NVIDIA model · 25 European languages, full precision, largest',
    translationSupport: false,
    huggingFaceRepoId: PARAKEET_CPP_GGUF_REPO_ID,
    huggingFaceRevision: PARAKEET_CPP_GGUF_REVISION,
    huggingFaceFileName: 'tdt-0.6b-v3-f16.gguf',
    sha256: '8ba47343e1e919895aca90e099150a01ed203ee0942d8ed31e27295efc5abb22',
    supportedTranscriptionLanguageIds: PARAKEET_V3_TRANSCRIPTION_LANGUAGE_IDS,
    platforms: ['macos'],
  },
  {
    id: 'parakeet-tdt-0.6b-v3-q8_0',
    engine: 'parakeet',
    modeSupport: 'both',
    artifactName: 'parakeet-tdt-0.6b-v3-q8_0.gguf',
    downloadSizeMB: 897,
    peakRamMB: 322,
    label: 'Parakeet V3 Q8',
    description:
      'NVIDIA model · 25 European languages, Q8_0 quantized, near full precision',
    translationSupport: false,
    huggingFaceRepoId: PARAKEET_CPP_GGUF_REPO_ID,
    huggingFaceRevision: PARAKEET_CPP_GGUF_REVISION,
    huggingFaceFileName: 'tdt-0.6b-v3-q8_0.gguf',
    sha256: '4d69a4a6683f4f2d952bad794c1357ca6eb628027695b4699c5a9ad4cd07d757',
    supportedTranscriptionLanguageIds: PARAKEET_V3_TRANSCRIPTION_LANGUAGE_IDS,
    platforms: ['macos'],
  },
  {
    id: 'parakeet-tdt-0.6b-v3-q6_k',
    engine: 'parakeet',
    modeSupport: 'both',
    artifactName: 'parakeet-tdt-0.6b-v3-q6_k.gguf',
    downloadSizeMB: 775,
    peakRamMB: 278,
    label: 'Parakeet V3 Q6',
    description:
      'NVIDIA model · 25 European languages, Q6_K quantized, smaller than Q8',
    translationSupport: false,
    huggingFaceRepoId: PARAKEET_CPP_GGUF_REPO_ID,
    huggingFaceRevision: PARAKEET_CPP_GGUF_REVISION,
    huggingFaceFileName: 'tdt-0.6b-v3-q6_k.gguf',
    sha256: '5fe7e4631e645463c1f33a597391814bbb9d518b703191e936fb7ccfd2d717aa',
    supportedTranscriptionLanguageIds: PARAKEET_V3_TRANSCRIPTION_LANGUAGE_IDS,
    platforms: ['macos'],
  },
  {
    id: 'parakeet-tdt-0.6b-v3-q5_k',
    engine: 'parakeet',
    modeSupport: 'both',
    artifactName: 'parakeet-tdt-0.6b-v3-q5_k.gguf',
    downloadSizeMB: 707,
    peakRamMB: 254,
    label: 'Parakeet V3 Q5',
    description:
      'NVIDIA model · 25 European languages, Q5_K quantized, one step above Q4',
    translationSupport: false,
    huggingFaceRepoId: PARAKEET_CPP_GGUF_REPO_ID,
    huggingFaceRevision: PARAKEET_CPP_GGUF_REVISION,
    huggingFaceFileName: 'tdt-0.6b-v3-q5_k.gguf',
    sha256: '5ebd1d55609b5ad9dac1c457eeb87a9904f199d6fbbb738453182d010646c2e4',
    supportedTranscriptionLanguageIds: PARAKEET_V3_TRANSCRIPTION_LANGUAGE_IDS,
    platforms: ['macos'],
  },
  {
    id: 'fluid-speech-pro-f32',
    engine: 'parakeet',
    modeSupport: 'both',
    artifactName: 'fluid-speech-pro-f32.gguf',
    downloadSizeMB: 2392,
    peakRamMB: 858,
    label: 'Fluid Speech Pro F32',
    description:
      "FluidVoice's Parakeet fine-tune · 25 European languages, full 32-bit precision, largest",
    translationSupport: false,
    huggingFaceRepoId: FLUID_SPEECH_PRO_UPSTREAM_REPO_ID,
    huggingFaceRevision: FLUID_SPEECH_PRO_UPSTREAM_REVISION,
    sha256: 'ae4602d018c358c67a8e00839c7928357e72a548ac85282d3ed23e2945fcc450',
    supportedTranscriptionLanguageIds: PARAKEET_V3_TRANSCRIPTION_LANGUAGE_IDS,
    platforms: ['macos'],
  },
  {
    id: 'fluid-speech-pro-q8_0',
    engine: 'parakeet',
    modeSupport: 'both',
    artifactName: 'fluid-speech-pro-q8_0.gguf',
    downloadSizeMB: 897,
    peakRamMB: 322,
    label: 'Fluid Speech Pro Q8',
    description:
      "FluidVoice's Parakeet fine-tune · 25 European languages, Q8_0 quantized, near full precision",
    translationSupport: false,
    huggingFaceRepoId: FLUID_SPEECH_PRO_UPSTREAM_REPO_ID,
    huggingFaceRevision: FLUID_SPEECH_PRO_UPSTREAM_REVISION,
    sha256: '1b9c613fe3b058895885105e696c203a1a0b47c37eace80d18b51e20dcdc5ffd',
    supportedTranscriptionLanguageIds: PARAKEET_V3_TRANSCRIPTION_LANGUAGE_IDS,
    platforms: ['macos'],
  },

  // ── Curated Whisper models ──────────────────────────────────────────
  {
    id: 'small.en-q5_1',
    engine: 'whisper_cpp',
    modeSupport: 'normal',
    artifactName: 'ggml-small.en-q5_1.bin',
    downloadSizeMB: 181,
    peakRamMB: 475,
    label: 'Small English',
    description: 'Whisper model · best lightweight English, 475 MB RAM',
    curated: true,
    translationSupport: false,
    sha256: 'bfdff4894dcb76bbf647d56263ea2a96645423f1669176f4844a1bf8e478ad30',
    whisperDecoding: 'timestamps',
  },
  {
    id: 'medium.en-q5_0',
    engine: 'whisper_cpp',
    modeSupport: 'normal',
    artifactName: 'ggml-medium.en-q5_0.bin',
    downloadSizeMB: 514,
    peakRamMB: 1122,
    label: 'Medium English',
    description: 'Whisper model · best English accuracy, 1.1 GB RAM',
    curated: true,
    translationSupport: false,
    sha256: '76733e26ad8fe1c7a5bf7531a9d41917b2adc0f20f2e4f5531688a8c6cd88eb0',
    whisperDecoding: 'timestamps',
  },
  {
    id: 'small-q5_1',
    engine: 'whisper_cpp',
    modeSupport: 'normal',
    artifactName: 'ggml-small-q5_1.bin',
    downloadSizeMB: 181,
    peakRamMB: 475,
    label: 'Small',
    description: 'Whisper model · lightweight multilingual, 475 MB RAM',
    curated: true,
    translationSupport: true,
    sha256: 'ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb',
    whisperDecoding: 'timestamps',
  },
  {
    id: 'large-v3-turbo-q5_0',
    engine: 'whisper_cpp',
    modeSupport: 'normal',
    artifactName: 'ggml-large-v3-turbo-q5_0.bin',
    downloadSizeMB: 574,
    peakRamMB: 800,
    label: 'Large V3 Turbo',
    description: 'Whisper model · daily driver multilingual, 800 MB RAM',
    curated: true,
    translationSupport: false,
    sha256: '394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2',
    whisperDecoding: 'timestamps',
  },

  // ── Extended Whisper models (visible via browse modal) ─────────────
  // Tiny
  {
    id: 'tiny',
    engine: 'whisper_cpp',
    modeSupport: 'normal',
    artifactName: 'ggml-tiny.bin',
    downloadSizeMB: 75,
    peakRamMB: 224,
    label: 'Tiny',
    description: 'Whisper model · smallest multilingual, 224 MB RAM',
    translationSupport: true,
    sha256: 'be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21',
    // No `whisperDecoding: 'timestamps'`: with the Danish prompt and the VAD it skips the
    // whole first utterance of a Danish clip (long-audio.manual.ts, 2026-10-17).
    // No prompt on `nt-vad` either: there it wrote the English prompt into a Translate to
    // English run, and passes the English clips without it (long-audio.manual.ts, 2026-10-18).
    ntVadPrompt: false,
  },
  {
    id: 'tiny-q5_1',
    engine: 'whisper_cpp',
    modeSupport: 'normal',
    artifactName: 'ggml-tiny-q5_1.bin',
    downloadSizeMB: 31,
    peakRamMB: 156,
    label: 'Tiny',
    description:
      'Whisper model · smallest multilingual, Q5 quantized, 156 MB RAM',
    translationSupport: true,
    sha256: '818710568da3ca15689e31a743197b520007872ff9576237bda97bd1b469c3d7',
    // No `whisperDecoding: 'timestamps'`: with the Danish prompt and the VAD it skips the
    // whole first utterance of a Danish clip (long-audio.manual.ts, 2026-10-17).
    // No prompt on `nt-vad` either, like tiny, which fails the long-audio check with it there
    // (2026-10-18); not run on this Quantization.
    ntVadPrompt: false,
  },
  {
    id: 'tiny-q8_0',
    engine: 'whisper_cpp',
    modeSupport: 'normal',
    artifactName: 'ggml-tiny-q8_0.bin',
    downloadSizeMB: 42,
    peakRamMB: 173,
    label: 'Tiny',
    description:
      'Whisper model · smallest multilingual, Q8 quantized, 173 MB RAM',
    translationSupport: true,
    sha256: 'c2085835d3f50733e2ff6e4b41ae8a2b8d8110461e18821b09a15c40c42d1cca',
    // No `whisperDecoding: 'timestamps'`: with the Danish prompt and the VAD it skips the
    // whole first utterance of a Danish clip (long-audio.manual.ts, 2026-10-17).
    // No prompt on `nt-vad` either, like tiny, which fails the long-audio check with it there
    // (2026-10-18); not run on this Quantization.
    ntVadPrompt: false,
  },
  {
    id: 'tiny.en',
    engine: 'whisper_cpp',
    modeSupport: 'normal',
    artifactName: 'ggml-tiny.en.bin',
    downloadSizeMB: 75,
    peakRamMB: 223,
    label: 'Tiny',
    description: 'Whisper model · smallest English-only, 223 MB RAM',
    translationSupport: false,
    sha256: '921e4cf8686fdd993dcd081a5da5b6c365bfde1162e72b08d75ac75289920b1f',
    whisperDecoding: 'timestamps',
  },
  {
    id: 'tiny.en-q5_1',
    engine: 'whisper_cpp',
    modeSupport: 'normal',
    artifactName: 'ggml-tiny.en-q5_1.bin',
    downloadSizeMB: 31,
    peakRamMB: 157,
    label: 'Tiny',
    description:
      'Whisper model · smallest English-only, Q5 quantized, 157 MB RAM',
    translationSupport: false,
    sha256: 'c77c5766f1cef09b6b7d47f21b546cbddd4157886b3b5d6d4f709e91e66c7c2b',
    whisperDecoding: 'timestamps',
  },
  {
    id: 'tiny.en-q8_0',
    engine: 'whisper_cpp',
    modeSupport: 'normal',
    artifactName: 'ggml-tiny.en-q8_0.bin',
    downloadSizeMB: 42,
    peakRamMB: 173,
    label: 'Tiny',
    description:
      'Whisper model · smallest English-only, Q8 quantized, 173 MB RAM',
    translationSupport: false,
    sha256: '5bc2b3860aa151a4c6e7bb095e1fcce7cf12c7b020ca08dcec0c6d018bb7dd94',
    whisperDecoding: 'timestamps',
  },
  // Base
  {
    id: 'base',
    engine: 'whisper_cpp',
    modeSupport: 'normal',
    artifactName: 'ggml-base.bin',
    downloadSizeMB: 142,
    peakRamMB: 334,
    label: 'Base',
    description: 'Whisper model · lightweight multilingual, 334 MB RAM',
    translationSupport: true,
    sha256: '60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe',
    // No `whisperDecoding: 'timestamps'`: with the Danish prompt and the VAD it skips the
    // whole first utterance of a Danish clip (long-audio.manual.ts, 2026-10-17).
    // No prompt on `nt-vad` either: there it wrote "Stuffed into you" for "Stuff it into you"
    // on a short English clip, and passes the English clips without it (long-audio.manual.ts,
    // 2026-10-18).
    ntVadPrompt: false,
  },
  {
    id: 'base-q5_1',
    engine: 'whisper_cpp',
    modeSupport: 'normal',
    artifactName: 'ggml-base-q5_1.bin',
    downloadSizeMB: 57,
    peakRamMB: 218,
    label: 'Base',
    description:
      'Whisper model · lightweight multilingual, Q5 quantized, 218 MB RAM',
    translationSupport: true,
    sha256: '422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898',
    // No `whisperDecoding: 'timestamps'`: with the Danish prompt and the VAD it skips the
    // whole first utterance of a Danish clip (long-audio.manual.ts, 2026-10-17).
    // No prompt on `nt-vad` either, like base, which fails the long-audio check with it there
    // (2026-10-18); not run on this Quantization.
    ntVadPrompt: false,
  },
  {
    id: 'base-q8_0',
    engine: 'whisper_cpp',
    modeSupport: 'normal',
    artifactName: 'ggml-base-q8_0.bin',
    downloadSizeMB: 78,
    peakRamMB: 247,
    label: 'Base',
    description:
      'Whisper model · lightweight multilingual, Q8 quantized, 247 MB RAM',
    translationSupport: true,
    sha256: 'c577b9a86e7e048a0b7eada054f4dd79a56bbfa911fbdacf900ac5b567cbb7d9',
    // No `whisperDecoding: 'timestamps'`: with the Danish prompt and the VAD it skips the
    // whole first utterance of a Danish clip (long-audio.manual.ts, 2026-10-17).
    // No prompt on `nt-vad` either, like base, which fails the long-audio check with it there
    // (2026-10-18); not run on this Quantization.
    ntVadPrompt: false,
  },
  {
    id: 'base.en',
    engine: 'whisper_cpp',
    modeSupport: 'normal',
    artifactName: 'ggml-base.en.bin',
    downloadSizeMB: 142,
    peakRamMB: 333,
    label: 'Base',
    description: 'Whisper model · lightweight English-only, 333 MB RAM',
    translationSupport: false,
    sha256: 'a03779c86df3323075f5e796cb2ce5029f00ec8869eee3fdfb897afe36c6d002',
    whisperDecoding: 'timestamps',
  },
  {
    id: 'base.en-q5_1',
    engine: 'whisper_cpp',
    modeSupport: 'normal',
    artifactName: 'ggml-base.en-q5_1.bin',
    downloadSizeMB: 57,
    peakRamMB: 217,
    label: 'Base',
    description:
      'Whisper model · lightweight English-only, Q5 quantized, 217 MB RAM',
    translationSupport: false,
    sha256: '4baf70dd0d7c4247ba2b81fafd9c01005ac77c2f9ef064e00dcf195d0e2fdd2f',
    whisperDecoding: 'timestamps',
  },
  {
    id: 'base.en-q8_0',
    engine: 'whisper_cpp',
    modeSupport: 'normal',
    artifactName: 'ggml-base.en-q8_0.bin',
    downloadSizeMB: 78,
    peakRamMB: 247,
    label: 'Base',
    description:
      'Whisper model · lightweight English-only, Q8 quantized, 247 MB RAM',
    translationSupport: false,
    sha256: 'a4d4a0768075e13cfd7e19df3ae2dbc4a68d37d36a7dad45e8410c9a34f8c87e',
    whisperDecoding: 'timestamps',
  },
  // Small (extended variants - curated small-q5_1 is above)
  {
    id: 'small',
    engine: 'whisper_cpp',
    modeSupport: 'normal',
    artifactName: 'ggml-small.bin',
    downloadSizeMB: 466,
    peakRamMB: 807,
    label: 'Small',
    description: 'Whisper model · good accuracy, full precision, 807 MB RAM',
    translationSupport: true,
    sha256: '1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b',
    whisperDecoding: 'timestamps',
  },
  {
    id: 'small-q8_0',
    engine: 'whisper_cpp',
    modeSupport: 'normal',
    artifactName: 'ggml-small-q8_0.bin',
    downloadSizeMB: 252,
    peakRamMB: 558,
    label: 'Small',
    description: 'Whisper model · good accuracy, Q8 quantized, 558 MB RAM',
    translationSupport: true,
    sha256: '49c8fb02b65e6049d5fa6c04f81f53b867b5ec9540406812c643f177317f779f',
    whisperDecoding: 'timestamps',
  },
  {
    id: 'small.en',
    engine: 'whisper_cpp',
    modeSupport: 'normal',
    artifactName: 'ggml-small.en.bin',
    downloadSizeMB: 466,
    peakRamMB: 806,
    label: 'Small',
    description: 'Whisper model · good accuracy English-only, 806 MB RAM',
    translationSupport: false,
    sha256: 'c6138d6d58ecc8322097e0f987c32f1be8bb0a18532a3f88f734d1bbf9c41e5d',
    whisperDecoding: 'timestamps',
  },
  {
    id: 'small.en-q8_0',
    engine: 'whisper_cpp',
    modeSupport: 'normal',
    artifactName: 'ggml-small.en-q8_0.bin',
    downloadSizeMB: 252,
    peakRamMB: 558,
    label: 'Small',
    description:
      'Whisper model · good accuracy English-only, Q8 quantized, 558 MB RAM',
    translationSupport: false,
    sha256: '67a179f608ea6114bd3fdb9060e762b588a3fb3bd00c4387971be4d177958067',
    whisperDecoding: 'timestamps',
  },
  // Medium
  {
    id: 'medium',
    engine: 'whisper_cpp',
    modeSupport: 'normal',
    artifactName: 'ggml-medium.bin',
    downloadSizeMB: 1500,
    peakRamMB: 2137,
    label: 'Medium',
    description: 'Whisper model · high accuracy multilingual, 2.1 GB RAM',
    translationSupport: true,
    sha256: '6c14d5adee5f86394037b4e4e8b59f1673b6cee10e3cf0b11bbdbee79c156208',
    whisperDecoding: 'timestamps',
  },
  {
    id: 'medium-q5_0',
    engine: 'whisper_cpp',
    modeSupport: 'normal',
    artifactName: 'ggml-medium-q5_0.bin',
    downloadSizeMB: 514,
    peakRamMB: 1122,
    label: 'Medium',
    description:
      'Whisper model · high accuracy multilingual, Q5 quantized, 1.1 GB RAM',
    translationSupport: true,
    sha256: '19fea4b380c3a618ec4723c3eef2eb785ffba0d0538cf43f8f235e7b3b34220f',
    whisperDecoding: 'timestamps',
  },
  {
    id: 'medium-q8_0',
    engine: 'whisper_cpp',
    modeSupport: 'normal',
    artifactName: 'ggml-medium-q8_0.bin',
    downloadSizeMB: 785,
    peakRamMB: 1412,
    label: 'Medium',
    description:
      'Whisper model · high accuracy multilingual, Q8 quantized, 1.4 GB RAM',
    translationSupport: true,
    sha256: '42a1ffcbe4167d224232443396968db4d02d4e8e87e213d3ee2e03095dea6502',
    whisperDecoding: 'timestamps',
  },
  {
    id: 'medium.en',
    engine: 'whisper_cpp',
    modeSupport: 'normal',
    artifactName: 'ggml-medium.en.bin',
    downloadSizeMB: 1500,
    peakRamMB: 2135,
    label: 'Medium',
    description: 'Whisper model · high accuracy English-only, 2.1 GB RAM',
    translationSupport: false,
    sha256: 'cc37e93478338ec7700281a7ac30a10128929eb8f427dda2e865faa8f6da4356',
    whisperDecoding: 'timestamps',
  },
  {
    id: 'medium.en-q8_0',
    engine: 'whisper_cpp',
    modeSupport: 'normal',
    artifactName: 'ggml-medium.en-q8_0.bin',
    downloadSizeMB: 785,
    peakRamMB: 1412,
    label: 'Medium',
    description:
      'Whisper model · high accuracy English-only, Q8 quantized, 1.4 GB RAM',
    translationSupport: false,
    sha256: '43fa2cd084de5a04399a896a9a7a786064e221365c01700cea4666005218f11c',
    whisperDecoding: 'timestamps',
  },
  // Large V1
  {
    id: 'large-v1',
    engine: 'whisper_cpp',
    modeSupport: 'normal',
    artifactName: 'ggml-large-v1.bin',
    downloadSizeMB: 2900,
    peakRamMB: 3977,
    label: 'Large V1',
    description: 'Whisper model · original large model, 4.0 GB RAM',
    translationSupport: true,
    sha256: '7d99f41a10525d0206bddadd86760181fa920438b6b33237e3118ff6c83bb53d',
    // No `whisperDecoding: 'timestamps'`: a short Danish clip came out 3 words worse than on
    // `-nt` (long-audio.manual.ts, 2026-10-17).
  },
  // Large V2
  {
    id: 'large-v2',
    engine: 'whisper_cpp',
    modeSupport: 'normal',
    artifactName: 'ggml-large-v2.bin',
    downloadSizeMB: 2900,
    peakRamMB: 3977,
    label: 'Large V2',
    description: 'Whisper model · improved large model, 4.0 GB RAM',
    translationSupport: true,
    sha256: '9a423fe4d40c82774b6af34115b8b935f34152246eb19e80e376071d3f999487',
    // No `whisperDecoding: 'timestamps'`: with the dictation prompt it drops opening words
    // ("After a while" on a LibriSpeech clip), wrote Chinese, and once wrote the Danish prompt
    // into the transcript (long-audio.manual.ts, 2026-10-17).
    // No prompt on `nt-vad` either: there it wrote the Danish prompt into continuous Danish,
    // and passes without it (long-audio.manual.ts, 2026-10-18).
    ntVadPrompt: false,
  },
  {
    id: 'large-v2-q5_0',
    engine: 'whisper_cpp',
    modeSupport: 'normal',
    artifactName: 'ggml-large-v2-q5_0.bin',
    downloadSizeMB: 1100,
    peakRamMB: 1974,
    label: 'Large V2',
    description: 'Whisper model · improved large, Q5 quantized, 2.0 GB RAM',
    translationSupport: true,
    sha256: '3a214837221e4530dbc1fe8d734f302af393eb30bd0ed046042ebf4baf70f6f2',
    // No `whisperDecoding: 'timestamps'`: with the dictation prompt it drops opening words
    // ("After a while" on a LibriSpeech clip) (long-audio.manual.ts, 2026-10-17).
    // No prompt on `nt-vad` either: there it wrote the Danish prompt into continuous Danish,
    // and passes without it (long-audio.manual.ts, 2026-10-18).
    ntVadPrompt: false,
  },
  {
    id: 'large-v2-q8_0',
    engine: 'whisper_cpp',
    modeSupport: 'normal',
    artifactName: 'ggml-large-v2-q8_0.bin',
    downloadSizeMB: 1500,
    peakRamMB: 2546,
    label: 'Large V2',
    description: 'Whisper model · improved large, Q8 quantized, 2.5 GB RAM',
    translationSupport: true,
    sha256: 'fef54e6d898246a65c8285bfa83bd1807e27fadf54d5d4e81754c47634737e8c',
    // No `whisperDecoding: 'timestamps'`: with the dictation prompt it drops opening words
    // ("After a while" on a LibriSpeech clip) (long-audio.manual.ts, 2026-10-17).
    // No prompt on `nt-vad` either: large-v2 and large-v2-q5_0 wrote the Danish prompt into
    // continuous Danish there and pass without it (long-audio.manual.ts, 2026-10-18); not run
    // on this Quantization.
    ntVadPrompt: false,
  },
  // Large V3
  {
    id: 'large-v3',
    engine: 'whisper_cpp',
    modeSupport: 'normal',
    artifactName: 'ggml-large-v3.bin',
    downloadSizeMB: 2900,
    peakRamMB: 3983,
    label: 'Large V3',
    description: 'Whisper model · most accurate, full precision, 4.0 GB RAM',
    translationSupport: true,
    sha256: '64d182b440b98d5203c4f9bd541544d84c605196c4f7b845dfa11fb23594d1e2',
    // No `whisperDecoding: 'timestamps'`: without `-nt` it lost 111-144 s of a 5 min English
    // clip and repeats parts on long Danish (long-audio.manual.ts, 2026-10-17).
  },
  {
    id: 'large-v3-q5_0',
    engine: 'whisper_cpp',
    modeSupport: 'normal',
    artifactName: 'ggml-large-v3-q5_0.bin',
    downloadSizeMB: 1100,
    peakRamMB: 1986,
    label: 'Large V3',
    description: 'Whisper model · highest accuracy, multilingual, 2.0 GB RAM',
    translationSupport: true,
    sha256: 'd75795ecff3f83b5faa89d1900604ad8c780abd5739fae406de19f23ecd98ad1',
    // No `whisperDecoding: 'timestamps'`: without `-nt` it loops on long Danish (repeated
    // parts, the last utterance lost) and on translate, in long-audio.manual.ts. Checked again
    // with the VAD on 2026-10-17: still a repeated part on 5 min Danish.
  },
  // Large V3 Turbo (extended variants - curated turbo-q5_0 is above)
  {
    id: 'large-v3-turbo',
    engine: 'whisper_cpp',
    modeSupport: 'normal',
    artifactName: 'ggml-large-v3-turbo.bin',
    downloadSizeMB: 1500,
    peakRamMB: 1878,
    label: 'Large V3 Turbo',
    description:
      'Whisper model · fast and very accurate, full precision, 1.9 GB RAM',
    translationSupport: false,
    sha256: '1fc70f774d38eb169993ac391eea357ef47c88757ef72ee5943879b7e8e2bc69',
    whisperDecoding: 'timestamps',
  },
  {
    id: 'large-v3-turbo-q8_0',
    engine: 'whisper_cpp',
    modeSupport: 'normal',
    artifactName: 'ggml-large-v3-turbo-q8_0.bin',
    downloadSizeMB: 834,
    peakRamMB: 1107,
    label: 'Large V3 Turbo',
    description:
      'Whisper model · fast and very accurate, Q8 quantized, 1.1 GB RAM',
    translationSupport: false,
    sha256: '317eb69c11673c9de1e1f0d459b253999804ec71ac4c23c17ecf5fbe24e259a1',
    whisperDecoding: 'timestamps',
  },

  // ── Cohere Transcribe ───────────────────────────────────────────────
  //
  // Cohere Labs' Transcribe 2 (2.1B) and Transcribe 2 Nano (456M), Apache-2.0, on crispasr's
  // `cohere_v2` backend (ADR-0014). Every Quantization the upstream GGUF repos publish is a
  // Speech Model; Nano q8_0 and Transcribe 2 q4_k are curated, the rest browse-only. Downloaded
  // from upstream at a pinned commit with a sha256 per file, no Mirror.
  //
  // 14 languages and no Danish, no Translate to English, no Live Transcription (an
  // encoder-decoder), and no Punctuation Restoration: the transcript is punctuated and, with
  // `--transcript-mode clean`, without fillers, false starts or repetitions. crispasr reports
  // no Detected Language for an automatic run. Word times come from the backend itself.
  //
  // `downloadSizeMB` is the exact file size in MiB. `peakRamMB` was measured on an M4 Max with
  // crispasr v0.8.57 (`/usr/bin/time -l` maximum resident set size, one 12.8 s FLEURS `es_419`
  // clip): Nano q8_0 702, Transcribe 2 q4_k 1430. The other Quantizations are those figures'
  // overhead over the file (221 and 236 MiB) added to their own file size, an estimate until a
  // Benchmark Run measures them. Not benchmarked for accuracy yet (codictate#118).
  {
    id: 'cohere-transcribe-2-nano-f16',
    engine: 'cohere',
    modeSupport: 'normal',
    artifactName: 'cohere-transcribe-2-nano-f16.gguf',
    downloadSizeMB: 876,
    peakRamMB: 1097,
    label: 'Cohere Transcribe 2 Nano F16',
    description:
      'Cohere Transcribe · 14 languages, no Danish, full precision, largest, 1.1 GB RAM',
    translationSupport: false,
    huggingFaceRepoId: COHERE_TRANSCRIBE_2_NANO_REPO_ID,
    huggingFaceRevision: COHERE_TRANSCRIBE_2_NANO_REVISION,
    sha256: 'c3dca05556a881d37d9af2aeeb0b0fe90b2c11be9fda668369522524887f824c',
    supportedTranscriptionLanguageIds:
      COHERE_TRANSCRIBE_TRANSCRIPTION_LANGUAGE_IDS,
  },
  {
    id: 'cohere-transcribe-2-nano-q8_0',
    engine: 'cohere',
    modeSupport: 'normal',
    artifactName: 'cohere-transcribe-2-nano-q8_0.gguf',
    downloadSizeMB: 481,
    peakRamMB: 702,
    label: 'Cohere Transcribe 2 Nano Q8_0',
    description:
      'Cohere Transcribe · 14 languages, no Danish, Q8_0 quantized, about half the size of F16, 702 MB RAM',
    curated: true,
    translationSupport: false,
    huggingFaceRepoId: COHERE_TRANSCRIBE_2_NANO_REPO_ID,
    huggingFaceRevision: COHERE_TRANSCRIBE_2_NANO_REVISION,
    sha256: '190d17c4cc5eb57cea55d4b8dae41ec1c033c6f7e8a7bd1efcd526d0cc4e9037',
    supportedTranscriptionLanguageIds:
      COHERE_TRANSCRIBE_TRANSCRIPTION_LANGUAGE_IDS,
  },
  {
    id: 'cohere-transcribe-2-nano-q6_k',
    engine: 'cohere',
    modeSupport: 'normal',
    artifactName: 'cohere-transcribe-2-nano-q6_k.gguf',
    downloadSizeMB: 379,
    peakRamMB: 600,
    label: 'Cohere Transcribe 2 Nano Q6_K',
    description:
      'Cohere Transcribe · 14 languages, no Danish, Q6_K quantized, a little smaller than Q8_0, 600 MB RAM',
    translationSupport: false,
    huggingFaceRepoId: COHERE_TRANSCRIBE_2_NANO_REPO_ID,
    huggingFaceRevision: COHERE_TRANSCRIBE_2_NANO_REVISION,
    sha256: '77919e89a45e898e34c73c91a2cecf1d7376ff7aed42422776596a3b3753a968',
    supportedTranscriptionLanguageIds:
      COHERE_TRANSCRIBE_TRANSCRIPTION_LANGUAGE_IDS,
  },
  {
    id: 'cohere-transcribe-2-nano-q5_k',
    engine: 'cohere',
    modeSupport: 'normal',
    artifactName: 'cohere-transcribe-2-nano-q5_k.gguf',
    downloadSizeMB: 323,
    peakRamMB: 544,
    label: 'Cohere Transcribe 2 Nano Q5_K',
    description:
      'Cohere Transcribe · 14 languages, no Danish, Q5_K quantized, smaller than Q6_K, 544 MB RAM',
    translationSupport: false,
    huggingFaceRepoId: COHERE_TRANSCRIBE_2_NANO_REPO_ID,
    huggingFaceRevision: COHERE_TRANSCRIBE_2_NANO_REVISION,
    sha256: '3382370e11f8bc6bf69e98873af20fc8fdb04f30bdc57521640f740405f5acbe',
    supportedTranscriptionLanguageIds:
      COHERE_TRANSCRIBE_TRANSCRIPTION_LANGUAGE_IDS,
  },
  {
    id: 'cohere-transcribe-2-nano-q5_0',
    engine: 'cohere',
    modeSupport: 'normal',
    artifactName: 'cohere-transcribe-2-nano-q5_0.gguf',
    downloadSizeMB: 323,
    peakRamMB: 544,
    label: 'Cohere Transcribe 2 Nano Q5_0',
    description:
      'Cohere Transcribe · 14 languages, no Danish, Q5_0 quantized, the same size as Q5_K, 544 MB RAM',
    translationSupport: false,
    huggingFaceRepoId: COHERE_TRANSCRIBE_2_NANO_REPO_ID,
    huggingFaceRevision: COHERE_TRANSCRIBE_2_NANO_REVISION,
    sha256: '7e5210d82e3912b26619ab586479a6ba06025fe2bcc65570063792aab4d49b1b',
    supportedTranscriptionLanguageIds:
      COHERE_TRANSCRIBE_TRANSCRIPTION_LANGUAGE_IDS,
  },
  {
    id: 'cohere-transcribe-2-nano-q4_k',
    engine: 'cohere',
    modeSupport: 'normal',
    artifactName: 'cohere-transcribe-2-nano-q4_k.gguf',
    downloadSizeMB: 271,
    peakRamMB: 491,
    label: 'Cohere Transcribe 2 Nano Q4_K',
    description:
      'Cohere Transcribe · 14 languages, no Danish, Q4_K quantized, smallest, 491 MB RAM',
    translationSupport: false,
    huggingFaceRepoId: COHERE_TRANSCRIBE_2_NANO_REPO_ID,
    huggingFaceRevision: COHERE_TRANSCRIBE_2_NANO_REVISION,
    sha256: '8371a9b6f043166d2775094de78bf070f949959abb5739be247c5300b8deb3b6',
    supportedTranscriptionLanguageIds:
      COHERE_TRANSCRIBE_TRANSCRIPTION_LANGUAGE_IDS,
  },
  {
    id: 'cohere-transcribe-2-f16',
    engine: 'cohere',
    modeSupport: 'normal',
    artifactName: 'cohere-transcribe-2-f16.gguf',
    downloadSizeMB: 4105,
    peakRamMB: 4341,
    label: 'Cohere Transcribe 2 F16',
    description:
      'Cohere Transcribe · 14 languages, no Danish, full precision, largest, 4.3 GB RAM',
    translationSupport: false,
    huggingFaceRepoId: COHERE_TRANSCRIBE_2_REPO_ID,
    huggingFaceRevision: COHERE_TRANSCRIBE_2_REVISION,
    sha256: '2b15a870c4db0a3777143ecb8679b48d27b3aed22b66b4b49a7371444a8f511a',
    supportedTranscriptionLanguageIds:
      COHERE_TRANSCRIBE_TRANSCRIPTION_LANGUAGE_IDS,
  },
  {
    id: 'cohere-transcribe-2-q8_0',
    engine: 'cohere',
    modeSupport: 'normal',
    artifactName: 'cohere-transcribe-2-q8_0.gguf',
    downloadSizeMB: 2207,
    peakRamMB: 2443,
    label: 'Cohere Transcribe 2 Q8_0',
    description:
      'Cohere Transcribe · 14 languages, no Danish, Q8_0 quantized, about half the size of F16, 2.4 GB RAM',
    translationSupport: false,
    huggingFaceRepoId: COHERE_TRANSCRIBE_2_REPO_ID,
    huggingFaceRevision: COHERE_TRANSCRIBE_2_REVISION,
    sha256: '4f9e7fa9b5af1f4f993d6984f2218ffa38502a8578dc821f99aecefbea561820',
    supportedTranscriptionLanguageIds:
      COHERE_TRANSCRIBE_TRANSCRIPTION_LANGUAGE_IDS,
  },
  {
    id: 'cohere-transcribe-2-q6_k',
    engine: 'cohere',
    modeSupport: 'normal',
    artifactName: 'cohere-transcribe-2-q6_k.gguf',
    downloadSizeMB: 1716,
    peakRamMB: 1952,
    label: 'Cohere Transcribe 2 Q6_K',
    description:
      'Cohere Transcribe · 14 languages, no Danish, Q6_K quantized, a little smaller than Q8_0, 2.0 GB RAM',
    translationSupport: false,
    huggingFaceRepoId: COHERE_TRANSCRIBE_2_REPO_ID,
    huggingFaceRevision: COHERE_TRANSCRIBE_2_REVISION,
    sha256: 'ec82474c15aaa0b071b58fdb94fb989224fd4d44b1916dbcd0038b8d11a35fc9',
    supportedTranscriptionLanguageIds:
      COHERE_TRANSCRIBE_TRANSCRIPTION_LANGUAGE_IDS,
  },
  {
    id: 'cohere-transcribe-2-q5_k',
    engine: 'cohere',
    modeSupport: 'normal',
    artifactName: 'cohere-transcribe-2-q5_k.gguf',
    downloadSizeMB: 1447,
    peakRamMB: 1683,
    label: 'Cohere Transcribe 2 Q5_K',
    description:
      'Cohere Transcribe · 14 languages, no Danish, Q5_K quantized, smaller than Q6_K, 1.7 GB RAM',
    translationSupport: false,
    huggingFaceRepoId: COHERE_TRANSCRIBE_2_REPO_ID,
    huggingFaceRevision: COHERE_TRANSCRIBE_2_REVISION,
    sha256: 'f13ebce25f139a2cff7055b185a54238bc63f47f849ca41cedc5592a9761bb41',
    supportedTranscriptionLanguageIds:
      COHERE_TRANSCRIBE_TRANSCRIPTION_LANGUAGE_IDS,
  },
  {
    id: 'cohere-transcribe-2-q5_0',
    engine: 'cohere',
    modeSupport: 'normal',
    artifactName: 'cohere-transcribe-2-q5_0.gguf',
    downloadSizeMB: 1447,
    peakRamMB: 1683,
    label: 'Cohere Transcribe 2 Q5_0',
    description:
      'Cohere Transcribe · 14 languages, no Danish, Q5_0 quantized, the same size as Q5_K, 1.7 GB RAM',
    translationSupport: false,
    huggingFaceRepoId: COHERE_TRANSCRIBE_2_REPO_ID,
    huggingFaceRevision: COHERE_TRANSCRIBE_2_REVISION,
    sha256: '8d2d99e7e25647aba22f24abed561cf3effb0c8696d878bd81cb24a35c8b3d2d',
    supportedTranscriptionLanguageIds:
      COHERE_TRANSCRIBE_TRANSCRIPTION_LANGUAGE_IDS,
  },
  {
    id: 'cohere-transcribe-2-q4_k-down-q5_k',
    engine: 'cohere',
    modeSupport: 'normal',
    artifactName: 'cohere-transcribe-2-q4_k-down-q5_k.gguf',
    downloadSizeMB: 1253,
    peakRamMB: 1489,
    label: 'Cohere Transcribe 2 Q4_K/Q5_K mix',
    description:
      'Cohere Transcribe · 14 languages, no Danish, Q4_K with Q5_K down projections, a little larger than Q4_K, 1.5 GB RAM',
    translationSupport: false,
    huggingFaceRepoId: COHERE_TRANSCRIBE_2_REPO_ID,
    huggingFaceRevision: COHERE_TRANSCRIBE_2_REVISION,
    sha256: '0fb90b30b175b2febd6dd1f655fe9dafa7373d34c7e35afa5e64c08440f190bb',
    supportedTranscriptionLanguageIds:
      COHERE_TRANSCRIBE_TRANSCRIPTION_LANGUAGE_IDS,
  },
  {
    id: 'cohere-transcribe-2-q4_k',
    engine: 'cohere',
    modeSupport: 'normal',
    artifactName: 'cohere-transcribe-2-q4_k.gguf',
    downloadSizeMB: 1194,
    peakRamMB: 1430,
    label: 'Cohere Transcribe 2 Q4_K',
    description:
      'Cohere Transcribe · 14 languages, no Danish, Q4_K quantized, smallest, 1.4 GB RAM',
    curated: true,
    translationSupport: false,
    huggingFaceRepoId: COHERE_TRANSCRIBE_2_REPO_ID,
    huggingFaceRevision: COHERE_TRANSCRIBE_2_REVISION,
    sha256: '1d20179c4e6a1025b88be8b688e0fd3889064d81e78ba035c5dc9d1e1a722960',
    supportedTranscriptionLanguageIds:
      COHERE_TRANSCRIBE_TRANSCRIPTION_LANGUAGE_IDS,
  },

  // ── hviske (Danish) ─────────────────────────────────────────────────
  //
  // One entry per Quantization the Mirror carries, because different Quantizations of
  // the same weights are separate Speech Models with separate Model IDs (GLOSSARY.md).
  // The set is complete so the user picks a size/speed trade-off instead of being handed
  // one.
  //
  // No entry sets `curated`: hviske is a Danish-only model, so it belongs in the browse
  // ("download more") modal rather than in the main Settings list every user scans. q5_0
  // is the Quantization to recommend in prose - lowest measured Danish WER of the five at
  // a third of f16's size - but that recommendation deliberately is not encoded as
  // `curated`. Reaching the browse modal is what BROWSABLE_SPEECH_MODELS is for;
  // `engine: 'hviske'` still keeps these out of the whisper_cpp filters (see
  // SpeechEngineId).
  //
  // `peakRamMB` is the average peak RSS measured by the Benchmark Run
  // `2026-08-18_08-17-28_hviske-vs-main-models` on FLEURS `da_dk`, same as every other
  // entry here. `downloadSizeMB` is the exact Mirror file size in MiB. That run also
  // checked the model card's claim of an identical Danish WER of 10.51 across all five
  // Quantizations: measured WER spans 11.29 (q5_0) to 11.67 (q6_k), a 0.38 point spread
  // over a 3.3x range in file size, which is noise on 197 utterances. So the claim holds
  // and the only real difference between them is size and speed: larger is slower.
  {
    id: 'hviske-v5-tiny-f16',
    engine: 'hviske',
    modeSupport: 'normal',
    artifactName: 'hviske-v5-tiny-f16.gguf',
    downloadSizeMB: 503,
    peakRamMB: 601,
    label: 'Hviske V5 Tiny F16',
    description:
      'Danish model · Danish only, full precision, largest and slowest, 11.5 WER',
    translationSupport: false,
    huggingFaceRepoId: HVISKE_MIRROR_REPO_ID,
    huggingFaceRevision: HVISKE_MIRROR_REVISION,
    sha256: '922611f98f59c43bd8849e3b649a9e62246e4fdc08ed9d64219189932cf85fff',
    supportedTranscriptionLanguageIds: [HVISKE_TRANSCRIPTION_LANGUAGE_ID],
  },
  {
    id: 'hviske-v5-tiny-q8_0',
    engine: 'hviske',
    modeSupport: 'normal',
    artifactName: 'hviske-v5-tiny-q8_0.gguf',
    downloadSizeMB: 268,
    peakRamMB: 368,
    label: 'Hviske V5 Tiny Q8',
    description:
      'Danish model · Danish only, Q8 quantized, about half the size of F16, 11.5 WER',
    translationSupport: false,
    huggingFaceRepoId: HVISKE_MIRROR_REPO_ID,
    huggingFaceRevision: HVISKE_MIRROR_REVISION,
    sha256: '2b1191aaba12dcd81901d6933b2a9e592d89372da271fe2887ba3e87e2344efa',
    supportedTranscriptionLanguageIds: [HVISKE_TRANSCRIPTION_LANGUAGE_ID],
  },
  {
    id: 'hviske-v5-tiny-q6_k',
    engine: 'hviske',
    modeSupport: 'normal',
    artifactName: 'hviske-v5-tiny-q6_k.gguf',
    downloadSizeMB: 232,
    peakRamMB: 332,
    label: 'Hviske V5 Tiny Q6',
    description:
      'Danish model · Danish only, Q6 quantized, a little smaller than Q8, 11.7 WER',
    translationSupport: false,
    huggingFaceRepoId: HVISKE_MIRROR_REPO_ID,
    huggingFaceRevision: HVISKE_MIRROR_REVISION,
    sha256: '4cdbe9397f17e3bb63ba45e12567f07286332e0b8e9b5ce0c370a16afa6a5792',
    supportedTranscriptionLanguageIds: [HVISKE_TRANSCRIPTION_LANGUAGE_ID],
  },
  {
    id: 'hviske-v5-tiny-q5_0',
    engine: 'hviske',
    modeSupport: 'normal',
    artifactName: 'hviske-v5-tiny-q5_0.gguf',
    downloadSizeMB: 181,
    peakRamMB: 282,
    label: 'Hviske V5 Tiny Q5',
    description:
      'Danish model · Danish only, Q5 quantized, smaller than Q6, 11.3 WER',
    translationSupport: false,
    huggingFaceRepoId: HVISKE_MIRROR_REPO_ID,
    huggingFaceRevision: HVISKE_MIRROR_REVISION,
    sha256: 'f3301e8d10cc0a0ce3ffb519a6441404fd25aa47fb7d8f66de056f33b6a7df49',
    supportedTranscriptionLanguageIds: [HVISKE_TRANSCRIPTION_LANGUAGE_ID],
  },
  {
    id: 'hviske-v5-tiny-q4_k',
    engine: 'hviske',
    modeSupport: 'normal',
    artifactName: 'hviske-v5-tiny-q4_k.gguf',
    downloadSizeMB: 153,
    peakRamMB: 253,
    label: 'Hviske V5 Tiny Q4',
    description:
      'Danish model · Danish only, Q4 quantized, smallest and fastest, 11.4 WER',
    translationSupport: false,
    huggingFaceRepoId: HVISKE_MIRROR_REPO_ID,
    huggingFaceRevision: HVISKE_MIRROR_REVISION,
    sha256: '1b54da8b90b7a00bb3a827315c766df1524650021dc574214e2b10e677b33bb7',
    supportedTranscriptionLanguageIds: [HVISKE_TRANSCRIPTION_LANGUAGE_ID],
  },

  // ── Edda v0.2 (Danish) ──────────────────────────────────────────────
  //
  // A Danish full fine-tune of large-v3-turbo with the architecture unchanged, so these
  // are ordinary whisper.cpp GGML files on the default crispasr backend: `engine:
  // 'whisper_cpp'`, unlike hviske. What sets them apart from the stock Whisper entries is
  // the Mirror (`huggingFaceRepoId`), the Danish pin (`supportedTranscriptionLanguageIds`,
  // read by `pinnedTranscriptionLanguageId`) and a sha256 per file, because Codictate
  // converted and quantized these itself rather than copying someone else's bytes.
  //
  // Not `curated`, for the same reason as hviske: a Danish-only model belongs in the browse
  // modal, which takes every non-curated whisper_cpp entry already.
  //
  // `peakRamMB` is the average peak RSS from the Benchmark Run
  // `2026-10-08_06-42-10_edda-v0-2-danish` (all 927 FLEURS `da_dk` clips, Apple M4 Max), and
  // `downloadSizeMB` the exact Mirror file size in MiB. That run measured 7.51 / 7.52 / 7.53
  // WER for f16 / q8_0 / q5_0, against 11.31 for hviske q5_0 and 13.89 for large-v3-turbo-q5_0
  // on the same clips: the Quantization does not move accuracy, so size and speed decide.
  {
    id: 'edda-v0.2-f16',
    engine: 'whisper_cpp',
    modeSupport: 'normal',
    artifactName: 'ggml-edda-v0.2-f16.bin',
    downloadSizeMB: 1549,
    peakRamMB: 1884,
    label: 'Edda V0.2 F16',
    description:
      'Danish model · Danish only, full precision, largest and slowest, 7.5 WER',
    translationSupport: false,
    huggingFaceRepoId: EDDA_MIRROR_REPO_ID,
    huggingFaceRevision: EDDA_MIRROR_REVISION,
    sha256: '5a2b2ccf98e3bd45b70b7aa46457d910f5788fcb2bc2f0ef643487cc5ce629d9',
    supportedTranscriptionLanguageIds: [EDDA_TRANSCRIPTION_LANGUAGE_ID],
  },
  {
    id: 'edda-v0.2-q8_0',
    engine: 'whisper_cpp',
    modeSupport: 'normal',
    artifactName: 'ggml-edda-v0.2-q8_0.bin',
    downloadSizeMB: 834,
    peakRamMB: 1098,
    label: 'Edda V0.2 Q8',
    description:
      'Danish model · Danish only, Q8 quantized, about half the size of F16, 7.5 WER',
    translationSupport: false,
    huggingFaceRepoId: EDDA_MIRROR_REPO_ID,
    huggingFaceRevision: EDDA_MIRROR_REVISION,
    sha256: '93b2a5650900275fce1a6bb1443623648e504ca6a2583453589b679d8330b716',
    supportedTranscriptionLanguageIds: [EDDA_TRANSCRIPTION_LANGUAGE_ID],
  },
  {
    id: 'edda-v0.2-q5_0',
    engine: 'whisper_cpp',
    modeSupport: 'normal',
    artifactName: 'ggml-edda-v0.2-q5_0.bin',
    downloadSizeMB: 547,
    peakRamMB: 787,
    label: 'Edda V0.2 Q5',
    description:
      'Danish model · Danish only, most accurate Danish model, Q5 quantized, smallest and fastest, 7.5 WER',
    translationSupport: false,
    huggingFaceRepoId: EDDA_MIRROR_REPO_ID,
    huggingFaceRevision: EDDA_MIRROR_REVISION,
    sha256: '75bd9abd0d328872cacb0f36e9444775cc46d9976bf64f69443e74265ac0add1',
    supportedTranscriptionLanguageIds: [EDDA_TRANSCRIPTION_LANGUAGE_ID],
  },
  // ── ekko v1 tiny (Danish) ───────────────────────────────────────────
  //
  // RyeAI's Danish Parakeet RNN-T (110M) as a q5_0 GGUF, run by the ekko Speech Engine on the
  // `parakeet-cli` ASR Harness. q5_0 alone: the gate dropped q8_0 and f16 (#78). It writes no
  // punctuation or capitals, so every ekko run goes through Punctuation Restoration with no
  // switch (the plan sets `punctuationRestoration`).
  //
  // Not `curated`, for the same reason as hviske and Edda: it lives in the browse modal, and
  // the Settings list shows it once installed (GGUF and ekko-pnc both on disk).
  //
  // `downloadSizeMB` is the GGUF (134710976 bytes, 128 MiB) plus ekko-pnc's runtime files
  // (24 MiB), because downloading ekko fetches the Punctuation Model when it is missing.
  // `peakRamMB` and the 9.9 WER are from the Benchmark Run
  // `2026-10-30_06-58-37_ekko-v1-tiny-danish` (all 927 FLEURS `da_dk` clips, Apple M4 Max, the
  // same plan and order as Edda's run, after ekko's slicing change in #108): 9.91 WER on the
  // Raw Transcript, 17 ms per second of audio and 299 MB average peak RSS, matching the gate
  // (#78). The run before that change, `2026-10-29_21-54-05_ekko-v1-tiny-danish`, measured 9.93.
  {
    id: 'ekko-v1-tiny-q5_0',
    engine: 'ekko',
    modeSupport: 'normal',
    artifactName: 'ekko-v1-tiny-q5_0.gguf',
    downloadSizeMB: 152,
    peakRamMB: 300,
    label: 'Ekko V1 Tiny Q5',
    description:
      'Danish model · Danish only, fastest Danish model, adds punctuation, 9.9 WER',
    translationSupport: false,
    huggingFaceRepoId: EKKO_V1_TINY_MIRROR_REPO_ID,
    huggingFaceRevision: EKKO_V1_TINY_MIRROR_REVISION,
    sha256: 'f5380485d80d552ae46313185126d7ade54b2e7360cb0d15b91f1ab26ced7791',
    supportedTranscriptionLanguageIds: [EKKO_TRANSCRIPTION_LANGUAGE_ID],
  },
]

/**
 * The Speech Model onboarding preselects and Settings recommends: Large V3 Turbo q5. Only a
 * recommendation. No Speech Model ships with the app (ADR-0015), so it is downloaded like any
 * other, can be removed, and being the default never means it is installed.
 */
export const DEFAULT_MODEL_ID = 'large-v3-turbo-q5_0'

/**
 * The Speech Model the browse modal marks "Recommended for Danish" (decided in #86): Edda
 * q5_0, the most accurate Danish model measured, at the smallest and fastest Edda size. A
 * marker only: it is not `curated`, nothing downloads or selects it, its row keeps its
 * browse order, and `DEFAULT_MODEL_ID` stays the default.
 */
export const RECOMMENDED_DANISH_SPEECH_MODEL_ID = 'edda-v0.2-q5_0'

/**
 * The Speech Model Settings marks "Recommended for multilingual": Fluid Speech Pro, the most
 * accurate Parakeet Speech Model measured (7.71 pooled WER against Parakeet V3's 8.74). A
 * marker only, like `RECOMMENDED_DANISH_SPEECH_MODEL_ID`: nothing downloads or selects it.
 */
export const RECOMMENDED_MULTILINGUAL_SPEECH_MODEL_ID = 'fluid-speech-pro-q4_k'

/**
 * The large non-turbo model. Named here rather than at its callers because it is a catalog
 * fact, and the one Speech Model a finished download never auto-selects: it is slow enough
 * that landing on it by accident reads as the app breaking.
 */
export const LARGE_V3_Q5_MODEL_ID = 'large-v3-q5_0'

/**
 * The Parakeet Speech Model Live Transcription offers for download when no Parakeet Speech
 * Model is installed. Parakeet V3, because it is the one offered on every platform that runs
 * Live Transcription. Either Parakeet Speech Model runs it once installed and selected.
 */
export const DEFAULT_STREAM_CAPABLE_MODEL_ID = 'parakeet-tdt-0.6b-v3'

/**
 * The Parakeet Speech Engine id. Named once so the run path and the benchmark compare against
 * one constant instead of re-typing the literal.
 *
 * `satisfies` rather than a type annotation, so the constant keeps its literal type: a
 * comparison against it narrows a `SpeechEngineId`, which is what lets the Transcription
 * Request discriminate its two arms on `engineId` without re-typing `'parakeet'`.
 */
export const PARAKEET_ENGINE_ID = 'parakeet' satisfies SpeechEngineId

/**
 * The engine id Parakeet had before it was renamed (`whisperkit`, a misnomer). Only stats rows
 * written before the rename carry it; the stats store reads it back as `PARAKEET_ENGINE_ID`.
 */
export const LEGACY_PARAKEET_ENGINE_ID = 'whisperkit'

/**
 * The ekko Speech Engine id (RyeAI's ekko-v1-tiny on the `parakeet-cli` Harness). Literal-typed
 * for the same reason as `PARAKEET_ENGINE_ID`: the Transcription Request discriminates on it.
 */
export const EKKO_ENGINE_ID = 'ekko' satisfies SpeechEngineId

/**
 * The Cohere Transcribe Speech Engine id (Cohere Labs' Transcribe 2 weights on crispasr's
 * `cohere_v2` backend, ADR-0014). Literal-typed like `PARAKEET_ENGINE_ID`.
 */
export const COHERE_ENGINE_ID = 'cohere' satisfies SpeechEngineId

export const SPEECH_MODEL_IDS = SPEECH_MODELS.map((m) => m.id)

export function getSpeechModel(id: string): SpeechModel | undefined {
  return SPEECH_MODELS.find((m) => m.id === id)
}

export function isValidSpeechModelId(id: string): boolean {
  return SPEECH_MODEL_IDS.includes(id)
}

export function supportsStreamMode(model: SpeechModel): boolean {
  return model.modeSupport === 'stream' || model.modeSupport === 'both'
}

/** Whether `platform` offers this Speech Model at all (see `SpeechModel.platforms`). */
export function speechModelOfferedOn(
  model: SpeechModel,
  platform: PlatformRuntime
): boolean {
  return model.platforms === undefined || model.platforms.includes(platform)
}

/** True for the Parakeet Speech Models: any Quantization of Parakeet V3 or Fluid Speech Pro. */
export function isParakeetSpeechModelId(id: string): boolean {
  return getSpeechModel(id)?.engine === PARAKEET_ENGINE_ID
}

/** Every Speech Model that can run Live Transcription, in catalog order. */
export const STREAM_CAPABLE_SPEECH_MODEL_IDS: readonly string[] =
  SPEECH_MODELS.filter(supportsStreamMode).map((m) => m.id)

/** True for the Danish hviske Speech Models, which run under crispasr `--backend cohere`. */
export function isHviskeSpeechModelId(id: string): boolean {
  return getSpeechModel(id)?.engine === 'hviske'
}

/** True for the Cohere Transcribe Speech Models, which run under crispasr `--backend cohere_v2`. */
export function isCohereTranscribeSpeechModelId(id: string): boolean {
  return getSpeechModel(id)?.engine === COHERE_ENGINE_ID
}

/**
 * The crispasr `--backend` a Speech Model's weights load under, or `null` for the default
 * (whisper.cpp GGML) and for the Speech Engines that do not run on crispasr. Decided per
 * Speech Engine, here and nowhere else: the Dictation Plan carries it, and the benchmark asks
 * the same function.
 */
export function crispasrBackendForSpeechModel(
  speechModelId: string
): CrispasrBackendId | null {
  switch (getSpeechModel(speechModelId)?.engine) {
    case 'hviske':
      return HVISKE_CRISPASR_BACKEND
    case 'cohere':
      return COHERE_TRANSCRIBE_CRISPASR_BACKEND
    default:
      return null
  }
}

/** True for the Danish Edda Speech Models, the Whisper ones served from the Edda Mirror. */
export function isEddaSpeechModelId(id: string): boolean {
  return getSpeechModel(id)?.huggingFaceRepoId === EDDA_MIRROR_REPO_ID
}

/** `null` when the Speech Model is not a Whisper one (or unknown). */
export function whisperDecodingForModel(
  speechModelId: string
): WhisperDecoding | null {
  const model = getSpeechModel(speechModelId)
  if (model?.engine !== 'whisper_cpp') return null
  return model.whisperDecoding ?? 'nt-vad'
}

/**
 * Whether an `nt-vad` decode with this Speech Model gets the dictation `--prompt`: yes unless
 * its entry opts out with `ntVadPrompt: false`.
 */
export function ntVadPromptForModel(speechModelId: string): boolean {
  return getSpeechModel(speechModelId)?.ntVadPrompt !== false
}

/** Whether a File Transcription with this Speech Model comes with a Timed Transcript. */
export function speechModelMakesTimedTranscript(
  speechModelId: string
): boolean {
  const model = getSpeechModel(speechModelId)
  if (model === undefined) return false
  if (model.engine === 'whisper_cpp')
    return whisperDecodingForModel(speechModelId) === 'timestamps'
  return true // Parakeet (both platforms), Cohere Transcribe, hviske and ekko
}

/**
 * Whether this Speech Model's Timed Transcript times each word on `platform`, rather than
 * whole parts inside which word times are only estimated (by character), so short Captions
 * can drift from the speech. hviske (crispasr `cohere` tokens), Cohere Transcribe (the
 * `cohere_v2` backend's own `words`) and ekko time words; Parakeet does on macOS (parakeet.cpp word timings) and times sentences on Windows; Whisper
 * Speech Models time segments, or nothing.
 */
export function speechModelTimesEachWord(
  speechModelId: string,
  platform: PlatformRuntime
): boolean {
  switch (getSpeechModel(speechModelId)?.engine) {
    case 'cohere':
    case 'hviske':
    case 'ekko':
      return true
    case 'parakeet':
      return platform === 'macos'
    default:
      return false
  }
}

/**
 * The one Transcription Language a Speech Model's weights can produce, which a run pins
 * instead of taking the user's setting, or `null` when the setting decides.
 *
 * hviske, Edda and ekko declare Danish alone. Parakeet declares 25, Cohere Transcribe 15 ids
 * (14 languages), and the stock Whisper entries
 * declare nothing - the English-only ones predate the field and transcribe whatever
 * language they are told, which is why `.en` is not read here.
 */
export function pinnedTranscriptionLanguageId(id: string): string | null {
  const languageIds = getSpeechModel(id)?.supportedTranscriptionLanguageIds
  return languageIds?.length === 1 ? languageIds[0] : null
}

/**
 * The `ggerganov/whisper.cpp` commit the stock Whisper weights download from. Pinned so the
 * bytes behind each entry's `sha256` cannot move; bumping it means re-reading every
 * `sha256` from that commit's LFS metadata.
 */
export const WHISPER_CPP_MODELS_REVISION =
  '5359861c739e955e79d9a303bcbc70fb988958b1'

/** Upstream ggml weights for every stock `whisper_cpp` Speech Model, keyed by `artifactName`. */
export function whisperModelDownloadUrl(artifactName: string): string {
  return `https://huggingface.co/ggerganov/whisper.cpp/resolve/${WHISPER_CPP_MODELS_REVISION}/${artifactName}`
}

/**
 * Direct file URL for a single-file Speech Model (whisper.cpp GGML, a GGUF).
 *
 * A model naming a Mirror (`huggingFaceRepoId`: hviske, Edda, ekko, the curated Parakeet GGUFs
 * on macOS), or an upstream repo (Cohere Transcribe, the browse-only Parakeet Quantizations),
 * downloads from it, at its `huggingFaceRevision` where it has one, and under its
 * `huggingFaceFileName` where the repo names the file differently; the stock Whisper weights
 * come from `ggerganov/whisper.cpp` at `WHISPER_CPP_MODELS_REVISION`.
 */
export function singleFileModelDownloadUrl(model: SpeechModel): string {
  if (model.huggingFaceRepoId) {
    const revision = model.huggingFaceRevision ?? 'main'
    const fileName = model.huggingFaceFileName ?? model.artifactName
    return `https://huggingface.co/${model.huggingFaceRepoId}/resolve/${revision}/${fileName}`
  }
  return whisperModelDownloadUrl(model.artifactName)
}

/** Parakeet has no fixed-language setting; the UI locks transcription language to automatic. */
export function speechModelLocksTranscriptionLanguage(
  speechModelId: string | null
): boolean {
  if (speechModelId === null) return false
  return getSpeechModel(speechModelId)?.engine === PARAKEET_ENGINE_ID
}

/** `auto` is always allowed. Whisper models (no `supportedTranscriptionLanguageIds`) allow every picker id. */
export function transcriptionLanguageAllowedForModel(
  speechModelId: string,
  transcriptionLanguageId: string
): boolean {
  if (transcriptionLanguageId === 'auto') return true
  const model = getSpeechModel(speechModelId)
  const list = model?.supportedTranscriptionLanguageIds
  if (!list?.length) return true
  return (list as readonly string[]).includes(transcriptionLanguageId)
}

/**
 * Whether the user's Transcription Language reaches this Speech Model and has to be one it
 * lists: a list of more than one language, on an engine that takes a language. Cohere
 * Transcribe alone today. Not Whisper (no list: every language), not a single-language model
 * (pinned, the setting is ignored), and not Parakeet (it detects for itself and takes no
 * language, so a stored one outside its list is harmless in a Batch Dictation). The heal pass
 * keeps the setting inside the list for exactly these.
 */
export function speechModelLimitsTranscriptionLanguages(
  speechModelId: string
): boolean {
  const list = getSpeechModel(speechModelId)?.supportedTranscriptionLanguageIds
  return (
    list !== undefined &&
    list.length > 1 &&
    !speechModelLocksTranscriptionLanguage(speechModelId)
  )
}

/**
 * The Transcription Language options to offer with this Speech Model, in picker order:
 * Auto-detect first, then every language `transcriptionLanguageAllowedForModel` allows. All of
 * them for Whisper and an unknown id; Auto-detect and the 14 languages (15 ids) for Cohere
 * Transcribe; Auto-detect and Danish for a Danish-only model; Auto-detect and its 25 for a
 * Parakeet Speech Model, though `speechModelLocksTranscriptionLanguage` keeps that one on
 * Auto-detect.
 */
export function transcriptionLanguageOptionsForModel(
  speechModelId: string
): { id: string; label: string }[] {
  return TRANSCRIPTION_LANGUAGE_OPTIONS.filter((option) =>
    transcriptionLanguageAllowedForModel(speechModelId, option.id)
  )
}

/** When switching model, normalize stored transcription language (Parakeet → always auto). */
export function coerceTranscriptionLanguageIdForModel(
  speechModelId: string,
  currentTranscriptionLanguageId: string
): string {
  if (speechModelLocksTranscriptionLanguage(speechModelId)) {
    return 'auto'
  }
  if (
    transcriptionLanguageAllowedForModel(
      speechModelId,
      currentTranscriptionLanguageId
    )
  ) {
    return currentTranscriptionLanguageId
  }
  return 'auto'
}

/**
 * Settings tooltip for a Parakeet Speech Model: its language names only (no ISO codes),
 * sorted A–Z. Both Parakeet Speech Models speak the same 25.
 */
export function parakeetSupportedLanguagesTooltipText(
  speechModelLabel: string
): string {
  const byId = new Map(
    TRANSCRIPTION_LANGUAGE_OPTIONS.map((o) => [o.id, o.label])
  )
  const labels = PARAKEET_V3_TRANSCRIPTION_LANGUAGE_IDS.map((id) =>
    byId.get(id)
  ).filter((l): l is string => l != null)
  labels.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
  return (
    `${speechModelLabel} supports ${labels.length} languages for live and batch dictation:\n` +
    labels.join(', ') +
    '.'
  )
}

export function formatModelSize(sizeMB: number): string {
  if (sizeMB >= 1000) return `${(sizeMB / 1000).toFixed(1)} GB`
  return `${sizeMB} MB`
}

export function formatRamSize(ramMB: number): string {
  if (ramMB >= 1000) return `${(ramMB / 1000).toFixed(1)} GB RAM`
  return `${ramMB} MB RAM`
}

export const CURATED_SPEECH_MODELS = SPEECH_MODELS.filter((m) => m.curated)

/**
 * Model families in the order the browse modal lists them, best first: the Whisper sizes,
 * then the Parakeet Speech Models' extra Quantizations (macOS; Fluid Speech Pro first, the more
 * accurate of the two), then Cohere Transcribe (larger first; not benchmarked yet, so after
 * the measured engines rather than ranked against them), then the Danish-only models by
 * accuracy (Edda, ekko, hviske). A family is the Model ID with its Quantization suffix and
 * `.en` removed. A new family is one entry here.
 */
const BROWSE_FAMILY_ORDER: readonly string[] = [
  'large-v3',
  'large-v3-turbo',
  'large-v2',
  'large-v1',
  'medium',
  'small',
  'base',
  'tiny',
  'fluid-speech-pro',
  'parakeet-tdt-0.6b-v3',
  'cohere-transcribe-2',
  'cohere-transcribe-2-nano',
  'edda-v0.2',
  'ekko-v1-tiny',
  'hviske-v5-tiny',
]

/**
 * The Quantization suffix of a Model ID, as `parseModelTags` reads it; none means full. Cohere
 * Transcribe 2's `q4_k-down-q5_k` (q4_k with its down projections at q5_k) is one suffix, and
 * sorts as 4 bits.
 */
const QUANTIZATION_SUFFIX =
  /-(q(\d+)_[0-9a-z]+(?:-down-q\d+_[0-9a-z]+)?|f16|f32)$/

/**
 * Browse order for two Speech Models: family as `BROWSE_FAMILY_ORDER` lists it, then a
 * size's multilingual entries before its `.en` ones, then full precision before q8 before
 * q5 and lower. An unlisted family sorts last, so it still shows up while it waits for a
 * place in the list.
 */
export function compareBrowseOrder(a: SpeechModel, b: SpeechModel): number {
  const ka = browseSortKey(a)
  const kb = browseSortKey(b)
  for (let i = 0; i < ka.length; i++) {
    if (ka[i] !== kb[i]) return ka[i] - kb[i]
  }
  return 0
}

/** `[family rank, English-only, minus Quantization bits]`; lower sorts first in each place. */
function browseSortKey(model: SpeechModel): [number, number, number] {
  const quantization = model.id.match(QUANTIZATION_SUFFIX)
  const withoutQuantization = quantization
    ? model.id.slice(0, quantization.index)
    : model.id
  const englishOnly = withoutQuantization.endsWith('.en')
  const family = englishOnly
    ? withoutQuantization.slice(0, -'.en'.length)
    : withoutQuantization
  const familyRank = BROWSE_FAMILY_ORDER.indexOf(family)
  // Fewer bits sorts later; no suffix, f16 and f32 are all full precision.
  const bits = quantization?.[2] ? Number(quantization[2]) : 32
  return [
    familyRank === -1 ? BROWSE_FAMILY_ORDER.length : familyRank,
    englishOnly ? 1 : 0,
    -bits,
  ]
}

/**
 * Everything the browse ("download more") modal offers: the Speech Models a user has to go
 * looking for rather than the curated few the main Settings list shows.
 *
 * That is every non-curated whisper.cpp Quantization (Edda's included), every non-curated
 * Parakeet and Cohere Transcribe Quantization, all five hviske Quantizations and ekko.
 * hviske and ekko are named by engine instead of riding the `!curated` test, because neither
 * is a `whisper_cpp` model and neither is ever curated - a Danish-only model does not
 * belong in the list every user scans, but it does belong somewhere reachable.
 *
 * The curated Parakeet Speech Models are absent: they are always in their own Settings
 * section. Their other Quantizations are macOS only, so the modal lists
 * `browsableSpeechModelsOn(platform)`, never this list unfiltered.
 *
 * Listed best first, by `compareBrowseOrder`, not in catalog order.
 */
export const BROWSABLE_SPEECH_MODELS = SPEECH_MODELS.filter(
  (m) =>
    (m.engine === 'whisper_cpp' && !m.curated) ||
    (m.engine === PARAKEET_ENGINE_ID && !m.curated) ||
    (m.engine === COHERE_ENGINE_ID && !m.curated) ||
    m.engine === 'hviske' ||
    m.engine === EKKO_ENGINE_ID
).sort(compareBrowseOrder)

/** What the browse modal offers on `platform`: `BROWSABLE_SPEECH_MODELS` it offers there. */
export function browsableSpeechModelsOn(
  platform: PlatformRuntime
): SpeechModel[] {
  return BROWSABLE_SPEECH_MODELS.filter((m) =>
    speechModelOfferedOn(m, platform)
  )
}
