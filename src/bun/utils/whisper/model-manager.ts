import { join, dirname } from 'path'
import {
  mkdirSync,
  existsSync,
  renameSync,
  unlinkSync,
  createWriteStream,
  readdirSync,
  rmSync,
  statSync,
} from 'fs'
import { pipeline } from 'stream/promises'
import { Readable } from 'node:stream'
import { createHash } from 'node:crypto'
import { downloadFile, listFiles } from '@huggingface/hub'
import {
  EKKO_ENGINE_ID,
  PARAKEET_ENGINE_ID,
  SPEECH_MODELS,
  getSpeechModel,
  singleFileModelDownloadUrl,
  speechModelOfferedOn,
  type SpeechModel,
} from '../../../shared/speech-models'
import type { PlatformRuntime } from '../../../shared/platform'
import { log } from '../logger'
import { MODELS_DIR, getPlatformRuntime } from '../../platform/runtime'
import {
  PUNCTUATION_MODEL_DIR,
  PUNCTUATION_MODEL_FILES,
  isPunctuationModelInstalled,
  punctuationModelFileUrl,
  type PunctuationModelFile,
} from '../punctuation/punctuation-model-files'
import { installPunctuationModel } from '../punctuation/punctuation-model-install'
import { CHECKSUM_MISMATCH_MESSAGE, downloadWithRetries } from './file-download'

export type ModelProgressCallback = (
  fraction: number,
  done: boolean,
  error?: string
) => void

function downloadErrorMessage(err: unknown): string {
  if (err instanceof Error && err.name === 'AbortError') return 'Cancelled'
  if (err instanceof Error) return err.message
  return 'Download failed'
}

/**
 * A failed model download, in words the user can act on.
 *
 * hviske and Edda downloads come from a Mirror rather than from `ggerganov/whisper.cpp`, so
 * a refusal names the repo: it is the one detail that distinguishes "this download is
 * broken" from "your network is broken" when the Mirror itself is the problem. See
 * docs/HVISKE_MIRROR.md and docs/EDDA_MIRROR.md.
 */
function httpDownloadErrorMessage(
  model: SpeechModel,
  url: string,
  status: number,
  statusText: string
): string {
  if (model.huggingFaceRepoId && [401, 403, 404].includes(status)) {
    return (
      `Could not download this model from ${model.huggingFaceRepoId} ` +
      `(HTTP ${status} for ${url}). Check your connection and try again.`
    )
  }
  return `HTTP ${status} ${statusText}`
}

const WINDOWS_PARAKEET_ONNX_REPO_ID = 'istupakov/parakeet-tdt-0.6b-v3-onnx'
const WINDOWS_PARAKEET_ONNX_ARTIFACT_NAME = 'parakeet-tdt-0.6b-v3-onnx'

/**
 * The commit of the ONNX repo a Windows install downloads, not `main`, so an upstream
 * re-upload cannot change the weights under a helper built and checked against these ones.
 * Move it on purpose, together with the hashes below.
 */
const WINDOWS_PARAKEET_ONNX_REVISION =
  '8f23f0c03c8761650bdb5b40aaf3e40d2c15f1ce'

/**
 * sha256 of each required file at `WINDOWS_PARAKEET_ONNX_REVISION`, checked while it
 * streams to disk, and the download list: a file it does not name is not fetched.
 * The LFS hashes are the ones Hugging Face lists at that commit; `vocab.txt` is a plain
 * git file, hashed from a download whose git blob id matched.
 */
const WINDOWS_PARAKEET_ONNX_SHA256: Record<string, string> = {
  'encoder-model.onnx':
    '98a74b21b4cc0017c1e7030319a4a96f4a9506e50f0708f3a516d02a77c96bb1',
  'encoder-model.onnx.data':
    '9a22d372c51455c34f13405da2520baefb7125bd16981397561423ed32d24f36',
  'decoder_joint-model.onnx':
    'e978ddf6688527182c10fde2eb4b83068421648985ef23f7a86be732be8706c1',
  'vocab.txt':
    'd58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d',
}

