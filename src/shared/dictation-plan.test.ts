/**
 * Two halves, one rule.
 *
 * `buildDictationPlan` is the run decision: which Speech Model, Speech Engine, crispasr
 * backend and Transcription Language a press of the Dictation Shortcut produces, or the
 * closed reason it produces nothing. `getDictationReadiness` is the same rule in the
 * present tense, shipped to the webview in the settings payload so an option can be
 * disabled with a sentence before anyone presses anything.
 *
 * Both are pure functions of `(settings, availability snapshot)`, which is the whole reason
 * this file needs no subprocess, no filesystem and no platform. The last describe block
 * pins the two against each other, because two functions expressing one rule is exactly the
 * shape that drifts.
 *
 * The `resolveTranslateModelId` characterisation tests that used to live here are gone with
 * the function: ADR-0005 deletes the hviske swap and the "first available translate-capable
 * model" search, and the plan tests below assert the blocked outcome that replaced them.
 */

import { describe, expect, test } from 'bun:test'
import {
  DEFAULT_TRANSLATE_DOWNLOAD_MODEL_ID,
  NO_SPEECH_MODEL_INSTALLED_MESSAGE,
  TRANSLATE_CAPABLE_MODEL_IDS,
  blockedDictationPlan,
  blockedPlanHealsSettings,
  buildDictationPlan,
  getDictationReadiness,
  hasAnyTranslateCapableModelAvailable,
  isStreamCapableModelId,
  isTranslateCapableModelId,
  punctuationModelMissingMessage,
  type DictationAvailability,
  type DictationBlockedReason,
  type DictationPlanInput,
  type DictationReadinessInput,
  type StreamModeReadinessReason,
  type TranslateReadinessReason,
} from './dictation-plan'
import {
  DEFAULT_STREAM_CAPABLE_MODEL_ID,
  getSpeechModel,
} from './speech-models'

/** Model ids used below, named so the intent survives a catalog edit. */
const TRANSLATE_CAPABLE = 'small-q5_1'
const TRANSLATE_CAPABLE_LATER_IN_CATALOG = 'large-v3-q5_0'
const TRANSCRIBE_ONLY = 'large-v3-turbo-q5_0'
const ENGLISH_ONLY = 'small.en-q5_1'
const HVISKE = 'hviske-v5-tiny-f16'
const EDDA = 'edda-v0.2-q5_0'
const EKKO = 'ekko-v1-tiny-q5_0'
const PARAKEET = DEFAULT_STREAM_CAPABLE_MODEL_ID
const FLUID_SPEECH_PRO = 'fluid-speech-pro-q4_k'
const COHERE = 'cohere-transcribe-2-q4_k'

const installed =
  (...ids: string[]) =>
  (id: string) =>
    ids.includes(id)

/**
 * An availability snapshot listing the downloaded Speech Models, plus the default (Large V3
 * Turbo q5), which most cases below assume is there. Nothing ships with the app any more
 * (ADR-0015), so `exactly` states the cases where it is not.
 */
const available = (...ids: string[]): DictationAvailability =>
  exactly(TRANSCRIBE_ONLY, ...ids)

/** Exactly these Speech Models installed, the default only when it is listed. */
const exactly = (...ids: string[]): DictationAvailability => ({
  isModelAvailable: (id) => ids.includes(id),
  streamSupported: true,
  punctuationModelInstalled: false,
})

/** The same snapshot with the Punctuation Model on disk. */
const withPunctuationModel = (
  availability: DictationAvailability
): DictationAvailability => ({
  ...availability,
  punctuationModelInstalled: true,
})

const input = (
  overrides: Partial<DictationReadinessInput> = {}
): DictationReadinessInput => ({
  speechModelId: TRANSCRIBE_ONLY,
  transcriptionLanguageId: 'auto',
  translateDefaultLanguageId: 'auto',
  ...overrides,
})

const planInput = (
  overrides: Partial<DictationPlanInput> = {}
): DictationPlanInput => ({
  speechModelId: TRANSCRIBE_ONLY,
  transcriptionLanguageId: 'auto',
  translateDefaultLanguageId: 'auto',
  translateToEnglish: false,
  streamMode: false,
  addPunctuation: false,
  ...overrides,
})

const translate = (i: DictationReadinessInput, a: DictationAvailability) =>
  getDictationReadiness(i, a).translateToEnglish

const live = (i: DictationReadinessInput, a: DictationAvailability) =>
  getDictationReadiness(i, a).liveTranscription

describe('TRANSLATE_CAPABLE_MODEL_IDS', () => {
  test('holds only multilingual whisper.cpp models, in catalog order', () => {
    expect(TRANSLATE_CAPABLE_MODEL_IDS).toContain(TRANSLATE_CAPABLE)
    expect(TRANSLATE_CAPABLE_MODEL_IDS).toContain(
      TRANSLATE_CAPABLE_LATER_IN_CATALOG
    )
    expect(TRANSLATE_CAPABLE_MODEL_IDS).not.toContain(TRANSCRIBE_ONLY)
    expect(TRANSLATE_CAPABLE_MODEL_IDS).not.toContain(ENGLISH_ONLY)
    expect(TRANSLATE_CAPABLE_MODEL_IDS).not.toContain(HVISKE)
    expect(TRANSLATE_CAPABLE_MODEL_IDS).not.toContain(PARAKEET)
    expect(TRANSLATE_CAPABLE_MODEL_IDS.indexOf(TRANSLATE_CAPABLE)).toBeLessThan(
      TRANSLATE_CAPABLE_MODEL_IDS.indexOf(TRANSLATE_CAPABLE_LATER_IN_CATALOG)
    )
  })

  test('the default translate download target is itself translate-capable', () => {
    expect(TRANSLATE_CAPABLE_MODEL_IDS).toContain(
      DEFAULT_TRANSLATE_DOWNLOAD_MODEL_ID
    )
  })
})

describe('isTranslateCapableModelId', () => {
  test('is true only for multilingual whisper.cpp models', () => {
    expect(isTranslateCapableModelId(TRANSLATE_CAPABLE)).toBe(true)
    expect(isTranslateCapableModelId(TRANSCRIBE_ONLY)).toBe(false)
    expect(isTranslateCapableModelId(ENGLISH_ONLY)).toBe(false)
    expect(isTranslateCapableModelId(HVISKE)).toBe(false)
    expect(isTranslateCapableModelId(PARAKEET)).toBe(false)
    expect(isTranslateCapableModelId('not-a-model')).toBe(false)
  })
})

describe('hasAnyTranslateCapableModelAvailable', () => {
  test('is true when at least one translate-capable model is installed', () => {
    expect(
      hasAnyTranslateCapableModelAvailable(installed(TRANSLATE_CAPABLE))
    ).toBe(true)
  })

  test('is false when only transcribe-only models are installed', () => {
    expect(
      hasAnyTranslateCapableModelAvailable(
        installed(TRANSCRIBE_ONLY, ENGLISH_ONLY, HVISKE, PARAKEET)
      )
    ).toBe(false)
  })
})

describe('isStreamCapableModelId', () => {
  test('is true only for Parakeet', () => {
    expect(isStreamCapableModelId(PARAKEET)).toBe(true)
    expect(isStreamCapableModelId(TRANSLATE_CAPABLE)).toBe(false)
    expect(isStreamCapableModelId(HVISKE)).toBe(false)
    expect(isStreamCapableModelId('not-a-model')).toBe(false)
  })
})

