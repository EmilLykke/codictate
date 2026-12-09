/**
 * Keeping the settings runnable.
 *
 * Validity is a property of the whole settings object, not of the patch being written:
 * turning Translate to English on with a translate-capable Speech Model and then switching
 * to one that cannot translate is two individually valid writes with an invalid result. And
 * validity depends on files, which change with no settings write at all. So the same
 * function runs in three places - on every settings write, on every availability change, and
 * at boot - and it is a pure function of `(settings, availability snapshot)` with no
 * `modelManager`, no platform probe and no filesystem, which is what lets it be tested
 * without either.
 *
 * The write path and the availability path use it differently, on purpose (ADR-0005):
 *
 * - **On write, refuse.** A patch that asks for something that cannot run is rejected whole,
 *   because the user is standing right there and can fix it.
 * - **On an availability change, heal.** Never argue with someone deleting multi-gigabyte
 *   weights to get their disk space back. Correct the configuration instead, and say so.
 *
 * Announcements are limited to the four things the user chose deliberately - the Speech
 * Model selection, Translate to English, Live Transcription, Add punctuation. The rest is corrected in
 * silence. Silently flipping a toggle the user set is the same class of surprise as a silent
 * fallback, so the noisy set and the quiet set are drawn on purpose rather than by
 * convenience.
 *
 * See docs/adr/0005-no-runtime-fallbacks-for-dictation.md.
 */

import {
  PUNCTUATION_MODEL_GONE_HEAL_MESSAGE,
  countingAwaitedWeightsAsInstalled,
  getDictationReadiness,
  installedSpeechModelToSelect,
  modelLabel,
  speechModelUpdatePending,
  type DictationAvailability,
  type TranslateReadiness,
} from './dictation-plan'
import {
  coerceTranscriptionLanguageIdForModel,
  isValidSpeechModelId,
  speechModelLimitsTranscriptionLanguages,
  transcriptionLanguageAllowedForModel,
} from './speech-models'
import { isValidTranscriptionLanguageId } from './transcription-languages'
import type {
  FileTranscriptionSettings,
  FileTranscriptionSettingsPatch,
} from './types'

/**
 * The slice of the settings a Dictation depends on. Nothing else in `AppSettings` can make
 * one unrunnable, so nothing else is passed in and nothing else can be corrected by
 * accident.
 */
export interface RunnableDictationSettings {
  /**
   * The selected Speech Model, or `null` when none is: no Speech Model ships with the app
   * (ADR-0015), so with none installed there is nothing to select.
   */
  speechModelId: string | null
  transcriptionLanguageId: string
  translateDefaultLanguageId: string
  translateToEnglish: boolean
  streamMode: boolean
  /** Add punctuation. Global, read by an hviske selection alone (`offersAddPunctuation`). */
  addPunctuation: boolean
}

/**
 * Every field of `RunnableDictationSettings`, as an exhaustive `Record` for the same reason
 * `BLOCKED_MESSAGES` is one: `tsc` refuses to compile a new field that is not listed here.
 * `unchanged` walks this rather than comparing fields by hand, so a field added to the
 * interface cannot silently read as unchanged - and `isRunnableDictationSettings` is
 * `unchanged`, so that silence would have passed an unrunnable object as runnable.
 */
const RUNNABLE_DICTATION_SETTINGS_FIELDS: Record<
  keyof RunnableDictationSettings,
  true
> = {
  speechModelId: true,
  transcriptionLanguageId: true,
  translateDefaultLanguageId: true,
  translateToEnglish: true,
  streamMode: true,
  addPunctuation: true,
}

const RUNNABLE_DICTATION_SETTINGS_KEYS = Object.keys(
  RUNNABLE_DICTATION_SETTINGS_FIELDS
) as (keyof RunnableDictationSettings)[]

/** The four user choices the heal pass is allowed to change out loud. */
export type SettingsHealTarget =
  | 'speech_model'
  | 'translate_to_english'
  | 'live_transcription'
  | 'add_punctuation'

