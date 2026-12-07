/**
 * The Speech Engine Adapter contract: a **Transcription Request** in, a **Transcription
 * Result** out.
 *
 * One interface, three implementations (crispasr, the Parakeet Native Helper and ekko on
 * `parakeet-cli`) and two callers (the Dictation pipeline and the benchmark). It knows nothing about the Dictionary,
 * Formatting Modes, history or the clipboard, and it takes its audio as a parameter rather
 * than reading `RECORDING_PATH` - which is what stopped a Benchmark Run from copying every
 * Sample over the running app's recording buffer.
 *
 * A Request is deliberately not a Dictation Plan. AGENTS.md keeps the benchmark away from
 * settings, availability healing and the plan, and a Request keeps that true without giving
 * the benchmark a private entry point: the app derives one from its plan through
 * `transcriptionRequestFromPlan` below, the benchmark constructs one by hand.
 *
 * This module is pure - no spawn, no filesystem, no platform probe - so the derivation and
 * the failure sentences are covered by the default `bun test` run. The spawning lives in
 * `crispasr-engine.ts`, `parakeet-engine.ts` and `ekko-engine.ts`.
 *
 * Live Transcription is outside this interface on purpose: the Parakeet Native Helper
 * captures, transcribes and pastes for itself, so there is no result to return. See
 * docs/adr/0006-dictation-returns-an-outcome.md.
 */

import type { CrispasrBackendId } from '../../../../shared/asr-harness'
import {
  modelLabel,
  type RunnableDictationPlan,
} from '../../../../shared/dictation-plan'
import {
  EKKO_ENGINE_ID,
  PARAKEET_ENGINE_ID,
  type SpeechEngineId,
} from '../../../../shared/speech-models'
import type { TimedTranscript } from '../../../../shared/timed-transcript'
import type { ParakeetSession } from './parakeet-session'

/**
 * A Whisper or hviske run on the crispasr ASR Harness.
 *
 * `crispasrBackend` and `translateToEnglish` travel together because ADR-0002's Harness
 * seam owns the invariant between them: `buildWhisperHarnessCommand` refuses the pair, and
 * this adapter still calls it rather than assembling argv of its own.
 */
export interface HarnessTranscriptionRequest {
  engineId: Exclude<
    SpeechEngineId,
    typeof PARAKEET_ENGINE_ID | typeof EKKO_ENGINE_ID
  >
  /**
   * Which Speech Model this is. Not used to resolve anything - the paths are already
   * resolved below - but a failure has to name the Speech Model in its sentence, and the
   * log line has to name it too.
   */
  speechModelId: string
  audioPath: string
  /** Deadline derived by the caller from this recording's duration. */
  timeoutMs: number
  /** Absolute path to the weights file. */
  modelPath: string
  /** The whisper.cpp language token, or `null` for automatic detection. */
  languageCode: string | null
  /**
   * Under automatic detection, the Detected Language when it is already known: a Dictation
   * detects it while the user is still speaking. The decode then runs with it pinned and
   * skips its own detection run. Ignored when the decode needs no detection.
   */
  detectedLanguage?: string
  translateToEnglish: boolean
  /** crispasr `--backend` to pin, or `null` for the default backend. hviske needs `cohere`. */
  crispasrBackend: CrispasrBackendId | null
  /**
   * Cancels the run: the engine process is terminated and the Result is a `cancelled`
   * failure. File Transcription passes one; the Dictation path does not.
   */
  signal?: AbortSignal
  /**
   * Run the engine process at lowered OS priority, so a File Transcription never makes a
   * Dictation wait for the CPU. The Dictation path never sets it.
   */
  lowPriority?: boolean
}

/**
 * A batch run on the Parakeet Native Helper.
 *
 * No language, no translate and no backend: Parakeet detects the language itself, takes no
 * language argument, and is not run by a Harness. A flat Request with those fields present
 * and ignored is a Request a caller can fill in wrongly and never find out.
 */
export interface ParakeetTranscriptionRequest {
  engineId: typeof PARAKEET_ENGINE_ID
  speechModelId: string
  audioPath: string
  /** Deadline derived by the caller from this recording's duration. */
  timeoutMs: number
  /** What the Parakeet helper loads: the GGUF file on macOS, the ONNX directory on Windows. */
  modelPath: string
  /**
   * The helper a Batch Dictation spawned when its recording started, loaded (or loading) with
   * these weights. The adapter sends the audio to it instead of spawning the one-shot
   * `transcribe`, and the session closes itself afterwards. Absent for File Transcription,
   * the command line's `transcribe` and the benchmark, which have no recording phase.
   */
  session?: ParakeetSession
  /**
   * Cancels the run: the engine process is terminated and the Result is a `cancelled`
   * failure. File Transcription passes one; so does a command-line Dictation.
   */
  signal?: AbortSignal
  /**
   * Run the engine process at lowered OS priority, so a File Transcription never makes a
   * Dictation wait for the CPU. The Dictation path never sets it.
   */
  lowPriority?: boolean
}