describe('getDictationReadiness - Translate to English', () => {
  test('is ready with an explicit transcription language', () => {
    const readiness = translate(
      input({
        speechModelId: TRANSLATE_CAPABLE,
        transcriptionLanguageId: 'da',
      }),
      available(TRANSLATE_CAPABLE)
    )
    expect(readiness.ready).toBe(true)
    expect(readiness.reason).toBeNull()
    expect(readiness.downloadModelId).toBeNull()
  })

  test('is ready when only the translate default language is set', () => {
    expect(
      translate(
        input({
          speechModelId: TRANSLATE_CAPABLE,
          translateDefaultLanguageId: 'da',
        }),
        available(TRANSLATE_CAPABLE)
      ).ready
    ).toBe(true)
  })

  /**
   * The lie #47 stopped telling. Translate to English under an hviske selection used to
   * appear to work by loading an installed Whisper model instead, so the toggle is disabled
   * with a reason rather than producing a transcript from weights the user never chose.
   */
  test('is unavailable under an hviske selection even with a Whisper model installed', () => {
    const readiness = translate(
      input({ speechModelId: HVISKE, transcriptionLanguageId: 'da' }),
      available(HVISKE, TRANSLATE_CAPABLE)
    )
    expect(readiness.ready).toBe(false)
    expect(readiness.reason).toBe('single_language_selected')
    expect(readiness.downloadModelId).toBeNull()
  })

  test('is unavailable under an Edda selection, naming its Danish weights', () => {
    const readiness = translate(
      input({ speechModelId: EDDA, transcriptionLanguageId: 'da' }),
      available(EDDA, TRANSLATE_CAPABLE)
    )
    expect(readiness.ready).toBe(false)
    expect(readiness.reason).toBe('single_language_selected')
    expect(readiness.message).toContain('Danish weights cannot translate')
    expect(readiness.downloadModelId).toBeNull()
  })

  test('offers no download under an hviske selection with nothing else installed', () => {
    const readiness = translate(
      input({ speechModelId: HVISKE, transcriptionLanguageId: 'da' }),
      available(HVISKE)
    )
    expect(readiness.reason).toBe('single_language_selected')
    expect(readiness.downloadModelId).toBeNull()
  })

  test('asks for a model switch when a transcribe-only model is selected and another is installed', () => {
    const readiness = translate(
      input({ speechModelId: TRANSCRIBE_ONLY, transcriptionLanguageId: 'da' }),
      available(TRANSCRIBE_ONLY, TRANSLATE_CAPABLE)
    )
    expect(readiness.reason).toBe('model_cannot_translate')
    expect(readiness.downloadModelId).toBeNull()
  })

  test('offers a download when nothing installed can translate', () => {
    const readiness = translate(
      input({ speechModelId: TRANSCRIBE_ONLY, transcriptionLanguageId: 'da' }),
      available(TRANSCRIBE_ONLY)
    )
    expect(readiness.reason).toBe('model_cannot_translate')
    expect(readiness.downloadModelId).toBe(DEFAULT_TRANSLATE_DOWNLOAD_MODEL_ID)
  })

  test('is unavailable for an English-only selection', () => {
    expect(
      translate(
        input({ speechModelId: ENGLISH_ONLY, transcriptionLanguageId: 'da' }),
        available(ENGLISH_ONLY)
      ).reason
    ).toBe('model_cannot_translate')
  })

  test('offers the selection itself when its weights are missing', () => {
    const readiness = translate(
      input({
        speechModelId: TRANSLATE_CAPABLE,
        transcriptionLanguageId: 'da',
      }),
      available()
    )
    expect(readiness.reason).toBe('model_not_installed')
    expect(readiness.downloadModelId).toBe(TRANSLATE_CAPABLE)
  })

  test('needs a source language when both language settings are auto', () => {
    const readiness = translate(
      input({ speechModelId: TRANSLATE_CAPABLE }),
      available(TRANSLATE_CAPABLE)
    )
    expect(readiness.reason).toBe('needs_source_language')
    expect(readiness.downloadModelId).toBeNull()
  })

  /** The Speech Model question comes first: no source language rescues weights that cannot translate. */
  test('an unrunnable model outranks the language question', () => {
    expect(
      translate(input({ speechModelId: TRANSCRIBE_ONLY }), available()).reason
    ).toBe('model_cannot_translate')
  })

  test('is unavailable for an unknown Speech Model id', () => {
    expect(
      translate(
        input({ speechModelId: 'not-a-model', transcriptionLanguageId: 'da' }),
        available('not-a-model')
      ).ready
    ).toBe(false)
  })
})

describe('getDictationReadiness - Live Transcription', () => {
  test('is ready with Parakeet installed, selected and on a supported language', () => {
    const readiness = live(
      input({
        speechModelId: PARAKEET,
        transcriptionLanguageId: 'da',
      }),
      available(PARAKEET)
    )
    expect(readiness.ready).toBe(true)
    expect(readiness.reason).toBeNull()
  })

  test('the platform question comes before everything else', () => {
    const readiness = live(input({ speechModelId: PARAKEET }), {
      isModelAvailable: () => false,
      streamSupported: false,
      punctuationModelInstalled: false,
    })
    expect(readiness.reason).toBe('unsupported_platform')
    expect(readiness.downloadModelId).toBeNull()
  })

  test('offers the Parakeet download when its weights are missing', () => {
    const readiness = live(input({ speechModelId: PARAKEET }), available())
    expect(readiness.reason).toBe('parakeet_not_installed')
    expect(readiness.downloadModelId).toBe(PARAKEET)
  })

  test('asks for a model switch when Parakeet is installed but not selected', () => {
    const readiness = live(
      input({ speechModelId: TRANSLATE_CAPABLE }),
      available(PARAKEET, TRANSLATE_CAPABLE)
    )
    expect(readiness.reason).toBe('model_cannot_stream')
    expect(readiness.downloadModelId).toBeNull()
  })

  test('refuses a transcription language Parakeet cannot handle', () => {
    expect(
      live(
        input({
          speechModelId: PARAKEET,
          transcriptionLanguageId: 'ja',
        }),
        available(PARAKEET)
      ).reason
    ).toBe('language_not_supported')
  })
})

