/**
 * Live-network reachability check for every downloadable Speech Model.
 *
 * This is deliberately outside the default `bun test` run - the `.manual.ts` suffix keeps
 * it out of test discovery. It hits Hugging Face over the network, so it fails on a
 * flaky connection, in an offline CI job and behind a proxy, and it never imports
 * `model-manager.ts`: no bug in `downloadModel` can make it fail. What it does check is
 * real and worth checking on purpose - that the URLs the app builds still resolve, that
 * the hviske and Edda Mirrors and the pinned upstream commits (Cohere Transcribe, the
 * browse-only Parakeet Quantizations) still carry every Quantization (at its pinned size
 * where the table below has one), that the ekko-pnc Mirror
 * still serves every pinned file of the Punctuation Model at its pinned size, and that the
 * ekko-v1-tiny Mirror serves its GGUF and the licence files the app bundles.
 *
 * Run it deliberately:
 *
 *   bun run test:manual
 *   bun test ./src/bun/utils/whisper/model-download-reachability.manual.ts
 *
 * The leading `./` matters: without it `bun test` reads the argument as a name filter,
 * finds nothing that matches the default test globs, and exits without running anything.
 *
 * Run it after changing a download URL, a Mirror, the Speech Model list or the Punctuation
 * Model's pinned table, and before a release.
 */

import { describe, test, expect } from 'bun:test'
import { statSync } from 'node:fs'
import { join } from 'node:path'
import { listFiles, downloadFile } from '@huggingface/hub'
import {
  EKKO_ENGINE_ID,
  EKKO_V1_TINY_MIRROR_REPO_ID,
  EKKO_V1_TINY_MIRROR_REVISION,
  PARAKEET_ENGINE_ID,
  SPEECH_MODELS,
  singleFileModelDownloadUrl,
} from '../../../shared/speech-models'
import {
  PUNCTUATION_MODEL_FILES,
  punctuationModelFileUrl,
} from '../punctuation/punctuation-model-files'

const DOWNLOADABLE_MODELS = SPEECH_MODELS.filter((m) => !m.bundled)

/**
 * Exact sizes of the GGUFs pinned to a commit: the Parakeet Mirrors (macOS downloads), and the
 * upstream repos with no Mirror (ADR-0014): parakeet.cpp's and FluidVoice's for the browse-only
 * Parakeet Quantizations, and Cohere Transcribe's. This is where a rewritten upstream file
 * shows up.
 */
const PINNED_GGUF_BYTES: Record<string, number> = {
  'parakeet-tdt-0.6b-v3': 675200864,
  'fluid-speech-pro-q4_k': 675201184,
  'parakeet-tdt-0.6b-v3-f16': 1441046400,
  'parakeet-tdt-0.6b-v3-q8_0': 940663680,
  'parakeet-tdt-0.6b-v3-q6_k': 812700512,
  'parakeet-tdt-0.6b-v3-q5_k': 741867360,
  'fluid-speech-pro-f32': 2508529824,
  'fluid-speech-pro-q8_0': 940663968,
  'cohere-transcribe-2-f16': 4304633760,
  'cohere-transcribe-2-q8_0': 2313732064,
  'cohere-transcribe-2-q6_k': 1799415776,
  'cohere-transcribe-2-q5_k': 1517371360,
  'cohere-transcribe-2-q5_0': 1517371360,
  'cohere-transcribe-2-q4_k-down-q5_k': 1314045920,
  'cohere-transcribe-2-q4_k': 1251917792,
  'cohere-transcribe-2-nano-f16': 918603776,
  'cohere-transcribe-2-nano-q8_0': 504498240,
  'cohere-transcribe-2-nano-q6_k': 397520960,
  'cohere-transcribe-2-nano-q5_k': 338856000,
  'cohere-transcribe-2-nano-q5_0': 338856000,
  'cohere-transcribe-2-nano-q4_k': 283641920,
}