/**
 * The Core ML installs FluidAudio loaded before Parakeet moved to parakeet.cpp (ADR-0013),
 * by the Speech Model that replaced them, as folder names under the models root: the folder
 * the helper last read, the Hugging Face repo slug installs used before that, and a download's
 * leftover temp folder. macOS only. parakeet.cpp cannot load any of them, and Parakeet V3's
 * GGUF replaces them; they are removed only once that GGUF is installed (`reconcileInstalls`),
 * so an update whose download fails or is cancelled keeps what the user had.
 */
const MACOS_RETIRED_PARAKEET_COREML_DIRS: Readonly<
  Record<string, readonly string[]>
> = {
  'parakeet-tdt-0.6b-v3': [
    'parakeet-tdt-0.6b-v3',
    'parakeet-tdt-0.6b-v3-coreml',
    'parakeet-tdt-0.6b-v3.tmp',
  ],
}

/**
 * Whether `dir` is a Core ML install, complete or not: a folder holding a compiled Core ML
 * model or the Parakeet vocabulary FluidAudio read. Asked before treating a folder as one, so
 * a folder of the same name that is something else is neither an update nor deleted.
 */
function holdsCoreMlInstall(dir: string): boolean {
  try {
    if (!statSync(dir).isDirectory()) return false
    return readdirSync(dir).some(
      (entry) =>
        entry.endsWith('.mlmodelc') ||
        entry === 'parakeet_vocab.json' ||
        entry === 'parakeet_v3_vocab.json'
    )
  } catch {
    return false
  }
}

function parakeetOnnxInstallComplete(dir: string): boolean {
  if (!existsSync(dir)) return false
  const hasFullPrecision =
    existsSync(join(dir, 'encoder-model.onnx')) &&
    existsSync(join(dir, 'encoder-model.onnx.data')) &&
    existsSync(join(dir, 'decoder_joint-model.onnx'))
  const hasInt8 =
    existsSync(join(dir, 'encoder-model.int8.onnx')) &&
    existsSync(join(dir, 'decoder_joint-model.int8.onnx'))
  return existsSync(join(dir, 'vocab.txt')) && (hasFullPrecision || hasInt8)
}

interface ParakeetRepoFile {
  path: string
  /** From the repo listing, for progress only. */
  size: number
  /** From the checked-in table, never from the listing. */
  sha256: string
}

/** Where the Punctuation Model (ekko-pnc) lives and what it is pinned to. */
export interface PunctuationModelLocation {
  dir: string
  files: readonly PunctuationModelFile[]
  urlFor: (file: PunctuationModelFile) => string
}

/**
 * Everything the store reads from outside itself. The app uses the defaults; the tests point
 * it at a temporary models directory, a fake `fetch` and a small Punctuation Model table.
 */
export interface ModelManagerOptions {
  modelsDir?: string
  fetch?: (url: string, init?: RequestInit) => Promise<Response>
  /** The catalog lookup. */
  speechModel?: (modelId: string) => SpeechModel | undefined
  punctuationModel?: PunctuationModelLocation
  /** The platform whose installs this store reads and writes. Defaults to the host's. */
  platform?: PlatformRuntime
  /** The wait before each retry of a single-file download cut short (`downloadWithRetries`). */
  downloadRetryDelaysMs?: readonly number[]
}

export class ModelManager {
  private downloads = new Map<string, AbortController>()
  /**
   * Selected Speech Models whose weights the app downloads at launch
   * (`awaitLaunchDownloads`): a selection an older build shipped inside the app (ADR-0015).
   * In memory: each launch decides again, from the selection and the disk.
   */
  private launchDownloads = new Set<string>()
  private readonly modelsDir: string
  private readonly platform: PlatformRuntime
  private readonly fetchFile: (
    url: string,
    init?: RequestInit
  ) => Promise<Response>
  private readonly speechModel: (modelId: string) => SpeechModel | undefined
  private readonly punctuationModel: PunctuationModelLocation
  private readonly downloadRetryDelaysMs: readonly number[] | undefined

