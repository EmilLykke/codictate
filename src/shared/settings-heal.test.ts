/**
 * The heal pass and the whole-object validator, exercised with nothing but a settings
 * object and an availability snapshot: no subprocess, no filesystem, no webview. That is
 * the whole point of the seam, per
 * docs/adr/0005-no-runtime-fallbacks-for-dictation.md.
 */

import { describe, expect, test } from 'bun:test'
import {
  getDictationReadiness,
  type DictationAvailability,
} from './dictation-plan'
import {
  applyFileTranscriptionSettingsPatch,
  applyRunnableDictationPatch,
  fileTranscriptionTranslateReadiness,
  healDictationSettings,
  healFileTranscriptionSettings,
  isRunnableDictationSettings,
  type FileTranscriptionHealContext,
  type RunnableDictationSettings,
  type SettingsHealReason,
} from './settings-heal'
import {
  DEFAULT_MODEL_ID,
  DEFAULT_STREAM_CAPABLE_MODEL_ID,
  getSpeechModel,
} from './speech-models'
import { speechModelSelectionPatch } from './speech-model-selection'
import type { FileTranscriptionSettings } from './types'

/** Model ids used below, named so the intent survives a catalog edit. */
const TRANSLATE_CAPABLE = 'small-q5_1'
const TRANSCRIBE_ONLY = DEFAULT_MODEL_ID
const ENGLISH_ONLY = 'small.en-q5_1'
const HVISKE = 'hviske-v5-tiny-f16'
const PARAKEET = DEFAULT_STREAM_CAPABLE_MODEL_ID
/** Cohere Transcribe: 14 languages, Danish not among them, automatic detection allowed. */
const COHERE = 'cohere-transcribe-2-nano-q8_0'

/** Every reason the heal pass can announce, so a new member cannot arrive untested. */
const ALL_REASONS: SettingsHealReason[] = [
  'speech_model_not_installed',
  'model_cannot_translate',
  'no_translate_source_language',
  'live_transcription_unsupported_platform',
  'parakeet_not_installed',
  'model_cannot_stream',
  'language_not_supported_by_parakeet',
  'punctuation_model_not_installed',
]

/**
 * `installed` lists the downloaded Speech Models, plus the default (Large V3 Turbo q5), which
 * most cases below assume is there, as it is for most users. Nothing ships with the app any
 * more (ADR-0015), so `exactly` below states the cases where it is not.
 */
function availability(
  installed: string[],
  streamSupported = true,
  punctuationModelInstalled = false
): DictationAvailability {
  return exactly([DEFAULT_MODEL_ID, ...installed], {
    streamSupported,
    punctuationModelInstalled,
  })
}

/** Exactly the Speech Models in `installed`, the default only when it is listed. */
function exactly(
  installed: string[],
  extra: Partial<DictationAvailability> = {}
): DictationAvailability {
  return {
    isModelAvailable: (id) => installed.includes(id),
    streamSupported: true,
    punctuationModelInstalled: false,
    ...extra,
  }
}

/** The same, with the Punctuation Model fully on disk. */
const withPunctuationModel = (installed: string[]) =>
  availability(installed, true, true)

function settings(
  overrides: Partial<RunnableDictationSettings> = {}
): RunnableDictationSettings {
  return {
    speechModelId: DEFAULT_MODEL_ID,
    transcriptionLanguageId: 'auto',
    translateDefaultLanguageId: 'auto',
    translateToEnglish: false,
    streamMode: false,
    addPunctuation: false,
    ...overrides,
  }
}

const reasons = (s: RunnableDictationSettings, a: DictationAvailability) =>
  healDictationSettings(s, a).announcements.map((n) => n.reason)

describe('healDictationSettings - nothing to do', () => {
  test('leaves a runnable default configuration untouched and silent', () => {
    const input = settings()
    const result = healDictationSettings(input, availability([]))
    expect(result.settings).toEqual(input)
    expect(result.announcements).toEqual([])
    expect(result.unchanged).toBe(true)
  })

  test('leaves a runnable translate configuration untouched and silent', () => {
    const input = settings({
      speechModelId: TRANSLATE_CAPABLE,
      transcriptionLanguageId: 'da',
      translateToEnglish: true,
    })
    const result = healDictationSettings(
      input,
      availability([TRANSLATE_CAPABLE])
    )
    expect(result.settings).toEqual(input)
    expect(result.unchanged).toBe(true)
  })

  test('leaves a runnable Live Transcription configuration untouched and silent', () => {
    const input = settings({
      speechModelId: PARAKEET,
      streamMode: true,
    })
    const result = healDictationSettings(input, availability([PARAKEET]))
    expect(result.settings).toEqual(input)
    expect(result.unchanged).toBe(true)
  })

  test('is a pure function: the input object is not mutated', () => {
    const input = settings({
      speechModelId: TRANSLATE_CAPABLE,
      translateToEnglish: true,
      streamMode: true,
    })
    const before = { ...input }
    healDictationSettings(input, availability([]))
    expect(input).toEqual(before)
  })
})

