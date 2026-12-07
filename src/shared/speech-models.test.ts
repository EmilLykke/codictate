import { describe, expect, it } from 'bun:test'
import {
  BROWSABLE_SPEECH_MODELS,
  CURATED_SPEECH_MODELS,
  DEFAULT_MODEL_ID,
  EKKO_ENGINE_ID,
  DEFAULT_STREAM_CAPABLE_MODEL_ID,
  PARAKEET_ENGINE_ID,
  RECOMMENDED_DANISH_SPEECH_MODEL_ID,
  RECOMMENDED_MULTILINGUAL_SPEECH_MODEL_ID,
  SPEECH_MODELS,
  STREAM_CAPABLE_SPEECH_MODEL_IDS,
  compareBrowseOrder,
  getSpeechModel,
  pinnedTranscriptionLanguageId,
  singleFileModelDownloadUrl,
  speechModelOfferedOn,
  speechModelTimesEachWord,
} from './speech-models'

/**
 * The two Parakeet Speech Models (ADR-0013): NVIDIA's Parakeet V3 under the id it always had,
 * so stored selections keep working, and FluidVoice's Fluid Speech Pro, macOS only for now.
 * On macOS both download one GGUF from their own Mirror at a pinned commit with a sha256.
 */
describe('the Parakeet Speech Models', () => {
  const parakeet = getSpeechModel('parakeet-tdt-0.6b-v3')!
  const fluid = getSpeechModel('fluid-speech-pro-q4_k')!

  it('are the only two on the Parakeet Speech Engine', () => {
    expect(
      SPEECH_MODELS.filter((m) => m.engine === PARAKEET_ENGINE_ID).map(
        (m) => m.id
      )
    ).toEqual(['parakeet-tdt-0.6b-v3', 'fluid-speech-pro-q4_k'])
    expect(PARAKEET_ENGINE_ID).toBe('parakeet')
  })

  it('name NVIDIA\'s original "Parakeet V3" and FluidVoice\'s fine-tune apart', () => {
    expect(parakeet.label).toBe('Parakeet V3')
    expect(parakeet.description).toContain('NVIDIA')
    expect(fluid.label).toBe('Fluid Speech Pro')
    expect(fluid.description).toContain("FluidVoice's Parakeet fine-tune")
    for (const model of [parakeet, fluid]) {
      // User-facing copy: no em dashes.
      expect(model.description).not.toContain('\u2014')
    }
  })

  it('download their pinned GGUFs from their Mirrors', () => {
    expect(singleFileModelDownloadUrl(parakeet)).toBe(
      'https://huggingface.co/emillykkegrann/parakeet-tdt-0.6b-v3-GGUF/resolve/d1e2ec131332baa54db03d7ced1bf6c633210c39/parakeet-tdt-0.6b-v3-q4_k.gguf'
    )
    expect(parakeet.sha256).toBe(
      '993d73feb4206dadda865ab25bd64b50c48dc4d013c3bf6126a721f28b1d5ee8'
    )
    expect(singleFileModelDownloadUrl(fluid)).toBe(
      'https://huggingface.co/emillykkegrann/fluid-speech-pro-GGUF/resolve/c59a820aaa793c7ef5d65b2d80f64d941c6f6f51/fluid-speech-pro-q4_k.gguf'
    )
    expect(fluid.sha256).toBe(
      'b903c2e271de38a7275561ec782bf653a846eb6f4b06c5f6aa437958c50d2fae'
    )
  })

  it('have the same capabilities: Batch and Live, 25 languages, no Translate', () => {
    for (const model of [parakeet, fluid]) {
      expect(model.modeSupport).toBe('both')
      expect(model.curated).toBe(true)
      expect(model.translationSupport).toBe(false)
      expect(model.supportedTranscriptionLanguageIds).toHaveLength(25)
    }
    expect(STREAM_CAPABLE_SPEECH_MODEL_IDS).toEqual([
      'parakeet-tdt-0.6b-v3',
      'fluid-speech-pro-q4_k',
    ])
  })

  it('offer Fluid Speech Pro on macOS only, and Parakeet V3 everywhere', () => {
    expect(speechModelOfferedOn(fluid, 'macos')).toBe(true)
    expect(speechModelOfferedOn(fluid, 'windows')).toBe(false)
    expect(speechModelOfferedOn(parakeet, 'macos')).toBe(true)
    expect(speechModelOfferedOn(parakeet, 'windows')).toBe(true)
    // So Live Transcription offers a download that exists on both platforms.
    expect(DEFAULT_STREAM_CAPABLE_MODEL_ID).toBe('parakeet-tdt-0.6b-v3')
  })

  it('recommend Fluid Speech Pro for multilingual, without making it the default', () => {
    expect(RECOMMENDED_MULTILINGUAL_SPEECH_MODEL_ID).toBe(
      'fluid-speech-pro-q4_k'
    )
    expect(DEFAULT_MODEL_ID).toBe('large-v3-turbo-q5_0')
  })
})

