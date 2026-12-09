/**
 * What the live download check (`model-download-reachability.manual.ts`) fetches, as plain
 * data, and where the Speech Model catalog has a download that check does not reach.
 *
 * The manual suite builds every one of its Speech Model tests from `modelDownloadTargets`,
 * so `reachabilityCoverageGaps` reads exactly what it will check. The hermetic
 * `model-download-reachability-targets.test.ts` runs that comparison in `bun run test`, so a
 * new downloadable Speech Model the live check would miss fails there, by Model ID, without
 * anyone running the network suite.
 *
 * Pure: no network, no file system, and, like the manual suite, no Codictate download code.
 * A download it cannot see is named in a list below, each with its reason.
 */

import {
  PARAKEET_ENGINE_ID,
  SPEECH_MODELS,
  singleFileModelDownloadUrl,
  speechModelOfferedOn,
  type SpeechEngineId,
  type SpeechModel,
} from '../../../shared/speech-models'

/**
 * Exact sizes of the GGUFs pinned to a commit: the Parakeet Mirrors (macOS downloads), and the
 * upstream repos with no Mirror (ADR-0014): parakeet.cpp's and FluidVoice's for the browse-only
 * Parakeet Quantizations, and Cohere Transcribe's. This is where a rewritten upstream file
 * shows up.
 */
