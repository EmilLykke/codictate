import { describe, expect, test } from 'bun:test'
import type { PlatformRuntime } from '../../../shared/platform'
import {
  DEFAULT_MODEL_ID,
  getSpeechModel,
  speechModelOfferedOn,
} from '../../../shared/speech-models'
import {
  afterFailedSelection,
  downloadPercent,
  initialSpeechModelChoice,
  MAX_SELECTION_ATTEMPTS,
  ONBOARDING_SPEECH_MODEL_IDS,
  showsSpeechModelChoiceScreen,
  speechModelChoiceLine,
  speechModelChoiceNeed,
  speechModelChoices,
} from './onboarding-speech-model'

const PLATFORMS: PlatformRuntime[] = ['macos', 'windows', 'linux']

describe('ONBOARDING_SPEECH_MODEL_IDS', () => {
  for (const platform of PLATFORMS) {
    test(`${platform}: three catalog Speech Models offered there, the default first`, () => {
      const ids = ONBOARDING_SPEECH_MODEL_IDS[platform]
      expect(ids).toHaveLength(3)
      expect(ids[0]).toBe(DEFAULT_MODEL_ID)
      for (const id of ids) {
        const model = getSpeechModel(id)
        expect(model).toBeDefined()
        expect(speechModelOfferedOn(model!, platform)).toBe(true)
      }
    })
  }

  test('macOS offers Fluid Speech Pro; Windows offers Parakeet V3 in its place', () => {
    expect(ONBOARDING_SPEECH_MODEL_IDS.macos).toEqual([
      'large-v3-turbo-q5_0',
      'cohere-transcribe-2-nano-q4_k',
      'fluid-speech-pro-q4_k',
    ])
    expect(ONBOARDING_SPEECH_MODEL_IDS.windows).toEqual([
      'large-v3-turbo-q5_0',
      'cohere-transcribe-2-nano-q4_k',
      'parakeet-tdt-0.6b-v3',
    ])
  })

  test('each has its own plain one-line description', () => {
    for (const platform of PLATFORMS) {
      for (const id of ONBOARDING_SPEECH_MODEL_IDS[platform]) {
        const model = getSpeechModel(id)!
        const line = speechModelChoiceLine(model)
        expect(line).not.toBe(model.description)
        expect(line).not.toMatch(/[—–•]/)
      }
    }
  })
})

describe('speechModelChoices', () => {
  test('lists exactly the fixed three, in order', () => {
    expect(speechModelChoices('macos', null).map((m) => m.id)).toEqual([
      ...ONBOARDING_SPEECH_MODEL_IDS.macos,
    ])
    expect(speechModelChoices('windows', null).map((m) => m.id)).toEqual([
      ...ONBOARDING_SPEECH_MODEL_IDS.windows,
    ])
  })

  test('a remembered choice from the browse modal leads the list and is preselected', () => {
    const choices = speechModelChoices('macos', 'small-q5_1')
    expect(choices.map((m) => m.id)).toEqual([
      'small-q5_1',
      ...ONBOARDING_SPEECH_MODEL_IDS.macos,
    ])
    expect(initialSpeechModelChoice(choices, 'small-q5_1')).toBe('small-q5_1')
  })

  test('a remembered choice not offered on the platform is left out', () => {
    expect(
      speechModelChoices('windows', 'fluid-speech-pro-q4_k').map((m) => m.id)
    ).toEqual([...ONBOARDING_SPEECH_MODEL_IDS.windows])
  })

  test('preselects the default with nothing remembered', () => {
    expect(
      initialSpeechModelChoice(speechModelChoices('macos', null), null)
    ).toBe(DEFAULT_MODEL_ID)
  })
})

describe('speechModelChoiceNeed', () => {
  const base = {
    onboardingActive: true,
    anyInstalled: false,
    checking: false,
    download: null,
  }
  const failed = {
    status: 'failed',
    modelId: DEFAULT_MODEL_ID,
    error: 'x',
  } as const

  test('the first screen of first launch: nothing installed, nothing downloading', () => {
    expect(speechModelChoiceNeed(base)).toBe('choose')
  })

  test('choose again when the download failed with nothing installed', () => {
    expect(speechModelChoiceNeed({ ...base, download: failed })).toBe(
      'choose-again'
    )
  })

  test('nothing while downloading, checking, installed or onboarded', () => {
    expect(
      speechModelChoiceNeed({
        ...base,
        download: { status: 'downloading', modelId: 'm', fraction: 0.2 },
      })
    ).toBeNull()
    expect(speechModelChoiceNeed({ ...base, checking: true })).toBeNull()
    expect(
      speechModelChoiceNeed({ ...base, anyInstalled: true, download: failed })
    ).toBeNull()
    expect(
      speechModelChoiceNeed({ ...base, onboardingActive: false })
    ).toBeNull()
  })
})

describe('showsSpeechModelChoiceScreen', () => {
  test('the first choice shows whatever the permissions', () => {
    expect(showsSpeechModelChoiceScreen('choose', false)).toBe(true)
    expect(showsSpeechModelChoiceScreen('choose', true)).toBe(true)
  })

  test('a failed download returns to it only in front of the permission screen', () => {
    expect(showsSpeechModelChoiceScreen('choose-again', false)).toBe(true)
    expect(showsSpeechModelChoiceScreen('choose-again', true)).toBe(false)
  })

  test('never without a need', () => {
    expect(showsSpeechModelChoiceScreen(null, false)).toBe(false)
  })
})

describe('afterFailedSelection', () => {
  test('retries a refused selection a bounded number of times, then gives up', () => {
    for (let n = 1; n < MAX_SELECTION_ATTEMPTS; n++) {
      expect(afterFailedSelection(n)).toBe('retry')
    }
    expect(afterFailedSelection(MAX_SELECTION_ATTEMPTS)).toBe('give-up')
  })
})

describe('downloadPercent', () => {
  test('rounds a fraction to a whole percent', () => {
    expect(downloadPercent(0)).toBe(0)
    expect(downloadPercent(0.204)).toBe(20)
    expect(downloadPercent(1)).toBe(100)
  })

  test('holds the bar inside 0..100', () => {
    expect(downloadPercent(-0.5)).toBe(0)
    expect(downloadPercent(1.7)).toBe(100)
    expect(downloadPercent(Number.NaN)).toBe(0)
  })
})