  constructor(options: ModelManagerOptions = {}) {
    this.modelsDir = options.modelsDir ?? MODELS_DIR
    this.platform = options.platform ?? getPlatformRuntime()
    this.fetchFile = options.fetch ?? ((url, init) => fetch(url, init))
    this.speechModel = options.speechModel ?? getSpeechModel
    this.punctuationModel = options.punctuationModel ?? {
      dir: PUNCTUATION_MODEL_DIR,
      files: PUNCTUATION_MODEL_FILES,
      urlFor: punctuationModelFileUrl,
    }
    this.downloadRetryDelaysMs = options.downloadRetryDelaysMs
  }

  private modelInfo(modelId: string): SpeechModel | undefined {
    return this.speechModel(modelId)
  }

  /**
   * The Punctuation Model (ekko-pnc) is fully on disk with its pinned hashes. The same
   * question the availability snapshot asks (`isPunctuationModelInstalled`), here because an
   * ekko Speech Model is only installed with it.
   */
  isPunctuationModelInstalled(): boolean {
    return isPunctuationModelInstalled(
      this.punctuationModel.dir,
      this.punctuationModel.files
    )
  }

  /**
   * Parakeet V3 on Windows is the ONNX directory parakeet-rs reads, not the Mirror's GGUF. The
   * other Parakeet Speech Models are macOS only, so on Windows nothing reaches here for them
   * past the `speechModelOfferedOn` checks.
   */
  private parakeetUsesOnnx(model: SpeechModel): boolean {
    return model.engine === PARAKEET_ENGINE_ID && this.platform === 'windows'
  }

  /**
   * Is this Speech Model's weights on disk, ready to load?
   *
   * A question, and only a question: it stats and reads directories and changes nothing. It
   * is asked 2-4 times per Dictation Plan build, once per model inside every `getSettings()`,
   * and from the pre-spawn check on the Dictation hot path. `reconcileInstalls()` below does
   * the write work, at the two moments that should be doing it.
   */
  isModelAvailable(modelId: string): boolean {
    const model = this.modelInfo(modelId)
    if (!model) return false
    if (!speechModelOfferedOn(model, this.platform)) return false
    if (this.parakeetUsesOnnx(model)) {
      return parakeetOnnxInstallComplete(this.getParakeetModelPath(modelId))
    }
    const weightsOnDisk = existsSync(join(this.modelsDir, model.artifactName))
    // ekko writes no punctuation or capitals, and every ekko run restores them (the plan's
    // `punctuationRestoration`), so without ekko-pnc it is simply not installed: no blocked
    // reason of its own, and the heal pass moves the selection as for any missing weights.
    if (model.engine === EKKO_ENGINE_ID) {
      return weightsOnDisk && this.isPunctuationModelInstalled()
    }
    return weightsOnDisk
  }

  /** Whether this platform offers the Speech Model at all (`SpeechModel.platforms`). */
  isModelOffered(modelId: string): boolean {
    const model = this.modelInfo(modelId)
    return model !== undefined && speechModelOfferedOn(model, this.platform)
  }

  /** The retired Core ML folders of this Speech Model that are on disk (macOS only). */
  private retiredCoreMlDirs(modelId: string): string[] {
    if (this.platform !== 'macos') return []
    return (MACOS_RETIRED_PARAKEET_COREML_DIRS[modelId] ?? [])
      .map((name) => join(this.modelsDir, name))
      .filter((dir) => existsSync(dir))
  }

  /**
   * Whether this Speech Model is waiting on its update: its new weights are not installed,
   * and a Core ML install from before ADR-0013 is still on disk. Parakeet V3 on a Mac that
   * ran FluidAudio. A question, like `isModelAvailable`; the heal pass keeps such a selection
   * (`DictationAvailability.isModelUpdatePending`), boot starts its download when it is
   * selected, and otherwise the Models page offers Update.
   */
  isModelUpdatePending(modelId: string): boolean {
    if (this.isModelAvailable(modelId)) return false
    return this.retiredCoreMlDirs(modelId).some(holdsCoreMlInstall)
  }

  /**
   * Whether this Speech Model's update is pending and nothing is downloading its new weights:
   * the last download ended without installing them, or none has started
   * (`DictationAvailability.isModelUpdateNotDownloading`). A download is in `downloads` from
   * its start until just before it reports its end, so the settings that end pushes see it.
   */
  isModelUpdateNotDownloading(modelId: string): boolean {
    return !this.downloads.has(modelId) && this.isModelUpdatePending(modelId)
  }

