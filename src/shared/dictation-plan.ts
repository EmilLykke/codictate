/**
 * The run decision for a Dictation, in both tenses.
 *
 * `buildDictationPlan` is the future tense: it turns `(settings, availability snapshot)`
 * into a **Dictation Plan** - one value naming the Speech Model, Speech Engine, crispasr
 * backend and Transcription Language that a press will actually run, or the closed reason
 * it will run nothing. Batch Dictation and Live Transcription are one union.
 * `getDictationReadiness` is the present tense: the same rule, per capability, as plain
 * serialisable data shipped in the settings payload so the window can disable an option
 * with a sentence before anyone presses anything.
 *
 * Pure functions over `(settings, availability)` only - no filesystem, no platform probe,
 * no `modelManager` - because both the main process and the webview import this module.
 * Availability arrives as an `isModelAvailable(id)` predicate so the caller owns the
 * question of what "installed" means on its side.
 *
 * There is no substitution anywhere below, and no silent drop. A Dictation never adapts to
 * an unrunnable state: the state is kept runnable by `settings-heal.ts`, and the one case
 * that gets past it - weights deleted behind the app's back - produces a blocked plan that
 * names its reason and starts nothing.
 *
 * See docs/adr/0005-no-runtime-fallbacks-for-dictation.md.
 */

import type { CrispasrBackendId } from './asr-harness'
import {
  DEFAULT_MODEL_ID,
  DEFAULT_STREAM_CAPABLE_MODEL_ID,
  EKKO_ENGINE_ID,
  PARAKEET_ENGINE_ID,
  SPEECH_MODELS,
  STREAM_CAPABLE_SPEECH_MODEL_IDS,
  crispasrBackendForSpeechModel,
  getSpeechModel,
  isEddaSpeechModelId,
  isHviskeSpeechModelId,
  pinnedTranscriptionLanguageId,
  supportsStreamMode,
  transcriptionLanguageAllowedForModel,
  type SpeechEngineId,
} from './speech-models'
import {
  TRANSCRIPTION_LANGUAGE_OPTIONS,
  whisperCodeForTranscriptionId,
} from './transcription-languages'

/**
 * Everything outside the settings object that decides whether a Dictation can run: which
 * Speech Model weights are on disk, and whether this platform ships the Live Transcription
 * plumbing at all (the Parakeet helper is macOS and Windows; Linux is not there yet).
 *
 * Availability arrives as a predicate rather than a map so the caller owns what "installed"
 * means on its side - the main process asks `modelManager`, the webview reads the
 * availability map it was shipped.
 *
 * This is the "availability snapshot" half of the `(settings, availability)` pair that
 * ADR-0005 names. The Dictation Plan builder takes it, and so does the heal pass in
 * settings-heal.ts.
 */
export interface DictationAvailability {
  isModelAvailable: (speechModelId: string) => boolean
  /**
   * A Speech Model whose weights on disk are an older format this version no longer loads,
   * with its new weights not downloaded yet: Parakeet V3 on a Mac that still holds the Core
   * ML install from before ADR-0013. Not installed, so no Dictation runs on it
   * (`speech_model_update_pending`), but not gone either: the heal pass counts it as installed
   * (`countingPendingUpdatesAsInstalled`), so the user's selection and Live Transcription
   * survive the update instead of being switched away. Readiness reports it as its own
   * not-ready state with the same reason, so the window says what a press would. Absent
   * means none.
   */
  isModelUpdatePending?: (speechModelId: string) => boolean
  /**
   * Nothing is downloading a pending update's new weights: the last download ended without
   * installing them (failed, or cancelled), or none has started, since Codictate downloads an
   * update at launch only for a Speech Model that is selected. The user starts it with Update
   * on the Models page. Only asked about a Speech Model whose update is pending. Absent means
   * a download is running.
   */
  isModelUpdateNotDownloading?: (speechModelId: string) => boolean
  /**
   * A Speech Model whose weights are not installed and are on their way: a download of them is
   * running, or the app owes one at launch (`modelManager.isModelDownloadPending`). The second
   * is a user upgrading from a build that shipped Large V3 Turbo q5 inside the app (ADR-0015):
   * their selection still names it and its weights are gone. Not installed, so no Dictation
   * runs on it (`speech_model_downloading`), but the heal pass counts it as installed
   * (`countingAwaitedWeightsAsInstalled`), so the selection is not switched away or emptied
   * while its weights download. Absent means none.
   */
  isModelDownloadPending?: (speechModelId: string) => boolean
  /**
   * A pending download (`isModelDownloadPending`) that nothing is running now: the app's launch
   * download ended without installing the weights (failed, or cancelled), or has not started
   * yet. The user starts it with Download on the Models page. Absent means a download is
   * running.
   */
  isModelDownloadNotRunning?: (speechModelId: string) => boolean
  streamSupported: boolean
  /**
   * The Punctuation Model (ekko-pnc) is fully on disk with its pinned hashes. A plain fact
   * rather than a predicate, since there is only one: the main process computes it and the
   * window is shipped it.
   */
  punctuationModelInstalled: boolean
}

/**
 * Speech Models that support the `-tr` (translate to English) flag, in catalog order.
 * English-only and turbo Whisper models cannot, and neither can Parakeet, hviske or Edda.
 */
export const TRANSLATE_CAPABLE_MODEL_IDS: string[] = SPEECH_MODELS.filter(
  (m) => m.engine === 'whisper_cpp' && m.translationSupport
).map((m) => m.id)

/** Offered for download when Translate to English is wanted and nothing can serve it. */
export const DEFAULT_TRANSLATE_DOWNLOAD_MODEL_ID = 'small-q5_1'

export function isTranslateCapableModelId(id: string): boolean {
  return TRANSLATE_CAPABLE_MODEL_IDS.includes(id)
}