/**
 * Closed union, so a new way for the configuration to go bad cannot join a generic bucket
 * without `tsc` demanding a message for it.
 */
export type SettingsHealReason =
  | 'speech_model_not_installed'
  | 'model_cannot_translate'
  | 'no_translate_source_language'
  | 'live_transcription_unsupported_platform'
  | 'parakeet_not_installed'
  | 'model_cannot_stream'
  | 'language_not_supported_by_parakeet'
  | 'punctuation_model_not_installed'

export interface SettingsHealAnnouncement {
  target: SettingsHealTarget
  reason: SettingsHealReason
  /** One finished sentence, shown to the user as written. */
  message: string
}

export interface SettingsHealResult {
  /** The corrected settings. The input object is never mutated. */
  settings: RunnableDictationSettings
  /** What to tell the user. Empty when only the quiet corrections applied. */
  announcements: SettingsHealAnnouncement[]
  /** True when nothing changed at all, announced or quiet: the object was already runnable. */
  unchanged: boolean
}

/**
 * The not-ready answers that switch nothing off: the selection's weights are on their way, or
 * no Speech Model is selected at all.
 */
const SWITCHES_NOTHING_OFF: ReadonlySet<string> = new Set([
  'speech_model_update_pending',
  'speech_model_downloading',
  'no_speech_model_installed',
])