describe('healDictationSettings - the Speech Model selection', () => {
  test('moves a selection whose weights are gone to the default when it is installed', () => {
    const result = healDictationSettings(
      settings({ speechModelId: TRANSLATE_CAPABLE }),
      availability([])
    )
    expect(result.settings.speechModelId).toBe(DEFAULT_MODEL_ID)
    expect(result.announcements).toHaveLength(1)
    expect(result.announcements[0]).toMatchObject({
      target: 'speech_model',
      reason: 'speech_model_not_installed',
    })
  })

  test('moves an unknown Speech Model id to the default when it is installed', () => {
    const result = healDictationSettings(
      settings({ speechModelId: 'not-a-model' }),
      availability(['not-a-model'])
    )
    expect(result.settings.speechModelId).toBe(DEFAULT_MODEL_ID)
    expect(
      reasons(settings({ speechModelId: 'not-a-model' }), availability([]))
    ).toContain('speech_model_not_installed')
  })

  test('keeps an installed non-default selection', () => {
    const result = healDictationSettings(
      settings({ speechModelId: HVISKE }),
      availability([HVISKE])
    )
    expect(result.settings.speechModelId).toBe(HVISKE)
    expect(result.announcements).toEqual([])
  })

  test('the default needs its weights to survive the pass like any other (ADR-0015)', () => {
    const result = healDictationSettings(
      settings({ speechModelId: DEFAULT_MODEL_ID }),
      exactly([HVISKE])
    )
    expect(result.settings.speechModelId).toBe(HVISKE)
    expect(result.announcements[0]).toMatchObject({
      target: 'speech_model',
      reason: 'speech_model_not_installed',
      message: `Speech Model switched to ${getSpeechModel(HVISKE)!.label} because the Large V3 Turbo weights are no longer installed.`,
    })
  })

  test('moves to the first Installed Speech Model in catalog order when the default is gone', () => {
    const result = healDictationSettings(
      settings({ speechModelId: TRANSLATE_CAPABLE }),
      exactly([HVISKE, PARAKEET])
    )
    // Parakeet V3 comes first in the catalog.
    expect(result.settings.speechModelId).toBe(PARAKEET)
  })

  test('removing the last Installed Speech Model leaves the selection empty, and says so', () => {
    const result = healDictationSettings(
      settings({ speechModelId: HVISKE }),
      exactly([])
    )
    expect(result.settings.speechModelId).toBeNull()
    expect(result.unchanged).toBe(false)
    expect(result.announcements).toEqual([
      {
        target: 'speech_model',
        reason: 'speech_model_not_installed',
        message: `No Speech Model is selected because the ${getSpeechModel(HVISKE)!.label} weights are no longer installed, and no other Speech Model is. Choose one on the Models page.`,
      },
    ])
  })

  test('an empty selection with nothing installed is left alone, and silent', () => {
    const input = settings({
      speechModelId: null,
      translateToEnglish: true,
      streamMode: true,
    })
    const result = healDictationSettings(input, exactly([]))
    expect(result.settings).toEqual(input)
    expect(result.unchanged).toBe(true)
    expect(result.announcements).toEqual([])
    expect(isRunnableDictationSettings(input, exactly([]))).toBe(true)
  })

  test('an empty selection takes the Speech Model that was just installed, quietly', () => {
    const result = healDictationSettings(
      settings({ speechModelId: null }),
      exactly([HVISKE])
    )
    expect(result.settings.speechModelId).toBe(HVISKE)
    expect(result.announcements).toEqual([])
  })
})

/**
 * A selection naming a Speech Model whose weights are on their way: a user upgrading from a
 * build that shipped Large V3 Turbo q5 inside the app, while the app downloads it (ADR-0015),
 * or any selection whose download is running.
 */
describe('a selection whose download is pending', () => {
  const downloading = (
    installed: string[],
    pending: string[],
    notRunning: string[] = []
  ): DictationAvailability =>
    exactly(installed, {
      isModelDownloadPending: (id) =>
        !installed.includes(id) && pending.includes(id),
      isModelDownloadNotRunning: (id) => notRunning.includes(id),
    })

  test('keeps the selection and announces nothing, with nothing else installed', () => {
    const input = settings({ speechModelId: DEFAULT_MODEL_ID })
    const result = healDictationSettings(
      input,
      downloading([], [DEFAULT_MODEL_ID])
    )
    expect(result.settings).toEqual(input)
    expect(result.announcements).toEqual([])
  })

  test('keeps it while nothing runs the download yet, and over another Installed Speech Model', () => {
    const input = settings({ speechModelId: DEFAULT_MODEL_ID })
    const result = healDictationSettings(
      input,
      downloading([PARAKEET], [DEFAULT_MODEL_ID], [DEFAULT_MODEL_ID])
    )
    expect(result.settings.speechModelId).toBe(DEFAULT_MODEL_ID)
  })

  test('keeps Translate to English and Live Transcription switched as they were', () => {
    const input = settings({
      speechModelId: TRANSLATE_CAPABLE,
      transcriptionLanguageId: 'da',
      translateToEnglish: true,
    })
    const result = healDictationSettings(
      input,
      downloading([], [TRANSLATE_CAPABLE])
    )
    expect(result.settings).toEqual(input)
    expect(
      getDictationReadiness(input, downloading([], [TRANSLATE_CAPABLE]))
        .translateToEnglish.reason
    ).toBe('speech_model_downloading')
  })

  test('once the download is no longer pending, the selection heals like deleted weights', () => {
    const result = healDictationSettings(
      settings({ speechModelId: DEFAULT_MODEL_ID }),
      downloading([], [])
    )
    expect(result.settings.speechModelId).toBeNull()
  })

  test('a downloading Speech Model can be selected, so onboarding can select it as it starts', () => {
    const outcome = applyRunnableDictationPatch(
      settings({ speechModelId: null }),
      { speechModelId: HVISKE },
      downloading([], [HVISKE])
    )
    expect(outcome.kind).toBe('accepted')
  })

  test("keeps the File Transcription's selection too", () => {
    const file: FileTranscriptionSettings = {
      speechModelId: DEFAULT_MODEL_ID,
      transcriptionLanguageId: 'auto',
      translateToEnglish: false,
    }
    const result = healFileTranscriptionSettings(
      file,
      { dictationSpeechModelId: PARAKEET, translateDefaultLanguageId: 'auto' },
      downloading([PARAKEET], [DEFAULT_MODEL_ID])
    )
    expect(result.unchanged).toBe(true)
  })
})

describe('applyRunnableDictationPatch - an empty selection', () => {
  test('selecting an Installed Speech Model is accepted when nothing is selected', () => {
    const current = settings({ speechModelId: null })
    const outcome = applyRunnableDictationPatch(
      current,
      speechModelSelectionPatch(current, HVISKE),
      exactly([HVISKE])
    )
    expect(outcome).toMatchObject({
      kind: 'accepted',
      settings: { speechModelId: HVISKE },
      announcements: [],
    })
  })

  test('selecting nothing is refused: removing weights is how the selection empties', () => {
    expect(
      applyRunnableDictationPatch(
        settings(),
        { speechModelId: null },
        availability([])
      ).kind
    ).toBe('refused')
  })

  test('selecting a Speech Model that is not installed is still refused', () => {
    expect(
      applyRunnableDictationPatch(
        settings({ speechModelId: null }),
        { speechModelId: HVISKE },
        exactly([])
      ).kind
    ).toBe('refused')
  })
})