/**
 * Whether a translate run can load the Speech Model the user actually selected.
 *
 * The whole of translate resolution. There used to be a `resolveTranslateModelId` that
 * returned a *different* Speech Model - an hviske selection resolved to the first installed
 * translate-capable Whisper model, because "Translate to English plus hviske" was an
 * offerable combination that had to be made to work somehow. ADR-0005 stops offering it, so
 * there is nothing left to resolve: either the selection can translate and its weights are
 * on disk, or translate does not run.
 */
export function isTranslateRunnableForSelection(
  selectedSpeechModelId: string,
  isModelAvailable: (id: string) => boolean
): boolean {
  return (
    isTranslateCapableModelId(selectedSpeechModelId) &&
    isModelAvailable(selectedSpeechModelId)
  )
}

export function hasAnyTranslateCapableModelAvailable(
  isModelAvailable: (id: string) => boolean
): boolean {
  return TRANSLATE_CAPABLE_MODEL_IDS.some((id) => isModelAvailable(id))
}

export function isStreamCapableModelId(id: string): boolean {
  const m = getSpeechModel(id)
  return m != null && supportsStreamMode(m)
}

/**
 * The availability the heal pass judges settings by: a Speech Model whose update is pending,
 * or whose download is (`isModelDownloadPending`), counts as installed, so a selection waiting
 * for its weights is not switched away. Readiness judges by it too, then reports the wait
 * itself (`speech_model_update_pending`, `speech_model_downloading`); the Dictation Plan
 * blocks a press with the same reason until the download lands.
 */
export function countingAwaitedWeightsAsInstalled(
  availability: DictationAvailability
): DictationAvailability {
  const updatePending = availability.isModelUpdatePending
  const downloadPending = availability.isModelDownloadPending
  if (updatePending === undefined && downloadPending === undefined) {
    return availability
  }
  return {
    ...availability,
    isModelAvailable: (id) =>
      availability.isModelAvailable(id) ||
      updatePending?.(id) === true ||
      downloadPending?.(id) === true,
  }
}

/**
 * Whether this Speech Model is waiting on its update, by the availability as given: false
 * under `countingPendingUpdatesAsInstalled`, which already counts it as installed. That is how
 * the heal pass, which judges by that wrapper, never sees the wait as a reason to switch
 * anything. Asked about the selection: a Speech Model whose update is pending blocks nothing
 * unless it is the one selected.
 */
export function speechModelUpdatePending(
  speechModelId: string,
  availability: DictationAvailability
): boolean {
  return (
    !availability.isModelAvailable(speechModelId) &&
    availability.isModelUpdatePending?.(speechModelId) === true
  )
}

function updateNotDownloading(
  speechModelId: string,
  availability: DictationAvailability
): boolean {
  return availability.isModelUpdateNotDownloading?.(speechModelId) === true
}

/**
 * Whether this Speech Model's weights are on their way and not installed yet, by the
 * availability as given: false under `countingAwaitedWeightsAsInstalled`, as
 * `speechModelUpdatePending` is. Asked about the selection.
 */
export function speechModelDownloadPending(
  speechModelId: string,
  availability: DictationAvailability
): boolean {
  return (
    !availability.isModelAvailable(speechModelId) &&
    availability.isModelDownloadPending?.(speechModelId) === true
  )
}

function downloadNotRunning(
  speechModelId: string,
  availability: DictationAvailability
): boolean {
  return availability.isModelDownloadNotRunning?.(speechModelId) === true
}

/**
 * The sentence for a Dictation, File Transcription or readiness with no Speech Model to run:
 * none is installed, so none is selected (ADR-0015).
 */
export const NO_SPEECH_MODEL_INSTALLED_MESSAGE =
  'No Speech Model installed. Choose one on the Models page.'

/** Whether any Speech Model that can run Live Transcription is installed. */
function anyStreamCapableModelAvailable(
  availability: DictationAvailability
): boolean {
  return STREAM_CAPABLE_SPEECH_MODEL_IDS.some((id) =>
    availability.isModelAvailable(id)
  )
}

/**
 * The Speech Model's user-facing name, or the raw id when the catalog has never heard of it.
 *
 * Exported because the heal pass writes the past-tense version of these same sentences, and
 * two copies of the label rule are two copies that drift.
 */
export function modelLabel(speechModelId: string): string {
  return getSpeechModel(speechModelId)?.label ?? speechModelId
}

/**
 * The Speech Model a selection moves to when its own weights are gone: the default when it is
 * installed, else the first installed one in catalog order, else `null`, since zero Installed
 * Speech Models is a valid state (ADR-0015). Judged by what is installed now, so a Speech
 * Model waiting on its update or its download is never moved to.
 */
export function installedSpeechModelToSelect(
  isModelAvailable: (speechModelId: string) => boolean
): string | null {
  if (isModelAvailable(DEFAULT_MODEL_ID)) return DEFAULT_MODEL_ID
  return SPEECH_MODELS.find((m) => isModelAvailable(m.id))?.id ?? null
}

/** What Live Transcription needs, as the sentences below say it. */
const PARAKEET_SPEECH_MODEL = 'a Parakeet Speech Model'

/**
 * The settings readiness depends on. Deliberately not the whole settings object and
 * deliberately not `RunnableDictationSettings` (which lives one module up and imports this
 * one): a `RunnableDictationSettings` satisfies it structurally, so `AppConfig` passes the
 * one it already builds.
 *
 * Note what is absent: `translateToEnglish` and `streamMode`. Readiness is "can this run",
 * not "is this on", and mixing the two is how a component ends up deciding for itself.
 */
export interface DictationReadinessInput {
  /** `null` when no Speech Model is selected, which is when none is installed. */
  speechModelId: string | null
  transcriptionLanguageId: string
  translateDefaultLanguageId: string
}

/**
 * Why Translate to English cannot run. Closed union, so a new way for it to be unavailable
 * cannot arrive without `tsc` demanding a sentence for it.
 */