  /**
   * Record the selected Speech Models the app downloads at launch, before the boot heal pass
   * reads availability: until their weights land, or the user removes them, they are
   * `isModelDownloadPending`, so that pass keeps the selection. Only Speech Models this
   * platform offers and that are not installed; the caller (`AppConfig.load`, through
   * `selectedSpeechModelsToDownloadAtLaunch`) decides which selections qualify.
   */
  awaitLaunchDownloads(modelIds: readonly string[]): void {
    for (const modelId of modelIds) {
      if (this.isModelOffered(modelId) && !this.isModelAvailable(modelId)) {
        this.launchDownloads.add(modelId)
      }
    }
  }

  /** The launch downloads still owed, for boot to start them (`awaitLaunchDownloads`). */
  launchDownloadsAwaited(): string[] {
    return [...this.launchDownloads].filter((id) => !this.isModelAvailable(id))
  }

  /**
   * Whether this Speech Model's weights are not installed and on their way: a download of
   * them is running, or the app owes one at launch (`DictationAvailability.isModelDownloadPending`).
   * A question, like `isModelAvailable`. The heal pass keeps a selection naming it, and a
   * Dictation on it is blocked with `speech_model_downloading`.
   */
  isModelDownloadPending(modelId: string): boolean {
    if (this.isModelAvailable(modelId)) return false
    return this.downloads.has(modelId) || this.launchDownloads.has(modelId)
  }

  /**
   * A pending download nothing is running: the launch download ended without installing the
   * weights, or has not started (`DictationAvailability.isModelDownloadNotRunning`).
   */
  isModelDownloadNotRunning(modelId: string): boolean {
    return !this.downloads.has(modelId) && this.isModelDownloadPending(modelId)
  }

  /** Every Speech Model whose update is pending, for boot to download the selected ones. */
  modelsAwaitingUpdate(): string[] {
    return Object.keys(MACOS_RETIRED_PARAKEET_COREML_DIRS).filter((id) =>
      this.isModelUpdatePending(id)
    )
  }

  /**
   * Remove the Core ML installs a Speech Model's new weights have replaced, once those weights
   * are installed. The GGUF is renamed into place only after its sha256 matched, so on disk
   * means verified. Until then the old install stays: an update that fails or is cancelled
   * leaves the user where they were.
   *
   * Idempotent and cheap (a few `stat`s). Call it at boot, before availability is first read,
   * and after a download completes. Nothing else needs it.
   */
  reconcileInstalls(): void {
    for (const modelId of Object.keys(MACOS_RETIRED_PARAKEET_COREML_DIRS)) {
      if (!this.isModelAvailable(modelId)) continue
      for (const dir of this.retiredCoreMlDirs(modelId)) {
        try {
          rmSync(dir, { recursive: true, force: true })
          log('model-manager', 'removed a retired Parakeet Core ML install', {
            modelId,
            dir,
          })
        } catch (err) {
          // Retried at the next boot; stale files only waste disk.
          log('model-manager', 'could not remove a retired Core ML install', {
            modelId,
            dir,
            err: String(err),
          })
        }
      }
    }
  }

  getModelPath(modelId: string): string {
    const model = this.modelInfo(modelId)
    if (!model) throw new Error(`Unknown speech model: ${modelId}`)
    if (model.engine === PARAKEET_ENGINE_ID) {
      return this.getParakeetModelPath(modelId)
    }
    return join(this.modelsDir, model.artifactName)
  }

  /**
   * What the platform's Parakeet helper loads: the GGUF file on macOS (parakeet.cpp), the
   * ONNX directory on Windows (parakeet-rs).
   */
  getParakeetModelPath(modelId: string): string {
    const model = this.modelInfo(modelId)
    if (!model || model.engine !== PARAKEET_ENGINE_ID) {
      throw new Error(`Not a Parakeet Speech Model: ${modelId}`)
    }
    if (this.parakeetUsesOnnx(model)) {
      return join(this.modelsDir, WINDOWS_PARAKEET_ONNX_ARTIFACT_NAME)
    }
    return join(this.modelsDir, model.artifactName)
  }