describe('healDictationSettings - Translate to English', () => {
  test('turns Translate off when the selection cannot translate', () => {
    const result = healDictationSettings(
      settings({
        speechModelId: TRANSCRIBE_ONLY,
        transcriptionLanguageId: 'da',
        translateToEnglish: true,
      }),
      availability([])
    )
    expect(result.settings.translateToEnglish).toBe(false)
    expect(result.announcements).toHaveLength(1)
    expect(result.announcements[0]).toMatchObject({
      target: 'translate_to_english',
      reason: 'model_cannot_translate',
    })
  })

  test('turns Translate off for an English-only selection', () => {
    expect(
      reasons(
        settings({
          speechModelId: ENGLISH_ONLY,
          transcriptionLanguageId: 'da',
          translateToEnglish: true,
        }),
        availability([ENGLISH_ONLY])
      )
    ).toEqual(['model_cannot_translate'])
  })

  /**
   * The state ADR-0005 exists to remove. Translate to English used to appear to work under
   * an hviske selection by swapping in the first installed translate-capable Whisper model.
   * The heal pass applies the collapsed rule ("is the *selection* translate-capable and
   * installed"), which is what made the swap unreachable before it was deleted - and what
   * keeps `buildDictationPlan`'s `model_cannot_translate` block a last resort rather than
   * something a user meets by ordinary use.
   */
  test('turns Translate off under an hviske selection even with a translate-capable model installed', () => {
    expect(
      reasons(
        settings({
          speechModelId: HVISKE,
          transcriptionLanguageId: 'da',
          translateToEnglish: true,
        }),
        availability([HVISKE, TRANSLATE_CAPABLE])
      )
    ).toEqual(['model_cannot_translate'])
  })

  test('turns Translate off when no source language is fixed', () => {
    const result = healDictationSettings(
      settings({
        speechModelId: TRANSLATE_CAPABLE,
        transcriptionLanguageId: 'auto',
        translateDefaultLanguageId: 'auto',
        translateToEnglish: true,
      }),
      availability([TRANSLATE_CAPABLE])
    )
    expect(result.settings.translateToEnglish).toBe(false)
    expect(result.announcements).toEqual([
      expect.objectContaining({
        target: 'translate_to_english',
        reason: 'no_translate_source_language',
      }),
    ])
  })

  test('the translate default language alone is a good enough source', () => {
    const result = healDictationSettings(
      settings({
        speechModelId: TRANSLATE_CAPABLE,
        translateDefaultLanguageId: 'da',
        translateToEnglish: true,
      }),
      availability([TRANSLATE_CAPABLE])
    )
    expect(result.settings.translateToEnglish).toBe(true)
    expect(result.announcements).toEqual([])
  })

  test('a deleted translate-capable selection resets the model and turns Translate off', () => {
    const result = healDictationSettings(
      settings({
        speechModelId: TRANSLATE_CAPABLE,
        transcriptionLanguageId: 'da',
        translateToEnglish: true,
      }),
      availability([])
    )
    expect(result.settings.speechModelId).toBe(DEFAULT_MODEL_ID)
    expect(result.settings.translateToEnglish).toBe(false)
    expect(result.announcements.map((n) => n.target)).toEqual([
      'speech_model',
      'translate_to_english',
    ])
  })

  test('says nothing about Translate when it was already off', () => {
    expect(
      reasons(
        settings({ speechModelId: TRANSCRIBE_ONLY, translateToEnglish: false }),
        availability([])
      )
    ).toEqual([])
  })
})

describe('healDictationSettings - Live Transcription', () => {
  /** The live bug in #46: deleting Parakeet left Live Transcription switched on. */
  test('turns Live Transcription off when the Parakeet weights are gone', () => {
    const result = healDictationSettings(
      settings({
        speechModelId: PARAKEET,
        streamMode: true,
      }),
      availability([])
    )
    expect(result.settings.streamMode).toBe(false)
    expect(
      result.announcements.filter((n) => n.target === 'live_transcription')
    ).toEqual([expect.objectContaining({ reason: 'parakeet_not_installed' })])
  })

  test('turns Live Transcription off when the selection cannot stream', () => {
    expect(
      reasons(
        settings({ speechModelId: TRANSCRIBE_ONLY, streamMode: true }),
        availability([PARAKEET])
      )
    ).toEqual(['model_cannot_stream'])
  })

  test('turns Live Transcription off where the platform cannot run it', () => {
    expect(
      reasons(
        settings({
          speechModelId: PARAKEET,
          streamMode: true,
        }),
        availability([PARAKEET], false)
      )
    ).toEqual(['live_transcription_unsupported_platform'])
  })

  test('turns Live Transcription off on a language Parakeet cannot handle', () => {
    expect(
      reasons(
        settings({
          speechModelId: PARAKEET,
          transcriptionLanguageId: 'ja',
          streamMode: true,
        }),
        availability([PARAKEET])
      )
    ).toEqual(['language_not_supported_by_parakeet'])
  })

  test('says nothing about Live Transcription when it was already off', () => {
    expect(
      reasons(
        settings({ speechModelId: TRANSCRIBE_ONLY, streamMode: false }),
        availability([])
      )
    ).toEqual([])
  })
})

describe('healDictationSettings - Add punctuation', () => {
  test('turns Add punctuation off and says so when the Punctuation Model is gone', () => {
    const result = healDictationSettings(
      settings({ speechModelId: HVISKE, addPunctuation: true }),
      availability([HVISKE])
    )
    expect(result.settings.addPunctuation).toBe(false)
    expect(result.settings.speechModelId).toBe(HVISKE)
    expect(result.announcements).toEqual([
      {
        target: 'add_punctuation',
        reason: 'punctuation_model_not_installed',
        message:
          'Add punctuation turned off because its Danish punctuation model is no longer installed.',
      },
    ])
  })

  test('leaves Add punctuation on while the Punctuation Model is installed', () => {
    const input = settings({ speechModelId: HVISKE, addPunctuation: true })
    const result = healDictationSettings(input, withPunctuationModel([HVISKE]))
    expect(result.unchanged).toBe(true)
    expect(result.announcements).toEqual([])
  })

  /**
   * The switch is global: only hviske reads it, but leaving hviske for Edda and coming back
   * keeps it, and the File Transcription selection reads it too.
   */
  test('leaves Add punctuation on under a Speech Model that ignores it', () => {
    const input = settings({
      speechModelId: TRANSLATE_CAPABLE,
      addPunctuation: true,
    })
    const result = healDictationSettings(
      input,
      withPunctuationModel([TRANSLATE_CAPABLE])
    )
    expect(result.unchanged).toBe(true)
  })

  /**
   * Without the Punctuation Model the switch cannot be on for any selection: it only turns
   * true after a verified install, and a File Transcription on hviske reads it whatever the
   * Dictation's Speech Model is.
   */
  test('turns Add punctuation off without the Punctuation Model under any selection', () => {
    const result = healDictationSettings(
      settings({ speechModelId: TRANSLATE_CAPABLE, addPunctuation: true }),
      availability([TRANSLATE_CAPABLE])
    )
    expect(result.settings.addPunctuation).toBe(false)
    expect(result.announcements.map((a) => a.reason)).toEqual([
      'punctuation_model_not_installed',
    ])
  })

  test('refuses turning Add punctuation on without the Punctuation Model', () => {
    const outcome = applyRunnableDictationPatch(
      settings({ speechModelId: HVISKE }),
      { addPunctuation: true },
      availability([HVISKE])
    )
    expect(outcome.kind).toBe('refused')
    expect(outcome.kind === 'refused' && outcome.refusedTargets).toEqual([
      'add_punctuation',
    ])
  })

  test('accepts turning Add punctuation on with the Punctuation Model installed', () => {
    const outcome = applyRunnableDictationPatch(
      settings({ speechModelId: HVISKE }),
      { addPunctuation: true },
      withPunctuationModel([HVISKE])
    )
    expect(outcome.kind === 'accepted' && outcome.settings.addPunctuation).toBe(
      true
    )
  })
})