describe('getDictationReadiness - Add punctuation', () => {
  const punctuation = (i: DictationReadinessInput, a: DictationAvailability) =>
    getDictationReadiness(i, a).addPunctuation

  test('is ready for hviske with the Punctuation Model on disk', () => {
    expect(
      punctuation(
        input({ speechModelId: HVISKE }),
        withPunctuationModel(available(HVISKE))
      ).ready
    ).toBe(true)
  })

  test('says the Punctuation Model is missing for hviske without it', () => {
    const readiness = punctuation(
      input({ speechModelId: HVISKE }),
      available(HVISKE)
    )
    expect(readiness.ready).toBe(false)
    expect(readiness.reason).toBe('punctuation_model_not_installed')
    // The Punctuation Model is not a Speech Model: no Speech Model download unblocks it.
    expect(readiness.downloadModelId).toBeNull()
  })

  test('says ekko always adds punctuation, with no switch', () => {
    for (const availability of [
      available(EKKO),
      withPunctuationModel(available(EKKO)),
    ]) {
      const readiness = punctuation(
        input({ speechModelId: EKKO }),
        availability
      )
      expect(readiness.ready).toBe(false)
      expect(readiness.reason).toBe('speech_model_always_punctuates')
      expect(readiness.message).toBe('Ekko always adds punctuation.')
      expect(readiness.downloadModelId).toBeNull()
    }
  })

  test('is not offered for Edda or any other Speech Model', () => {
    for (const speechModelId of [EDDA, TRANSLATE_CAPABLE, PARAKEET]) {
      const readiness = punctuation(
        input({ speechModelId }),
        withPunctuationModel(available(speechModelId))
      )
      expect(readiness.ready).toBe(false)
      expect(readiness.reason).toBe('not_offered_for_speech_model')
    }
  })

  test('says where the switch works, and that Edda punctuates on its own', () => {
    const message = (speechModelId: string) =>
      punctuation(
        input({ speechModelId }),
        withPunctuationModel(available(speechModelId))
      ).message
    expect(message(EDDA)).toBe(
      'Available for hviske models. Edda punctuates on its own.'
    )
    expect(message(TRANSLATE_CAPABLE)).toBe('Available for hviske models.')
    expect(message(PARAKEET)).toBe('Available for hviske models.')
  })

  test('decides on the Dictation selection when neither is hviske', () => {
    const readiness = getDictationReadiness(
      input({ speechModelId: EDDA }),
      withPunctuationModel(available(EDDA, EKKO)),
      [input({ speechModelId: EDDA }), input({ speechModelId: EKKO })]
    ).addPunctuation
    expect(readiness.reason).toBe('not_offered_for_speech_model')
  })

  test('is offered for hviske in either selection, even with ekko for the Dictation', () => {
    const readiness = getDictationReadiness(
      input({ speechModelId: EKKO }),
      withPunctuationModel(available(EKKO, HVISKE)),
      [input({ speechModelId: EKKO }), input({ speechModelId: HVISKE })]
    ).addPunctuation
    expect(readiness.ready).toBe(true)
  })

  test('the three reasons carry their own sentences', () => {
    const missing = punctuation(input({ speechModelId: HVISKE }), available())
    const notOffered = punctuation(
      input({ speechModelId: EDDA }),
      withPunctuationModel(available())
    )
    const alwaysOn = punctuation(
      input({ speechModelId: EKKO }),
      withPunctuationModel(available(EKKO))
    )
    const messages = [missing.message, notOffered.message, alwaysOn.message]
    expect(new Set(messages).size).toBe(3)
    for (const message of messages) {
      expect(message.length).toBeGreaterThan(0)
      expect(message).not.toContain('undefined')
    }
  })
})

describe('getDictationReadiness - the copy', () => {
  test('every reason carries its own sentence, and no two reasons share one', () => {
    const translateCases: [DictationReadinessInput, DictationAvailability][] = [
      [
        input({ speechModelId: HVISKE, transcriptionLanguageId: 'da' }),
        available(HVISKE),
      ],
      [
        input({
          speechModelId: TRANSCRIBE_ONLY,
          transcriptionLanguageId: 'da',
        }),
        available(TRANSCRIBE_ONLY),
      ],
      [
        input({
          speechModelId: TRANSLATE_CAPABLE,
          transcriptionLanguageId: 'da',
        }),
        available(),
      ],
      [
        input({ speechModelId: TRANSLATE_CAPABLE }),
        available(TRANSLATE_CAPABLE),
      ],
    ]
    const liveCases: [DictationReadinessInput, DictationAvailability][] = [
      [
        input({ speechModelId: PARAKEET }),
        {
          isModelAvailable: () => true,
          streamSupported: false,
          punctuationModelInstalled: true,
        },
      ],
      [input({ speechModelId: PARAKEET }), available()],
      [input({ speechModelId: TRANSLATE_CAPABLE }), available(PARAKEET)],
      [
        input({ speechModelId: PARAKEET, transcriptionLanguageId: 'ja' }),
        available(PARAKEET),
      ],
    ]

    const translateMessages = new Map<TranslateReadinessReason, string>()
    for (const [i, a] of translateCases) {
      const readiness = translate(i, a)
      if (readiness.ready) throw new Error('case is unexpectedly ready')
      translateMessages.set(readiness.reason, readiness.message)
    }
    const liveMessages = new Map<StreamModeReadinessReason, string>()
    for (const [i, a] of liveCases) {
      const readiness = live(i, a)
      if (readiness.ready) throw new Error('case is unexpectedly ready')
      liveMessages.set(readiness.reason, readiness.message)
    }

    expect([...translateMessages.keys()].sort()).toEqual([
      'model_cannot_translate',
      'model_not_installed',
      'needs_source_language',
      'single_language_selected',
    ])
    expect([...liveMessages.keys()].sort()).toEqual([
      'language_not_supported',
      'model_cannot_stream',
      'parakeet_not_installed',
      'unsupported_platform',
    ])
    const all = [...translateMessages.values(), ...liveMessages.values()]
    expect(new Set(all).size).toBe(all.length)
    for (const message of all) {
      expect(message.length).toBeGreaterThan(0)
      expect(message).not.toContain('undefined')
    }
  })

  test('the download offer is a real Speech Model id', () => {
    const offered = translate(
      input({ speechModelId: TRANSCRIBE_ONLY, transcriptionLanguageId: 'da' }),
      available(TRANSCRIBE_ONLY)
    ).downloadModelId
    expect(getSpeechModel(offered ?? '')).toBeDefined()
  })

  test('carries no functions, so it survives the RPC bridge', () => {
    const readiness = getDictationReadiness(
      input({ speechModelId: PARAKEET }),
      available(PARAKEET)
    )
    expect(JSON.parse(JSON.stringify(readiness))).toEqual(readiness)
  })
})

/**
 * The Dictation Plan: the whole run decision as one value.
 *
 * These are the tests ADR-0005 names as the reason the builder is a pure function - no
 * subprocess, no filesystem, no `modelManager`, no platform probe. Everything the builder
 * needs arrives in `(settings, availability)`, so a run that can only happen on a Mac with
 * Parakeet installed is still an ordinary assertion here.
 */
describe('buildDictationPlan - batch Dictation', () => {
  test('runs the selected Speech Model, with no substitution', () => {
    const plan = buildDictationPlan(
      planInput({ speechModelId: TRANSLATE_CAPABLE }),
      available(TRANSLATE_CAPABLE)
    )
    expect(plan.status).toBe('runnable')
    if (plan.status !== 'runnable') return
    expect(plan.mode).toBe('batch')
    expect(plan.speechModelId).toBe(TRANSLATE_CAPABLE)
    expect(plan.engineId).toBe('whisper_cpp')
    expect(plan.crispasrBackend).toBeNull()
    expect(plan.translateToEnglish).toBe(false)
  })

  test('carries the Transcription Language the run actually uses', () => {
    const plan = buildDictationPlan(
      planInput({
        speechModelId: TRANSLATE_CAPABLE,
        transcriptionLanguageId: 'da',
      }),
      available(TRANSLATE_CAPABLE)
    )
    if (plan.status !== 'runnable') throw new Error('expected a runnable plan')
    expect(plan.transcriptionLanguageId).toBe('da')
    expect(plan.languageCode).toBe('da')
  })

  test('automatic detection carries a null language code, not the string auto', () => {
    const plan = buildDictationPlan(
      planInput({ speechModelId: TRANSCRIBE_ONLY }),
      available(TRANSCRIBE_ONLY)
    )
    if (plan.status !== 'runnable') throw new Error('expected a runnable plan')
    expect(plan.transcriptionLanguageId).toBe('auto')
    expect(plan.languageCode).toBeNull()
  })

  test('an hviske run pins the cohere backend and Danish', () => {
    const plan = buildDictationPlan(
      planInput({ speechModelId: HVISKE, transcriptionLanguageId: 'auto' }),
      available(HVISKE)
    )
    if (plan.status !== 'runnable') throw new Error('expected a runnable plan')
    expect(plan.engineId).toBe('hviske')
    expect(plan.crispasrBackend).toBe('cohere')
    expect(plan.transcriptionLanguageId).toBe('da')
    expect(plan.languageCode).toBe('da')
  })

  /**
   * Edda is whisper.cpp GGML on the default backend, so only the language is pinned, and
   * it wins over whatever Transcription Language is stored.
   */
  test('an Edda run pins Danish on the default backend', () => {
    const plan = buildDictationPlan(
      planInput({ speechModelId: EDDA, transcriptionLanguageId: 'en' }),
      available(EDDA)
    )
    if (plan.status !== 'runnable') throw new Error('expected a runnable plan')
    expect(plan.engineId).toBe('whisper_cpp')
    expect(plan.crispasrBackend).toBeNull()
    expect(plan.transcriptionLanguageId).toBe('da')
    expect(plan.languageCode).toBe('da')
  })

  test('blocks Translate to English under an Edda selection', () => {
    const plan = buildDictationPlan(
      planInput({
        speechModelId: EDDA,
        transcriptionLanguageId: 'da',
        translateToEnglish: true,
      }),
      available(EDDA, TRANSLATE_CAPABLE)
    )
    expect(plan.status).toBe('blocked')
    if (plan.status !== 'blocked') return
    expect(plan.reason).toBe('model_cannot_translate')
  })

  test('a Parakeet batch run carries no language: the engine detects it', () => {
    const plan = buildDictationPlan(
      planInput({ speechModelId: PARAKEET }),
      available(PARAKEET)
    )
    if (plan.status !== 'runnable') throw new Error('expected a runnable plan')
    expect(plan.engineId).toBe('parakeet')
    expect(plan.languageCode).toBeNull()
    expect(plan.crispasrBackend).toBeNull()
  })
})

