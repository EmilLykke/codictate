import type { PlatformRuntime } from './platform'
import {
  COHERE_ENGINE_ID,
  EKKO_ENGINE_ID,
  PARAKEET_ENGINE_ID,
  SPEECH_MODELS,
  speechModelOfferedOn,
  type SpeechModel,
} from './speech-models'

/** The Speech Model lists the Models page shows, one per group. */
export type ModelsPageGroups = {
  whisper: SpeechModel[]
  cohere: SpeechModel[]
  parakeet: SpeechModel[]
}

/**
 * Which Speech Models each group on the Models page lists: the curated ones, plus anything
 * the user has downloaded or is downloading (hviske and ekko included, even though neither is
 * ever curated, and the browse-only Parakeet Quantizations, in the Parakeet group). An ekko counts as downloaded only with its Punctuation Model on disk too.
 *
 * Listing an installed model is management, not promotion: promotion is what `curated` and
 * the browse modal decide. The Models page is the only surface with a delete affordance, so
 * a downloaded browse-only model left out of it would have no way back off disk. A download
 * started from the browse modal keeps running after the modal closes, so it is listed too:
 * otherwise its progress and Cancel would vanish with the modal and it would look stopped.
 */
export function modelsPageGroups(
  platform: PlatformRuntime,
  modelAvailability: Record<string, boolean>,
  downloadProgress: Record<string, number>
): ModelsPageGroups {
  const downloadedOrDownloading = (m: SpeechModel) =>
    modelAvailability[m.id] === true || downloadProgress[m.id] !== undefined
  return {
    whisper: SPEECH_MODELS.filter((m) =>
      m.engine === 'whisper_cpp'
        ? m.curated || downloadedOrDownloading(m)
        : (m.engine === 'hviske' || m.engine === EKKO_ENGINE_ID) &&
          downloadedOrDownloading(m)
    ),
    cohere: SPEECH_MODELS.filter(
      (m) =>
        m.engine === COHERE_ENGINE_ID &&
        speechModelOfferedOn(m, platform) &&
        (m.curated || downloadedOrDownloading(m))
    ),
    parakeet: SPEECH_MODELS.filter(
      (m) =>
        m.engine === PARAKEET_ENGINE_ID &&
        speechModelOfferedOn(m, platform) &&
        (m.curated || downloadedOrDownloading(m))
    ),
  }
}