export function healDictationSettings(
  settings: RunnableDictationSettings,
  actualAvailability: DictationAvailability
): SettingsHealResult {
  // A Speech Model waiting on its update or its download is kept, not healed away: switching
  // a Parakeet V3 user to Large V3 Turbo while its new weights download, or emptying the
  // selection of a user upgrading from a build that shipped Large V3 Turbo q5 while the app
  // downloads it, would be the silent substitution this pass exists to avoid. The press
  // reports the wait instead (dictation-plan.ts).
  const availability = countingAwaitedWeightsAsInstalled(actualAvailability)
  const next: RunnableDictationSettings = { ...settings }
  const announcements: SettingsHealAnnouncement[] = []

  const announce = (
    target: SettingsHealTarget,
    reason: SettingsHealReason,
    message: string
  ) => announcements.push({ target, reason, message })

  // The selection first: everything below is judged against the Speech Model that will
  // actually load, not the one that has gone missing. It moves to another Installed Speech
  // Model, or is left empty when none is installed (ADR-0015): there is no default to reset
  // to. An empty selection takes an Installed Speech Model quietly, since nothing the user
  // chose is changed: the one they just downloaded, when it is the only one.
  const selected = next.speechModelId
  if (selected === null) {
    next.speechModelId = installedSpeechModelToSelect(
      actualAvailability.isModelAvailable
    )
  } else if (
    !isValidSpeechModelId(selected) ||
    !availability.isModelAvailable(selected)
  ) {
    const previous = modelLabel(selected)
    const replacement = installedSpeechModelToSelect(
      actualAvailability.isModelAvailable
    )
    next.speechModelId = replacement
    announce(
      'speech_model',
      'speech_model_not_installed',
      replacement === null
        ? `No Speech Model is selected because the ${previous} weights are no longer installed, and no other Speech Model is. Choose one on the Models page.`
        : `Speech Model switched to ${modelLabel(replacement)} because the ${previous} weights are no longer installed.`
    )
  }
  const speechModelId = next.speechModelId
  const selectedLabel = speechModelId === null ? '' : modelLabel(speechModelId)

  // Quiet, like the File Transcription Settings' language: a Speech Model that takes the
  // Transcription Language from a list of its own (Cohere Transcribe, 14 languages and no
  // Danish) cannot be handed one outside it, so that one becomes automatic detection. Only
  // those: Parakeet ignores the setting in a Batch Dictation and its Live Transcription is
  // judged below, and a single-language Speech Model is pinned whatever the setting says.
  if (
    speechModelId !== null &&
    speechModelLimitsTranscriptionLanguages(speechModelId) &&
    !transcriptionLanguageAllowedForModel(
      speechModelId,
      next.transcriptionLanguageId
    )
  ) {
    next.transcriptionLanguageId = 'auto'
  }

  // The same readiness the webview is shipped, asked here about the *corrected* settings.
  // One definition of "can this run", so the heal pass and the UI cannot disagree about the
  // single-language combination or about anything else. What differs is only the tense: readiness
  // says why an option is unavailable, an announcement says what was switched off.
  // Judged by `availability`, which counts a pending update or download as installed, so
  // readiness never answers `speech_model_update_pending` or `speech_model_downloading` here;
  // the guards below say so anyway, since a wait for weights is a not-ready answer that must
  // switch nothing off. So is having no Speech Model at all: the toggles wait for the one the
  // user chooses next, which a settings write then judges them against.
  const readiness = getDictationReadiness(next, availability)

  const translate = readiness.translateToEnglish
  if (
    next.translateToEnglish &&
    !translate.ready &&
    !SWITCHES_NOTHING_OFF.has(translate.reason)
  ) {
    next.translateToEnglish = false
    switch (translate.reason) {
      case 'single_language_selected':
      case 'model_cannot_translate':
        announce(
          'translate_to_english',
          'model_cannot_translate',
          `Translate to English turned off because ${selectedLabel} cannot translate.`
        )
        break
      case 'model_not_installed':
        // Unreachable while the selection is healed first, and kept honest anyway so the
        // union stays closed.
        announce(
          'translate_to_english',
          'model_cannot_translate',
          `Translate to English turned off because the ${selectedLabel} weights are no longer installed.`
        )
        break
      case 'needs_source_language':
        announce(
          'translate_to_english',
          'no_translate_source_language',
          'Translate to English turned off because it needs a source language rather than automatic detection.'
        )
        break
    }
  }

  const live = readiness.liveTranscription
  if (
    next.streamMode &&
    !live.ready &&
    !SWITCHES_NOTHING_OFF.has(live.reason)
  ) {
    next.streamMode = false
    switch (live.reason) {
      case 'unsupported_platform':
        announce(
          'live_transcription',
          'live_transcription_unsupported_platform',
          'Live transcription turned off because this platform cannot run it yet.'
        )
        break
      case 'parakeet_not_installed':
        announce(
          'live_transcription',
          'parakeet_not_installed',
          'Live transcription turned off because no Parakeet Speech Model is installed any more.'
        )
        break
      case 'model_cannot_stream':
        announce(
          'live_transcription',
          'model_cannot_stream',
          `Live transcription turned off because ${selectedLabel} cannot run it.`
        )
        break
      case 'language_not_supported':
        announce(
          'live_transcription',
          'language_not_supported_by_parakeet',
          `Live transcription turned off because ${selectedLabel} does not support the selected transcription language.`
        )
        break
    }
  }

  // Not asked through readiness, which answers for the selected Speech Model alone. The
  // switch is global: it turns true only after a verified install of the Punctuation Model,
  // and a File Transcription on hviske reads it whatever the Dictation's Speech Model is, so
  // without the Punctuation Model it cannot stay on under any selection. With it, a selection
  // that ignores the switch leaves it alone, so leaving hviske and coming back keeps it.
  if (next.addPunctuation && !availability.punctuationModelInstalled) {
    next.addPunctuation = false
    announce(
      'add_punctuation',
      'punctuation_model_not_installed',
      PUNCTUATION_MODEL_GONE_HEAL_MESSAGE
    )
  }

  return {
    settings: next,
    announcements,
    unchanged: RUNNABLE_DICTATION_SETTINGS_KEYS.every(
      (key) => next[key] === settings[key]
    ),
  }
}

/**
 * Whole-object validation: a settings object is runnable exactly when the heal pass has
 * nothing to do to it. One definition, so the validator and the heal pass cannot drift.
 */
export function isRunnableDictationSettings(
  settings: RunnableDictationSettings,
  availability: DictationAvailability
): boolean {
  return healDictationSettings(settings, availability).unchanged
}