describe('buildDictationPlan - Translate to English', () => {
  test('runs translate on a translate-capable, installed selection', () => {
    const plan = buildDictationPlan(
      planInput({
        speechModelId: TRANSLATE_CAPABLE,
        transcriptionLanguageId: 'da',
        translateToEnglish: true,
      }),
      available(TRANSLATE_CAPABLE)
    )
    if (plan.status !== 'runnable') throw new Error('expected a runnable plan')
    expect(plan.translateToEnglish).toBe(true)
    expect(plan.speechModelId).toBe(TRANSLATE_CAPABLE)
    expect(plan.languageCode).toBe('da')
  })

  test('translate from auto uses the translate default as the source language', () => {
    const plan = buildDictationPlan(
      planInput({
        speechModelId: TRANSLATE_CAPABLE,
        translateDefaultLanguageId: 'da',
        translateToEnglish: true,
      }),
      available(TRANSLATE_CAPABLE)
    )
    if (plan.status !== 'runnable') throw new Error('expected a runnable plan')
    expect(plan.transcriptionLanguageId).toBe('da')
    expect(plan.languageCode).toBe('da')
  })

  /**
   * The deleted swap. An hviske selection used to resolve to whatever translate-capable
   * Whisper Speech Model happened to be installed, which produced a transcript from weights
   * the user never chose. It is blocked now, and the Speech Model never changes.
   */
  test('blocks rather than swapping the Speech Model under an hviske selection', () => {
    const plan = buildDictationPlan(
      planInput({
        speechModelId: HVISKE,
        transcriptionLanguageId: 'da',
        translateToEnglish: true,
      }),
      available(HVISKE, TRANSLATE_CAPABLE)
    )
    expect(plan.status).toBe('blocked')
    if (plan.status !== 'blocked') return
    expect(plan.reason).toBe('model_cannot_translate')
  })

  /** The deleted silent drop: translate is never quietly turned into a verbatim run. */
  test('blocks rather than dropping translate on a transcribe-only selection', () => {
    const plan = buildDictationPlan(
      planInput({
        speechModelId: TRANSCRIBE_ONLY,
        transcriptionLanguageId: 'da',
        translateToEnglish: true,
      }),
      available(TRANSCRIBE_ONLY, TRANSLATE_CAPABLE)
    )
    if (plan.status !== 'blocked') throw new Error('expected a blocked plan')
    expect(plan.reason).toBe('model_cannot_translate')
    expect(plan.mode).toBe('batch')
  })

  test('blocks when translate has no source language to work from', () => {
    const plan = buildDictationPlan(
      planInput({
        speechModelId: TRANSLATE_CAPABLE,
        translateToEnglish: true,
      }),
      available(TRANSLATE_CAPABLE)
    )
    if (plan.status !== 'blocked') throw new Error('expected a blocked plan')
    expect(plan.reason).toBe('no_translate_source_language')
  })
})

describe('buildDictationPlan - missing weights', () => {
  /** The deleted hviske substitution: a missing selection is a blocked run, not another model. */
  test('blocks an hviske selection whose weights are gone', () => {
    const plan = buildDictationPlan(
      planInput({ speechModelId: HVISKE }),
      available(TRANSLATE_CAPABLE)
    )
    if (plan.status !== 'blocked') throw new Error('expected a blocked plan')
    expect(plan.reason).toBe('speech_model_not_installed')
    expect(plan.message).toContain('Hviske')
  })

  test('blocks any selection whose weights are gone', () => {
    const plan = buildDictationPlan(
      planInput({ speechModelId: TRANSLATE_CAPABLE }),
      available()
    )
    if (plan.status !== 'blocked') throw new Error('expected a blocked plan')
    expect(plan.reason).toBe('speech_model_not_installed')
  })

  test('blocks a Speech Model id the catalog has never heard of', () => {
    const plan = buildDictationPlan(
      planInput({ speechModelId: 'not-a-model' }),
      {
        isModelAvailable: () => true,
        streamSupported: true,
        punctuationModelInstalled: true,
      }
    )
    if (plan.status !== 'blocked') throw new Error('expected a blocked plan')
    expect(plan.reason).toBe('speech_model_not_installed')
  })
})

describe('buildDictationPlan - Live Transcription', () => {
  test('is the same union, distinguished by mode', () => {
    const plan = buildDictationPlan(
      planInput({ speechModelId: PARAKEET, streamMode: true }),
      available(PARAKEET)
    )
    expect(plan.status).toBe('runnable')
    if (plan.status !== 'runnable') return
    expect(plan.mode).toBe('live')
    expect(plan.speechModelId).toBe(PARAKEET)
    expect(plan.engineId).toBe('parakeet')
    expect(plan.translateToEnglish).toBe(false)
  })

  test('the platform question comes before everything else', () => {
    const plan = buildDictationPlan(
      planInput({ speechModelId: PARAKEET, streamMode: true }),
      {
        isModelAvailable: () => false,
        streamSupported: false,
        punctuationModelInstalled: false,
      }
    )
    if (plan.status !== 'blocked') throw new Error('expected a blocked plan')
    expect(plan.reason).toBe('live_transcription_unsupported_platform')
    expect(plan.mode).toBe('live')
  })

  test('blocks when the Parakeet weights are missing', () => {
    const plan = buildDictationPlan(
      planInput({ speechModelId: PARAKEET, streamMode: true }),
      available()
    )
    if (plan.status !== 'blocked') throw new Error('expected a blocked plan')
    expect(plan.reason).toBe('parakeet_not_installed')
  })

  test('blocks when the selected Speech Model cannot stream', () => {
    const plan = buildDictationPlan(
      planInput({ speechModelId: TRANSLATE_CAPABLE, streamMode: true }),
      available(PARAKEET, TRANSLATE_CAPABLE)
    )
    if (plan.status !== 'blocked') throw new Error('expected a blocked plan')
    expect(plan.reason).toBe('model_cannot_stream')
  })

  test('blocks a transcription language Parakeet cannot handle', () => {
    const plan = buildDictationPlan(
      planInput({
        speechModelId: PARAKEET,
        transcriptionLanguageId: 'ja',
        streamMode: true,
      }),
      available(PARAKEET)
    )
    if (plan.status !== 'blocked') throw new Error('expected a blocked plan')
    expect(plan.reason).toBe('language_not_supported_by_parakeet')
  })

  /** Translate to English is a batch concern; a live plan never carries it. */
  test('never carries translate, even with the toggle on', () => {
    const plan = buildDictationPlan(
      planInput({
        speechModelId: PARAKEET,
        streamMode: true,
        translateToEnglish: true,
        transcriptionLanguageId: 'auto',
        translateDefaultLanguageId: 'da',
      }),
      available(PARAKEET)
    )
    if (plan.status !== 'runnable') throw new Error('expected a runnable plan')
    expect(plan.translateToEnglish).toBe(false)
  })
})

