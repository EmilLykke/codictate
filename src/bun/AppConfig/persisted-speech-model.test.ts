/**
 * The Speech Model selection surviving the `whisperModelId` -> `speechModelId` rename.
 *
 * Worth its own test because the failure is silent: a config written by an older build whose
 * key is not read leaves the field at its constructor default, and the user's Speech Model
 * changes with no announcement. Every installed copy of the app has a config with the legacy
 * key and none with the current one, so the fallback below is the only path that runs on the
 * first launch after the rename.
 */

import { describe, expect, test } from 'bun:test'
import {
  DEFAULT_MODEL_ID,
  DEFAULT_STREAM_CAPABLE_MODEL_ID,
} from '../../shared/speech-models'
import {
  persistedSpeechModel,
  type PersistedSpeechModel,
  persistedTranscriptionLanguageId,
} from './persisted-speech-model'

const HVISKE = 'hviske-v5-tiny-f16'

const selected = (id: string): PersistedSpeechModel => ({
  kind: 'selected',
  id,
})

describe('persistedSpeechModel', () => {
  test('reads the current key', () => {
    expect(persistedSpeechModel({ speechModelId: DEFAULT_MODEL_ID })).toEqual(
      selected(DEFAULT_MODEL_ID)
    )
  })

  test('falls back to the pre-rename key, which is what every existing config has', () => {
    expect(persistedSpeechModel({ whisperModelId: DEFAULT_MODEL_ID })).toEqual(
      selected(DEFAULT_MODEL_ID)
    )
  })

  test('carries a Parakeet selection across the rename, not just a whisper one', () => {
    expect(
      persistedSpeechModel({
        whisperModelId: DEFAULT_STREAM_CAPABLE_MODEL_ID,
      })
    ).toEqual(selected(DEFAULT_STREAM_CAPABLE_MODEL_ID))
  })

  test('carries an hviske selection across the rename', () => {
    expect(persistedSpeechModel({ whisperModelId: HVISKE })).toEqual(
      selected(HVISKE)
    )
  })

  test('prefers the current key when a file somehow holds both', () => {
    expect(
      persistedSpeechModel({
        speechModelId: DEFAULT_STREAM_CAPABLE_MODEL_ID,
        whisperModelId: DEFAULT_MODEL_ID,
      })
    ).toEqual(selected(DEFAULT_STREAM_CAPABLE_MODEL_ID))
  })

  test('missing when the file names neither key: a bundled build relied on the default', () => {
    expect(persistedSpeechModel({})).toEqual({ kind: 'missing' })
    expect(persistedSpeechModel({ onboardingCompleted: true })).toEqual({
      kind: 'missing',
    })
  })

  test('unrecognised, not missing, for an id no longer in the catalog, under either key', () => {
    expect(persistedSpeechModel({ speechModelId: 'retired-model' })).toEqual({
      kind: 'unrecognised',
    })
    expect(persistedSpeechModel({ whisperModelId: 'retired-model' })).toEqual({
      kind: 'unrecognised',
    })
  })

  test('unrecognised for a non-string, so a corrupt file cannot install a selection', () => {
    expect(persistedSpeechModel({ speechModelId: 42 })).toEqual({
      kind: 'unrecognised',
    })
    expect(persistedSpeechModel({ whisperModelId: null })).toEqual({
      kind: 'unrecognised',
    })
  })

  test('none when the current key says no Speech Model is selected (ADR-0015)', () => {
    expect(persistedSpeechModel({ speechModelId: null })).toEqual({
      kind: 'none',
    })
    expect(
      persistedSpeechModel({ speechModelId: null, whisperModelId: HVISKE })
    ).toEqual({ kind: 'none' })
  })
})

describe('persistedTranscriptionLanguageId', () => {
  test('reads a known id, and nothing else', () => {
    expect(
      persistedTranscriptionLanguageId({ transcriptionLanguageId: 'da' })
    ).toBe('da')
    expect(
      persistedTranscriptionLanguageId({ transcriptionLanguageId: 'auto' })
    ).toBe('auto')
    expect(
      persistedTranscriptionLanguageId({ transcriptionLanguageId: 'danish' })
    ).toBeNull()
    expect(
      persistedTranscriptionLanguageId({ transcriptionLanguageId: 7 })
    ).toBeNull()
    expect(persistedTranscriptionLanguageId({})).toBeNull()
  })
})