describe('healDictationSettings - what it leaves alone', () => {
  test('never touches the transcription or translate default languages', () => {
    const result = healDictationSettings(
      settings({
        speechModelId: PARAKEET,
        transcriptionLanguageId: 'ja',
        translateDefaultLanguageId: 'de',
        streamMode: true,
      }),
      availability([PARAKEET])
    )
    expect(result.settings.transcriptionLanguageId).toBe('ja')
    expect(result.settings.translateDefaultLanguageId).toBe('de')
  })
})

describe('healDictationSettings - announcements', () => {
  test('every reason carries its own non-empty user-facing message', () => {
    const messages = new Map<SettingsHealReason, string>()
    const cases: [RunnableDictationSettings, DictationAvailability][] = [
      [settings({ speechModelId: TRANSLATE_CAPABLE }), availability([])],
      [
        settings({
          speechModelId: TRANSCRIBE_ONLY,
          transcriptionLanguageId: 'da',
          translateToEnglish: true,
        }),
        availability([]),
      ],
      [
        settings({
          speechModelId: TRANSLATE_CAPABLE,
          translateToEnglish: true,
        }),
        availability([TRANSLATE_CAPABLE]),
      ],
      [
        settings({
          speechModelId: PARAKEET,
          streamMode: true,
        }),
        availability([PARAKEET], false),
      ],
      [
        settings({ speechModelId: PARAKEET, streamMode: true }),
        availability([]),
      ],
      [
        settings({ speechModelId: TRANSCRIBE_ONLY, streamMode: true }),
        availability([PARAKEET]),
      ],
      [
        settings({
          speechModelId: PARAKEET,
          transcriptionLanguageId: 'ja',
          streamMode: true,
        }),
        availability([PARAKEET]),
      ],
      [
        settings({ speechModelId: HVISKE, addPunctuation: true }),
        availability([HVISKE]),
      ],
    ]
    for (const [input, avail] of cases) {
      for (const announcement of healDictationSettings(input, avail)
        .announcements) {
        messages.set(announcement.reason, announcement.message)
      }
    }
    for (const reason of ALL_REASONS) {
      const message = messages.get(reason)
      expect(message, `no announcement produced for ${reason}`).toBeDefined()
      expect(message!.length).toBeGreaterThan(0)
      expect(message).not.toContain('undefined')
    }
    expect(new Set(messages.values()).size).toBe(ALL_REASONS.length)
  })
})

describe('applyRunnableDictationPatch - refused', () => {
  test('refuses turning Translate on when the selection cannot translate', () => {
    const outcome = applyRunnableDictationPatch(
      settings({
        speechModelId: TRANSCRIBE_ONLY,
        transcriptionLanguageId: 'da',
      }),
      { translateToEnglish: true },
      availability([])
    )
    expect(outcome.kind).toBe('refused')
    expect(outcome.kind === 'refused' && outcome.refusedTargets).toEqual([
      'translate_to_english',
    ])
  })

  test('refuses turning Translate on when the translate-capable selection is not installed', () => {
    const outcome = applyRunnableDictationPatch(
      settings({
        speechModelId: TRANSLATE_CAPABLE,
        transcriptionLanguageId: 'da',
      }),
      { translateToEnglish: true },
      availability([])
    )
    expect(outcome.kind).toBe('refused')
  })

  test('refuses turning Translate on with no source language', () => {
    const outcome = applyRunnableDictationPatch(
      settings({ speechModelId: TRANSLATE_CAPABLE }),
      { translateToEnglish: true },
      availability([TRANSLATE_CAPABLE])
    )
    expect(outcome.kind).toBe('refused')
  })

  /**
   * The gap the ticket names: `speechModelId` and `translateToEnglish` are each perfectly
   * valid values, and together they are a Dictation that cannot do what was asked.
   */
  test('refuses a patch whose fields are individually valid and jointly unrunnable', () => {
    const outcome = applyRunnableDictationPatch(
      settings({ transcriptionLanguageId: 'da' }),
      { speechModelId: TRANSCRIBE_ONLY, translateToEnglish: true },
      availability([])
    )
    expect(outcome.kind).toBe('refused')
    expect(outcome.kind === 'refused' && outcome.refusedTargets).toEqual([
      'translate_to_english',
    ])
  })

  test('refuses selecting a Speech Model that is not installed', () => {
    const outcome = applyRunnableDictationPatch(
      settings(),
      { speechModelId: TRANSLATE_CAPABLE },
      availability([])
    )
    expect(outcome.kind).toBe('refused')
    expect(outcome.kind === 'refused' && outcome.refusedTargets).toEqual([
      'speech_model',
    ])
  })

  test('refuses turning Live Transcription on without the Parakeet weights', () => {
    const outcome = applyRunnableDictationPatch(
      settings({ speechModelId: PARAKEET }),
      { streamMode: true },
      availability([])
    )
    // The selection is unrunnable too, so both refusals are reported.
    expect(outcome.kind).toBe('refused')
    expect(outcome.kind === 'refused' && outcome.refusedTargets).toContain(
      'live_transcription'
    )
  })

  test('refuses turning Live Transcription on under a Speech Model that cannot stream', () => {
    const outcome = applyRunnableDictationPatch(
      settings({ speechModelId: TRANSCRIBE_ONLY }),
      { streamMode: true },
      availability([PARAKEET])
    )
    expect(outcome.kind).toBe('refused')
    expect(outcome.kind === 'refused' && outcome.refusedTargets).toEqual([
      'live_transcription',
    ])
  })
})