/**
 * Punctuation Restoration: the ekko-pnc Punctuation Model adds punctuation and capitals to a
 * Raw Transcript. An opt-in for hviske ("Add punctuation", global, off by default), always on
 * for the ekko Speech Engine once it ships (#87), and never for anything else - Edda and every
 * other Whisper Speech Model punctuate themselves, and Live Transcription is Parakeet's own.
 */
describe('buildDictationPlan - Punctuation Restoration', () => {
  const restoration = (plan: ReturnType<typeof buildDictationPlan>) => {
    if (plan.status !== 'runnable') throw new Error('expected a runnable plan')
    return plan.punctuationRestoration
  }

  test('an hviske run restores punctuation when Add punctuation is on', () => {
    expect(
      restoration(
        buildDictationPlan(
          planInput({ speechModelId: HVISKE, addPunctuation: true }),
          withPunctuationModel(available(HVISKE))
        )
      )
    ).toBe(true)
  })

  test('an hviske run leaves the Raw Transcript alone when Add punctuation is off', () => {
    expect(
      restoration(
        buildDictationPlan(
          planInput({ speechModelId: HVISKE, addPunctuation: false }),
          withPunctuationModel(available(HVISKE))
        )
      )
    ).toBe(false)
  })

  test('Edda ignores Add punctuation', () => {
    expect(
      restoration(
        buildDictationPlan(
          planInput({ speechModelId: EDDA, addPunctuation: true }),
          withPunctuationModel(available(EDDA))
        )
      )
    ).toBe(false)
  })

  test('Edda runs with Add punctuation on even when the Punctuation Model is missing', () => {
    expect(
      restoration(
        buildDictationPlan(
          planInput({ speechModelId: EDDA, addPunctuation: true }),
          available(EDDA)
        )
      )
    ).toBe(false)
  })

  test('every other batch Speech Model ignores Add punctuation', () => {
    for (const speechModelId of [
      TRANSLATE_CAPABLE,
      TRANSCRIBE_ONLY,
      PARAKEET,
    ]) {
      expect(
        restoration(
          buildDictationPlan(
            planInput({ speechModelId, addPunctuation: true }),
            withPunctuationModel(available(speechModelId))
          )
        )
      ).toBe(false)
    }
  })

  test('a live plan never restores punctuation', () => {
    expect(
      restoration(
        buildDictationPlan(
          planInput({
            speechModelId: PARAKEET,
            streamMode: true,
            addPunctuation: true,
          }),
          withPunctuationModel(available(PARAKEET))
        )
      )
    ).toBe(false)
  })

  test('hviske with Add punctuation on and the Punctuation Model missing is blocked, never run unpunctuated', () => {
    const plan = buildDictationPlan(
      planInput({ speechModelId: HVISKE, addPunctuation: true }),
      available(HVISKE)
    )
    if (plan.status !== 'blocked') throw new Error('expected a blocked plan')
    expect(plan.reason).toBe('punctuation_model_not_installed')
    expect(plan.message).toBe(
      'Dictation stopped because Add punctuation is on and its Danish punctuation model is no longer installed. Add punctuation has been turned off, so the next press works.'
    )
  })
})

/**
 * The ekko Speech Engine has no branch of its own in the plan (#103): its catalog flags give
 * its limits (Danish only, no translate, batch only), and the engine rule sets Punctuation
 * Restoration with no switch, because ekko writes no punctuation or capitals itself.
 */
describe('buildDictationPlan - ekko', () => {
  test('an ekko run pins Danish whatever Transcription Language is stored', () => {
    const plan = buildDictationPlan(
      planInput({ speechModelId: EKKO, transcriptionLanguageId: 'en' }),
      withPunctuationModel(available(EKKO))
    )
    if (plan.status !== 'runnable') throw new Error('expected a runnable plan')
    expect(plan.engineId).toBe('ekko')
    expect(plan.crispasrBackend).toBeNull()
    expect(plan.transcriptionLanguageId).toBe('da')
  })

  test('blocks Translate to English, even with a translate-capable model installed', () => {
    const plan = buildDictationPlan(
      planInput({
        speechModelId: EKKO,
        transcriptionLanguageId: 'da',
        translateToEnglish: true,
      }),
      withPunctuationModel(available(EKKO, TRANSLATE_CAPABLE))
    )
    if (plan.status !== 'blocked') throw new Error('expected a blocked plan')
    expect(plan.reason).toBe('model_cannot_translate')
  })

  test('readiness says its Danish weights cannot translate', () => {
    const readiness = translate(
      input({ speechModelId: EKKO, transcriptionLanguageId: 'da' }),
      available(EKKO, TRANSLATE_CAPABLE)
    )
    expect(readiness.ready).toBe(false)
    expect(readiness.reason).toBe('single_language_selected')
    expect(readiness.downloadModelId).toBeNull()
  })

  test('blocks Live Transcription: ekko cannot stream', () => {
    const plan = buildDictationPlan(
      planInput({ speechModelId: EKKO, streamMode: true }),
      withPunctuationModel(available(PARAKEET, EKKO))
    )
    if (plan.status !== 'blocked') throw new Error('expected a blocked plan')
    expect(plan.reason).toBe('model_cannot_stream')
    expect(
      live(input({ speechModelId: EKKO }), available(PARAKEET, EKKO)).reason
    ).toBe('model_cannot_stream')
  })

  test('restores punctuation whether Add punctuation is on or off', () => {
    for (const addPunctuation of [false, true]) {
      const plan = buildDictationPlan(
        planInput({ speechModelId: EKKO, addPunctuation }),
        withPunctuationModel(available(EKKO))
      )
      if (plan.status !== 'runnable')
        throw new Error('expected a runnable plan')
      expect(plan.punctuationRestoration).toBe(true)
    }
  })
})

describe('the Punctuation Model gone, with Add punctuation on', () => {
  test('each kind of run says it stopped and that the switch is off, in its own words', () => {
    expect(punctuationModelMissingMessage('dictation_shortcut')).toBe(
      'Dictation stopped because Add punctuation is on and its Danish punctuation model is no longer installed. Add punctuation has been turned off, so the next press works.'
    )
    expect(punctuationModelMissingMessage('command_line_dictation')).toBe(
      'Dictation stopped because Add punctuation is on and its Danish punctuation model is no longer installed. Add punctuation has been turned off, so the next dictation works.'
    )
    expect(punctuationModelMissingMessage('file_transcription')).toBe(
      'File transcription stopped because Add punctuation is on and its Danish punctuation model is no longer installed. Add punctuation has been turned off, so the next file works.'
    )
  })

  test('heals the settings whatever the selection, so an override run turns the switch off too', () => {
    expect(
      blockedPlanHealsSettings('punctuation_model_not_installed', {
        fromOverrides: true,
      })
    ).toBe(true)
    expect(
      blockedPlanHealsSettings('punctuation_model_not_installed', {
        fromOverrides: false,
      })
    ).toBe(true)
  })

  test('any other blocked override says nothing about the settings, so nothing heals', () => {
    expect(
      blockedPlanHealsSettings('speech_model_not_installed', {
        fromOverrides: true,
      })
    ).toBe(false)
    expect(
      blockedPlanHealsSettings('speech_model_not_installed', {
        fromOverrides: false,
      })
    ).toBe(true)
  })
})

