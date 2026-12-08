import { describe, expect, test } from 'bun:test'
import {
  ASR_HARNESS_IDS,
  COHERE_TRANSCRIBE_ASR_HARNESS,
  COHERE_TRANSCRIBE_CRISPASR_BACKEND,
  CRISPASR_BACKEND_IDS,
  DEFAULT_ASR_HARNESS,
  EKKO_ASR_HARNESS,
  HVISKE_ASR_HARNESS,
  isAsrHarnessId,
} from './asr-harness'

describe('ASR Harnesses', () => {
  test('crispasr and parakeet-cli are the Harnesses, and crispasr stays the default', () => {
    expect(ASR_HARNESS_IDS).toEqual(['crispasr', 'parakeet-cli'])
    expect(DEFAULT_ASR_HARNESS).toBe('crispasr')
    expect(HVISKE_ASR_HARNESS).toBe('crispasr')
  })

  test('Cohere Transcribe runs on crispasr with cohere_v2, hviske on cohere', () => {
    expect(COHERE_TRANSCRIBE_ASR_HARNESS).toBe('crispasr')
    expect(COHERE_TRANSCRIBE_CRISPASR_BACKEND).toBe('cohere_v2')
    expect(CRISPASR_BACKEND_IDS).toEqual(['cohere', 'cohere_v2'])
  })

  test('ekko runs on parakeet-cli', () => {
    expect(EKKO_ASR_HARNESS).toBe('parakeet-cli')
    expect(isAsrHarnessId('parakeet-cli')).toBe(true)
    expect(isAsrHarnessId('whisper-cli')).toBe(false)
  })
})