describe('applyRunnableDictationPatch - accepted', () => {
  test('accepts an ordinary write and says nothing', () => {
    const outcome = applyRunnableDictationPatch(
      settings(),
      { transcriptionLanguageId: 'da' },
      availability([])
    )
    expect(outcome.kind).toBe('accepted')
    expect(outcome.announcements).toEqual([])
    expect(
      outcome.kind === 'accepted' && outcome.settings.transcriptionLanguageId
    ).toBe('da')
  })

  /** Two individually valid writes, an invalid result, and the second one heals the first. */
  test('switching to a Speech Model that cannot translate turns Translate off and announces it', () => {
    const outcome = applyRunnableDictationPatch(
      settings({
        speechModelId: TRANSLATE_CAPABLE,
        transcriptionLanguageId: 'da',
        translateToEnglish: true,
      }),
      { speechModelId: TRANSCRIBE_ONLY },
      availability([TRANSLATE_CAPABLE])
    )
    expect(outcome.kind).toBe('accepted')
    expect(outcome.kind === 'accepted' && outcome.settings).toMatchObject({
      speechModelId: TRANSCRIBE_ONLY,
      translateToEnglish: false,
    })
    expect(outcome.announcements.map((n) => n.target)).toEqual([
      'translate_to_english',
    ])
  })

  test('switching to a Speech Model that cannot stream turns Live Transcription off and announces it', () => {
    const outcome = applyRunnableDictationPatch(
      settings({
        speechModelId: PARAKEET,
        streamMode: true,
      }),
      { speechModelId: TRANSCRIBE_ONLY },
      availability([PARAKEET])
    )
    expect(outcome.kind === 'accepted' && outcome.settings.streamMode).toBe(
      false
    )
    expect(outcome.announcements.map((n) => n.target)).toEqual([
      'live_transcription',
    ])
  })

  test('turning Translate off is never refused', () => {
    const outcome = applyRunnableDictationPatch(
      settings({
        speechModelId: TRANSCRIBE_ONLY,
        translateToEnglish: true,
        transcriptionLanguageId: 'da',
      }),
      { translateToEnglish: false },
      availability([])
    )
    expect(outcome.kind).toBe('accepted')
    expect(outcome.announcements).toEqual([])
  })

  test('turning Live Transcription off is never refused', () => {
    const outcome = applyRunnableDictationPatch(
      settings({ speechModelId: PARAKEET, streamMode: true }),
      { streamMode: false },
      availability([])
    )
    expect(outcome.kind).toBe('accepted')
  })

  test('turning Live Transcription on with Parakeet selected is allowed', () => {
    const outcome = applyRunnableDictationPatch(
      settings({ speechModelId: PARAKEET }),
      { streamMode: true },
      availability([PARAKEET])
    )
    expect(outcome.kind).toBe('accepted')
    expect(outcome.kind === 'accepted' && outcome.settings.streamMode).toBe(
      true
    )
  })
})

describe('isRunnableDictationSettings', () => {
  test('is true for a runnable object', () => {
    expect(
      isRunnableDictationSettings(
        settings({
          speechModelId: TRANSLATE_CAPABLE,
          transcriptionLanguageId: 'da',
          translateToEnglish: true,
        }),
        availability([TRANSLATE_CAPABLE])
      )
    ).toBe(true)
  })

  /**
   * The gap the ticket names: each field of the patch is individually valid, and the
   * object it produces is not.
   */
  test('is false when Translate is on with a Speech Model that cannot translate', () => {
    expect(
      isRunnableDictationSettings(
        settings({
          speechModelId: TRANSCRIBE_ONLY,
          transcriptionLanguageId: 'da',
          translateToEnglish: true,
        }),
        availability([])
      )
    ).toBe(false)
  })

  test('is false when Live Transcription is on without the Parakeet weights', () => {
    expect(
      isRunnableDictationSettings(
        settings({ speechModelId: PARAKEET, streamMode: true }),
        availability([])
      )
    ).toBe(false)
  })
})