describe('buildDictationPlan - the blocked reasons', () => {
  test('every reason carries its own sentence, and no two reasons share one', () => {
    const cases: [DictationPlanInput, DictationAvailability][] = [
      [planInput({ speechModelId: TRANSLATE_CAPABLE }), available()],
      [
        planInput({
          speechModelId: TRANSCRIBE_ONLY,
          transcriptionLanguageId: 'da',
          translateToEnglish: true,
        }),
        available(TRANSCRIBE_ONLY),
      ],
      [
        planInput({
          speechModelId: TRANSLATE_CAPABLE,
          translateToEnglish: true,
        }),
        available(TRANSLATE_CAPABLE),
      ],
      [
        planInput({ speechModelId: PARAKEET, streamMode: true }),
        {
          isModelAvailable: () => true,
          streamSupported: false,
          punctuationModelInstalled: true,
        },
      ],
      [planInput({ speechModelId: PARAKEET, streamMode: true }), available()],
      [
        planInput({ speechModelId: TRANSLATE_CAPABLE, streamMode: true }),
        available(PARAKEET, TRANSLATE_CAPABLE),
      ],
      [
        planInput({
          speechModelId: PARAKEET,
          transcriptionLanguageId: 'ja',
          streamMode: true,
        }),
        available(PARAKEET),
      ],
      [
        planInput({ speechModelId: HVISKE, addPunctuation: true }),
        available(HVISKE),
      ],
      [
        planInput({ speechModelId: PARAKEET }),
        { ...available(), isModelUpdatePending: (id) => id === PARAKEET },
      ],
      [planInput({ speechModelId: null }), exactly()],
      [
        planInput({ speechModelId: TRANSLATE_CAPABLE }),
        {
          ...exactly(),
          isModelDownloadPending: (id) => id === TRANSLATE_CAPABLE,
        },
      ],
    ]

    const messages = new Map<DictationBlockedReason, string>()
    for (const [i, a] of cases) {
      const plan = buildDictationPlan(i, a)
      if (plan.status !== 'blocked')
        throw new Error('case is unexpectedly runnable')
      messages.set(plan.reason, plan.message)
    }
    // The twelfth reason is the pre-spawn race check, which no settings snapshot can reach.
    messages.set(
      'parakeet_helper_missing',
      blockedDictationPlan('live', 'parakeet_helper_missing', PARAKEET).message
    )

    expect([...messages.keys()].sort()).toEqual([
      'language_not_supported_by_parakeet',
      'live_transcription_unsupported_platform',
      'model_cannot_stream',
      'model_cannot_translate',
      'no_speech_model_installed',
      'no_translate_source_language',
      'parakeet_helper_missing',
      'parakeet_not_installed',
      'punctuation_model_not_installed',
      'speech_model_downloading',
      'speech_model_not_installed',
      'speech_model_update_pending',
    ])
    const all = [...messages.values()]
    expect(new Set(all).size).toBe(all.length)
    for (const message of all) {
      expect(message.length).toBeGreaterThan(0)
      expect(message).not.toContain('undefined')
    }
  })

  test('a blocked plan carries no functions, so it survives the RPC bridge', () => {
    const plan = buildDictationPlan(
      planInput({ speechModelId: TRANSLATE_CAPABLE }),
      available()
    )
    expect(JSON.parse(JSON.stringify(plan))).toEqual(plan)
  })
})

/**
 * The plan and the shipped readiness are two tenses of one rule - "this run is blocked" and
 * "this option is unavailable". They are computed by two functions in this module, so the
 * only thing stopping them drifting is that they share the predicates and that this test
 * fails when they do not.
 */
describe('buildDictationPlan agrees with getDictationReadiness', () => {
  const selections = [
    TRANSLATE_CAPABLE,
    TRANSCRIBE_ONLY,
    ENGLISH_ONLY,
    HVISKE,
    PARAKEET,
  ]
  const languages = ['auto', 'da', 'ja']
  const snapshots: DictationAvailability[] = [
    available(),
    available(TRANSLATE_CAPABLE),
    available(HVISKE, TRANSLATE_CAPABLE),
    available(PARAKEET),
    available(TRANSLATE_CAPABLE, HVISKE, PARAKEET, ENGLISH_ONLY),
    {
      isModelAvailable: () => true,
      streamSupported: false,
      punctuationModelInstalled: true,
    },
  ]

  test('translate runs exactly when readiness says it can', () => {
    for (const speechModelId of selections) {
      for (const transcriptionLanguageId of languages) {
        for (const availability of snapshots) {
          if (!availability.isModelAvailable(speechModelId)) continue
          const shared = { speechModelId, transcriptionLanguageId }
          const plan = buildDictationPlan(
            planInput({ ...shared, translateToEnglish: true }),
            availability
          )
          const readiness = getDictationReadiness(
            input({ ...shared, translateDefaultLanguageId: 'auto' }),
            availability
          ).translateToEnglish
          expect(plan.status === 'runnable').toBe(readiness.ready)
        }
      }
    }
  })

  test('live transcription runs exactly when readiness says it can', () => {
    for (const speechModelId of selections) {
      for (const transcriptionLanguageId of languages) {
        for (const availability of snapshots) {
          const shared = { speechModelId, transcriptionLanguageId }
          const plan = buildDictationPlan(
            planInput({ ...shared, streamMode: true }),
            availability
          )
          const readiness = getDictationReadiness(
            input({ ...shared, translateDefaultLanguageId: 'auto' }),
            availability
          ).liveTranscription
          expect(plan.status === 'runnable').toBe(readiness.ready)
        }
      }
    }
  })

  test('Add punctuation runs exactly when readiness says it can, and is ignored where it is not offered', () => {
    for (const speechModelId of [...selections, EDDA, EKKO]) {
      for (const snapshot of [...snapshots, available(EKKO)]) {
        for (const availability of [snapshot, withPunctuationModel(snapshot)]) {
          if (!availability.isModelAvailable(speechModelId)) continue
          const plan = buildDictationPlan(
            planInput({ speechModelId, addPunctuation: true }),
            availability
          )
          const readiness = getDictationReadiness(
            input({ speechModelId }),
            availability
          ).addPunctuation
          if (readiness.reason === 'not_offered_for_speech_model') {
            expect(plan.status).toBe('runnable')
            if (plan.status === 'runnable') {
              expect(plan.punctuationRestoration).toBe(false)
            }
            continue
          }
          if (readiness.reason === 'speech_model_always_punctuates') {
            expect(plan.status).toBe('runnable')
            if (plan.status === 'runnable') {
              expect(plan.punctuationRestoration).toBe(true)
            }
            continue
          }
          expect(plan.status === 'runnable').toBe(readiness.ready)
          if (plan.status === 'runnable') {
            expect(plan.punctuationRestoration).toBe(true)
          }
        }
      }
    }
  })
})

/**
 * Two Parakeet Speech Models (ADR-0013): Live Transcription runs on either, once it is
 * installed and selected, and needs no particular one.
 */