/** The runnable slice of a settings patch, keyed the way the heal pass names things. */
export type RunnableDictationSettingsPatch = Partial<RunnableDictationSettings>

export type SettingsWriteOutcome =
  | {
      kind: 'accepted'
      settings: RunnableDictationSettings
      /** Collateral the patch never asked for, corrected and to be announced. */
      announcements: SettingsHealAnnouncement[]
    }
  | {
      kind: 'refused'
      /** The choices in the patch that cannot run. Nothing is written. */
      refusedTargets: SettingsHealTarget[]
      announcements: SettingsHealAnnouncement[]
    }

/**
 * Which patch field owns each announced target. Only the "on" direction can ever be
 * contradicted, because the heal pass only ever switches things off.
 */
const PATCH_OWNS_TARGET: Record<
  SettingsHealTarget,
  (patch: RunnableDictationSettingsPatch) => boolean
> = {
  speech_model: (patch) => patch.speechModelId !== undefined,
  translate_to_english: (patch) => patch.translateToEnglish === true,
  live_transcription: (patch) => patch.streamMode === true,
  add_punctuation: (patch) => patch.addPunctuation === true,
}

/**
 * The write arm of the enforcement: validate the object the patch would produce, not the
 * fields in the patch.
 *
 * A heal that contradicts something the patch asked for explicitly refuses the write whole,
 * because the user is right there and can fix it - turning Translate to English on under a
 * Speech Model that cannot translate is told no, rather than accepted and quietly undone. A
 * heal that corrects a field the patch never mentioned is applied and announced, which is the
 * "switching Speech Model turns Translate off, visibly" case.
 */
export function applyRunnableDictationPatch(
  current: RunnableDictationSettings,
  patch: RunnableDictationSettingsPatch,
  availability: DictationAvailability
): SettingsWriteOutcome {
  // An empty selection is never a choice: it is what having no Speech Model installed looks
  // like. Removing the weights is how a user gets there.
  if (patch.speechModelId === null) {
    return {
      kind: 'refused',
      refusedTargets: ['speech_model'],
      announcements: [],
    }
  }
  // A Speech Model whose update is pending stays selected when it already was, but it is not
  // a new choice: it cannot run until its Update on the Models page lands, and the Models page
  // offers no way to select it meanwhile. The heal pass counts it as installed, so it would
  // let this through.
  if (
    patch.speechModelId !== undefined &&
    patch.speechModelId !== null &&
    patch.speechModelId !== current.speechModelId &&
    speechModelUpdatePending(patch.speechModelId, availability)
  ) {
    return {
      kind: 'refused',
      refusedTargets: ['speech_model'],
      announcements: [],
    }
  }
  // A Transcription Language the selected Speech Model cannot take is refused, not coerced,
  // when the patch asks for it: the heal pass would quietly make it automatic. Filed under the
  // Speech Model whose languages it falls outside, as the File Transcription write does.
  const mergedSpeechModelId =
    patch.speechModelId !== undefined
      ? patch.speechModelId
      : current.speechModelId
  if (
    patch.transcriptionLanguageId !== undefined &&
    mergedSpeechModelId !== null &&
    speechModelLimitsTranscriptionLanguages(mergedSpeechModelId) &&
    !transcriptionLanguageAllowedForModel(
      mergedSpeechModelId,
      patch.transcriptionLanguageId
    )
  ) {
    return {
      kind: 'refused',
      refusedTargets: ['speech_model'],
      announcements: [],
    }
  }
  const healed = healDictationSettings({ ...current, ...patch }, availability)
  const refusedTargets = healed.announcements
    .map((announcement) => announcement.target)
    .filter((target) => PATCH_OWNS_TARGET[target](patch))
  if (refusedTargets.length > 0) {
    return {
      kind: 'refused',
      refusedTargets,
      announcements: healed.announcements,
    }
  }
  return {
    kind: 'accepted',
    settings: healed.settings,
    announcements: healed.announcements,
  }
}