export type TranslateReadinessReason =
  /** A single-language Speech Model is selected (hviske, Edda, ekko): its weights cannot translate. */
  | 'single_language_selected'
  /** A turbo, English-only or Parakeet selection: translation is not in the weights. */
  | 'model_cannot_translate'
  /** The selection could translate, but its weights are not on disk. */
  | 'model_not_installed'
  /** Translating from automatic detection is not a thing whisper.cpp can do. */
  | 'needs_source_language'
  /** The selection's new weights are still to be downloaded (`DictationAvailability.isModelUpdatePending`). */
  | 'speech_model_update_pending'
  /** The selection's weights are on their way (`DictationAvailability.isModelDownloadPending`). */
  | 'speech_model_downloading'
  /** No Speech Model is selected, because none is installed (ADR-0015). */
  | 'no_speech_model_installed'

/** Why Live Transcription cannot run. Closed union, same contract. */
export type StreamModeReadinessReason =
  /** No Parakeet plumbing on this platform yet. */
  | 'unsupported_platform'
  /** No Parakeet Speech Model is installed. */
  | 'parakeet_not_installed'
  /** The selection is not a Parakeet Speech Model. */
  | 'model_cannot_stream'
  /**
   * Unreachable while Parakeet locks the Transcription Language to automatic
   * (`speechModelLocksTranscriptionLanguage`, and `coerceTranscriptionLanguageIdForModel`
   * pins it on every model switch), because `auto` is always allowed. Kept as the guard for
   * the case that lock stops holding - a Parakeet variant with a fixed-language setting, or
   * a stored language that reached config without passing the coercion - since the
   * alternative is a Dictation that silently transcribes in the wrong language.
   */
  | 'language_not_supported'
  /**
   * The selection's new weights are still to be downloaded (`DictationAvailability.isModelUpdatePending`),
   * so a press is blocked with the reason of the same name. Never healed: the selection and
   * the switch are kept for when the download lands.
   */
  | 'speech_model_update_pending'
  /** The selection's weights are on their way (`DictationAvailability.isModelDownloadPending`). Never healed either. */
  | 'speech_model_downloading'
  /** No Speech Model is selected, because none is installed (ADR-0015). Never healed: choosing one is. */
  | 'no_speech_model_installed'

/**
 * One capability, decided. Plain data: it rides the settings payload across the Electrobun
 * RPC bridge, so no functions and no class instances.
 *
 * `message` is a finished sentence written here rather than in the window, for the same
 * reason `SettingsHealAnnouncement.message` is: the rule and the wording it justifies drift
 * apart the moment they live in different files.
 */
export type CapabilityReadiness<Reason extends string> =
  | {
      /** Runnable right now, exactly as configured. */
      ready: true
      reason: null
      /** One finished sentence, shown to the user as written. */
      message: string
      downloadModelId: null
    }
  | {
      ready: false
      /** Why not. Discriminated on `ready`, so a reader cannot forget to check. */
      reason: Reason
      /** One finished sentence, shown to the user as written. */
      message: string
      /**
       * The Speech Model whose download would unblock this capability, or `null` when no
       * download helps and the user has to change the configuration instead. This is what
       * lets the UI offer a way forward rather than only refusing.
       */
      downloadModelId: string | null
    }

/** Why Add punctuation cannot run. Closed union, same contract. */
export type AddPunctuationReadinessReason =
  /**
   * Neither the Dictation's nor the File Transcription's selection is hviske, and the
   * Dictation's is not ekko. Edda and every other Whisper Speech Model punctuate themselves,
   * and Parakeet too, so the switch is not offered (shown off) and a run ignores it.
   */
  | 'not_offered_for_speech_model'
  /**
   * Neither selection is hviske, and the Dictation's is the ekko Speech Engine, which always
   * restores punctuation with no switch: the switch is not offered and is shown on.
   */
  | 'speech_model_always_punctuates'
  /** hviske is selected for one of them, and the Punctuation Model is not fully on disk. */
  | 'punctuation_model_not_installed'

/**
 * Why a Dictation with the selected Speech Model cannot run, whatever the toggles say. Closed
 * union, same contract.
 */
export type SpeechModelReadinessReason =
  /** No Speech Model is selected, because none is installed (ADR-0015). */
  | 'no_speech_model_installed'
  /** The selection's new weights are still to be downloaded (`DictationAvailability.isModelUpdatePending`). */
  | 'speech_model_update_pending'
  /** The selection's weights are on their way (`DictationAvailability.isModelDownloadPending`). */
  | 'speech_model_downloading'
  /**
   * The selection's weights are not on disk and nothing is bringing them: gone behind the
   * app's back, which the next heal pass corrects.
   */
  | 'speech_model_not_installed'

export type SpeechModelReadiness =
  CapabilityReadiness<SpeechModelReadinessReason>
export type TranslateReadiness = CapabilityReadiness<TranslateReadinessReason>
export type StreamModeReadiness = CapabilityReadiness<StreamModeReadinessReason>
export type AddPunctuationReadiness =
  CapabilityReadiness<AddPunctuationReadinessReason>

/** What the webview is shipped, and the whole of what it knows about what can run. */
export interface DictationReadiness {
  /**
   * Can a Dictation run on the selected Speech Model at all: one is selected, and its weights
   * are installed. Not ready while none is installed (`no_speech_model_installed`), and while
   * the selection's weights are still to come.
   */
  speechModel: SpeechModelReadiness
  translateToEnglish: TranslateReadiness
  liveTranscription: StreamModeReadiness
  /**
   * Can a Batch Dictation or a File Transcription with the selected Speech Models punctuate
   * with Add punctuation on. Offered while either selection is hviske.
   */
  addPunctuation: AddPunctuationReadiness
}

/**
 * Any capability's answer while no Speech Model is selected. Generic over the reason union so
 * each capability's own union has to name `no_speech_model_installed`.
 */
function noSpeechModelReadiness<Reason extends string>(): CapabilityReadiness<
  Reason | 'no_speech_model_installed'
> {
  return {
    ready: false,
    reason: 'no_speech_model_installed',
    message: NO_SPEECH_MODEL_INSTALLED_MESSAGE,
    downloadModelId: null,
  }
}

