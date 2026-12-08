import { describe, expect, test } from 'bun:test'
import {
  detectedLanguageFromStdout,
  parseVadSegments,
  speechOnlyWav,
} from './language-detection'
import { readWavSamples } from './vad-slices'

const RATE = 16_000

/** A mono 16-bit WAV of the given samples (-1..1). */
function wav(samples: number[]): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 2)
  const view = new DataView(bytes.buffer)
  const ascii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) bytes[offset + i] = text.charCodeAt(i)
  }
  ascii(0, 'RIFF')
  view.setUint32(4, 36 + samples.length * 2, true)
  ascii(8, 'WAVE')
  ascii(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, RATE, true)
  view.setUint32(28, RATE * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  ascii(36, 'data')
  view.setUint32(40, samples.length * 2, true)
  samples.forEach((s, i) =>
    view.setInt16(44 + i * 2, Math.round(s * 0x7fff), true)
  )
  return bytes
}

describe('parseVadSegments', () => {
  test('reads the --vad-export-raw file crispasr v0.8.57 writes', () => {
    // Real output for 18 s of noise followed by a FLEURS da_dk clip.
    const text = `{
  "crispasr_vad": {
    "version": 1,
    "kind": "vad_segments",
    "sample_rate": 16000,
    "num_slices": 1,
    "slices": [
      { "start": 299040, "end": 352160, "t0_cs": 1869, "t1_cs": 2201 }
    ]
  }
}`
    expect(parseVadSegments(text)).toEqual({
      sampleRate: 16000,
      segments: [{ startSample: 299040, endSample: 352160 }],
    })
  })

  test('no speech is an empty list, not a failure', () => {
    expect(
      parseVadSegments(
        '{"crispasr_vad":{"version":1,"kind":"vad_segments","sample_rate":16000,"num_slices":0,"slices":[]}}'
      )
    ).toEqual({ sampleRate: 16000, segments: [] })
  })

  test('anything else is unreadable', () => {
    expect(parseVadSegments('')).toBeNull()
    expect(parseVadSegments('{"transcription":[]}')).toBeNull()
    expect(
      parseVadSegments(
        '{"crispasr_vad":{"sample_rate":16000,"slices":[{"start":5,"end":2}]}}'
      )
    ).toBeNull()
  })
})

describe('speechOnlyWav', () => {
  test('keeps only the segments, in order, 0.1 s of silence between them', () => {
    const audio = Array.from({ length: RATE }, (_, i) =>
      i >= 1000 && i < 2000 ? 0.5 : i >= 8000 && i < 8500 ? -0.25 : 0
    )
    const out = speechOnlyWav(wav(audio), [
      { startSample: 1000, endSample: 2000 },
      { startSample: 8000, endSample: 8500 },
    ])!
    const { samples, sampleRate } = readWavSamples(out)
    expect(sampleRate).toBe(RATE)
    expect(samples.length).toBe(1000 + 1600 + 500)
    expect(samples[0]).toBeCloseTo(0.5, 3)
    expect(samples[999]).toBeCloseTo(0.5, 3)
    expect(samples[1000]).toBe(0)
    expect(samples[2599]).toBe(0)
    expect(samples[2600]).toBeCloseTo(-0.25, 3)
    expect(samples[3099]).toBeCloseTo(-0.25, 3)
  })

  test('segments are clamped to the audio, and none left is null', () => {
    const audio = wav(new Array(100).fill(0.1))
    expect(
      readWavSamples(
        speechOnlyWav(audio, [{ startSample: 50, endSample: 500 }])!
      ).samples.length
    ).toBe(50)
    expect(speechOnlyWav(audio, [])).toBeNull()
    expect(
      speechOnlyWav(audio, [{ startSample: 200, endSample: 300 }])
    ).toBeNull()
  })
})

describe('detectedLanguageFromStdout', () => {
  test('reads the lang= line -dl prints', () => {
    expect(
      detectedLanguageFromStdout(
        'lang=da\tconfidence=0.995886\tsource=whisper\tfile=/tmp/run/transcript-speech.wav\n'
      )
    ).toBe('da')
  })

  test('no line, or auto, is no language', () => {
    expect(detectedLanguageFromStdout('')).toBeNull()
    expect(detectedLanguageFromStdout('lang=auto\tconfidence=0\n')).toBeNull()
  })
})