// ── File Transcription Settings ─────────────────────────────────────────────────
//
// The Speech Model, Transcription Language and Translate to English that File
// Transcriptions use, chosen apart from the Dictation's and kept runnable the same way:
// refused on write, healed on every availability change and at boot. What differs is where
// a missing Speech Model lands. A Dictation's moves to another Installed Speech Model, or is
// left empty when none is installed; a File Transcription's falls back to the Dictation's,
// which the heal pass has already made runnable, because "the same as my Dictations" is what
// the user started from. So with no Speech Model installed both are empty (ADR-0015).

/**
 * What the File Transcription Settings borrow from the Dictation's. Read after the Dictation
 * heal, so `dictationSpeechModelId` is always installed.
 */
export interface FileTranscriptionHealContext {
  /**
   * The Dictation's Speech Model after healing: where a missing file selection falls back to.
   * `null` when none is selected, which is when none is installed.
   */
  dictationSpeechModelId: string | null
  /** The source language Translate to English uses when the Transcription Language is `auto`. */
  translateDefaultLanguageId: string
}

export interface FileTranscriptionSettingsHealResult {
  /** The corrected settings. The input object is never mutated. */
  settings: FileTranscriptionSettings
  /** What to tell the user on the Transcribe page. Empty when only quiet corrections applied. */
  announcements: SettingsHealAnnouncement[]
  /** True when nothing changed at all, announced or quiet. */
  unchanged: boolean
}

/**
 * Can Translate to English run with these File Transcription Settings, and the sentence when
 * it cannot. The same readiness the Dictation's Translate toggle uses, asked about the file
 * selection, so the Transcribe page and the heal pass cannot disagree.
 */
export function fileTranscriptionTranslateReadiness(
  settings: FileTranscriptionSettings,
  context: FileTranscriptionHealContext,
  availability: DictationAvailability
): TranslateReadiness {
  return getDictationReadiness(
    {
      speechModelId: settings.speechModelId,
      transcriptionLanguageId: settings.transcriptionLanguageId,
      translateDefaultLanguageId: context.translateDefaultLanguageId,
    },
    availability
  ).translateToEnglish
}

export function healFileTranscriptionSettings(
  settings: FileTranscriptionSettings,
  context: FileTranscriptionHealContext,
  actualAvailability: DictationAvailability
): FileTranscriptionSettingsHealResult {
  // Same as the Dictation's heal: a Speech Model waiting on its update or its download stays
  // selected.
  const availability = countingAwaitedWeightsAsInstalled(actualAvailability)
  const next: FileTranscriptionSettings = { ...settings }
  const announcements: SettingsHealAnnouncement[] = []

  const selected = next.speechModelId
  if (selected === null) {
    // Empty because the Dictation's was: it follows the Dictation's back, quietly.
    next.speechModelId = context.dictationSpeechModelId
  } else if (
    !isValidSpeechModelId(selected) ||
    !availability.isModelAvailable(selected)
  ) {
    const previous = modelLabel(selected)
    const replacement = context.dictationSpeechModelId
    next.speechModelId = replacement
    announcements.push({
      target: 'speech_model',
      reason: 'speech_model_not_installed',
      message:
        replacement === null
          ? `File transcription has no Speech Model because the ${previous} weights are no longer installed, and no other Speech Model is. Choose one on the Models page.`
          : `File transcription switched to ${modelLabel(replacement)} because the ${previous} weights are no longer installed.`,
    })
  }
  const speechModelId = next.speechModelId

  // Quiet, as it is for a Dictation: Parakeet always detects the language itself, and a
  // single-language Speech Model cannot take one it does not speak.
  if (!isValidTranscriptionLanguageId(next.transcriptionLanguageId)) {
    next.transcriptionLanguageId = 'auto'
  }
  if (speechModelId !== null) {
    next.transcriptionLanguageId = coerceTranscriptionLanguageIdForModel(
      speechModelId,
      next.transcriptionLanguageId
    )
  }

  const translate = fileTranscriptionTranslateReadiness(
    next,
    context,
    availability
  )
  if (
    next.translateToEnglish &&
    !translate.ready &&
    !SWITCHES_NOTHING_OFF.has(translate.reason)
  ) {
    next.translateToEnglish = false
    announcements.push(
      translate.reason === 'needs_source_language'
        ? {
            target: 'translate_to_english',
            reason: 'no_translate_source_language',
            message:
              'Translate to English for files turned off because it needs a source language rather than automatic detection.',
          }
        : {
            target: 'translate_to_english',
            reason: 'model_cannot_translate',
            message: `Translate to English for files turned off because ${speechModelId === null ? '' : modelLabel(speechModelId)} cannot translate.`,
          }
    )
  }

  return {
    settings: next,
    announcements,
    unchanged:
      next.speechModelId === settings.speechModelId &&
      next.transcriptionLanguageId === settings.transcriptionLanguageId &&
      next.translateToEnglish === settings.translateToEnglish,
  }
}

