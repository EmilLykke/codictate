/**
 * ASR Harness: the binary and CLI contract used to execute a Speech Engine.
 *
 * There are two Harnesses, each the only one for the Speech Engines that run on it:
 *
 * - `crispasr` runs Whisper (Edda included), hviske and Cohere Transcribe, and is the default. The benchmark
 *   settled it against the `whisper-cli` Harness Codictate used to ship: faster in 9 of 9
 *   comparisons (median 1.58x), lower peak memory on all three Speech Models, and WER at
 *   parity (4.68% vs 4.78% mean). `whisper-cli` has since been retired, so nothing is built
 *   from whisper.cpp source at build time.
 * - `parakeet-cli` (parakeet.cpp) runs the ekko Speech Engine and nothing else (#76). Its
 *   GGUF weights load in no other runtime.
 *
 * Harness stays its own module because it is a real domain concept rather than an
 * implementation detail of one binary. It is internal and never exposed to end users -
 * there is deliberately no picker and no env override. Which Harness runs is decided per
 * Speech Engine, never chosen.
 *
 * See docs/adr/0002-asr-harness-abstraction.md and GLOSSARY.md.
 */

export const ASR_HARNESS_IDS = ['crispasr', 'parakeet-cli'] as const

export type AsrHarnessId = (typeof ASR_HARNESS_IDS)[number]

export const DEFAULT_ASR_HARNESS: AsrHarnessId = 'crispasr'

export function isAsrHarnessId(value: unknown): value is AsrHarnessId {
  return (
    typeof value === 'string' &&
    (ASR_HARNESS_IDS as readonly string[]).includes(value)
  )
}

/**
 * crispasr `--backend` values Codictate names. The vendored binary compiles in ~107
 * backends; only the ones we deliberately drive belong here.
 *
 * `cohere` is the backend that can load hviske GGUF weights. `cohere_v2` (crispasr v0.8.57)
 * loads Cohere Transcribe 2 and 2 Nano (ADR-0014); the older `cohere` cannot.
 */
export const CRISPASR_BACKEND_IDS = ['cohere', 'cohere_v2'] as const

export type CrispasrBackendId = (typeof CRISPASR_BACKEND_IDS)[number]

/** The Harness that hviske Speech Models require. */
export const HVISKE_ASR_HARNESS: AsrHarnessId = 'crispasr'

/** The crispasr backend that hviske Speech Models require. */
export const HVISKE_CRISPASR_BACKEND: CrispasrBackendId = 'cohere'

/** The Harness the Cohere Transcribe Speech Engine requires. */
export const COHERE_TRANSCRIBE_ASR_HARNESS: AsrHarnessId = 'crispasr'

/** The crispasr backend Cohere Transcribe Speech Models require. */
export const COHERE_TRANSCRIBE_CRISPASR_BACKEND: CrispasrBackendId = 'cohere_v2'

/** The Harness the ekko Speech Engine requires. */
export const EKKO_ASR_HARNESS: AsrHarnessId = 'parakeet-cli'