function translateReadiness(
  input: DictationReadinessInput,
  availability: DictationAvailability
): TranslateReadiness {
  const selected = input.speechModelId
  if (selected === null) return noSpeechModelReadiness()
  const selectedLabel = modelLabel(selected)

  // A single-language selection before the general capability check, because "Danish
  // weights" is a better sentence than "cannot translate" and because this is the
  // combination ADR-0005 stops offering. It used to appear to work for hviske by loading a
  // Whisper model the user never chose.
  const pinnedLanguageId = pinnedTranscriptionLanguageId(selected)
  if (pinnedLanguageId !== null) {
    const languageLabel =
      TRANSCRIPTION_LANGUAGE_OPTIONS.find((o) => o.id === pinnedLanguageId)
        ?.label ?? pinnedLanguageId
    return {
      ready: false,
      reason: 'single_language_selected',
      message: `Translate to English is unavailable while ${selectedLabel} is selected: its ${languageLabel} weights cannot translate. Switch to a Whisper Small or Large Speech Model.`,
      downloadModelId: null,
    }
  }

  if (!isTranslateCapableModelId(selected)) {
    const canSwitchToInstalled = hasAnyTranslateCapableModelAvailable(
      availability.isModelAvailable
    )
    return {
      ready: false,
      reason: 'model_cannot_translate',
      message: canSwitchToInstalled
        ? `${selectedLabel} cannot translate to English. Switch to an installed Whisper Small or Large Speech Model.`
        : `${selectedLabel} cannot translate to English. Download ${modelLabel(DEFAULT_TRANSLATE_DOWNLOAD_MODEL_ID)} to use it.`,
      downloadModelId: canSwitchToInstalled
        ? null
        : DEFAULT_TRANSLATE_DOWNLOAD_MODEL_ID,
    }
  }

  if (!availability.isModelAvailable(selected)) {
    return {
      ready: false,
      reason: 'model_not_installed',
      message: `Translate to English needs the ${selectedLabel} weights, which are not installed. Download them to use it.`,
      downloadModelId: selected,
    }
  }

  if (
    input.transcriptionLanguageId === 'auto' &&
    input.translateDefaultLanguageId === 'auto'
  ) {
    return {
      ready: false,
      reason: 'needs_source_language',
      message:
        'Translate to English needs a source language rather than automatic detection. Choose one below.',
      downloadModelId: null,
    }
  }

  return {
    ready: true,
    reason: null,
    message: 'Translate mode: transcribe and translate to English.',
    downloadModelId: null,
  }
}

function streamModeReadiness(
  input: DictationReadinessInput,
  availability: DictationAvailability
): StreamModeReadiness {
  if (!availability.streamSupported) {
    return {
      ready: false,
      reason: 'unsupported_platform',
      message: 'Live transcription is not available on this platform yet.',
      downloadModelId: null,
    }
  }

  if (input.speechModelId === null) return noSpeechModelReadiness()

  if (!anyStreamCapableModelAvailable(availability)) {
    return {
      ready: false,
      reason: 'parakeet_not_installed',
      message: `Live transcription needs ${PARAKEET_SPEECH_MODEL}. Download ${modelLabel(DEFAULT_STREAM_CAPABLE_MODEL_ID)} to use it.`,
      downloadModelId: DEFAULT_STREAM_CAPABLE_MODEL_ID,
    }
  }

  if (!isStreamCapableModelId(input.speechModelId)) {
    return {
      ready: false,
      reason: 'model_cannot_stream',
      message: `${modelLabel(input.speechModelId)} cannot run live transcription. Switch to ${PARAKEET_SPEECH_MODEL}.`,
      downloadModelId: null,
    }
  }

  if (
    !transcriptionLanguageAllowedForModel(
      input.speechModelId,
      input.transcriptionLanguageId
    )
  ) {
    return {
      ready: false,
      reason: 'language_not_supported',
      message: `${modelLabel(input.speechModelId)} does not support the selected transcription language.`,
      downloadModelId: null,
    }
  }

  return {
    ready: true,
    reason: null,
    message: 'Live transcription: continuous dictation.',
    downloadModelId: null,
  }
}

/**
 * The Add punctuation switch is offered for hviske alone. Edda's own punctuation is already
 * as good as what the Punctuation Model adds (#85), and every other Speech Model, Cohere
 * Transcribe included, punctuates itself. The ekko Speech Engine (#87) restores punctuation with no switch at all.
 */
export function offersAddPunctuation(speechModelId: string | null): boolean {
  return speechModelId !== null && isHviskeSpeechModelId(speechModelId)
}

function addPunctuationReadiness(
  selections: readonly [DictationReadinessInput, ...DictationReadinessInput[]],
  availability: DictationAvailability
): AddPunctuationReadiness {
  if (!selections.some((s) => offersAddPunctuation(s.speechModelId))) {
    const dictationSpeechModelId = selections[0].speechModelId
    const dictationEngine =
      dictationSpeechModelId === null
        ? undefined
        : getSpeechModel(dictationSpeechModelId)?.engine
    if (
      ENGINES_ALWAYS_RESTORING_PUNCTUATION.some(
        (engine) => dictationEngine === engine
      )
    ) {
      return {
        ready: false,
        reason: 'speech_model_always_punctuates',
        message: 'Ekko always adds punctuation.',
        downloadModelId: null,
      }
    }
    return {
      ready: false,
      reason: 'not_offered_for_speech_model',
      message:
        dictationSpeechModelId !== null &&
        isEddaSpeechModelId(dictationSpeechModelId)
          ? 'Available for hviske models. Edda punctuates on its own.'
          : 'Available for hviske models.',
      downloadModelId: null,
    }
  }
  if (!availability.punctuationModelInstalled) {
    return {
      ready: false,
      reason: 'punctuation_model_not_installed',
      message:
        'Add punctuation needs the Danish punctuation model, which is not installed. Turning it on downloads it.',
      // Not a Speech Model, so no Speech Model download unblocks it: the switch does.
      downloadModelId: null,
    }
  }
  return {
    ready: true,
    reason: null,
    message: 'Add punctuation: commas, full stops and capitals in Danish.',
    downloadModelId: null,
  }
}

