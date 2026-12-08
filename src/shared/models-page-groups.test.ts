import { describe, expect, it } from 'bun:test'
import { modelsPageGroups, type ModelsPageGroups } from './models-page-groups'
import {
  BROWSABLE_SPEECH_MODELS,
  SPEECH_MODELS,
  getSpeechModel,
} from './speech-models'

const ids = (groups: ModelsPageGroups) => ({
  whisper: groups.whisper.map((m) => m.id),
  cohere: groups.cohere.map((m) => m.id),
  parakeet: groups.parakeet.map((m) => m.id),
})

/**
 * Browse-only Speech Models of every kind, and the group each belongs in. A download started
 * from the browse modal keeps running after the modal closes, so its row has to stay
 * somewhere on the Models page with its progress and Cancel.
 */
const BROWSE_ONLY: { id: string; group: keyof ModelsPageGroups }[] = [
  { id: 'large-v3-q5_0', group: 'whisper' },
  { id: 'edda-v0.2-q5_0', group: 'whisper' },
  { id: 'hviske-v5-tiny-q5_0', group: 'whisper' },
  { id: 'ekko-v1-tiny-q5_0', group: 'whisper' },
  { id: 'cohere-transcribe-2-q8_0', group: 'cohere' },
  { id: 'parakeet-tdt-0.6b-v3-q8_0', group: 'parakeet' },
  { id: 'fluid-speech-pro-f32', group: 'parakeet' },
]

describe('modelsPageGroups', () => {
  it('names browse-only models that exist and are not curated', () => {
    for (const { id } of BROWSE_ONLY) {
      const model = getSpeechModel(id)
      expect(model?.curated ?? false).toBe(false)
      expect(BROWSABLE_SPEECH_MODELS.some((m) => m.id === id)).toBe(true)
    }
  })

  it('lists only curated models when nothing is installed or downloading', () => {
    const groups = ids(modelsPageGroups('macos', {}, {}))
    for (const { id, group } of BROWSE_ONLY) {
      expect(groups[group]).not.toContain(id)
    }
    expect(groups.whisper).toContain('large-v3-turbo-q5_0')
    expect(groups.cohere).toEqual([
      'cohere-transcribe-2-nano-q8_0',
      'cohere-transcribe-2-q4_k',
    ])
    expect(groups.parakeet).toEqual([
      'parakeet-tdt-0.6b-v3',
      'fluid-speech-pro-q4_k',
    ])
  })

  for (const { id, group } of BROWSE_ONLY) {
    it(`lists ${id} in its group while it downloads`, () => {
      const groups = ids(modelsPageGroups('macos', {}, { [id]: 0.42 }))
      expect(groups[group]).toContain(id)
    })

    it(`lists ${id} in its group once installed`, () => {
      const groups = ids(modelsPageGroups('macos', { [id]: true }, {}))
      expect(groups[group]).toContain(id)
    })

    it(`lists ${id} in no other group`, () => {
      const groups = ids(modelsPageGroups('macos', {}, { [id]: 0 }))
      for (const other of Object.keys(groups) as (keyof ModelsPageGroups)[]) {
        if (other !== group) expect(groups[other]).not.toContain(id)
      }
    })
  }

  it('keeps catalog order when a downloading model joins its group', () => {
    const whisper = modelsPageGroups(
      'macos',
      { 'hviske-v5-tiny-q5_0': true },
      { 'edda-v0.2-q5_0': 0.1, 'large-v3-q5_0': 0.2 }
    ).whisper.map((m) => m.id)
    const catalogOrder = SPEECH_MODELS.map((m) => m.id).filter((id) =>
      whisper.includes(id)
    )
    expect(whisper).toEqual(catalogOrder)
  })

  it('drops a browse-only model again when its download ends without installing it', () => {
    const groups = ids(
      modelsPageGroups('macos', { 'large-v3-q5_0': false }, {})
    )
    expect(groups.whisper).not.toContain('large-v3-q5_0')
  })

  it('never lists a Speech Model this platform does not offer, downloading or not', () => {
    const groups = ids(
      modelsPageGroups(
        'windows',
        { 'parakeet-tdt-0.6b-v3-f16': true },
        { 'fluid-speech-pro-q4_k': 0.5, 'parakeet-tdt-0.6b-v3-q8_0': 0.5 }
      )
    )
    expect(groups.parakeet).toEqual(['parakeet-tdt-0.6b-v3'])
  })
})