describe('healFileTranscriptionSettings', () => {
  function file(
    overrides: Partial<FileTranscriptionSettings> = {}
  ): FileTranscriptionSettings {
    return {
      speechModelId: DEFAULT_MODEL_ID,
      transcriptionLanguageId: 'auto',
      translateToEnglish: false,
      ...overrides,
    }
  }
  function context(
    overrides: Partial<FileTranscriptionHealContext> = {}
  ): FileTranscriptionHealContext {
    return {
      dictationSpeechModelId: DEFAULT_MODEL_ID,
      translateDefaultLanguageId: 'auto',
      ...overrides,
    }
  }

  test('leaves runnable settings untouched and silent', () => {
    const input = file({
      speechModelId: TRANSLATE_CAPABLE,
      transcriptionLanguageId: 'da',
      translateToEnglish: true,
    })
    const result = healFileTranscriptionSettings(
      input,
      context(),
      availability([TRANSLATE_CAPABLE])
    )
    expect(result).toEqual({
      settings: input,
      announcements: [],
      unchanged: true,
    })
  })

  test("goes empty with the Dictation's when no Speech Model is left, and says so", () => {
    const result = healFileTranscriptionSettings(
      file({ speechModelId: HVISKE }),
      context({ dictationSpeechModelId: null }),
      exactly([])
    )
    expect(result.settings.speechModelId).toBeNull()
    expect(result.announcements).toEqual([
      {
        target: 'speech_model',
        reason: 'speech_model_not_installed',
        message: `File transcription has no Speech Model because the ${getSpeechModel(HVISKE)!.label} weights are no longer installed, and no other Speech Model is. Choose one on the Models page.`,
      },
    ])
  })

  test("an empty selection follows the Dictation's back, quietly", () => {
    const result = healFileTranscriptionSettings(
      file({ speechModelId: null }),
      context({ dictationSpeechModelId: HVISKE }),
      exactly([HVISKE])
    )
    expect(result.settings.speechModelId).toBe(HVISKE)
    expect(result.announcements).toEqual([])
  })

  test('selecting nothing for files is refused', () => {
    expect(
      applyFileTranscriptionSettingsPatch(
        file(),
        { speechModelId: null },
        context(),
        availability([])
      ).kind
    ).toBe('refused')
  })

  test("falls back to the Dictation's Speech Model, not the default, and says so", () => {
    const input = file({ speechModelId: TRANSLATE_CAPABLE })
    const result = healFileTranscriptionSettings(
      input,
      context({ dictationSpeechModelId: PARAKEET }),
      availability([PARAKEET])
    )
    expect(result.settings.speechModelId).toBe(PARAKEET)
    expect(result.unchanged).toBe(false)
    expect(result.announcements).toEqual([
      {
        target: 'speech_model',
        reason: 'speech_model_not_installed',
        message: `File transcription switched to ${getSpeechModel(PARAKEET)?.label} because the ${getSpeechModel(TRANSLATE_CAPABLE)?.label} weights are no longer installed.`,
      },
    ])
    expect(input.speechModelId).toBe(TRANSLATE_CAPABLE)
  })

  test('an unknown Speech Model id falls back the same way', () => {
    const result = healFileTranscriptionSettings(
      file({ speechModelId: 'retired-model' }),
      context(),
      availability([])
    )
    expect(result.settings.speechModelId).toBe(DEFAULT_MODEL_ID)
    expect(result.announcements.map((n) => n.reason)).toEqual([
      'speech_model_not_installed',
    ])
  })

  test('turns Translate off for turbo and says so', () => {
    const result = healFileTranscriptionSettings(
      file({
        speechModelId: TRANSCRIBE_ONLY,
        transcriptionLanguageId: 'da',
        translateToEnglish: true,
      }),
      context(),
      availability([])
    )
    expect(result.settings.translateToEnglish).toBe(false)
    expect(result.announcements).toEqual([
      {
        target: 'translate_to_english',
        reason: 'model_cannot_translate',
        message: `Translate to English for files turned off because ${getSpeechModel(TRANSCRIBE_ONLY)?.label} cannot translate.`,
      },
    ])
  })

  test('a fallback to a Speech Model that cannot translate turns Translate off too', () => {
    const result = healFileTranscriptionSettings(
      file({
        speechModelId: TRANSLATE_CAPABLE,
        transcriptionLanguageId: 'da',
        translateToEnglish: true,
      }),
      context(),
      availability([])
    )
    expect(result.settings).toEqual(
      file({ transcriptionLanguageId: 'da', translateToEnglish: false })
    )
    expect(result.announcements.map((n) => n.target)).toEqual([
      'speech_model',
      'translate_to_english',
    ])
  })

  test('turns Translate off when no source language is fixed', () => {
    const result = healFileTranscriptionSettings(
      file({ speechModelId: TRANSLATE_CAPABLE, translateToEnglish: true }),
      context(),
      availability([TRANSLATE_CAPABLE])
    )
    expect(result.settings.translateToEnglish).toBe(false)
    expect(result.announcements).toEqual([
      {
        target: 'translate_to_english',
        reason: 'no_translate_source_language',
        message:
          'Translate to English for files turned off because it needs a source language rather than automatic detection.',
      },
    ])
  })

  test("the Dictation's translate default is a good enough source", () => {
    const result = healFileTranscriptionSettings(
      file({ speechModelId: TRANSLATE_CAPABLE, translateToEnglish: true }),
      context({ translateDefaultLanguageId: 'da' }),
      availability([TRANSLATE_CAPABLE])
    )
    expect(result.unchanged).toBe(true)
  })

  test('quietly coerces the language for Parakeet', () => {
    const result = healFileTranscriptionSettings(
      file({ speechModelId: PARAKEET, transcriptionLanguageId: 'da' }),
      context(),
      availability([PARAKEET])
    )
    expect(result.settings.transcriptionLanguageId).toBe('auto')
    expect(result.announcements).toEqual([])
    expect(result.unchanged).toBe(false)
  })

  test('quietly coerces a language hviske does not speak, and keeps Danish', () => {
    const coerced = healFileTranscriptionSettings(
      file({ speechModelId: HVISKE, transcriptionLanguageId: 'en' }),
      context(),
      availability([HVISKE])
    )
    expect(coerced.settings.transcriptionLanguageId).toBe('auto')
    expect(coerced.announcements).toEqual([])

    const kept = healFileTranscriptionSettings(
      file({ speechModelId: HVISKE, transcriptionLanguageId: 'da' }),
      context(),
      availability([HVISKE])
    )
    expect(kept.unchanged).toBe(true)
  })

  test('turns Translate off under hviske with its single-language reason', () => {
    const result = healFileTranscriptionSettings(
      file({
        speechModelId: HVISKE,
        transcriptionLanguageId: 'da',
        translateToEnglish: true,
      }),
      context(),
      availability([HVISKE])
    )
    expect(result.settings.translateToEnglish).toBe(false)
    expect(result.announcements.map((n) => n.reason)).toEqual([
      'model_cannot_translate',
    ])
  })

  test('readiness is the same one the heal pass asks', () => {
    expect(
      fileTranscriptionTranslateReadiness(
        file({
          speechModelId: TRANSLATE_CAPABLE,
          transcriptionLanguageId: 'da',
        }),
        context(),
        availability([TRANSLATE_CAPABLE])
      ).ready
    ).toBe(true)
    expect(
      fileTranscriptionTranslateReadiness(file(), context(), availability([]))
    ).toMatchObject({ ready: false, reason: 'model_cannot_translate' })
  })

  test('user-facing sentences have no em dashes', () => {
    const result = healFileTranscriptionSettings(
      file({ speechModelId: 'small-q5_1', translateToEnglish: true }),
      context(),
      availability([])
    )
    for (const announcement of result.announcements) {
      expect(announcement.message).not.toContain('\u2014')
    }
  })
})