/**
 * The single answer to "what can run right now", for every surface that asks.
 *
 * Computed in the main process (`AppConfig.getSettings`) and shipped whole, because the
 * availability half of the pair is a filesystem question the window cannot ask and a
 * predicate that cannot cross the RPC bridge. Recomputed on every settings push, which is
 * what keeps it live when a Speech Model is downloaded or deleted.
 */
export function getDictationReadiness(
  input: DictationReadinessInput,
  availability: DictationAvailability,
  /**
   * Every selection Add punctuation applies to, the Dictation's first: the main process
   * passes the File Transcription's too, the same pair the Punctuation Model's warm-up asks
   * about (`AppConfig.punctuationSelections`). Defaults to the Dictation's alone.
   */
  addPunctuationSelections: readonly [
    DictationReadinessInput,
    ...DictationReadinessInput[],
  ] = [input]
): DictationReadiness {
  // "Can this run once its weights are here" first, which a Speech Model waiting on its
  // update or its download answers yes to; then a capability that would be ready says what a
  // press would (`speech_model_update_pending`, `speech_model_downloading`), so the window
  // never shows ready while every press fails.
  const judged = countingAwaitedWeightsAsInstalled(availability)
  const translate = translateReadiness(input, judged)
  const live = streamModeReadiness(input, judged)
  // The Punctuation Model's own question: no Speech Model download changes it.
  const addPunctuation = addPunctuationReadiness(
    addPunctuationSelections,
    judged
  )
  const selected = input.speechModelId
  if (selected === null) {
    return {
      speechModel: noSpeechModelReadiness(),
      translateToEnglish: translate,
      liveTranscription: live,
      addPunctuation,
    }
  }
  const label = modelLabel(selected)
  const wait = selectionWait(selected, availability)
  if (wait === null) {
    return {
      speechModel: availability.isModelAvailable(selected)
        ? {
            ready: true,
            reason: null,
            message: `${label} is installed.`,
            downloadModelId: null,
          }
        : {
            ready: false,
            reason: 'speech_model_not_installed',
            message: `The ${label} weights are not installed. Choose a Speech Model on the Models page.`,
            downloadModelId: null,
          },
      translateToEnglish: translate,
      liveTranscription: live,
      addPunctuation,
    }
  }
  const waiting = <Reason extends string>(
    readiness: CapabilityReadiness<Reason>,
    reason: Reason,
    capability: string
  ): CapabilityReadiness<Reason> =>
    readiness.ready
      ? {
          ready: false,
          reason,
          message: awaitedWeightsCapabilityMessage(capability, label, wait),
          // Nothing is fetching the weights, so the way forward is to start their download
          // (an update's download selects nothing); while it runs, there is nothing to start.
          downloadModelId: wait.notRunning ? selected : null,
        }
      : readiness
  return {
    speechModel: {
      ready: false,
      reason: wait.reason,
      message: awaitedWeightsCapabilityMessage('Dictation', label, wait),
      downloadModelId: wait.notRunning ? selected : null,
    },
    translateToEnglish: waiting(translate, wait.reason, 'Translate to English'),
    liveTranscription: waiting(live, wait.reason, 'Live transcription'),
    addPunctuation,
  }
}

/**
 * What the selection waits for, if anything: its update's new weights, or its weights' first
 * download (a selection that names a Speech Model on its way), and whether anything is
 * fetching them now.
 */
interface SelectionWait {
  reason: 'speech_model_update_pending' | 'speech_model_downloading'
  notRunning: boolean
}

function selectionWait(
  speechModelId: string,
  availability: DictationAvailability
): SelectionWait | null {
  if (speechModelUpdatePending(speechModelId, availability)) {
    return {
      reason: 'speech_model_update_pending',
      notRunning: updateNotDownloading(speechModelId, availability),
    }
  }
  if (speechModelDownloadPending(speechModelId, availability)) {
    return {
      reason: 'speech_model_downloading',
      notRunning: downloadNotRunning(speechModelId, availability),
    }
  }
  return null
}

/**
 * Readiness's sentence for a capability that waits on the selection's weights, in the two
 * states of the download: running, or not running (ended without installing, or never
 * started), when the Models page shows Update for an update and Download for a first download.
 */
function awaitedWeightsCapabilityMessage(
  capability: string,
  label: string,
  wait: SelectionWait
): string {
  const weights =
    wait.reason === 'speech_model_update_pending'
      ? `the new ${label} weights`
      : `the ${label} weights`
  const button =
    wait.reason === 'speech_model_update_pending' ? 'Update' : 'Download'
  return wait.notRunning
    ? `${capability} cannot start until ${weights} are downloaded. Press ${button} on ${label} on the Models page.`
    : `${capability} cannot start until ${weights} are downloaded. Follow the download on the Models page.`
}

// ── The Dictation Plan ──────────────────────────────────────────────────────────
//
// Everything above answers "is this option available". Everything below answers "what does
// this press run", which is the same rule with the toggles applied. They share the
// predicates deliberately: two functions expressing one rule is the shape that drifts, and
// dictation-plan.test.ts pins them against each other.

/**
 * Batch Dictation records to a file and transcribes it once; Live Transcription streams
 * into the Parakeet Native Helper, which captures and pastes for itself. One union rather
 * than two, because the shortcut press has to pick between them and every surface that
 * reports a Dictation has to report either.
 */
export type DictationMode = 'batch' | 'live'

/**
 * The settings a Dictation Plan is built from. Deliberately not the whole settings object:
 * nothing else in `AppSettings` can change what runs.
 *
 * A `RunnableDictationSettings` (settings-heal.ts, one module up) satisfies this
 * structurally, which is how `AppConfig` passes the object it already builds without this
 * module importing the one that imports it.
 */