/**
 * A run of the ekko Speech Engine on the `parakeet-cli` Harness, one process per slice (#76).
 *
 * No language, no translate and no backend: the weights are Danish only, `parakeet-cli` gets
 * no `--lang`, and a field that is present but ignored is one a caller can fill in wrongly.
 */
export interface EkkoTranscriptionRequest {
  engineId: typeof EKKO_ENGINE_ID
  speechModelId: string
  audioPath: string
  /** One deadline for the whole Request, every slice included. */
  timeoutMs: number
  /** Absolute path to the GGUF. */
  modelPath: string
  /**
   * Cancels the run: the running slice's process is terminated, no further slice runs, and the
   * Result is a `cancelled` failure.
   */
  signal?: AbortSignal
  /** Run each `parakeet-cli` process at lowered OS priority (File Transcription). */
  lowPriority?: boolean
}

export type TranscriptionRequest =
  | HarnessTranscriptionRequest
  | ParakeetTranscriptionRequest
  | EkkoTranscriptionRequest

/**
 * Why a Speech Engine produced no transcript. Closed union, engine-only: nothing about
 * settings, the Dictionary or the Formatting Backend belongs here.
 *
 * `TRANSCRIPTION_FAILURE_MESSAGES` below is an exhaustive `Record` over it, so another
 * failure mode does not compile until it has a sentence - the same device ADR-0005 used for
 * `DictationBlockedReason`.
 */
export type TranscriptionFailureReason =
  /**
   * The engine process exited non-zero. This used to be logged and its stdout returned
   * anyway, so a crashed Harness pasted an empty transcript over the user's cursor, wrote it
   * to history and counted it in stats.
   */
  | 'engine_exited_nonzero'
  /**
   * The binary or the weights were gone at spawn time. The plan said they were there, and
   * the gap between building a plan and spawning is where a Finder delete or a
   * cloud-storage eviction lands.
   */
  | 'engine_runtime_missing'
  /** The engine exceeded the duration-aware deadline and was terminated. */
  | 'engine_timed_out'
  /**
   * The Parakeet Native Helper emitted no `final` NDJSON line. Not the same as a `final`
   * line carrying an empty string, which is a silent Dictation and a success.
   */
  | 'parakeet_no_final_line'
  /** The engine wrote bytes that are not the UTF-8 it was asked for. */
  | 'engine_output_unreadable'
  /**
   * The caller aborted the Request's `signal`, so the engine was stopped on purpose. Not an
   * engine failure, and never reached by a Dictation, which passes no signal.
   */
  | 'cancelled'

/**
 * A Speech Engine run that produced nothing, and the sentence to say so.
 *
 * Plain data with no functions, for the same reason `BlockedDictationPlan` is: it reaches
 * the user through a native notification or an in-window banner, which means it crosses the
 * Electrobun RPC bridge.
 */
export interface FailedTranscription {
  status: 'failed'
  reason: TranscriptionFailureReason
  /** One finished sentence, shown to the user as written. */
  message: string
  /**
   * Why it failed, in the engine's own words: a stderr tail, a thrown message, a byte count.
   *
   * Never shown to the user - `message` is the sentence for that, and `recordFailedDictation`
   * keeps only the reason and the message, so this does not cross the RPC bridge. It exists
   * because a Benchmark Run prints failures to a console with no debug logging on, and
   * "exited without transcribing" is not something you can act on without the tail that
   * came with it.
   */
  diagnostic?: string
}

/**
 * What one Speech Engine invocation produced.
 *
 * `rawTranscript` is exactly what the engine said: no brand table, no Dictionary, no
 * Formatting Mode. An empty `rawTranscript` is a success, not a failure - it is the normal
 * outcome of pressing the shortcut and not speaking, and an error chime for a silent
 * recording trains the user to ignore the error chime.
 */
export type TranscriptionResult =
  | {
      status: 'ok'
      rawTranscript: string
      /** When each part of `rawTranscript` was spoken. `text === rawTranscript`. Absent/null: no usable timings. */
      timedTranscript?: TimedTranscript | null
    }
  | FailedTranscription

/**
 * One sentence per failure reason, written here rather than at the surfaces that show it.
 * Exhaustive by construction - add a reason to the union and this stops compiling.
 *
 * None of them promises that the next press works, which is the difference from
 * `BLOCKED_MESSAGES`: a blocked plan means the configuration is unrunnable and the heal pass
 * corrects it, while a failed run means the configuration was fine and nothing is healed.
 */