describe('applyFileTranscriptionSettingsPatch', () => {
  const current: FileTranscriptionSettings = {
    speechModelId: DEFAULT_MODEL_ID,
    transcriptionLanguageId: 'da',
    translateToEnglish: false,
  }
  const context: FileTranscriptionHealContext = {
    dictationSpeechModelId: DEFAULT_MODEL_ID,
    translateDefaultLanguageId: 'auto',
  }

  test('accepts a runnable switch', () => {
    const outcome = applyFileTranscriptionSettingsPatch(
      current,
      { speechModelId: TRANSLATE_CAPABLE, translateToEnglish: true },
      context,
      availability([TRANSLATE_CAPABLE])
    )
    expect(outcome).toEqual({
      kind: 'accepted',
      settings: {
        speechModelId: TRANSLATE_CAPABLE,
        transcriptionLanguageId: 'da',
        translateToEnglish: true,
      },
      announcements: [],
    })
  })

  test('refuses a Speech Model that is not installed, rather than falling back', () => {
    const outcome = applyFileTranscriptionSettingsPatch(
      current,
      { speechModelId: TRANSLATE_CAPABLE },
      context,
      availability([])
    )
    expect(outcome.kind).toBe('refused')
    expect(outcome.kind === 'refused' && outcome.refusedTargets).toEqual([
      'speech_model',
    ])
  })

  test('refuses an unknown Speech Model id', () => {
    expect(
      applyFileTranscriptionSettingsPatch(
        current,
        { speechModelId: 'nope' },
        context,
        availability([])
      ).kind
    ).toBe('refused')
  })

  test('refuses Translate to English where it cannot run', () => {
    const outcome = applyFileTranscriptionSettingsPatch(
      current,
      { translateToEnglish: true },
      context,
      availability([])
    )
    expect(outcome.kind).toBe('refused')
    expect(outcome.kind === 'refused' && outcome.refusedTargets).toEqual([
      'translate_to_english',
    ])
  })

  test('refuses Translate to English from automatic detection with no default', () => {
    const outcome = applyFileTranscriptionSettingsPatch(
      { ...current, speechModelId: TRANSLATE_CAPABLE },
      { transcriptionLanguageId: 'auto', translateToEnglish: true },
      context,
      availability([TRANSLATE_CAPABLE])
    )
    expect(outcome.kind).toBe('refused')
  })

  test('refuses an invalid language id, and one the Speech Model cannot take', () => {
    expect(
      applyFileTranscriptionSettingsPatch(
        current,
        { transcriptionLanguageId: 'klingon' },
        context,
        availability([])
      ).kind
    ).toBe('refused')
    expect(
      applyFileTranscriptionSettingsPatch(
        current,
        { speechModelId: HVISKE, transcriptionLanguageId: 'en' },
        context,
        availability([HVISKE])
      ).kind
    ).toBe('refused')
  })

  test('switching to Parakeet coerces the language quietly', () => {
    const outcome = applyFileTranscriptionSettingsPatch(
      current,
      { speechModelId: PARAKEET },
      context,
      availability([PARAKEET])
    )
    expect(outcome).toEqual({
      kind: 'accepted',
      settings: {
        speechModelId: PARAKEET,
        transcriptionLanguageId: 'auto',
        translateToEnglish: false,
      },
      announcements: [],
    })
  })

  test('switching to a Speech Model that cannot translate turns Translate off and announces it', () => {
    const outcome = applyFileTranscriptionSettingsPatch(
      {
        ...current,
        speechModelId: TRANSLATE_CAPABLE,
        translateToEnglish: true,
      },
      { speechModelId: ENGLISH_ONLY },
      context,
      availability([TRANSLATE_CAPABLE, ENGLISH_ONLY])
    )
    expect(outcome.kind).toBe('accepted')
    expect(outcome.kind === 'accepted' && outcome.settings).toMatchObject({
      speechModelId: ENGLISH_ONLY,
      translateToEnglish: false,
    })
    expect(outcome.announcements.map((n) => n.target)).toEqual([
      'translate_to_english',
    ])
  })

  test('turning Translate off is never refused', () => {
    expect(
      applyFileTranscriptionSettingsPatch(
        { ...current, translateToEnglish: true },
        { translateToEnglish: false },
        context,
        availability([])
      ).kind
    ).toBe('accepted')
  })
})

/**
 * The update from FluidAudio to parakeet.cpp (ADR-0013): a Parakeet V3 selection whose Core ML
 * install is still on disk and whose GGUF is downloading is kept, with Live Transcription,
 * rather than switched to Large V3 Turbo as "no longer installed".
 */
describe('a selection whose update is pending', () => {
  const pending = (): DictationAvailability => ({
    ...availability([]),
    isModelUpdatePending: (id) => id === PARAKEET,
  })

  test('keeps the Speech Model and Live Transcription, and announces nothing', () => {
    const settings = {
      speechModelId: PARAKEET,
      transcriptionLanguageId: 'auto',
      translateDefaultLanguageId: 'auto',
      translateToEnglish: false,
      streamMode: true,
      addPunctuation: false,
    }
    const healed = healDictationSettings(settings, pending())
    expect(healed.unchanged).toBe(true)
    expect(healed.announcements).toEqual([])
    expect(healed.settings).toEqual(settings)
  })

  test('keeps them while readiness shows the wait, and while nothing downloads it', () => {
    const settings = {
      speechModelId: PARAKEET,
      transcriptionLanguageId: 'auto',
      translateDefaultLanguageId: 'auto',
      translateToEnglish: false,
      streamMode: true,
      addPunctuation: false,
    }
    const failed: DictationAvailability = {
      ...pending(),
      isModelUpdateNotDownloading: (id) => id === PARAKEET,
    }
    // The window is told Live Transcription is waiting...
    expect(
      getDictationReadiness(settings, failed).liveTranscription.reason
    ).toBe('speech_model_update_pending')
    // ...and the heal pass, which asks the same readiness, switches nothing off for it.
    const healed = healDictationSettings(settings, failed)
    expect(healed.unchanged).toBe(true)
    expect(healed.announcements).toEqual([])
  })

  test('without the pending update, the same settings heal as deleted weights do', () => {
    const healed = healDictationSettings(
      {
        speechModelId: PARAKEET,
        transcriptionLanguageId: 'auto',
        translateDefaultLanguageId: 'auto',
        translateToEnglish: false,
        streamMode: true,
        addPunctuation: false,
      },
      availability([])
    )
    expect(healed.settings.speechModelId).toBe(DEFAULT_MODEL_ID)
    expect(healed.announcements.map((a) => a.reason)).toContain(
      'speech_model_not_installed'
    )
  })

  test('an update nobody selected changes no selection and no switch', () => {
    const FLUID_SPEECH_PRO = 'fluid-speech-pro-q4_k'
    const unselected: DictationAvailability = {
      ...availability([TRANSLATE_CAPABLE, FLUID_SPEECH_PRO]),
      isModelUpdatePending: (id) => id === PARAKEET,
      isModelUpdateNotDownloading: (id) => id === PARAKEET,
    }
    for (const settings of [
      {
        speechModelId: TRANSLATE_CAPABLE,
        transcriptionLanguageId: 'da',
        translateDefaultLanguageId: 'auto',
        translateToEnglish: true,
        streamMode: false,
        addPunctuation: false,
      },
      {
        speechModelId: FLUID_SPEECH_PRO,
        transcriptionLanguageId: 'auto',
        translateDefaultLanguageId: 'auto',
        translateToEnglish: false,
        streamMode: true,
        addPunctuation: false,
      },
    ]) {
      const healed = healDictationSettings(settings, unselected)
      expect(healed.unchanged).toBe(true)
      expect(healed.announcements).toEqual([])
    }
    const file = healFileTranscriptionSettings(
      {
        speechModelId: TRANSLATE_CAPABLE,
        transcriptionLanguageId: 'da',
        translateToEnglish: true,
      },
      {
        dictationSpeechModelId: FLUID_SPEECH_PRO,
        translateDefaultLanguageId: 'auto',
      },
      unselected
    )
    expect(file.unchanged).toBe(true)
  })

  test('a selection whose weights are gone falls back to the default, never to the pending update', () => {
    const healed = healDictationSettings(
      {
        speechModelId: 'fluid-speech-pro-q4_k',
        transcriptionLanguageId: 'auto',
        translateDefaultLanguageId: 'auto',
        translateToEnglish: false,
        streamMode: true,
        addPunctuation: false,
      },
      pending()
    )
    expect(healed.settings.speechModelId).toBe(DEFAULT_MODEL_ID)
    expect(healed.settings.streamMode).toBe(false)
  })

  test('cannot be chosen anew, but a write that keeps it is accepted', () => {
    const current = {
      speechModelId: TRANSCRIBE_ONLY,
      transcriptionLanguageId: 'auto',
      translateDefaultLanguageId: 'auto',
      translateToEnglish: false,
      streamMode: false,
      addPunctuation: false,
    }
    expect(
      applyRunnableDictationPatch(
        current,
        { speechModelId: PARAKEET },
        pending()
      )
    ).toEqual({
      kind: 'refused',
      refusedTargets: ['speech_model'],
      announcements: [],
    })
    const kept = applyRunnableDictationPatch(
      { ...current, speechModelId: PARAKEET },
      { speechModelId: PARAKEET, transcriptionLanguageId: 'auto' },
      pending()
    )
    expect(kept.kind).toBe('accepted')
    // File Transcription refuses it too: its weights are not installed.
    expect(
      applyFileTranscriptionSettingsPatch(
        {
          speechModelId: TRANSCRIBE_ONLY,
          transcriptionLanguageId: 'auto',
          translateToEnglish: false,
        },
        { speechModelId: PARAKEET },
        {
          dictationSpeechModelId: TRANSCRIBE_ONLY,
          translateDefaultLanguageId: 'auto',
        },
        pending()
      ).kind
    ).toBe('refused')
  })

  test("keeps the File Transcription's selection too", () => {
    const healed = healFileTranscriptionSettings(
      {
        speechModelId: PARAKEET,
        transcriptionLanguageId: 'auto',
        translateToEnglish: false,
      },
      {
        dictationSpeechModelId: DEFAULT_MODEL_ID,
        translateDefaultLanguageId: 'auto',
      },
      pending()
    )
    expect(healed.unchanged).toBe(true)
    expect(healed.settings.speechModelId).toBe(PARAKEET)
  })
})