export type FileTranscriptionSettingsWriteOutcome =
  | {
      kind: 'accepted'
      settings: FileTranscriptionSettings
      /** Collateral the patch never asked for, corrected and to be announced. */
      announcements: SettingsHealAnnouncement[]
    }
  | {
      kind: 'refused'
      /** The choices in the patch that cannot run. Nothing is written. */
      refusedTargets: SettingsHealTarget[]
      announcements: SettingsHealAnnouncement[]
    }

/**
 * The write arm for the File Transcription Settings, with the same rule as
 * `applyRunnableDictationPatch`: validate the object the patch would produce, refuse a patch
 * whose own request cannot run, and apply and announce a correction to a field it never
 * mentioned (switching to a Speech Model that cannot translate turns Translate off, visibly).
 *
 * Stricter than the heal pass in two places, because a write is the user standing right
 * there: a Speech Model that is not installed is refused rather than swapped for the
 * Dictation's, and a Transcription Language that is not a language, or that the Speech Model
 * cannot take, is refused rather than coerced. A patch that changes only the Speech Model
 * still has its language coerced quietly, exactly as a model switch does in Settings.
 */
export function applyFileTranscriptionSettingsPatch(
  current: FileTranscriptionSettings,
  patch: FileTranscriptionSettingsPatch,
  context: FileTranscriptionHealContext,
  availability: DictationAvailability
): FileTranscriptionSettingsWriteOutcome {
  const refuse = (target: SettingsHealTarget) => ({
    kind: 'refused' as const,
    refusedTargets: [target],
    announcements: [],
  })
  const merged: FileTranscriptionSettings = { ...current, ...patch }

  // An empty selection is never a choice: it is what having no Speech Model installed looks
  // like, never something to ask for.
  if (
    patch.speechModelId !== undefined &&
    (patch.speechModelId === null ||
      !isValidSpeechModelId(patch.speechModelId) ||
      !availability.isModelAvailable(patch.speechModelId))
  ) {
    return refuse('speech_model')
  }
  if (patch.transcriptionLanguageId !== undefined) {
    if (
      !isValidTranscriptionLanguageId(patch.transcriptionLanguageId) ||
      (merged.speechModelId !== null &&
        coerceTranscriptionLanguageIdForModel(
          merged.speechModelId,
          patch.transcriptionLanguageId
        ) !== patch.transcriptionLanguageId)
    ) {
      // Not a heal target of its own: the language is corrected quietly, so a refused one is
      // filed under the Speech Model whose languages it falls outside.
      return refuse('speech_model')
    }
  }

  const healed = healFileTranscriptionSettings(merged, context, availability)
  const refusedTargets = healed.announcements
    .map((announcement) => announcement.target)
    .filter((target) => PATCH_OWNS_TARGET[target](patch))
  if (refusedTargets.length > 0) {
    return {
      kind: 'refused',
      refusedTargets,
      announcements: healed.announcements,
    }
  }
  return {
    kind: 'accepted',
    settings: healed.settings,
    announcements: healed.announcements,
  }
}