  getAvailabilityMap(): Record<string, boolean> {
    return Object.fromEntries(
      SPEECH_MODELS.map((m) => [m.id, this.isModelAvailable(m.id)])
    )
  }

  /**
   * `onBytes` gets the bytes received so far and the file's length (0 when unknown). A body
   * the network cut short is fetched again, from where it stopped when the server allows
   * (`downloadWithRetries`), so the checksum message only ever reports a file of the full length.
   */
  private async downloadSingleFileModel(
    model: SpeechModel,
    tempPath: string,
    controller: AbortController,
    onBytes: (received: number, contentLength: number) => void
  ): Promise<void> {
    const url = singleFileModelDownloadUrl(model)
    log('model-manager', 'starting single-file model download', {
      modelId: model.id,
      engine: model.engine,
      url,
    })

    await downloadWithRetries({
      url,
      tempPath,
      fetch: this.fetchFile,
      signal: controller.signal,
      sha256: model.sha256,
      onBytes,
      httpErrorMessage: (status, statusText) =>
        httpDownloadErrorMessage(model, url, status, statusText),
      retryDelaysMs: this.downloadRetryDelaysMs,
      log: (message, data) =>
        log('model-manager', message, { modelId: model.id, ...data }),
    })
  }

  /**
   * Parakeet V3's ONNX weights on Windows: every file `WINDOWS_PARAKEET_ONNX_SHA256` names, at
   * `WINDOWS_PARAKEET_ONNX_REVISION`, each checked while it streams, into `tempDir`, then one
   * rename. macOS Parakeet is a single GGUF and takes the single-file path instead.
   */
  private async downloadParakeetOnnx(
    model: SpeechModel,
    destDir: string,
    tempDir: string,
    controller: AbortController,
    onProgress: ModelProgressCallback
  ): Promise<void> {
    const repoId = WINDOWS_PARAKEET_ONNX_REPO_ID
    const repo = { type: 'model' as const, name: repoId }
    const revision = WINDOWS_PARAKEET_ONNX_REVISION
    const pinned = new Map(Object.entries(WINDOWS_PARAKEET_ONNX_SHA256))
    const entries: ParakeetRepoFile[] = []

    // The listing supplies sizes for progress and nothing else: what is fetched, and the
    // sha256 it has to match, come from the checked-in table.
    for await (const e of listFiles({ repo, revision, recursive: true })) {
      controller.signal.throwIfAborted()
      const sha256 = e.type === 'file' ? pinned.get(e.path) : undefined
      if (sha256) {
        entries.push({ path: e.path, size: e.lfs?.size ?? e.size, sha256 })
      }
    }

    // Refused here rather than installed: an install missing any of these reads as not
    // installed, or fails at load, so it would only offer the same broken download again.
    const listed = new Set(entries.map((entry) => entry.path))
    const missing = [...pinned.keys()].filter((path) => !listed.has(path))
    if (missing.length > 0) {
      throw new Error(
        `Parakeet repo ${repoId}@${revision} is missing: ${missing.join(', ')}`
      )
    }
    const totalBytes = entries.reduce((s, e) => s + e.size, 0) || 1
    let received = 0

    mkdirSync(tempDir, { recursive: true })

    const CONCURRENCY = 6
    let nextIdx = 0
    const downloadOne = async () => {
      while (nextIdx < entries.length) {
        controller.signal.throwIfAborted()
        const ent = entries[nextIdx++]
        const blob = await downloadFile({ repo, revision, path: ent.path })
        if (blob === null) {
          throw new Error(
            `Parakeet repo ${repoId}@${revision} has no ${ent.path}`
          )
        }

        controller.signal.throwIfAborted()
        const outPath = join(tempDir, ent.path)
        mkdirSync(dirname(outPath), { recursive: true })
        const writeStream = createWriteStream(outPath)
        const nodeReadable = Readable.fromWeb(
          blob.stream() as import('stream/web').ReadableStream
        )
        // Hashed while it streams, as in `downloadWithRetries`. A mismatch throws before
        // the temp directory is renamed, so the caller deletes it and nothing is installed.
        const hash = createHash('sha256')
        await pipeline(
          nodeReadable,
          async function* (source: AsyncIterable<Buffer>) {
            for await (const chunk of source) {
              hash.update(chunk)
              yield chunk
            }
          },
          writeStream,
          { signal: controller.signal }
        )
        const actual = hash.digest('hex')
        if (actual !== ent.sha256) {
          log('model-manager', 'sha256 mismatch', {
            modelId: model.id,
            path: ent.path,
            expected: ent.sha256,
            actual,
          })
          throw new Error(CHECKSUM_MISMATCH_MESSAGE)
        }

        received += ent.size
        onProgress(Math.min(1, received / totalBytes), false)
      }
    }
    const workers = Array.from(
      { length: Math.min(CONCURRENCY, entries.length) },
      () => downloadOne()
    )
    await Promise.all(workers)

    if (existsSync(destDir)) {
      rmSync(destDir, { recursive: true, force: true })
    }
    renameSync(tempDir, destDir)
  }