describe('Live Transcription on either Parakeet Speech Model', () => {
  test('runs on Fluid Speech Pro with Parakeet V3 not installed', () => {
    expect(
      live(
        input({ speechModelId: FLUID_SPEECH_PRO }),
        available(FLUID_SPEECH_PRO)
      ).ready
    ).toBe(true)
    const plan = buildDictationPlan(
      planInput({ speechModelId: FLUID_SPEECH_PRO, streamMode: true }),
      available(FLUID_SPEECH_PRO)
    )
    if (plan.status !== 'runnable') throw new Error('expected a runnable plan')
    expect(plan.mode).toBe('live')
    expect(plan.engineId).toBe('parakeet')
    expect(plan.speechModelId).toBe(FLUID_SPEECH_PRO)
  })

  test('runs a Batch Dictation on Fluid Speech Pro the way it runs Parakeet V3', () => {
    const plan = buildDictationPlan(
      planInput({ speechModelId: FLUID_SPEECH_PRO }),
      available(FLUID_SPEECH_PRO)
    )
    if (plan.status !== 'runnable') throw new Error('expected a runnable plan')
    expect(plan).toMatchObject({
      mode: 'batch',
      engineId: 'parakeet',
      languageCode: null,
      punctuationRestoration: false,
    })
  })

  test('asks to switch, not to download, when only the other one is installed', () => {
    const readiness = live(
      input({ speechModelId: TRANSCRIBE_ONLY }),
      available(FLUID_SPEECH_PRO)
    )
    expect(readiness.reason).toBe('model_cannot_stream')
    expect(readiness.message).toContain('a Parakeet Speech Model')
    expect(readiness.downloadModelId).toBeNull()
  })

  test('offers Parakeet V3 when no Parakeet Speech Model is installed', () => {
    const readiness = live(
      input({ speechModelId: FLUID_SPEECH_PRO }),
      available()
    )
    expect(readiness.reason).toBe('parakeet_not_installed')
    expect(readiness.message).toContain('a Parakeet Speech Model')
    expect(readiness.downloadModelId).toBe(PARAKEET)
  })

  test('blocks a selection whose own weights are missing while the other one is installed', () => {
    const plan = buildDictationPlan(
      planInput({ speechModelId: FLUID_SPEECH_PRO, streamMode: true }),
      available(PARAKEET)
    )
    if (plan.status !== 'blocked') throw new Error('expected a blocked plan')
    expect(plan.reason).toBe('speech_model_not_installed')
  })
})

/**
 * Parakeet V3 on a Mac that ran FluidAudio: its Core ML install no longer loads, and its GGUF
 * is still downloading. The press says so; it is not "no longer installed".
 */
describe('a Speech Model whose update is pending', () => {
  const pending = (...installedIds: string[]): DictationAvailability => ({
    ...available(...installedIds),
    isModelUpdatePending: (id) => id === PARAKEET,
  })

  test('blocks a Batch Dictation and a Live Transcription with its own reason', () => {
    for (const streamMode of [false, true]) {
      const plan = buildDictationPlan(
        planInput({ speechModelId: PARAKEET, streamMode }),
        pending()
      )
      if (plan.status !== 'blocked') throw new Error('expected a blocked plan')
      expect(plan.reason).toBe('speech_model_update_pending')
      expect(plan.message).toContain('Parakeet V3')
      expect(plan.message).toContain('downloaded')
      expect(plan.message).not.toContain('no longer installed')
      expect(plan.message).not.toContain('\u2014')
    }
  })

  test('reads to the window as waiting with the reason a press gives, not as missing', () => {
    const readiness = live(input({ speechModelId: PARAKEET }), pending())
    expect(readiness.ready).toBe(false)
    if (readiness.ready) throw new Error('expected not ready')
    expect(readiness.reason).toBe('speech_model_update_pending')
    expect(readiness.message).toContain('Parakeet V3')
    expect(readiness.message).toContain('Follow the download')
    expect(readiness.message).not.toContain('\u2014')
    // The download is already running: nothing to start.
    expect(readiness.downloadModelId).toBeNull()
  })

  test('readiness and the press agree for every selection', () => {
    for (const speechModelId of [PARAKEET, TRANSCRIBE_ONLY]) {
      for (const streamMode of [false, true]) {
        const plan = buildDictationPlan(
          planInput({ speechModelId, streamMode }),
          pending(TRANSCRIBE_ONLY)
        )
        const readiness = live(
          input({ speechModelId }),
          pending(TRANSCRIBE_ONLY)
        )
        if (
          plan.status === 'blocked' &&
          plan.reason === 'speech_model_update_pending'
        ) {
          expect(readiness.ready).toBe(false)
          expect(readiness.reason).toBe('speech_model_update_pending')
        } else {
          expect(readiness.reason).not.toBe('speech_model_update_pending')
        }
      }
    }
  })

  test('a capability that cannot run anyway keeps its own reason', () => {
    const readiness = translate(input({ speechModelId: PARAKEET }), pending())
    expect(readiness.reason).toBe('model_cannot_translate')
  })

  describe('while nothing is downloading it', () => {
    // Its last download ended without installing, or none started: an update of a Speech
    // Model nobody selected at launch waits for its Update button.
    const idle = (): DictationAvailability => ({
      ...pending(),
      isModelUpdateNotDownloading: (id) => id === PARAKEET,
    })

    test('the press points at Update on the Models page', () => {
      for (const streamMode of [false, true]) {
        const plan = buildDictationPlan(
          planInput({ speechModelId: PARAKEET, streamMode }),
          idle()
        )
        if (plan.status !== 'blocked')
          throw new Error('expected a blocked plan')
        expect(plan.reason).toBe('speech_model_update_pending')
        expect(plan.updateNotDownloading).toBe(true)
        expect(plan.message).toContain(
          'Press Update on Parakeet V3 on the Models page'
        )
        expect(plan.message).not.toContain('Follow the download')
        expect(plan.message).not.toContain('\u2014')
      }
    })

    test('readiness says so too, and offers the download', () => {
      const readiness = live(input({ speechModelId: PARAKEET }), idle())
      if (readiness.ready) throw new Error('expected not ready')
      expect(readiness.reason).toBe('speech_model_update_pending')
      expect(readiness.message).toContain('Press Update')
      expect(readiness.downloadModelId).toBe(PARAKEET)
    })

    test('a running download is followed, not started again', () => {
      const plan = buildDictationPlan(
        planInput({ speechModelId: PARAKEET }),
        pending()
      )
      if (plan.status !== 'blocked') throw new Error('expected a blocked plan')
      expect(plan.updateNotDownloading).toBeUndefined()
      expect(plan.message).toContain('Follow the download')
    })
  })

  test('does not block once its new weights are installed', () => {
    const plan = buildDictationPlan(planInput({ speechModelId: PARAKEET }), {
      ...available(PARAKEET),
      isModelUpdatePending: () => true,
    })
    expect(plan.status).toBe('runnable')
  })

  test('says nothing about a Speech Model that is not the selection', () => {
    const plan = buildDictationPlan(
      planInput({ speechModelId: TRANSCRIBE_ONLY }),
      pending()
    )
    expect(plan.status).toBe('runnable')
  })

  test('an update nobody selected leaves readiness as it would be without it', () => {
    // Whether or not its download runs: it is not the selection, so nothing waits on it.
    const unselected: DictationAvailability = {
      ...pending(TRANSCRIBE_ONLY),
      isModelUpdateNotDownloading: (id) => id === PARAKEET,
    }
    const selection = input({ speechModelId: TRANSCRIBE_ONLY })
    expect(translate(selection, unselected).reason).not.toBe(
      'speech_model_update_pending'
    )
    expect(live(selection, unselected).reason).not.toBe(
      'speech_model_update_pending'
    )
    expect(
      buildDictationPlan(
        planInput({ speechModelId: TRANSCRIBE_ONLY }),
        unselected
      ).status
    ).toBe('runnable')
  })
})