/**
 * Cohere Transcribe speaks 14 languages and not Danish (ADR-0014). A language it does not
 * speak is corrected to automatic detection quietly, as a single-language Speech Model's is,
 * and an explicit write of one is refused.
 */
describe('a Speech Model that limits the Transcription Language', () => {
  test('the heal pass coerces Danish under Cohere Transcribe to auto, quietly', () => {
    const result = healDictationSettings(
      settings({ speechModelId: COHERE, transcriptionLanguageId: 'da' }),
      availability([COHERE])
    )
    expect(result.settings.speechModelId).toBe(COHERE)
    expect(result.settings.transcriptionLanguageId).toBe('auto')
    expect(result.announcements).toEqual([])
  })

  test('the heal pass keeps a language Cohere Transcribe speaks', () => {
    const result = healDictationSettings(
      settings({ speechModelId: COHERE, transcriptionLanguageId: 'es' }),
      availability([COHERE])
    )
    expect(result.settings.transcriptionLanguageId).toBe('es')
  })

  test('selecting Cohere Transcribe with Danish set switches the language to auto', () => {
    const current = settings({ transcriptionLanguageId: 'da' })
    const patch = speechModelSelectionPatch(current, COHERE)
    expect(patch).toEqual({
      speechModelId: COHERE,
      transcriptionLanguageId: 'auto',
    })
    const outcome = applyRunnableDictationPatch(
      current,
      patch,
      availability([COHERE])
    )
    expect(outcome.kind).toBe('accepted')
    expect(outcome.kind === 'accepted' && outcome.settings).toMatchObject({
      speechModelId: COHERE,
      transcriptionLanguageId: 'auto',
    })
  })

  test('selecting Cohere Transcribe alone with Danish set is healed to auto, not refused', () => {
    const outcome = applyRunnableDictationPatch(
      settings({ transcriptionLanguageId: 'da' }),
      { speechModelId: COHERE },
      availability([COHERE])
    )
    expect(outcome.kind).toBe('accepted')
    expect(
      outcome.kind === 'accepted' && outcome.settings.transcriptionLanguageId
    ).toBe('auto')
  })

  test('refuses writing Danish under Cohere Transcribe, filed under the Speech Model', () => {
    const outcome = applyRunnableDictationPatch(
      settings({ speechModelId: COHERE }),
      { transcriptionLanguageId: 'da' },
      availability([COHERE])
    )
    expect(outcome.kind).toBe('refused')
    expect(outcome.kind === 'refused' && outcome.refusedTargets).toEqual([
      'speech_model',
    ])
  })

  test('accepts writing a language Cohere Transcribe speaks, and auto', () => {
    for (const transcriptionLanguageId of ['de', 'auto']) {
      const outcome = applyRunnableDictationPatch(
        settings({ speechModelId: COHERE, transcriptionLanguageId: 'es' }),
        { transcriptionLanguageId },
        availability([COHERE])
      )
      expect(outcome.kind).toBe('accepted')
    }
  })

  test('File Transcription coerces Danish under Cohere Transcribe to auto, and refuses writing it', () => {
    const healed = healFileTranscriptionSettings(
      {
        speechModelId: COHERE,
        transcriptionLanguageId: 'da',
        translateToEnglish: false,
      },
      {
        dictationSpeechModelId: DEFAULT_MODEL_ID,
        translateDefaultLanguageId: 'auto',
      },
      availability([COHERE])
    )
    expect(healed.settings.transcriptionLanguageId).toBe('auto')
    const outcome = applyFileTranscriptionSettingsPatch(
      {
        speechModelId: COHERE,
        transcriptionLanguageId: 'auto',
        translateToEnglish: false,
      },
      { transcriptionLanguageId: 'da' },
      {
        dictationSpeechModelId: DEFAULT_MODEL_ID,
        translateDefaultLanguageId: 'auto',
      },
      availability([COHERE])
    )
    expect(outcome.kind).toBe('refused')
  })
})