  async downloadModel(
    modelId: string,
    onProgress: ModelProgressCallback
  ): Promise<void> {
    const model = this.modelInfo(modelId)
    if (!model) {
      onProgress(0, true, `Unknown speech model: ${modelId}`)
      return
    }

    if (!speechModelOfferedOn(model, this.platform)) {
      onProgress(0, true, `${model.label} is not available on this platform.`)
      return
    }

    if (this.isModelAvailable(modelId)) {
      onProgress(1, true)
      return
    }

    mkdirSync(this.modelsDir, { recursive: true })

    const controller = new AbortController()
    this.downloads.set(modelId, controller)

    if (this.parakeetUsesOnnx(model)) {
      const destDir = this.getParakeetModelPath(modelId)
      const tempDir = destDir + '.tmp'
      try {
        if (existsSync(tempDir))
          rmSync(tempDir, { recursive: true, force: true })
        await this.downloadParakeetOnnx(
          model,
          destDir,
          tempDir,
          controller,
          onProgress
        )
        this.downloads.delete(modelId)
        log('model-manager', 'download complete', { modelId })
        onProgress(1, true)
      } catch (err) {
        this.downloads.delete(modelId)
        // One failed file, a checksum mismatch included, stops the other workers too, so
        // none of them writes into the temp directory after it is deleted.
        controller.abort()
        try {
          if (existsSync(tempDir))
            rmSync(tempDir, { recursive: true, force: true })
        } catch {
          // ignore
        }
        const message = downloadErrorMessage(err)
        log('model-manager', 'download failed', { modelId, error: message })
        onProgress(0, true, message)
      }
      return
    }

    log('model-manager', 'starting download', {
      modelId,
      url: singleFileModelDownloadUrl(model),
    })

    try {
      if (model.engine === EKKO_ENGINE_ID) {
        await this.downloadEkko(model, controller, onProgress)
      } else {
        await this.installSingleFileModel(
          model,
          controller,
          (received, total) => {
            if (total > 0) onProgress(received / total, false)
          }
        )
      }
      this.downloads.delete(modelId)
      // A finished download is one of the two moments that owns the write work
      // `isModelAvailable` does not do: a Parakeet GGUF that just landed replaces the Core ML
      // install it was an update of, which goes now that its replacement is verified.
      this.reconcileInstalls()
      log('model-manager', 'download complete', { modelId })
      onProgress(1, true)
    } catch (err) {
      // Before `onProgress`, whose done is what pushes the settings that carry the change
      // (`isModelUpdateNotDownloading`).
      this.downloads.delete(modelId)
      const message = downloadErrorMessage(err)
      log('model-manager', 'download failed', { modelId, error: message })
      onProgress(0, true, message)
    }
  }

  /**
   * The single-file path: into `<file>.tmp`, sha256 checked while it streams, then renamed
   * into place. On any failure the temp file is removed and the error rethrown, so nothing
   * unverified is ever installed.
   */
  private async installSingleFileModel(
    model: SpeechModel,
    controller: AbortController,
    onBytes: (received: number, contentLength: number) => void
  ): Promise<void> {
    const destPath = join(this.modelsDir, model.artifactName)
    const tempPath = destPath + '.tmp'
    try {
      await this.downloadSingleFileModel(model, tempPath, controller, onBytes)
      renameSync(tempPath, destPath)
    } catch (err) {
      try {
        unlinkSync(tempPath)
      } catch {
        // ignore
      }
      throw err
    }
  }

