/**
 * The pure half of detecting the spoken language before a Whisper decode (ADR-0011), as
 * crispasr v0.8.57 does it. Bytes in, values out; the spawning is `crispasr-engine.ts`'s.
 *
 * Up to v0.8.41, `crispasr -dl` with `--vad -vm` ran whisper.cpp's own detection with the
 * decode's weights on the speech the Silero VAD kept, and wrote the language into the `-ojf`
 * JSON. From v0.8.57 `-dl` is a standalone language-ID verb (upstream #560): it loads only a
 * separate LID model (`ggml-tiny.bin` from crispasr's download cache unless `--lid-model`
 * names one, and it fails offline when that is not cached), ignores the VAD, reads the first
 * 30 s of the raw audio, writes no JSON and prints `lang=<code>\tconfidence=...` to stdout.
 *
 * So Codictate rebuilds the old input itself, in two runs: `--vad-export-raw` writes the Silero
 * VAD's speech segments (same weights and threshold as the decode, no ASR model loaded), the
 * adapter writes those segments into a WAV of speech only (`speechOnlyWav`), and `-dl` runs on
 * that WAV with `--lid-backend whisper --lid-model <the decode's own weights>`. A recording that
 * opens with silence or room noise is then detected on its speech, as before, instead of being
 * read as English.
 */

import { readWavSamples } from './vad-slices'

/** One speech segment from `--vad-export-raw`, in samples of the input audio. */
export interface SpeechSegment {
  startSample: number
  endSample: number
}

type JsonObject = Record<string, unknown>

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * The speech segments in a `--vad-export-raw` file:
 * `{"crispasr_vad":{"kind":"vad_segments","sample_rate":16000,"slices":[{"start":..,"end":..}]}}`.
 * `null` when the file is not that, which the caller reports as unreadable output. An empty
 * array is a recording with no speech.
 */
export function parseVadSegments(
  text: string
): { sampleRate: number; segments: SpeechSegment[] } | null {
  let root: unknown
  try {
    root = JSON.parse(text)
  } catch {
    return null
  }
  if (!isObject(root) || !isObject(root.crispasr_vad)) return null
  const vad = root.crispasr_vad
  if (typeof vad.sample_rate !== 'number' || !Array.isArray(vad.slices)) {
    return null
  }
  const segments: SpeechSegment[] = []
  for (const slice of vad.slices) {
    if (
      !isObject(slice) ||
      typeof slice.start !== 'number' ||
      typeof slice.end !== 'number' ||
      slice.end <= slice.start
    ) {
      return null
    }
    segments.push({ startSample: slice.start, endSample: slice.end })
  }
  return { sampleRate: vad.sample_rate, segments }
}

/**
 * Silence put between two segments, as whisper.cpp's VAD keeps a short gap where it joins
 * speech (`--vad-samples-overlap`, 0.1 s), so two words from either side of a pause do not
 * run into one.
 */
const GAP_SECONDS = 0.1

/**
 * A 16 kHz-or-whatever-it-was mono 16-bit WAV holding only the segments of `audio`, in order,
 * 0.1 s of silence between them. `null` when there are no segments. Segments are clamped to
 * the audio; one that falls outside it entirely is dropped.
 *
 * Throws when `audio` is not a WAV `readWavSamples` reads, as every recording that reaches the
 * adapter is (see `writeNtVadSlices`).
 */
export function speechOnlyWav(
  audio: Uint8Array,
  segments: readonly SpeechSegment[]
): Uint8Array | null {
  const { samples, sampleRate } = readWavSamples(audio)
  const gap = Math.round(GAP_SECONDS * sampleRate)
  const kept: Float32Array[] = []
  for (const segment of segments) {
    const start = Math.max(0, Math.floor(segment.startSample))
    const end = Math.min(samples.length, Math.ceil(segment.endSample))
    if (end > start) kept.push(samples.subarray(start, end))
  }
  if (kept.length === 0) return null

  const total =
    kept.reduce((sum, part) => sum + part.length, 0) + gap * (kept.length - 1)
  const pcm = new Int16Array(total)
  let offset = 0
  kept.forEach((part, index) => {
    if (index > 0) offset += gap
    for (let i = 0; i < part.length; i++) {
      const clamped = Math.max(-1, Math.min(1, part[i]))
      pcm[offset + i] = Math.round(
        clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff
      )
    }
    offset += part.length
  })
  return pcm16Wav(pcm, sampleRate)
}

/** A mono 16-bit PCM WAV. */
function pcm16Wav(pcm: Int16Array, sampleRate: number): Uint8Array {
  const dataBytes = pcm.length * 2
  const bytes = new Uint8Array(44 + dataBytes)
  const view = new DataView(bytes.buffer)
  const ascii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) bytes[offset + i] = text.charCodeAt(i)
  }
  ascii(0, 'RIFF')
  view.setUint32(4, 36 + dataBytes, true)
  ascii(8, 'WAVE')
  ascii(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  ascii(36, 'data')
  view.setUint32(40, dataBytes, true)
  for (let i = 0; i < pcm.length; i++) view.setInt16(44 + i * 2, pcm[i], true)
  return bytes
}

/**
 * The language a `-dl` run printed: its `lang=<code>\tconfidence=...` line on stdout. `null`
 * when there is none, or when it says `auto`.
 */
export function detectedLanguageFromStdout(stdout: string): string | null {
  const match = /^lang=([^\s]+)/m.exec(stdout)
  if (match === null || match[1] === 'auto') return null
  return match[1]
}