export interface DictationPlanInput {
  /** `null` when no Speech Model is selected, which is when none is installed (ADR-0015). */
  speechModelId: string | null
  transcriptionLanguageId: string
  translateDefaultLanguageId: string
  translateToEnglish: boolean
  streamMode: boolean
  /**
   * The Add punctuation switch. Global, but only an hviske selection reads it
   * (`offersAddPunctuation`); every other Speech Model ignores it.
   */
  addPunctuation: boolean
}

/**
 * Why a Dictation will not run. Closed union: a new failure mode cannot join a generic
 * bucket, because `BLOCKED_MESSAGES` below is an exhaustive `Record` over it and `tsc`
 * refuses to compile a member without a sentence.
 *
 * Eight of the twelve share their names with `SettingsHealReason`, on purpose - a blocked
 * plan and the heal that follows it are the same fact in two tenses ("this cannot run" and
 * "this was switched off"), so they should not need a translation table between them.
 */
export type DictationBlockedReason =
  /**
   * No Speech Model is selected, because none is installed (ADR-0015). Nothing to heal: the
   * user chooses one on the Models page.
   */
  | 'no_speech_model_installed'
  /** The selected Speech Model's weights are not on disk, or the id is not in the catalog. */
  | 'speech_model_not_installed'
  /**
   * The selected Speech Model's weights are on their way and not installed yet
   * (`DictationAvailability.isModelDownloadPending`): a user upgrading from a build that
   * shipped Large V3 Turbo q5 inside the app, whose selection still names it, while the launch
   * download runs. Not healed: the selection is kept, and the press says what it waits for.
   */
  | 'speech_model_downloading'
  /**
   * The selected Speech Model's new weights are still to be downloaded, and its old ones no
   * longer load (`DictationAvailability.isModelUpdatePending`). Not healed: the selection is
   * kept, and the press says the download is what it waits for.
   */
  | 'speech_model_update_pending'
  /** Translate to English is on and the selection cannot translate: turbo, English-only, Parakeet, hviske or Edda. */
  | 'model_cannot_translate'
  /** Translate to English is on with automatic detection on both language settings. */
  | 'no_translate_source_language'
  /** No Parakeet plumbing on this platform yet. */
  | 'live_transcription_unsupported_platform'
  /** No Parakeet Speech Model is installed. */
  | 'parakeet_not_installed'
  /** Live Transcription is on and the selection is not a Parakeet Speech Model. */
  | 'model_cannot_stream'
  /** Same guard as `StreamModeReadinessReason['language_not_supported']`, and unreachable for the same reason. */
  | 'language_not_supported_by_parakeet'
  /**
   * The Parakeet Native Helper binary is missing from the installation. Only the pre-spawn
   * check can see this - it is a packaging fault, not a settings state, so no availability
   * snapshot reaches it.
   */
  | 'parakeet_helper_missing'
  /**
   * Add punctuation is on for an hviske selection and the Punctuation Model is not fully on
   * disk. Blocked rather than run unpunctuated: a silent drop of a switch the user turned on
   * is the fallback ADR-0005 rules out.
   */
  | 'punctuation_model_not_installed'

/** A Dictation that will run, exactly as described. Nothing downstream re-derives a field. */
export interface RunnableDictationPlan {
  status: 'runnable'
  mode: DictationMode
  /** The Speech Model that loads. Always the user's selection: nothing substitutes. */
  speechModelId: string
  /** The Speech Engine that runs it. */
  engineId: SpeechEngineId
  /**
   * crispasr `--backend` to pin, or `null` for the default backend. hviske needs `cohere`,
   * Cohere Transcribe `cohere_v2` (`crispasrBackendForSpeechModel`).
   */
  crispasrBackend: CrispasrBackendId | null
  /**
   * The Transcription Language the run actually uses, which is what stats record. Not always
   * the setting: an hviske or Edda run is pinned to Danish, and a translate run from automatic
   * detection uses the translate default as its source language.
   */
  transcriptionLanguageId: string
  /** The whisper.cpp language token, or `null` for automatic detection. */
  languageCode: string | null
  /** Whether the run passes `-tr`. Never true on a live plan. */
  translateToEnglish: boolean
  /**
   * Whether the Raw Transcript goes through Punctuation Restoration before the brand table,
   * the Dictionary and the Formatting Mode. True for the ekko Speech Engine, and for hviske
   * with Add punctuation on; never true on a live plan.
   */
  punctuationRestoration: boolean
}

/**
 * A Dictation that will not run, and the sentence to say so.
 *
 * Plain data with no functions, so it rides the settings payload across the Electrobun RPC
 * bridge into the in-window banner, and the same `message` goes into the notification when
 * no window is open.
 */
export interface BlockedDictationPlan {
  status: 'blocked'
  /** What the user asked for, so the report can name Live Transcription rather than "dictation". */
  mode: DictationMode
  reason: DictationBlockedReason
  /** One finished sentence, shown to the user as written. */
  message: string
  /**
   * Only with `speech_model_update_pending`: nothing is fetching the new weights now, because
   * their last download ended without installing them or none has started
   * (`DictationAvailability.isModelUpdateNotDownloading`). Every surface that writes its own
   * sentence for the reason tells the user to press Update on the Models page.
   */
  updateNotDownloading?: true
  /**
   * Only with `speech_model_downloading`: nothing is fetching the weights now, because their
   * download ended without installing them or has not started
   * (`DictationAvailability.isModelDownloadNotRunning`). Every surface that writes its own
   * sentence for the reason tells the user to press Download on the Models page.
   */
  downloadNotRunning?: true
}

export type DictationPlan = RunnableDictationPlan | BlockedDictationPlan

/**
 * One sentence per blocked reason, written here rather than at the four surfaces that show
 * it (error sound aside: tray, notification, banner, log). Exhaustive by construction - add
 * a reason to the union and this stops compiling until it has a sentence.
 */
const BLOCKED_MESSAGES: Record<
  DictationBlockedReason,
  (speechModelLabel: string) => string