const TRANSCRIPTION_FAILURE_MESSAGES: Record<
  TranscriptionFailureReason,
  (speechModelLabel: string) => string
> = {
  engine_exited_nonzero: (label) =>
    `Dictation stopped because ${label} exited without transcribing. Nothing was pasted. Try again, and check the debug log if it keeps happening.`,
  engine_runtime_missing: (label) =>
    `Dictation stopped because ${label} could not be started: its engine or its weights are no longer on disk. Check the Speech Model in Settings, or reinstall Codictate.`,
  engine_timed_out: (label) =>
    `Dictation stopped because ${label} took too long to transcribe the recording. Nothing was pasted.`,
  parakeet_no_final_line: (label) =>
    `Dictation stopped because ${label} finished without returning a transcript. Nothing was pasted.`,
  engine_output_unreadable: (label) =>
    `Dictation stopped because ${label} returned output Codictate could not read. Nothing was pasted.`,
  cancelled: (label) =>
    `The transcription with ${label} was cancelled before it finished.`,
}

/**
 * The one constructor for a failed Result, so a reason and its sentence cannot be paired up
 * differently in two places. Mirrors `blockedDictationPlan`.
 */
export function failedTranscription(
  reason: TranscriptionFailureReason,
  speechModelId: string,
  diagnostic?: string
): FailedTranscription {
  const failure: FailedTranscription = {
    status: 'failed',
    reason,
    message: TRANSCRIPTION_FAILURE_MESSAGES[reason](modelLabel(speechModelId)),
  }
  const trimmed = diagnostic?.trim()
  return trimmed ? { ...failure, diagnostic: trimmed } : failure
}

/**
 * One Speech Engine invocation. Implemented three times, in `crispasr-engine.ts`,
 * `parakeet-engine.ts` and `ekko-engine.ts`, and dispatched by `runTranscription` in `run-transcription.ts`.
 */
export type SpeechEngineAdapter<Request extends TranscriptionRequest> = (
  request: Request
) => Promise<TranscriptionResult>

/**
 * Where a Speech Model's weights are, asked rather than looked up.
 *
 * `modelManager` satisfies this structurally, which is what keeps the derivation below pure:
 * the app passes the manager, a test passes two functions returning fixed strings.
 */
export interface SpeechModelLocations {
  /** Absolute path to the weights file (for Parakeet, what `getParakeetModelPath` answers). */
  getModelPath: (speechModelId: string) => string
  /** What the Parakeet helper loads: the GGUF file on macOS, the ONNX directory on Windows. */
  getParakeetModelPath: (speechModelId: string) => string
}

/**
 * The app's Dictation Plan, as a Transcription Request. The only place a plan turns into a
 * Request, and the reason the benchmark needs no private door into the adapters.
 *
 * Nothing is re-derived here: the Speech Model, the Speech Engine, the crispasr backend, the
 * language and the translate flag were all decided when the plan was built (ADR-0005), and
 * this copies them across. The only new facts are the audio path, which is now a parameter
 * rather than a process-global, the resolved weights path, and the Detected Language when the
 * Dictation detected it while recording.
 *
 * Batch only. A live plan never reaches this: Live Transcription is a session the Parakeet
 * Native Helper runs for itself, with no Request and no Result.
 */
export function transcriptionRequestFromPlan(
  plan: RunnableDictationPlan,
  audioPath: string,
  timeoutMs: number,
  locations: SpeechModelLocations,
  detectedLanguage?: string
): TranscriptionRequest {
  if (plan.engineId === PARAKEET_ENGINE_ID) {
    return {
      engineId: PARAKEET_ENGINE_ID,
      speechModelId: plan.speechModelId,
      audioPath,
      timeoutMs,
      modelPath: locations.getParakeetModelPath(plan.speechModelId),
    }
  }

  if (plan.engineId === EKKO_ENGINE_ID) {
    return {
      engineId: EKKO_ENGINE_ID,
      speechModelId: plan.speechModelId,
      audioPath,
      timeoutMs,
      modelPath: locations.getModelPath(plan.speechModelId),
    }
  }

  return {
    engineId: plan.engineId,
    speechModelId: plan.speechModelId,
    audioPath,
    timeoutMs,
    modelPath: locations.getModelPath(plan.speechModelId),
    languageCode: plan.languageCode,
    ...(detectedLanguage === undefined ? {} : { detectedLanguage }),
    translateToEnglish: plan.translateToEnglish,
    crispasrBackend: plan.crispasrBackend,
  }
}
