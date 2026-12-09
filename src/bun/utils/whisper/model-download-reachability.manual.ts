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
 *
 * What it checks lives in `model-download-reachability-targets.ts` (pinned sizes, the named
 * exclusions), and `model-download-reachability-targets.test.ts` fails in `bun run test` when
 * the catalog has a download this suite would not reach.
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
import {
  EKKO_V1_TINY_LICENCE_FILES,
  EKKO_V1_TINY_PINNED_GGUF,
  PINNED_GGUF_BYTES,
  modelDownloadTargets,
} from './model-download-reachability-targets'

// Every test below is built from `modelDownloadTargets`, which
// model-download-reachability-targets.test.ts checks against the catalog in `bun run test`:
// a downloadable Speech Model this suite would miss fails there, by Model ID.
describe('model downloads', () => {
  test('every Parakeet GGUF has a pinned size', () => {
    const parakeetIds = SPEECH_MODELS.filter(
      (m) => m.engine === PARAKEET_ENGINE_ID
    ).map((m) => m.id)
    expect(parakeetIds.filter((id) => !(id in PINNED_GGUF_BYTES))).toEqual([])
  })

  for (const target of modelDownloadTargets()) {
    // Every single-file Speech Model, checked at the exact URL the app builds: the
    // whisper.cpp repo for stock Whisper, the Mirror for hviske, Edda, ekko and the Parakeet
    // GGUFs, and the pinned upstream commit for Cohere Transcribe and the browse-only
    // Parakeet Quantizations. This also catches a Mirror that lost a Quantization: the repo-level checks below
    // would still pass with four of five files present.
    const singleFile = target.singleFile
    if (singleFile) {
      test(
        `${target.modelId}: single-file download is accessible`,
        async () => {
          const res = await fetch(singleFile.url, { method: 'HEAD' })
          expect(res.status).toBe(200)
          const size = Number(res.headers.get('Content-Length') ?? '0')
          expect(size).toBeGreaterThan(0)
          if (singleFile.pinnedBytes !== undefined) {
            expect(size).toBe(singleFile.pinnedBytes)
          }
        },
        { timeout: 15_000 }
      )
    }

    if (target.huggingFaceRepo) {
      // The pinned commit where there is one (every Mirror), `main` otherwise.
      const { repoId, revision } = target.huggingFaceRepo

      test(
        `${target.modelId}: HuggingFace repo is accessible and has files`,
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
        `${target.modelId}: downloadFile returns a readable Blob`,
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

  test('the catalog has the one ekko Speech Model, q5_0', () => {
    expect(ekkoModels.map((m) => m.id)).toEqual([
      EKKO_V1_TINY_PINNED_GGUF.modelId,
    ])
  })

  test(
    'serves the GGUF at its pinned size',
    async () => {
      const res = await fetch(singleFileModelDownloadUrl(ekkoModels[0]!), {
        method: 'HEAD',
      })
      expect(res.status).toBe(200)
      expect(Number(res.headers.get('Content-Length') ?? '0')).toBe(
        EKKO_V1_TINY_PINNED_GGUF.bytes
      )
    },
    { timeout: 15_000 }
  )

  for (const path of EKKO_V1_TINY_LICENCE_FILES) {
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