> = {
  no_speech_model_installed: () => NO_SPEECH_MODEL_INSTALLED_MESSAGE,
  speech_model_not_installed: (label) =>
    `Dictation stopped because the ${label} weights are no longer installed. The Speech Model selection has been reset, so the next press works.`,
  speech_model_update_pending: (label) =>
    `Dictation cannot start until the new ${label} weights are downloaded. Follow the download on the Models page, or pick another Speech Model there.`,
  speech_model_downloading: (label) =>
    `Dictation cannot start until the ${label} weights are downloaded. Follow the download on the Models page, or pick another Speech Model there.`,
  model_cannot_translate: (label) =>
    `Dictation stopped because Translate to English is on and ${label} cannot translate. Translate to English has been turned off, so the next press works.`,
  no_translate_source_language: () =>
    'Dictation stopped because Translate to English needs a source language rather than automatic detection. Choose one in Settings, or turn Translate to English off.',
  live_transcription_unsupported_platform: () =>
    'Live transcription cannot start because this platform cannot run it yet. It has been turned off, so the next press dictates normally.',
  parakeet_not_installed: () =>
    `Live transcription cannot start because no Parakeet Speech Model is installed any more. Download one in Settings to use it again.`,
  model_cannot_stream: (label) =>
    `Live transcription cannot start because ${label} cannot run it. Switch to ${PARAKEET_SPEECH_MODEL}, or turn live transcription off.`,
  language_not_supported_by_parakeet: (label) =>
    `Live transcription cannot start because ${label} does not support the selected transcription language.`,
  parakeet_helper_missing: () =>
    `Live transcription cannot start because the Parakeet helper is missing from this installation. Reinstalling Codictate restores it.`,
  punctuation_model_not_installed: () =>
    punctuationModelMissingMessage('dictation_shortcut'),
}

/** The one statement of the fact, shared by the blocked sentence and the heal's. */
const PUNCTUATION_MODEL_GONE =
  'its Danish punctuation model is no longer installed'

/**
 * What kind of run hit `punctuation_model_not_installed`. The sentence is one sentence; only
 * the words that would be false for a run change: a File Transcription is not a Dictation,
 * and a command-line Dictation was not a press.
 */
export type PunctuationModelMissingRun =
  'dictation_shortcut' | 'command_line_dictation' | 'file_transcription'

const PUNCTUATION_MODEL_MISSING_WORDS: Record<
  PunctuationModelMissingRun,
  { stopped: string; next: string }
> = {
  dictation_shortcut: { stopped: 'Dictation', next: 'press' },
  command_line_dictation: { stopped: 'Dictation', next: 'dictation' },
  file_transcription: { stopped: 'File transcription', next: 'file' },
}

/**
 * The sentence for a run that stopped because Add punctuation is on and the Punctuation
 * Model is gone. It says the switch has been turned off, so every path that shows it runs the
 * heal pass first (`blockedPlanHealsSettings`).
 */
export function punctuationModelMissingMessage(
  run: PunctuationModelMissingRun
): string {
  const { stopped, next } = PUNCTUATION_MODEL_MISSING_WORDS[run]
  return `${stopped} stopped because Add punctuation is on and ${PUNCTUATION_MODEL_GONE}. Add punctuation has been turned off, so the next ${next} works.`
}

/** The heal pass's announcement for the same fact, when no run stopped for it. */
export const PUNCTUATION_MODEL_GONE_HEAL_MESSAGE = `Add punctuation turned off because ${PUNCTUATION_MODEL_GONE}.`

/**
 * Whether a blocked plan calls for the heal pass. A plan built from the settings alone always
 * does: the world changed under settings that were runnable. One built from overrides (a
 * command-line Dictation's `--model`, a File Transcription's own selection) usually says
 * nothing about the settings, except for `punctuation_model_not_installed`: Add punctuation
 * on with the Punctuation Model gone is healed whatever the selection (`healDictationSettings`
 * turns the switch off under any Speech Model), so it heals from every path that hits it.
 */
export function blockedPlanHealsSettings(
  reason: DictationBlockedReason,
  { fromOverrides }: { fromOverrides: boolean }
): boolean {
  return !fromOverrides || reason === 'punctuation_model_not_installed'
}

/**
 * The one constructor for a blocked plan, so the sentence and the reason cannot be paired up
 * differently in two places. Exported because the pre-spawn race check in
 * `parakeet-stream-runner.ts` produces one too: it runs after the plan is built, in the gap
 * where a race lands, and ADR-0005 keeps it for exactly that reason - but it reports in
 * plan shape instead of throwing an `Error` that its caller discarded.
 */
export function blockedDictationPlan(
  mode: DictationMode,
  reason: DictationBlockedReason,
  speechModelId: string | null
): BlockedDictationPlan {
  return {
    status: 'blocked',
    mode,
    reason,
    message: BLOCKED_MESSAGES[reason](
      speechModelId === null ? '' : modelLabel(speechModelId)
    ),
  }
}

/**
 * `speech_model_not_installed`, in the words that will be true once the heal pass it triggers
 * has run: the selection moves to another Installed Speech Model, or is left empty when there
 * is none (ADR-0015).
 */
function selectionGone(
  mode: DictationMode,
  speechModelId: string,
  availability: DictationAvailability
): BlockedDictationPlan {
  const plan = blockedDictationPlan(
    mode,
    'speech_model_not_installed',
    speechModelId
  )
  if (installedSpeechModelToSelect(availability.isModelAvailable) !== null) {
    return plan
  }
  return {
    ...plan,
    message: `Dictation stopped because the ${modelLabel(speechModelId)} weights are no longer installed, and no other Speech Model is. Choose one on the Models page.`,
  }
}

/**
 * The Transcription Language a batch run actually uses.
 *
 * whisper.cpp cannot translate from automatic detection, so a translate run falls back to
 * the translate default when the Transcription Language is `auto`. This is a *language*
 * choice the user made in Settings, not a Speech Model substitution - and the plan carries
 * the answer so stats record the language that ran rather than the one selected afterwards.
 */