/**
 * The browse modal lists best first: Whisper by family (large-v3 down to tiny), a size's
 * multilingual entries before its `.en` ones, full precision before q8 before q5; then the
 * Danish-only models by accuracy: Edda, ekko, hviske.
 */
describe('BROWSABLE_SPEECH_MODELS', () => {
  it('lists the best models first', () => {
    expect(BROWSABLE_SPEECH_MODELS.map((m) => m.id)).toEqual([
      'large-v3',
      'large-v3-q5_0',
      'large-v3-turbo',
      'large-v3-turbo-q8_0',
      'large-v2',
      'large-v2-q8_0',
      'large-v2-q5_0',
      'large-v1',
      'medium',
      'medium-q8_0',
      'medium-q5_0',
      'medium.en',
      'medium.en-q8_0',
      'small',
      'small-q8_0',
      'small.en',
      'small.en-q8_0',
      'base',
      'base-q8_0',
      'base-q5_1',
      'base.en',
      'base.en-q8_0',
      'base.en-q5_1',
      'tiny',
      'tiny-q8_0',
      'tiny-q5_1',
      'tiny.en',
      'tiny.en-q8_0',
      'tiny.en-q5_1',
      'edda-v0.2-f16',
      'edda-v0.2-q8_0',
      'edda-v0.2-q5_0',
      'ekko-v1-tiny-q5_0',
      'hviske-v5-tiny-f16',
      'hviske-v5-tiny-q8_0',
      'hviske-v5-tiny-q6_k',
      'hviske-v5-tiny-q5_0',
      'hviske-v5-tiny-q4_k',
    ])
  })

  it('leaves the catalog order of SPEECH_MODELS alone', () => {
    expect(SPEECH_MODELS[0].id).toBe('parakeet-tdt-0.6b-v3')
    expect(SPEECH_MODELS.findIndex((m) => m.id === 'tiny')).toBeLessThan(
      SPEECH_MODELS.findIndex((m) => m.id === 'large-v3')
    )
  })
})

/**
 * The browse modal marks one Speech Model "Recommended for Danish" (#86, #99): Edda q5_0,
 * the most accurate Danish model at the smallest Edda size. It is a marker only, so the
 * model stays out of the curated list and the bundled default does not move.
 */
describe('RECOMMENDED_DANISH_SPEECH_MODEL_ID', () => {
  it('is Edda q5_0', () => {
    expect(RECOMMENDED_DANISH_SPEECH_MODEL_ID).toBe('edda-v0.2-q5_0')
  })

  it('names a browsable, uncurated, Danish-only model', () => {
    const model = getSpeechModel(RECOMMENDED_DANISH_SPEECH_MODEL_ID)
    expect(model?.curated).toBeUndefined()
    expect(model?.supportedTranscriptionLanguageIds).toEqual(['da'])
    expect(
      BROWSABLE_SPEECH_MODELS.some(
        (m) => m.id === RECOMMENDED_DANISH_SPEECH_MODEL_ID
      )
    ).toBe(true)
  })

  it('says why in the description', () => {
    expect(
      getSpeechModel(RECOMMENDED_DANISH_SPEECH_MODEL_ID)?.description
    ).toBe(
      'Danish model · Danish only, most accurate Danish model, Q5 quantized, smallest and fastest, 7.5 WER'
    )
  })

  it('leaves the bundled default alone', () => {
    expect(DEFAULT_MODEL_ID).toBe('large-v3-turbo-q5_0')
  })
})

/**
 * ekko-v1-tiny (#103, #105): in the catalog and in the browse modal, between Edda and hviske.
 */
