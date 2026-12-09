/**
 * Reading the selected Speech Model and Transcription Language out of a persisted config
 * file, for `AppConfig`.
 *
 * In its own module for one reason: `AppConfig.ts` cannot be imported without
 * its paths, its `modelManager` and its logger, so anything that lives in it cannot be
 * tested without a filesystem. This is the field a rename moved, on a config file written by
 * an older build, and getting it wrong resets a user's Speech Model to the default without
 * saying so - which is exactly the class of silent substitution ADR-0005 exists to remove.
 */

import { isValidSpeechModelId } from '../../shared/speech-models'
import { isValidTranscriptionLanguageId } from '../../shared/transcription-languages'

/** The current key. */
const SPEECH_MODEL_KEY = 'speechModelId'

/**
 * The pre-rename key, read but never written.
 *
 * It was renamed because it never held a whisper-only id: hviske and Parakeet selections
 * lived there too. Configs written by an older build keep it, so it is read for as long as
 * those exist on disk; the first `saveMain()` after a load persists the current key and the
 * old one drops out of the file.
 */
const LEGACY_SPEECH_MODEL_KEY = 'whisperModelId'

/**
 * What a raw persisted config says about the selected Speech Model.
 *
 * - `selected`: it names an id this build recognises.
 * - `none`: it says no Speech Model is selected (`speechModelId: null`, written since no Speech
 *   Model ships with the app, ADR-0015).
 * - `missing`: it has neither key. Only a build that shipped Large V3 Turbo q5 inside the app
 *   wrote such a file, relying on the default; the caller selects that default so it is
 *   downloaded at launch.
 * - `unrecognised`: a key is there but holds no id this build knows - weights dropped from
 *   the catalog between versions, or a corrupt value. Not an error and not the default: the
 *   caller selects nothing, and the heal pass picks an Installed Speech Model or leaves the
 *   selection empty.
 */
export type PersistedSpeechModel =
  | { readonly kind: 'selected'; readonly id: string }
  | { readonly kind: 'none' }
  | { readonly kind: 'missing' }
  | { readonly kind: 'unrecognised' }

/**
 * Reads the selected Speech Model out of a raw persisted config; see `PersistedSpeechModel`.
 *
 * The current key wins when it holds a string; otherwise the legacy one is read. Only the
 * current key can say "none": the legacy key was never written empty.
 */
export function persistedSpeechModel(
  raw: Record<string, unknown>
): PersistedSpeechModel {
  const hasCurrent = SPEECH_MODEL_KEY in raw
  const hasLegacy = LEGACY_SPEECH_MODEL_KEY in raw
  if (!hasCurrent && !hasLegacy) return { kind: 'missing' }
  const current = raw[SPEECH_MODEL_KEY]
  if (current === null) return { kind: 'none' }
  const legacy = raw[LEGACY_SPEECH_MODEL_KEY]
  const found =
    typeof current === 'string'
      ? current
      : typeof legacy === 'string'
        ? legacy
        : undefined
  return found !== undefined && isValidSpeechModelId(found)
    ? { kind: 'selected', id: found }
    : { kind: 'unrecognised' }
}

/**
 * The persisted Transcription Language id, or `null` when the file names none this build
 * recognises - in which case the caller keeps its default (`auto`).
 */
export function persistedTranscriptionLanguageId(
  raw: Record<string, unknown>
): string | null {
  const value = raw.transcriptionLanguageId
  return typeof value === 'string' && isValidTranscriptionLanguageId(value)
    ? value
    : null
}