  /**
   * ekko is two installs behind one download: its GGUF through the single-file path, then
   * the Punctuation Model (ekko-pnc) through its own installer, each only when it is missing.
   * One progress value weighted by bytes across both parts (the GGUF's size from its
   * response, ekko-pnc's from its pinned table), one cancel, and success only when both are
   * on disk. A failed ekko-pnc keeps the verified GGUF, so a retry fetches only ekko-pnc.
   */
  private async downloadEkko(
    model: SpeechModel,
    controller: AbortController,
    onProgress: ModelProgressCallback
  ): Promise<void> {
    const needsGguf = !existsSync(join(this.modelsDir, model.artifactName))
    const punctuationBytes = this.isPunctuationModelInstalled()
      ? 0
      : this.punctuationModel.files.reduce((sum, file) => sum + file.bytes, 0)

    let ggufBytes = 0
    if (needsGguf) {
      await this.installSingleFileModel(
        model,
        controller,
        (received, total) => {
          ggufBytes = Math.max(total, received)
          onProgress(received / (ggufBytes + punctuationBytes), false)
        }
      )
    }
    if (punctuationBytes === 0) return

    log('model-manager', 'installing the Punctuation Model for ekko', {
      modelId: model.id,
    })
    await installPunctuationModel({
      dir: this.punctuationModel.dir,
      files: this.punctuationModel.files,
      urlFor: this.punctuationModel.urlFor,
      fetch: this.fetchFile,
      signal: controller.signal,
      retryDelaysMs: this.downloadRetryDelaysMs,
      onProgress: (fraction) =>
        onProgress(
          (ggufBytes + fraction * punctuationBytes) /
            (ggufBytes + punctuationBytes),
          false
        ),
    })
  }

  cancelDownload(modelId: string): void {
    const controller = this.downloads.get(modelId)
    if (controller) {
      controller.abort()
      this.downloads.delete(modelId)
      log('model-manager', 'download cancelled', { modelId })
    }
  }

  private tryRemoveDownloadedModel(
    modelId: string,
    remove: () => void
  ): boolean {
    try {
      remove()
      log('model-manager', 'model deleted', { modelId })
      return true
    } catch (err) {
      log('model-manager', 'delete failed', { modelId, error: String(err) })
      return false
    }
  }

  deleteModel(modelId: string): boolean {
    // Removing a Speech Model the app owed a launch download ends that wait, so the heal pass
    // moves its selection as for any removed weights.
    this.launchDownloads.delete(modelId)
    const model = this.modelInfo(modelId)
    if (!model) return false
    // A Speech Model this platform does not offer has nothing installed here. Without this, a
    // macOS-only Parakeet Quantization named on Windows would resolve to Parakeet V3's ONNX
    // directory below and delete it.
    if (!speechModelOfferedOn(model, this.platform)) return false
    if (this.parakeetUsesOnnx(model)) {
      const dir = this.getParakeetModelPath(modelId)
      if (!existsSync(dir)) return false
      return this.tryRemoveDownloadedModel(modelId, () =>
        rmSync(dir, { recursive: true, force: true })
      )
    }
    const modelPath = join(this.modelsDir, model.artifactName)
    // A Core ML install the GGUF would have replaced is the same Speech Model taking disk
    // space, so a delete that left it behind would not free what the user asked to free. It
    // also ends a pending update: the Speech Model then reads as not installed, and the heal
    // pass moves the selection as for any deleted weights. A partial download's temp file
    // goes too; the caller stops a running download first (`ModelOperations.remove`).
    const tempPath = modelPath + '.tmp'
    const retired = this.retiredCoreMlDirs(modelId)
    const files = [modelPath, tempPath].filter((path) => existsSync(path))
    if (files.length === 0 && retired.length === 0) return false
    return this.tryRemoveDownloadedModel(modelId, () => {
      for (const path of files) unlinkSync(path)
      for (const dir of retired) rmSync(dir, { recursive: true, force: true })
    })
  }
}

export const modelManager = new ModelManager()