describe('the ekko catalog entry', () => {
  const EKKO = 'ekko-v1-tiny-q5_0'

  it('is an ekko Speech Model', () => {
    const model = getSpeechModel(EKKO)
    expect(model?.engine).toBe(EKKO_ENGINE_ID)
    expect(model?.artifactName).toBe('ekko-v1-tiny-q5_0.gguf')
    expect(model?.modeSupport).toBe('normal')
    expect(model?.label).toBe('Ekko V1 Tiny Q5')
    expect(model?.description).toBe(
      'Danish model · Danish only, fastest Danish model, adds punctuation, 9.9 WER'
    )
  })

  it('comes right after Edda in the catalog', () => {
    const ids = SPEECH_MODELS.map((m) => m.id)
    expect(ids.indexOf(EKKO)).toBe(ids.indexOf('edda-v0.2-q5_0') + 1)
  })

  it('sorts between Edda q5_0 and hviske f16, best first', () => {
    const danish = ['hviske-v5-tiny-f16', EKKO, 'edda-v0.2-q5_0'].map((id) =>
      getSpeechModel(id)!
    )
    expect(danish.sort(compareBrowseOrder).map((m) => m.id)).toEqual([
      'edda-v0.2-q5_0',
      EKKO,
      'hviske-v5-tiny-f16',
    ])
  })

  it('is not curated', () => {
    expect(getSpeechModel(EKKO)?.curated).toBeUndefined()
    expect(CURATED_SPEECH_MODELS.some((m) => m.id === EKKO)).toBe(false)
  })

  it('is pinned to Danish', () => {
    expect(getSpeechModel(EKKO)?.supportedTranscriptionLanguageIds).toEqual([
      'da',
    ])
    expect(pinnedTranscriptionLanguageId(EKKO)).toBe('da')
  })

  it('cannot translate', () => {
    expect(getSpeechModel(EKKO)?.translationSupport).toBe(false)
  })

  it('downloads the pinned GGUF from the ekko-v1-tiny Mirror commit', () => {
    const model = getSpeechModel(EKKO)!
    expect(model.sha256).toBe(
      'f5380485d80d552ae46313185126d7ade54b2e7360cb0d15b91f1ab26ced7791'
    )
    expect(singleFileModelDownloadUrl(model)).toBe(
      'https://huggingface.co/emillykkegrann/ekko-v1-tiny-GGUF/resolve/d60b91ae714fdccf4ecd7a9f22a06b349c87ffc1/ekko-v1-tiny-q5_0.gguf'
    )
  })

  it('counts ekko-pnc in its download size, and its measured peak RAM', () => {
    const model = getSpeechModel(EKKO)!
    expect(model.downloadSizeMB).toBe(152)
    expect(model.peakRamMB).toBe(300)
  })

  it('is in the browse modal', () => {
    expect(BROWSABLE_SPEECH_MODELS.map((m) => m.id)).toContain(EKKO)
  })
})

/**
 * Whether a File Transcription's Timed Transcript times each word, so short Captions follow
 * the speech, or only whole parts, inside which word times are estimated.
 */
describe('speechModelTimesEachWord', () => {
  it('hviske and ekko time each word on both platforms', () => {
    for (const platform of ['macos', 'windows'] as const) {
      expect(speechModelTimesEachWord('hviske-v5-tiny-q5_0', platform)).toBe(
        true
      )
      expect(speechModelTimesEachWord('ekko-v1-tiny-q5_0', platform)).toBe(true)
    }
  })

  it('Parakeet times each word on macOS, and only sentences on Windows', () => {
    expect(speechModelTimesEachWord('parakeet-tdt-0.6b-v3', 'macos')).toBe(true)
    expect(speechModelTimesEachWord('fluid-speech-pro-q4_k', 'macos')).toBe(
      true
    )
    expect(speechModelTimesEachWord('parakeet-tdt-0.6b-v3', 'windows')).toBe(
      false
    )
  })

  it('Whisper Speech Models time only parts, or nothing', () => {
    expect(speechModelTimesEachWord('large-v3-turbo-q5_0', 'macos')).toBe(false)
    expect(speechModelTimesEachWord('edda-v0.2-q5_0', 'macos')).toBe(false)
    expect(speechModelTimesEachWord('no-such-model', 'macos')).toBe(false)
  })
})
