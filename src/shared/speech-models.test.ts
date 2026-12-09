import { describe, expect, it } from 'bun:test'
import {
  BROWSABLE_SPEECH_MODELS,
  COHERE_ENGINE_ID,
  CURATED_SPEECH_MODELS,
  DEFAULT_MODEL_ID,
  EKKO_ENGINE_ID,
  DEFAULT_STREAM_CAPABLE_MODEL_ID,
  PARAKEET_ENGINE_ID,
  RECOMMENDED_DANISH_SPEECH_MODEL_ID,
  RECOMMENDED_MULTILINGUAL_SPEECH_MODEL_ID,
  SPEECH_MODELS,
  STREAM_CAPABLE_SPEECH_MODEL_IDS,
  browsableSpeechModelsOn,
  coerceTranscriptionLanguageIdForModel,
  compareBrowseOrder,
  crispasrBackendForSpeechModel,
  getSpeechModel,
  pinnedTranscriptionLanguageId,
  singleFileModelDownloadUrl,
  speechModelLimitsTranscriptionLanguages,
  speechModelMakesTimedTranscript,
  speechModelOfferedOn,
  speechModelTimesEachWord,
  supportsStreamMode,
  transcriptionLanguageAllowedForModel,
  transcriptionLanguageOptionsForModel,
} from './speech-models'
import { TRANSCRIPTION_LANGUAGE_OPTIONS } from './transcription-languages'

/**
 * No Speech Model ships with the app (ADR-0015): the default, Large V3 Turbo q5, is downloaded
 * like the other stock Whisper weights, from whisper.cpp's repo at the pinned commit, checked
 * against its sha256.
 */
describe('the default Speech Model', () => {
  it('is Large V3 Turbo q5, curated and offered everywhere', () => {
    const model = getSpeechModel(DEFAULT_MODEL_ID)
    expect(DEFAULT_MODEL_ID).toBe('large-v3-turbo-q5_0')
    expect(model?.curated).toBe(true)
    expect(model?.platforms).toBeUndefined()
  })

  it('downloads from a pinned whisper.cpp commit with a sha256', () => {
    const model = getSpeechModel(DEFAULT_MODEL_ID)!
    expect(singleFileModelDownloadUrl(model)).toBe(
      'https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-large-v3-turbo-q5_0.bin'
    )
    expect(model.sha256).toBe(
      '394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2'
    )
  })

  it('no catalog entry says it ships with the app', () => {
    for (const model of SPEECH_MODELS) {
      expect(Object.keys(model)).not.toContain('bundled')
    }
  })
})

/**
 * The two Parakeet Speech Models (ADR-0013): NVIDIA's Parakeet V3 under the id it always had,
 * so stored selections keep working, and FluidVoice's Fluid Speech Pro, macOS only for now.
 * On macOS both download one GGUF from their own Mirror at a pinned commit with a sha256.
 */
