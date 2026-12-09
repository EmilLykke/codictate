import { describe, expect, test } from 'bun:test'
import {
  SPEECH_MODELS,
  getSpeechModel,
  type SpeechEngineId,
  type SpeechModel,
} from '../../../shared/speech-models'
import {
  modelDownloadTargets,
  reachabilityCoverageGaps,
} from './model-download-reachability-targets'

function catalogModel(id: string): SpeechModel {
  const model = getSpeechModel(id)
  if (!model) throw new Error(`not in the catalog: ${id}`)
  return model
}

/** The gaps as `id: gap` lines, so a failure names every Model ID it is about. */
function gapLines(catalog: readonly SpeechModel[]): string[] {
  return reachabilityCoverageGaps(catalog).map((g) => `${g.modelId}: ${g.gap}`)
}

describe('live download check coverage', () => {
  test('the live download check covers every downloadable Speech Model', () => {
    expect(gapLines(SPEECH_MODELS)).toEqual([])
  })

  test('targets follow the catalog order and leave out only bundled Speech Models', () => {
    expect(modelDownloadTargets().map((t) => t.modelId)).toEqual(
      SPEECH_MODELS.filter((m) => !m.bundled).map((m) => m.id)
    )
  })
})

// The checker itself: each kind of gap is named by Model ID. The catalog below is the real one
// plus one changed or invented entry, so the rest stays gap-free.
describe('reachabilityCoverageGaps', () => {
  const others = (id: string) => SPEECH_MODELS.filter((m) => m.id !== id)

  test('names a Parakeet GGUF with no pinned size', () => {
    const model: SpeechModel = {
      ...catalogModel('parakeet-tdt-0.6b-v3-q8_0'),
      id: 'parakeet-new-quant',
      artifactName: 'parakeet-new-quant.gguf',
    }
    expect(gapLines([...SPEECH_MODELS, model])).toEqual([
      'parakeet-new-quant: no pinned size: add it to PINNED_GGUF_BYTES',
    ])
  })

  test('names a Cohere Transcribe GGUF with no pinned size', () => {
    const model: SpeechModel = {
      ...catalogModel('cohere-transcribe-2-q4_k'),
      id: 'cohere-transcribe-2-q3_k',
      artifactName: 'cohere-transcribe-2-q3_k.gguf',
    }
    expect(gapLines([...SPEECH_MODELS, model])).toEqual([
      'cohere-transcribe-2-q3_k: no pinned size: add it to PINNED_GGUF_BYTES',
    ])
  })

  test('names a second ekko Speech Model, which has no pinned size', () => {
    const model: SpeechModel = {
      ...catalogModel('ekko-v1-tiny-q5_0'),
      id: 'ekko-v1-tiny-q8_0',
      artifactName: 'ekko-v1-tiny-q8_0.gguf',
    }
    expect(gapLines([...SPEECH_MODELS, model])).toEqual([
      'ekko-v1-tiny-q8_0: no pinned size: add it to PINNED_GGUF_BYTES',
    ])
  })

  test('names a Speech Model on an engine the suite does not know', () => {
    const model: SpeechModel = {
      ...catalogModel('tiny'),
      id: 'future-model',
      engine: 'future_engine' as SpeechEngineId,
    }
    const lines = gapLines([...SPEECH_MODELS, model])
    expect(lines).toHaveLength(2)
    expect(lines[0]).toStartWith(
      'future-model: no single-file check of https://'
    )
    expect(lines[1]).toBe(
      'future-model: engine future_engine is not placed in PINNED_SIZE_BY_ENGINE'
    )
  })

  test('names a Speech Model the targets leave out', () => {
    const targets = modelDownloadTargets().filter(
      (t) => t.modelId !== 'edda-v0.2-q5_0'
    )
    const lines = reachabilityCoverageGaps(SPEECH_MODELS, targets).map(
      (g) => g.modelId
    )
    expect(lines).toEqual(['edda-v0.2-q5_0', 'edda-v0.2-q5_0'])
  })

  test('names a target checking another revision than the catalog pins', () => {
    const targets = modelDownloadTargets().map((t) =>
      t.modelId === 'edda-v0.2-q5_0' && t.huggingFaceRepo
        ? { ...t, huggingFaceRepo: { ...t.huggingFaceRepo, revision: 'main' } }
        : t
    )
    expect(
      reachabilityCoverageGaps(SPEECH_MODELS, targets).map((g) => g.modelId)
    ).toEqual(['edda-v0.2-q5_0'])
  })

  test('names a bundled Speech Model missing from BUNDLED_SPEECH_MODELS', () => {
    const model: SpeechModel = { ...catalogModel('tiny'), bundled: true }
    expect(gapLines([...others('tiny'), model])).toEqual([
      'tiny: bundled, so never checked, but not named in BUNDLED_SPEECH_MODELS',
    ])
  })

  test('names a Speech Model that stopped being bundled', () => {
    const model: SpeechModel = {
      ...catalogModel('large-v3-turbo-q5_0'),
      bundled: false,
    }
    expect(gapLines([...others('large-v3-turbo-q5_0'), model])).toEqual([
      'large-v3-turbo-q5_0: named in BUNDLED_SPEECH_MODELS but not bundled: it downloads',
    ])
  })

  test('names a Parakeet Speech Model newly offered on Windows, whose ONNX download is unchecked', () => {
    const model: SpeechModel = {
      ...catalogModel('fluid-speech-pro-q4_k'),
      platforms: undefined,
    }
    expect(gapLines([...others('fluid-speech-pro-q4_k'), model])).toEqual([
      'fluid-speech-pro-q4_k: downloads ONNX files on Windows that the suite does not check, and is not named in UNCHECKED_WINDOWS_ONNX_DOWNLOADS',
    ])
  })

  test('names a stale Windows ONNX exclusion', () => {
    const model: SpeechModel = {
      ...catalogModel('parakeet-tdt-0.6b-v3'),
      platforms: ['macos'],
    }
    expect(gapLines([...others('parakeet-tdt-0.6b-v3'), model])).toEqual([
      'parakeet-tdt-0.6b-v3: named in UNCHECKED_WINDOWS_ONNX_DOWNLOADS but has no Windows ONNX download',
    ])
  })

  test('names a pinned entry whose Speech Model left the catalog', () => {
    expect(gapLines(others('cohere-transcribe-2-nano-q4_k'))).toEqual([
      'cohere-transcribe-2-nano-q4_k: named here but not in the catalog',
    ])
  })
})
