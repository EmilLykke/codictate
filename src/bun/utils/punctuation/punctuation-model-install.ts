/**
 * Downloads the Punctuation Model (ekko-pnc) from Codictate's Mirror and installs it.
 *
 * Every file in the pinned table is fetched at the pinned Mirror commit into a temporary
 * folder beside the install folder, hashed while it streams, and checked against its pinned
 * size and sha256. Only when every file has passed is the temporary folder renamed into
 * place, so the install folder only ever holds a complete, verified set: a download that
 * fails, is cancelled or is killed half way never looks installed, and a file that fails its
 * hash is never installed. Same shape as Parakeet's pinned files in `model-manager.ts`.
 *
 * The rename stays within one parent folder, which is atomic on macOS and Windows alike.
 * Windows refuses to rename a folder onto an existing one, so an old install (a set the
 * availability check no longer accepts) is removed first, as Parakeet's install does.
 *
 * One install per folder at a time, whoever asks: an ekko download and the "Add punctuation"
 * switch both install ekko-pnc, and two installs at once would delete each other's
 * `<dir>.tmp`. A call that arrives while another runs waits for it, then returns when the set
 * is installed, or installs it itself when that one failed. Cancelling a waiting call
 * rejects it and leaves the running one alone.
 */

import { mkdirSync, renameSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  isPunctuationModelInstalled,
  PUNCTUATION_MODEL_DIR,
  PUNCTUATION_MODEL_FILES,
  PUNCTUATION_MODEL_MIRROR_REPO_ID,
  punctuationModelFileUrl,
  type PunctuationModelFile,
} from './punctuation-model-files'
import { downloadWithRetries } from '../whisper/file-download'

export interface PunctuationModelInstallOptions {
  dir?: string
  files?: readonly PunctuationModelFile[]
  urlFor?: (file: PunctuationModelFile) => string
  fetch?: (url: string, init?: RequestInit) => Promise<Response>
  signal?: AbortSignal
  /** Fraction of the pinned bytes received so far, 0 to 1. */
  onProgress?: (fraction: number) => void
  /** The wait before each retry of a file cut short (`downloadWithRetries`). */
  retryDelaysMs?: readonly number[]
}

/**
 * Resolves once the verified set is in `dir`. Rejects with a message the user can act on,
 * or with the `AbortError` of `signal`; either way nothing is left behind but what was
 * installed before.
 */
export async function installPunctuationModel(
  options: PunctuationModelInstallOptions = {}
): Promise<void> {
  const dir = options.dir ?? PUNCTUATION_MODEL_DIR
  const files = options.files ?? PUNCTUATION_MODEL_FILES

  const previous = installsByDir.get(dir)
  let release!: () => void
  const mine = new Promise<void>((resolve) => (release = resolve))
  const tail = (previous ?? Promise.resolve()).then(() => mine)
  installsByDir.set(dir, tail)
  try {
    if (previous) {
      await untilSettledOrAborted(previous, options.signal)
      if (isPunctuationModelInstalled(dir, files)) {
        options.onProgress?.(1)
        return
      }
    }
    await installUnlocked(dir, files, options)
  } finally {
    release()
    if (installsByDir.get(dir) === tail) installsByDir.delete(dir)
  }
}

/** The last install queued per folder; it settles when every one before it has. */
const installsByDir = new Map<string, Promise<void>>()

function untilSettledOrAborted(
  previous: Promise<void>,
  signal: AbortSignal | undefined
): Promise<void> {
  if (!signal) return previous
  signal.throwIfAborted()
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => reject(signal.reason)
    signal.addEventListener('abort', onAbort, { once: true })
    void previous.then(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    })
  })
}

async function installUnlocked(
  dir: string,
  files: readonly PunctuationModelFile[],
  options: PunctuationModelInstallOptions
): Promise<void> {
  const urlFor = options.urlFor ?? punctuationModelFileUrl
  const fetchFile = options.fetch ?? fetch
  const tempDir = `${dir}.tmp`

  const totalBytes = files.reduce((sum, file) => sum + file.bytes, 0)
  // The pinned bytes of the files already verified; a retry that starts a file over moves
  // progress back to where that file began, not to zero.
  let verifiedBytes = 0
  const report = (fileBytes: number) => {
    if (totalBytes > 0) {
      options.onProgress?.(
        Math.min(1, (verifiedBytes + fileBytes) / totalBytes)
      )
    }
  }

  rmSync(tempDir, { recursive: true, force: true })
  mkdirSync(tempDir, { recursive: true })
  try {
    for (const file of files) {
      const url = urlFor(file)
      const tempPath = join(tempDir, file.path)
      mkdirSync(dirname(tempPath), { recursive: true })
      // Retried and resumed when the network cuts it short, and checked against its pinned
      // size and sha256 only once whole, as a Speech Model is.
      await downloadWithRetries({
        url,
        tempPath,
        fetch: fetchFile,
        signal: options.signal ?? new AbortController().signal,
        sha256: file.sha256,
        expectedBytes: file.bytes,
        onBytes: (received) => report(received),
        httpErrorMessage: (status) =>
          `Could not download the Danish punctuation model from ${PUNCTUATION_MODEL_MIRROR_REPO_ID} ` +
          `(HTTP ${status} for ${url}). Check your connection and try again.`,
        retryDelaysMs: options.retryDelaysMs,
      })
      verifiedBytes += file.bytes
    }
    rmSync(dir, { recursive: true, force: true })
    renameSync(tempDir, dir)
  } catch (err) {
    rmSync(tempDir, { recursive: true, force: true })
    throw err
  }
}