describe('the Parakeet Speech Models', () => {
  const parakeet = getSpeechModel('parakeet-tdt-0.6b-v3')!
  const fluid = getSpeechModel('fluid-speech-pro-q4_k')!

  it('are the only two curated on the Parakeet Speech Engine', () => {
    expect(
      SPEECH_MODELS.filter(
        (m) => m.engine === PARAKEET_ENGINE_ID && m.curated
      ).map((m) => m.id)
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
    expect(STREAM_CAPABLE_SPEECH_MODEL_IDS).toEqual(
      SPEECH_MODELS.filter((m) => m.engine === PARAKEET_ENGINE_ID).map(
        (m) => m.id
      )
    )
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
 * The browse-only Parakeet Quantizations (macOS): the rest of parakeet.cpp's Parakeet V3 GGUFs
 * and FluidVoice's Fluid Speech Pro GGUFs, downloaded from upstream at a pinned commit with a
 * sha256, no Mirror (ADR-0014's reasoning). Each installs under its Model ID.
 */
describe('the browse-only Parakeet Quantizations', () => {
  const extra = SPEECH_MODELS.filter(
    (m) => m.engine === PARAKEET_ENGINE_ID && !m.curated
  )

  it('are every other Quantization of the two models', () => {
    expect(extra.map((m) => m.id)).toEqual([
      'parakeet-tdt-0.6b-v3-f16',
      'parakeet-tdt-0.6b-v3-q8_0',
      'parakeet-tdt-0.6b-v3-q6_k',
      'parakeet-tdt-0.6b-v3-q5_k',
      'fluid-speech-pro-f32',
      'fluid-speech-pro-q8_0',
    ])
  })

  it('are macOS only, browse-only, and can do what the curated ones can', () => {
    const browsable = BROWSABLE_SPEECH_MODELS.map((m) => m.id)
    for (const model of extra) {
      expect(model.platforms).toEqual(['macos'])
      expect(browsable).toContain(model.id)
      expect(model.modeSupport).toBe('both')
      expect(model.translationSupport).toBe(false)
      expect(model.supportedTranscriptionLanguageIds).toHaveLength(25)
      expect(model.artifactName).toBe(`${model.id}.gguf`)
      expect(model.sha256).toMatch(/^[0-9a-f]{64}$/)
      expect(model.description).not.toContain('\u2014')
    }
    const windows = browsableSpeechModelsOn('windows').map((m) => m.id)
    const macos = browsableSpeechModelsOn('macos').map((m) => m.id)
    for (const model of extra) {
      expect(windows).not.toContain(model.id)
      expect(macos).toContain(model.id)
    }
    expect(windows).toContain('large-v3')
    // The curated pair stays out of the modal: it has its own Settings section.
    expect(browsable).not.toContain('parakeet-tdt-0.6b-v3')
    expect(browsable).not.toContain('fluid-speech-pro-q4_k')
  })

  it('label Fluid Speech Pro by its own name and credit FluidVoice', () => {
    for (const model of extra) {
      if (model.id.startsWith('fluid-speech-pro')) {
        expect(model.label.startsWith('Fluid Speech Pro ')).toBe(true)
        expect(model.description).toContain("FluidVoice's Parakeet fine-tune")
      } else {
        expect(model.label.startsWith('Parakeet V3 ')).toBe(true)
        expect(model.description).toContain('NVIDIA')
      }
    }
    const labels = SPEECH_MODELS.filter(
      (m) => m.engine === PARAKEET_ENGINE_ID
    ).map((m) => m.label)
    expect(new Set(labels).size).toBe(labels.length)
  })

  it("download Parakeet V3's from parakeet.cpp's repo under its own file name", () => {
    const q8 = getSpeechModel('parakeet-tdt-0.6b-v3-q8_0')!
    expect(singleFileModelDownloadUrl(q8)).toBe(
      'https://huggingface.co/mudler/parakeet-cpp-gguf/resolve/07a08a3a405d20c5434b9a1442f6e6cf571f57ad/tdt-0.6b-v3-q8_0.gguf'
    )
    expect(q8.artifactName).toBe('parakeet-tdt-0.6b-v3-q8_0.gguf')
    expect(q8.sha256).toBe(
      '4d69a4a6683f4f2d952bad794c1357ca6eb628027695b4699c5a9ad4cd07d757'
    )
  })

  it("download Fluid Speech Pro's from FluidVoice's repo", () => {
    const q8 = getSpeechModel('fluid-speech-pro-q8_0')!
    expect(singleFileModelDownloadUrl(q8)).toBe(
      'https://huggingface.co/FluidVoice-Labs/fluid-speech-pro-gguf/resolve/fee970d9ac83f6d236632d39b67cbec12f5a9020/fluid-speech-pro-q8_0.gguf'
    )
    expect(q8.sha256).toBe(
      '1b9c613fe3b058895885105e696c203a1a0b47c37eace80d18b51e20dcdc5ffd'
    )
  })
})

/**
 * The browse modal lists best first: Whisper by family (large-v3 down to tiny), a size's
 * multilingual entries before its `.en` ones, full precision before q8 before q5; then the
 * non-curated Parakeet Quantizations, Fluid Speech Pro before Parakeet V3; then Cohere
 * Transcribe's non-curated Quantizations, Transcribe 2 before Nano; then the Danish-only models
 * by accuracy: Edda, ekko, hviske.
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
      'fluid-speech-pro-f32',
      'fluid-speech-pro-q8_0',
      'parakeet-tdt-0.6b-v3-f16',
      'parakeet-tdt-0.6b-v3-q8_0',
      'parakeet-tdt-0.6b-v3-q6_k',
      'parakeet-tdt-0.6b-v3-q5_k',
      'cohere-transcribe-2-f16',
      'cohere-transcribe-2-q8_0',
      'cohere-transcribe-2-q6_k',
      'cohere-transcribe-2-q5_k',
      'cohere-transcribe-2-q5_0',
      'cohere-transcribe-2-q4_k-down-q5_k',
      'cohere-transcribe-2-nano-f16',
      'cohere-transcribe-2-nano-q6_k',
      'cohere-transcribe-2-nano-q5_k',
      'cohere-transcribe-2-nano-q5_0',
      'cohere-transcribe-2-nano-q4_k',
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
 * model stays out of the curated list and the default does not move.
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

  it('leaves the default alone', () => {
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

/**
 * Cohere Transcribe (ADR-0014, codictate#118): 13 Speech Models on crispasr's `cohere_v2`,
 * downloaded from the upstream GGUF repos at a pinned commit, with no Mirror.
 */
describe('the Cohere Transcribe Speech Models', () => {
  const cohere = SPEECH_MODELS.filter((m) => m.engine === COHERE_ENGINE_ID)
  const NANO_Q8 = 'cohere-transcribe-2-nano-q8_0'
  const FULL_Q4 = 'cohere-transcribe-2-q4_k'

  it('are every upstream Quantization, Model ID = file name', () => {
    expect(COHERE_ENGINE_ID).toBe('cohere')
    expect(cohere.map((m) => m.id)).toEqual([
      'cohere-transcribe-2-nano-f16',
      'cohere-transcribe-2-nano-q8_0',
      'cohere-transcribe-2-nano-q6_k',
      'cohere-transcribe-2-nano-q5_k',
      'cohere-transcribe-2-nano-q5_0',
      'cohere-transcribe-2-nano-q4_k',
      'cohere-transcribe-2-f16',
      'cohere-transcribe-2-q8_0',
      'cohere-transcribe-2-q6_k',
      'cohere-transcribe-2-q5_k',
      'cohere-transcribe-2-q5_0',
      'cohere-transcribe-2-q4_k-down-q5_k',
      'cohere-transcribe-2-q4_k',
    ])
    for (const model of cohere) {
      expect(model.artifactName).toBe(`${model.id}.gguf`)
      expect(model.sha256).toMatch(/^[0-9a-f]{64}$/)
      expect(model.label.startsWith('Cohere Transcribe 2 ')).toBe(true)
      // The glossary avoids bare "Cohere", and user-facing copy has no em dashes.
      expect(model.description.startsWith('Cohere Transcribe · ')).toBe(true)
      expect(model.description).not.toContain('\u2014')
    }
    expect(new Set(cohere.map((m) => m.label)).size).toBe(cohere.length)
  })

  it('curates Nano q8_0 and Transcribe 2 q4_k, and browses the rest', () => {
    expect(cohere.filter((m) => m.curated).map((m) => m.id)).toEqual([
      NANO_Q8,
      FULL_Q4,
    ])
    const browsable = BROWSABLE_SPEECH_MODELS.map((m) => m.id)
    for (const model of cohere) {
      expect(browsable.includes(model.id)).toBe(!model.curated)
    }
  })

  it('download from the pinned upstream commits', () => {
    expect(singleFileModelDownloadUrl(getSpeechModel(NANO_Q8)!)).toBe(
      'https://huggingface.co/cstr/cohere-transcribe-2.0-nano-GGUF/resolve/9a191d6b52e9f34aeb69411cb801c0ec4931f857/cohere-transcribe-2-nano-q8_0.gguf'
    )
    expect(getSpeechModel(NANO_Q8)!.sha256).toBe(
      '190d17c4cc5eb57cea55d4b8dae41ec1c033c6f7e8a7bd1efcd526d0cc4e9037'
    )
    expect(singleFileModelDownloadUrl(getSpeechModel(FULL_Q4)!)).toBe(
      'https://huggingface.co/cstr/cohere-transcribe-2.0-GGUF/resolve/2965d8452a2b9f951439f66bc287ec469a4118af/cohere-transcribe-2-q4_k.gguf'
    )
    expect(getSpeechModel(FULL_Q4)!.sha256).toBe(
      '1d20179c4e6a1025b88be8b688e0fd3889064d81e78ba035c5dc9d1e1a722960'
    )
  })

  it('carry their file size and the RAM measured for the two curated ones', () => {
    expect(getSpeechModel(NANO_Q8)!.downloadSizeMB).toBe(481)
    expect(getSpeechModel(NANO_Q8)!.peakRamMB).toBe(702)
    expect(getSpeechModel(FULL_Q4)!.downloadSizeMB).toBe(1194)
    expect(getSpeechModel(FULL_Q4)!.peakRamMB).toBe(1430)
  })

  it('run on cohere_v2, batch only, no Translate, with word times', () => {
    for (const model of cohere) {
      expect(crispasrBackendForSpeechModel(model.id)).toBe('cohere_v2')
      expect(supportsStreamMode(model)).toBe(false)
      expect(model.translationSupport).toBe(false)
      expect(speechModelMakesTimedTranscript(model.id)).toBe(true)
      expect(speechModelTimesEachWord(model.id, 'macos')).toBe(true)
      expect(speechModelTimesEachWord(model.id, 'windows')).toBe(true)
    }
    expect(crispasrBackendForSpeechModel('hviske-v5-tiny-q5_0')).toBe('cohere')
    expect(crispasrBackendForSpeechModel('large-v3-turbo-q5_0')).toBeNull()
    expect(crispasrBackendForSpeechModel('parakeet-tdt-0.6b-v3')).toBeNull()
  })

  it('speak 14 languages, no Danish, and are not pinned', () => {
    const languages = getSpeechModel(NANO_Q8)!.supportedTranscriptionLanguageIds
    expect(languages).toEqual([
      'ar',
      'de',
      'el',
      'en',
      'es',
      'fr',
      'it',
      'ja',
      'ko',
      'nl',
      'pl',
      'pt',
      'vi',
      'zh-cn',
      'zh-tw',
    ])
    expect(pinnedTranscriptionLanguageId(NANO_Q8)).toBeNull()
    expect(transcriptionLanguageAllowedForModel(NANO_Q8, 'auto')).toBe(true)
    expect(transcriptionLanguageAllowedForModel(NANO_Q8, 'es')).toBe(true)
    expect(transcriptionLanguageAllowedForModel(NANO_Q8, 'da')).toBe(false)
  })

  it('switching to one with Danish selected coerces to automatic, a language it speaks stays', () => {
    expect(coerceTranscriptionLanguageIdForModel(FULL_Q4, 'da')).toBe('auto')
    expect(coerceTranscriptionLanguageIdForModel(FULL_Q4, 'sv')).toBe('auto')
    expect(coerceTranscriptionLanguageIdForModel(FULL_Q4, 'de')).toBe('de')
    expect(coerceTranscriptionLanguageIdForModel(FULL_Q4, 'auto')).toBe('auto')
  })
})

describe('speechModelLimitsTranscriptionLanguages', () => {
  it('is Cohere Transcribe alone: not Whisper, a pinned model or Parakeet', () => {
    expect(
      speechModelLimitsTranscriptionLanguages('cohere-transcribe-2-nano-q8_0')
    ).toBe(true)
    expect(speechModelLimitsTranscriptionLanguages('large-v3-turbo-q5_0')).toBe(
      false
    )
    expect(speechModelLimitsTranscriptionLanguages('hviske-v5-tiny-q5_0')).toBe(
      false
    )
    expect(speechModelLimitsTranscriptionLanguages('edda-v0.2-q5_0')).toBe(
      false
    )
    expect(
      speechModelLimitsTranscriptionLanguages('parakeet-tdt-0.6b-v3')
    ).toBe(false)
    expect(speechModelLimitsTranscriptionLanguages('no-such-model')).toBe(false)
  })
})

describe('transcriptionLanguageOptionsForModel', () => {
  const ids = (speechModelId: string) =>
    transcriptionLanguageOptionsForModel(speechModelId).map((o) => o.id)

  it('offers Auto-detect first and every language to Whisper', () => {
    expect(transcriptionLanguageOptionsForModel('large-v3-turbo-q5_0')).toEqual(
      TRANSCRIPTION_LANGUAGE_OPTIONS
    )
  })

  it("offers Auto-detect and Cohere Transcribe's 14 languages, in picker order", () => {
    const offered = transcriptionLanguageOptionsForModel(
      'cohere-transcribe-2-q4_k'
    )
    expect(offered[0]).toEqual({ id: 'auto', label: 'Auto-detect' })
    expect(offered.map((o) => o.label)).toEqual([
      'Auto-detect',
      'Arabic',
      'Dutch',
      'English',
      'French',
      'German',
      'Greek',
      'Italian',
      'Japanese',
      'Korean',
      'Mandarin (CN)',
      'Mandarin (TW)',
      'Polish',
      'Portuguese',
      'Spanish',
      'Vietnamese',
    ])
    expect(ids('cohere-transcribe-2-q4_k')).not.toContain('da')
  })

  it('offers Auto-detect and Danish to a Danish-only model', () => {
    expect(ids('hviske-v5-tiny-q5_0')).toEqual(['auto', 'da'])
  })
})