/**
 * Cohere Transcribe (ADR-0014): its own Speech Engine on crispasr's `cohere_v2` backend.
 * Batch only, no Translate to English, no Punctuation Restoration, automatic detection allowed.
 */
describe('buildDictationPlan - Cohere Transcribe', () => {
  test('runs on the cohere_v2 backend with the language it was given', () => {
    const plan = buildDictationPlan(
      planInput({ speechModelId: COHERE, transcriptionLanguageId: 'es' }),
      available(COHERE)
    )
    if (plan.status !== 'runnable') throw new Error('expected a runnable plan')
    expect(plan.mode).toBe('batch')
    expect(plan.engineId).toBe('cohere')
    expect(plan.crispasrBackend).toBe('cohere_v2')
    expect(plan.transcriptionLanguageId).toBe('es')
    expect(plan.languageCode).toBe('es')
    expect(plan.punctuationRestoration).toBe(false)
  })

  test('automatic detection is a null language code', () => {
    const plan = buildDictationPlan(
      planInput({ speechModelId: COHERE, transcriptionLanguageId: 'auto' }),
      available(COHERE)
    )
    if (plan.status !== 'runnable') throw new Error('expected a runnable plan')
    expect(plan.languageCode).toBeNull()
  })

  test('ignores Add punctuation, with or without the Punctuation Model', () => {
    for (const availability of [
      available(COHERE),
      withPunctuationModel(available(COHERE)),
    ]) {
      const plan = buildDictationPlan(
        planInput({ speechModelId: COHERE, addPunctuation: true }),
        availability
      )
      if (plan.status !== 'runnable')
        throw new Error('expected a runnable plan')
      expect(plan.punctuationRestoration).toBe(false)
    }
  })

  test('blocks Translate to English', () => {
    const plan = buildDictationPlan(
      planInput({
        speechModelId: COHERE,
        transcriptionLanguageId: 'es',
        translateToEnglish: true,
      }),
      available(COHERE, TRANSLATE_CAPABLE)
    )
    expect(plan.status === 'blocked' && plan.reason).toBe(
      'model_cannot_translate'
    )
    expect(isTranslateCapableModelId(COHERE)).toBe(false)
  })

  test('cannot stream', () => {
    expect(isStreamCapableModelId(COHERE)).toBe(false)
    const live = getDictationReadiness(
      input({ speechModelId: COHERE }),
      available(COHERE, PARAKEET)
    ).liveTranscription
    expect(live.ready).toBe(false)
    expect(live.reason).toBe('model_cannot_stream')
  })
})

/**
 * No Speech Model ships with the app (ADR-0015), so zero Installed Speech Models is a valid
 * state and the selection is empty. Every run is blocked with the same reason and sentence.
 */
describe('no Speech Model installed', () => {
  test('a Batch Dictation and a Live Transcription are blocked with no_speech_model_installed', () => {
    for (const streamMode of [false, true]) {
      const plan = buildDictationPlan(
        planInput({ speechModelId: null, streamMode }),
        exactly()
      )
      expect(plan).toEqual({
        status: 'blocked',
        mode: streamMode ? 'live' : 'batch',
        reason: 'no_speech_model_installed',
        message: 'No Speech Model installed. Choose one on the Models page.',
      })
    }
  })

  test('the reason comes before the toggles: Translate and Live Transcription on change nothing', () => {
    const plan = buildDictationPlan(
      planInput({
        speechModelId: null,
        translateToEnglish: true,
        transcriptionLanguageId: 'da',
        addPunctuation: true,
      }),
      exactly()
    )
    expect(plan.status === 'blocked' && plan.reason).toBe(
      'no_speech_model_installed'
    )
  })

  test('readiness reports it for the Speech Model and for every capability that needs one', () => {
    const readiness = getDictationReadiness(
      input({ speechModelId: null }),
      exactly()
    )
    for (const capability of [
      readiness.speechModel,
      readiness.translateToEnglish,
      readiness.liveTranscription,
    ]) {
      expect(capability).toEqual({
        ready: false,
        reason: 'no_speech_model_installed',
        message: NO_SPEECH_MODEL_INSTALLED_MESSAGE,
        downloadModelId: null,
      })
    }
    expect(readiness.addPunctuation.reason).toBe('not_offered_for_speech_model')
  })

  test('removing the selection behind the app with nothing else installed says to choose one', () => {
    const plan = buildDictationPlan(
      planInput({ speechModelId: HVISKE }),
      exactly()
    )
    expect(plan).toMatchObject({
      status: 'blocked',
      reason: 'speech_model_not_installed',
      message: `Dictation stopped because the ${getSpeechModel(HVISKE)!.label} weights are no longer installed, and no other Speech Model is. Choose one on the Models page.`,
    })
  })

  test('readiness says the Speech Model is installed when it is', () => {
    const readiness = getDictationReadiness(input(), available())
    expect(readiness.speechModel).toMatchObject({
      ready: true,
      reason: null,
    })
  })
})

/**
 * A selection whose weights are on their way: a user upgrading from a build that shipped Large
 * V3 Turbo q5 inside the app, while the app downloads it at launch, or any selection whose
 * download is running.
 */
describe('a selection whose download is pending', () => {
  const pending = (notRunning: boolean): DictationAvailability => ({
    ...exactly(),
    isModelDownloadPending: (id) => id === TRANSCRIBE_ONLY,
    isModelDownloadNotRunning: (id) => notRunning && id === TRANSCRIBE_ONLY,
  })

  test('blocks a press while the download runs, pointing at it', () => {
    const plan = buildDictationPlan(planInput(), pending(false))
    expect(plan).toEqual({
      status: 'blocked',
      mode: 'batch',
      reason: 'speech_model_downloading',
      message:
        'Dictation cannot start until the Large V3 Turbo weights are downloaded. Follow the download on the Models page, or pick another Speech Model there.',
    })
  })

  test('says to press Download once nothing runs it', () => {
    const plan = buildDictationPlan(planInput(), pending(true))
    expect(plan).toEqual({
      status: 'blocked',
      mode: 'batch',
      reason: 'speech_model_downloading',
      message:
        'Dictation cannot start until the Large V3 Turbo weights are downloaded. Press Download on Large V3 Turbo on the Models page, or pick another Speech Model there.',
      downloadNotRunning: true,
    })
  })

  test('readiness says the same, and offers the download only when nothing runs it', () => {
    const running = getDictationReadiness(input(), pending(false)).speechModel
    expect(running).toMatchObject({
      ready: false,
      reason: 'speech_model_downloading',
      downloadModelId: null,
    })
    expect(running.message).toContain('Follow the download')
    const idle = getDictationReadiness(input(), pending(true)).speechModel
    expect(idle).toMatchObject({
      ready: false,
      reason: 'speech_model_downloading',
      downloadModelId: TRANSCRIBE_ONLY,
    })
    expect(idle.message).toContain('Press Download on Large V3 Turbo')
  })

  test('runs once the weights are installed', () => {
    const plan = buildDictationPlan(planInput(), {
      ...available(),
      isModelDownloadPending: () => false,
    })
    expect(plan.status).toBe('runnable')
  })

  test('an update pending outranks a download pending, as the update is the older state', () => {
    const plan = buildDictationPlan(planInput({ speechModelId: PARAKEET }), {
      ...exactly(),
      isModelUpdatePending: (id) => id === PARAKEET,
      isModelDownloadPending: (id) => id === PARAKEET,
    })
    expect(plan.status === 'blocked' && plan.reason).toBe(
      'speech_model_update_pending'
    )
  })
})