describe('model downloads', () => {
  test('every Parakeet GGUF has a pinned size', () => {
    const parakeetIds = SPEECH_MODELS.filter(
      (m) => m.engine === PARAKEET_ENGINE_ID
    ).map((m) => m.id)
    expect(parakeetIds.filter((id) => !(id in PINNED_GGUF_BYTES))).toEqual([])
  })

  for (const model of DOWNLOADABLE_MODELS) {
    // Every single-file Speech Model, checked at the exact URL the app builds: the
    // whisper.cpp repo for stock Whisper, the Mirror for hviske, Edda, ekko and the Parakeet
    // GGUFs, and the pinned upstream commit for Cohere Transcribe and the browse-only
    // Parakeet Quantizations. This also catches a Mirror that lost a Quantization: the repo-level checks below
    // would still pass with four of five files present.
    if (
      model.engine === 'whisper_cpp' ||
      model.engine === 'hviske' ||
      model.engine === 'cohere' ||
      model.engine === 'ekko' ||
      model.engine === PARAKEET_ENGINE_ID
    ) {
      test(
        `${model.id}: single-file download is accessible`,
        async () => {
          const url = singleFileModelDownloadUrl(model)
          const res = await fetch(url, { method: 'HEAD' })
          expect(res.status).toBe(200)
          const size = Number(res.headers.get('Content-Length') ?? '0')
          expect(size).toBeGreaterThan(0)
          const pinnedBytes = PINNED_GGUF_BYTES[model.id]
          if (pinnedBytes !== undefined) expect(size).toBe(pinnedBytes)
        },
        { timeout: 15_000 }
      )
    }

    if (model.huggingFaceRepoId) {
      const repoId = model.huggingFaceRepoId
      // The pinned commit where there is one (every Mirror), `main` otherwise.
      const revision = model.huggingFaceRevision

      test(
        `${model.id}: HuggingFace repo is accessible and has files`,
        async () => {
          const repo = { type: 'model' as const, name: repoId }
          const files: string[] = []
          for await (const entry of listFiles({
            repo,
            revision,
            recursive: true,
          })) {
            if (entry.type === 'file' && entry.path !== '.gitattributes') {
              files.push(entry.path)
            }
            if (files.length >= 3) break
          }
          expect(files.length).toBeGreaterThan(0)
        },
        { timeout: 15_000 }
      )

      test(
        `${model.id}: downloadFile returns a readable Blob`,
        async () => {
          const repo = { type: 'model' as const, name: repoId }
          let firstFile: string | null = null
          for await (const entry of listFiles({
            repo,
            revision,
            recursive: true,
          })) {
            if (
              entry.type === 'file' &&
              entry.path !== '.gitattributes' &&
              (entry.lfs?.size ?? entry.size) < 1_000_000
            ) {
              firstFile = entry.path
              break
            }
          }
          expect(firstFile).not.toBeNull()

          const blob = await downloadFile({ repo, revision, path: firstFile! })
          expect(blob).not.toBeNull()
          expect(blob).toBeInstanceOf(Blob)
          expect(blob!.size).toBeGreaterThan(0)

          const stream = blob!.stream()
          expect(stream).toBeDefined()
          const reader = stream.getReader()
          const { done, value } = await reader.read()
          expect(done).toBe(false)
          expect(value?.length).toBeGreaterThan(0)
          reader.releaseLock()
        },
        { timeout: 30_000 }
      )
    }
  }
})

// Not a Speech Model, so not in the list above: every file the "Add punctuation" switch
// installs, at the exact URL it downloads from. A size that moved means the Mirror commit
// no longer holds what the pinned sha256 table describes.
describe('Punctuation Model downloads', () => {
  for (const file of PUNCTUATION_MODEL_FILES) {
    test(
      `ekko-pnc ${file.path}: download is accessible at its pinned size`,
      async () => {
        // Identity, or the CDN gzips the text files and sends no Content-Length.
        const res = await fetch(punctuationModelFileUrl(file), {
          method: 'HEAD',
          headers: { 'Accept-Encoding': 'identity' },
        })
        expect(res.status).toBe(200)
        expect(Number(res.headers.get('Content-Length') ?? '0')).toBe(
          file.bytes
        )
      },
      { timeout: 15_000 }
    )
  }
})

// An ekko download is its GGUF plus the Punctuation Model above. The GGUF is checked at the
// size the Mirror doc pins, and the licence files the app bundles in docs/licenses/ekko-v1-tiny
// against the Mirror's own, so a re-mirror that changed either shows up here.
describe('ekko-v1-tiny Mirror', () => {
  const ekkoModels = SPEECH_MODELS.filter((m) => m.engine === EKKO_ENGINE_ID)
  const licenceDir = join(
    import.meta.dir,
    '../../../../docs/licenses/ekko-v1-tiny'
  )
  const licenceFiles = [
    'NOTICE',
    'MODEL_LICENSE.md',
    'LICENSES/CC-BY-4.0.txt',
    'LICENSES/CORAL-LICENSE',
    'LICENSES/FTSPEECH-LICENSE.md',
    'LICENSES/NVIDIA-OPEN-MODEL-LICENSE.pdf',
  ]

  test('the catalog has the one ekko Speech Model, q5_0', () => {
    expect(ekkoModels.map((m) => m.id)).toEqual(['ekko-v1-tiny-q5_0'])
  })

  test(
    'serves the GGUF at its pinned size',
    async () => {
      const res = await fetch(singleFileModelDownloadUrl(ekkoModels[0]!), {
        method: 'HEAD',
      })
      expect(res.status).toBe(200)
      expect(Number(res.headers.get('Content-Length') ?? '0')).toBe(134710976)
    },
    { timeout: 15_000 }
  )

  for (const path of licenceFiles) {
    test(
      `serves ${path} at the size the app bundles`,
      async () => {
        const url = `https://huggingface.co/${EKKO_V1_TINY_MIRROR_REPO_ID}/resolve/${EKKO_V1_TINY_MIRROR_REVISION}/${path}`
        const res = await fetch(url, {
          method: 'HEAD',
          headers: { 'Accept-Encoding': 'identity' },
        })
        expect(res.status).toBe(200)
        expect(Number(res.headers.get('Content-Length') ?? '0')).toBe(
          statSync(join(licenceDir, path)).size
        )
      },
      { timeout: 15_000 }
    )
  }
})