function runTranscriptionLanguageId(input: DictationPlanInput): string {
  if (!input.translateToEnglish) return input.transcriptionLanguageId
  return input.transcriptionLanguageId !== 'auto'
    ? input.transcriptionLanguageId
    : input.translateDefaultLanguageId
}

/**
 * Speech Engines whose Raw Transcript always goes through Punctuation Restoration, with no
 * switch. The ekko Speech Engine writes no punctuation or capitals of its own. It has no
 * blocked reason for a missing Punctuation Model: ekko without ekko-pnc on disk is simply not
 * installed (`isModelAvailable`), so it is blocked as any missing Speech Model is.
 */
const ENGINES_ALWAYS_RESTORING_PUNCTUATION: readonly SpeechEngineId[] = [
  EKKO_ENGINE_ID,
]

/**
 * The whole run decision, as one value.
 *
 * Called on every press of the Dictation Shortcut (`AppConfig.getDictationPlan()`), and the
 * only thing that decides what a Dictation does. The settings are already kept runnable by
 * `healDictationSettings`, so a blocked plan means the world changed underneath them -
 * weights deleted in Finder, a failed disk, a cloud-storage eviction. That is why a blocked
 * plan is reported *and* triggers the heal pass rather than only being reported: the press
 * is the app's first notice, and the next press has to work.
 */
export function buildDictationPlan(
  input: DictationPlanInput,
  availability: DictationAvailability
): DictationPlan {
  const selected = input.speechModelId
  const mode: DictationMode = input.streamMode ? 'live' : 'batch'
  const blocked = (reason: DictationBlockedReason) =>
    blockedDictationPlan(mode, reason, selected)

  // Nothing selected: nothing is installed, and nothing below has a Speech Model to judge.
  if (selected === null) return blocked('no_speech_model_installed')

  // Before everything else, in both modes: a Speech Model waiting on its update or its
  // download reads as installed to the heal pass and readiness, so nothing below would name
  // the real reason.
  if (speechModelUpdatePending(selected, availability)) {
    if (!updateNotDownloading(selected, availability)) {
      return blocked('speech_model_update_pending')
    }
    const label = modelLabel(selected)
    return {
      ...blocked('speech_model_update_pending'),
      message: `Dictation cannot start until the new ${label} weights are downloaded. Press Update on ${label} on the Models page, or pick another Speech Model there.`,
      updateNotDownloading: true,
    }
  }
  if (speechModelDownloadPending(selected, availability)) {
    if (!downloadNotRunning(selected, availability)) {
      return blocked('speech_model_downloading')
    }
    const label = modelLabel(selected)
    return {
      ...blocked('speech_model_downloading'),
      message: `Dictation cannot start until the ${label} weights are downloaded. Press Download on ${label} on the Models page, or pick another Speech Model there.`,
      downloadNotRunning: true,
    }
  }

  if (mode === 'live') {
    // Same order as `streamModeReadiness`: platform, then weights, then selection, then
    // language. The platform question first because nothing below it can be true without it.
    if (!availability.streamSupported) {
      return blocked('live_transcription_unsupported_platform')
    }
    if (!anyStreamCapableModelAvailable(availability)) {
      return blocked('parakeet_not_installed')
    }
    if (!isStreamCapableModelId(selected)) {
      return blocked('model_cannot_stream')
    }
    if (!availability.isModelAvailable(selected)) {
      return selectionGone(mode, selected, availability)
    }
    if (
      !transcriptionLanguageAllowedForModel(
        selected,
        input.transcriptionLanguageId
      )
    ) {
      return blocked('language_not_supported_by_parakeet')
    }
    return {
      status: 'runnable',
      mode,
      speechModelId: selected,
      engineId: getSpeechModel(selected)?.engine ?? PARAKEET_ENGINE_ID,
      crispasrBackend: null,
      transcriptionLanguageId: input.transcriptionLanguageId,
      // Parakeet detects the language itself and takes no language argument, and Translate
      // to English is a whisper.cpp flag with no live equivalent.
      languageCode: null,
      translateToEnglish: false,
      // Parakeet pastes its own text as it goes; there is no Raw Transcript to punctuate.
      punctuationRestoration: false,
    }
  }

  const model = getSpeechModel(selected)
  if (model === undefined || !availability.isModelAvailable(selected)) {
    return selectionGone(mode, selected, availability)
  }

  if (input.translateToEnglish) {
    if (
      !isTranslateRunnableForSelection(selected, availability.isModelAvailable)
    ) {
      return blocked('model_cannot_translate')
    }
    if (
      input.transcriptionLanguageId === 'auto' &&
      input.translateDefaultLanguageId === 'auto'
    ) {
      return blocked('no_translate_source_language')
    }
  }

  const addPunctuation = input.addPunctuation && offersAddPunctuation(selected)
  if (addPunctuation && !availability.punctuationModelInstalled) {
    return blocked('punctuation_model_not_installed')
  }

  // A single-language Speech Model (hviske, Edda) is pinned to its language rather than
  // taking the user's Transcription Language, and hviske GGUF weights load under the
  // crispasr `cohere` backend alone, so that is pinned too (Cohere Transcribe's under
  // `cohere_v2`). With the translate swap gone,
  // the Speech Model that runs is always the one selected, so nothing can inherit a pin
  // that belongs to a different Speech Model.
  const transcriptionLanguageId =
    pinnedTranscriptionLanguageId(selected) ?? runTranscriptionLanguageId(input)

  return {
    status: 'runnable',
    mode,
    speechModelId: selected,
    engineId: model.engine,
    crispasrBackend: crispasrBackendForSpeechModel(selected),
    transcriptionLanguageId,
    languageCode:
      model.engine === PARAKEET_ENGINE_ID
        ? null
        : whisperCodeForTranscriptionId(transcriptionLanguageId),
    translateToEnglish: input.translateToEnglish,
    punctuationRestoration:
      addPunctuation ||
      ENGINES_ALWAYS_RESTORING_PUNCTUATION.includes(model.engine),
  }
}