export const PINNED_GGUF_BYTES: Record<string, number> = {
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

/**
 * The one ekko Speech Model and its GGUF's size as the Mirror doc pins it. The manual suite's
 * ekko-v1-tiny block checks both: that the catalog holds exactly this model, and the size.
 */
export const EKKO_V1_TINY_PINNED_GGUF = {
  modelId: 'ekko-v1-tiny-q5_0',
  bytes: 134710976,
} as const

/** The ekko-v1-tiny licence files the app bundles in docs/licenses/ekko-v1-tiny, checked against the Mirror's. */
export const EKKO_V1_TINY_LICENCE_FILES = [
  'NOTICE',
  'MODEL_LICENSE.md',
  'LICENSES/CC-BY-4.0.txt',
  'LICENSES/CORAL-LICENSE',
  'LICENSES/FTSPEECH-LICENSE.md',
  'LICENSES/NVIDIA-OPEN-MODEL-LICENSE.pdf',
] as const

/**
 * The Speech Engines whose Speech Models the manual suite fetches at the exact URL the app
 * builds (`singleFileModelDownloadUrl`): the whisper.cpp repo for stock Whisper, the Mirror for
 * hviske, Edda, ekko and the Parakeet GGUFs, and the pinned upstream commit for Cohere
 * Transcribe and the browse-only Parakeet Quantizations. A Speech Model on an engine missing
 * here gets no single-file check, which the coverage test reports.
 */
export const SINGLE_FILE_CHECK_ENGINES: readonly SpeechEngineId[] = [
  'whisper_cpp',
  'hviske',
  'cohere',
  'ekko',
  PARAKEET_ENGINE_ID,
]

/**
 * Whether each Speech Engine's downloads are checked at an exact byte size, and why not where
 * they are not. A `Record`, so a new Speech Engine does not compile until it is placed here.
 * A Speech Model on a `pinned` engine with no size in `PINNED_GGUF_BYTES` (or, for ekko,
 * `EKKO_V1_TINY_PINNED_GGUF`) is a coverage gap.
 */
export const PINNED_SIZE_BY_ENGINE: Record<
  SpeechEngineId,
  { pinned: true } | { pinned: false; reason: string }
> = {
  parakeet: { pinned: true },
  cohere: { pinned: true },
  ekko: { pinned: true },
  whisper_cpp: {
    pinned: false,
    reason:
      'Stock weights at WHISPER_CPP_MODELS_REVISION and the Edda Mirror commit: the suite checks the file is there and not empty; the catalog sha256 is the byte pin, and the app refuses a download that does not match it.',
  },
  hviske: {
    pinned: false,
    reason:
      'hviske Mirror at HVISKE_MIRROR_REVISION: the suite checks the file is there and not empty; the catalog sha256 is the byte pin, and the app refuses a download that does not match it.',
  },
}

/**
 * Speech Models shipped inside the app rather than downloaded, so the suite has nothing to
 * fetch for them. Named, not inferred from `bundled`, so a Speech Model that starts or stops
 * being bundled has to be moved here on purpose.
 */
export const BUNDLED_SPEECH_MODELS: Readonly<Record<string, string>> = {
  'large-v3-turbo-q5_0':
    'Shipped in the app as native-helpers/ggml-large-v3-turbo-q5_0.bin; ModelManager.downloadModel never fetches a bundled Speech Model.',
}

/**
 * Windows downloads the suite does not check. On Windows a Parakeet Speech Model installs
 * parakeet-rs's ONNX files instead of its GGUF (`parakeetUsesOnnx` in model-manager.ts), so
 * every Parakeet Speech Model offered on Windows must be named here until the suite checks
 * that path.
 */
export const UNCHECKED_WINDOWS_ONNX_DOWNLOADS: Readonly<
  Record<string, string>
> = {
  'parakeet-tdt-0.6b-v3':
    'On Windows it installs the ONNX files of istupakov/parakeet-tdt-0.6b-v3-onnx at the commit and sha256 table pinned in model-manager.ts. The suite imports no download code, so it cannot reach that table; the Windows download refuses any file that does not match it. Its macOS GGUF is checked like every other Speech Model.',
}

/** One Speech Model's live checks, in the shape the manual suite turns into tests. */
export interface ModelDownloadTarget {
  modelId: string
  /** A HEAD on the URL the app downloads from, and the exact size where one is pinned. */
  singleFile?: { url: string; pinnedBytes?: number }
  /** A listing of the repo at the revision (`main` when undefined), and one small file read from it. */
  huggingFaceRepo?: { repoId: string; revision?: string }
}

/**
 * The manual suite's Speech Model checks, in catalog order: one entry per Speech Model that is
 * not bundled. `pinnedBytes` comes from `PINNED_GGUF_BYTES` only; ekko's GGUF size is checked
 * in its own block.
 */
export function modelDownloadTargets(
  catalog: readonly SpeechModel[] = SPEECH_MODELS
): ModelDownloadTarget[] {
  return catalog
    .filter((m) => !m.bundled)
    .map((model) => {
      const target: ModelDownloadTarget = { modelId: model.id }
      if (SINGLE_FILE_CHECK_ENGINES.includes(model.engine)) {
        target.singleFile = {
          url: singleFileModelDownloadUrl(model),
          pinnedBytes: PINNED_GGUF_BYTES[model.id],
        }
      }
      if (model.huggingFaceRepoId) {
        target.huggingFaceRepo = {
          repoId: model.huggingFaceRepoId,
          revision: model.huggingFaceRevision,
        }
      }
      return target
    })
}

/** A download in the catalog the manual suite does not check, by Model ID. */
export interface ReachabilityGap {
  modelId: string
  gap: string
}

/** The exact size the manual suite checks this Speech Model's download at, if any. */
function checkedBytes(
  model: SpeechModel,
  target: ModelDownloadTarget | undefined
): number | undefined {
  if (model.id === EKKO_V1_TINY_PINNED_GGUF.modelId) {
    return EKKO_V1_TINY_PINNED_GGUF.bytes
  }
  return target?.singleFile?.pinnedBytes
}

/**
 * Every download `catalog` implies that `targets` (and the suite's ekko block) leaves
 * unchecked, plus every named exclusion that no longer matches the catalog. Empty means the
 * live check covers the catalog.
 */
export function reachabilityCoverageGaps(
  catalog: readonly SpeechModel[] = SPEECH_MODELS,
  targets: readonly ModelDownloadTarget[] = modelDownloadTargets(catalog)
): ReachabilityGap[] {
  const gaps: ReachabilityGap[] = []
  const byId = new Map(targets.map((t) => [t.modelId, t]))
  const catalogIds = new Set(catalog.map((m) => m.id))

  for (const model of catalog) {
    const gap = (text: string) => gaps.push({ modelId: model.id, gap: text })

    if (model.bundled) {
      if (!(model.id in BUNDLED_SPEECH_MODELS)) {
        gap('bundled, so never checked, but not named in BUNDLED_SPEECH_MODELS')
      }
      continue
    }
    if (model.id in BUNDLED_SPEECH_MODELS) {
      gap('named in BUNDLED_SPEECH_MODELS but not bundled: it downloads')
    }

    const target = byId.get(model.id)
    const url = singleFileModelDownloadUrl(model)
    if (target?.singleFile?.url !== url) {
      gap(`no single-file check of ${url}`)
    }

    if (model.huggingFaceRepoId) {
      const repo = target?.huggingFaceRepo
      if (
        repo?.repoId !== model.huggingFaceRepoId ||
        repo.revision !== model.huggingFaceRevision
      ) {
        gap(
          `no check of ${model.huggingFaceRepoId} at ${model.huggingFaceRevision ?? 'main'}`
        )
      }
    }

    const sizePolicy = PINNED_SIZE_BY_ENGINE[model.engine]
    if (sizePolicy === undefined) {
      gap(`engine ${model.engine} is not placed in PINNED_SIZE_BY_ENGINE`)
    } else if (sizePolicy.pinned && checkedBytes(model, target) === undefined) {
      gap(`no pinned size: add it to PINNED_GGUF_BYTES`)
    }

    const parakeetOnnxOnWindows =
      model.engine === PARAKEET_ENGINE_ID &&
      speechModelOfferedOn(model, 'windows')
    if (
      parakeetOnnxOnWindows &&
      !(model.id in UNCHECKED_WINDOWS_ONNX_DOWNLOADS)
    ) {
      gap(
        'downloads ONNX files on Windows that the suite does not check, and is not named in UNCHECKED_WINDOWS_ONNX_DOWNLOADS'
      )
    }
    if (
      !parakeetOnnxOnWindows &&
      model.id in UNCHECKED_WINDOWS_ONNX_DOWNLOADS
    ) {
      gap(
        'named in UNCHECKED_WINDOWS_ONNX_DOWNLOADS but has no Windows ONNX download'
      )
    }
  }

  const staleNames = [
    ...Object.keys(BUNDLED_SPEECH_MODELS),
    ...Object.keys(UNCHECKED_WINDOWS_ONNX_DOWNLOADS),
    ...Object.keys(PINNED_GGUF_BYTES),
    EKKO_V1_TINY_PINNED_GGUF.modelId,
  ]
  for (const id of new Set(staleNames)) {
    if (!catalogIds.has(id)) {
      gaps.push({ modelId: id, gap: 'named here but not in the catalog' })
    }
  }
  return gaps
}
