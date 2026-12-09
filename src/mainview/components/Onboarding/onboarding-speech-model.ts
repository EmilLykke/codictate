import type { PlatformRuntime } from '../../../shared/platform'
import {
  DEFAULT_MODEL_ID,
  getSpeechModel,
  speechModelOfferedOn,
  type SpeechModel,
} from '../../../shared/speech-models'

/**
 * The Speech Model download first launch started (ADR-0015), as onboarding tracks it. `null`
 * in the hook means none is running and none failed.
 */
export type OnboardingSpeechModelDownload =
  | { status: 'downloading'; modelId: string; fraction: number }
  | { status: 'failed'; modelId: string; error: string }

/**
 * The Speech Models the first onboarding screen offers, per platform, in screen order, with
 * `DEFAULT_MODEL_ID` first since it is preselected: Large V3 Turbo for many languages; Cohere Transcribe 2 Nano for small and fast; and a Parakeet for fast European
 * languages. Fluid Speech Pro is macOS only, so Windows (and Linux) offer Parakeet V3 in its
 * place. Every other Speech Model is one "Browse all models" away.
 */
export const ONBOARDING_SPEECH_MODEL_IDS: Readonly<
  Record<PlatformRuntime, readonly string[]>
> = {
  macos: [
    DEFAULT_MODEL_ID,
    'cohere-transcribe-2-nano-q4_k',
    'fluid-speech-pro-q4_k',
  ],
  windows: [
    DEFAULT_MODEL_ID,
    'cohere-transcribe-2-nano-q4_k',
    'parakeet-tdt-0.6b-v3',
  ],
  linux: [
    DEFAULT_MODEL_ID,
    'cohere-transcribe-2-nano-q4_k',
    'parakeet-tdt-0.6b-v3',
  ],
}

/**
 * Why first-run onboarding needs the Speech Model choice screen, or `null` when it does not:
 * `choose` when onboarding is not completed, nothing is installed and nothing is downloading
 * (the first screen of first launch); `choose-again` when the same holds except the tracked
 * download failed, so the user can retry it or pick another. Never while the window is still
 * listening for a download an earlier window left running.
 */
export type SpeechModelChoiceNeed = 'choose' | 'choose-again' | null

export function speechModelChoiceNeed(state: {
  onboardingActive: boolean
  anyInstalled: boolean
  checking: boolean
  download: OnboardingSpeechModelDownload | null
}): SpeechModelChoiceNeed {
  if (!state.onboardingActive || state.anyInstalled || state.checking) {
    return null
  }
  if (state.download === null) return 'choose'
  return state.download.status === 'failed' ? 'choose-again' : null
}

/**
 * Whether the window shows the choice screen. A failed download sends the user back to it
 * only while the macOS permission screen would show, which has no download status of its
 * own; past it, the onboarding steps show the failure with Retry in place, and leaving them
 * would lose the step the user is on.
 */
export function showsSpeechModelChoiceScreen(
  need: SpeechModelChoiceNeed,
  permissionsGranted: boolean
): boolean {
  return need === 'choose' || (need === 'choose-again' && !permissionsGranted)
}

/**
 * How many times onboarding tries to select an Installed Speech Model in a row before it
 * reports the failure with Retry instead. A refused selection write is rare (the heal pass
 * racing the write), so a couple of quiet retries cover it.
 */
export const MAX_SELECTION_ATTEMPTS = 3

/** After `failedAttempts` refused selection writes in a row: try again, or give up. */
export function afterFailedSelection(
  failedAttempts: number
): 'retry' | 'give-up' {
  return failedAttempts < MAX_SELECTION_ATTEMPTS ? 'retry' : 'give-up'
}

/**
 * What each offered Speech Model is good for, one plain line. A Speech Model chosen from the
 * browse modal falls back to its catalog description.
 */
const CHOICE_LINES: Record<string, string> = {
  [DEFAULT_MODEL_ID]: 'Many languages. A good place to start.',
  'cohere-transcribe-2-nano-q4_k': 'Small and fast. 14 languages.',
  'fluid-speech-pro-q4_k': 'Fast and accurate. 25 European languages.',
  'parakeet-tdt-0.6b-v3': 'Fastest. 25 European languages.',
}

export function speechModelChoiceLine(model: SpeechModel): string {
  return CHOICE_LINES[model.id] ?? model.description
}

/**
 * The Speech Models the first onboarding screen lists: `ONBOARDING_SPEECH_MODEL_IDS` for this
 * platform, less any the platform does not offer. A remembered choice from an earlier,
 * unfinished setup that came from the browse modal leads the list, so it stays visible and
 * selected.
 */
export function speechModelChoices(
  platform: PlatformRuntime,
  rememberedChoice: string | null
): SpeechModel[] {
  const offered = ONBOARDING_SPEECH_MODEL_IDS[platform]
    .map((id) => getSpeechModel(id))
    .filter(
      (m): m is SpeechModel =>
        m !== undefined && speechModelOfferedOn(m, platform)
    )
  const remembered =
    rememberedChoice === null ? undefined : getSpeechModel(rememberedChoice)
  if (
    remembered !== undefined &&
    speechModelOfferedOn(remembered, platform) &&
    !offered.some((m) => m.id === remembered.id)
  ) {
    return [remembered, ...offered]
  }
  return offered
}

/** The choice the screen opens with: the remembered one when listed, else the default. */
export function initialSpeechModelChoice(
  choices: readonly SpeechModel[],
  rememberedChoice: string | null
): string {
  if (
    rememberedChoice !== null &&
    choices.some((m) => m.id === rememberedChoice)
  ) {
    return rememberedChoice
  }
  return choices.some((m) => m.id === DEFAULT_MODEL_ID)
    ? DEFAULT_MODEL_ID
    : (choices[0]?.id ?? DEFAULT_MODEL_ID)
}

/** "241 of 574 MB" from a download fraction and the catalog size. */
export function downloadedSizeText(
  model: SpeechModel | undefined,
  fraction: number
): string | null {
  if (model === undefined) return null
  const total = model.downloadSizeMB
  const done = Math.min(total, Math.round(total * fraction))
  if (total >= 1000) {
    return `${(done / 1000).toFixed(1)} of ${(total / 1000).toFixed(1)} GB`
  }
  return `${done} of ${total} MB`
}

/** A download fraction as a whole percent, held to 0..100 for the progress bars. */
export function downloadPercent(fraction: number): number {
  if (!Number.isFinite(fraction)) return 0
  return Math.min(100, Math.max(0, Math.round(fraction * 100)))
}
