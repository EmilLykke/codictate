/**
 * One file from a URL into a temporary path, sha256 checked while it streams, that survives
 * the connection drops of a lossy network.
 *
 * A body that ends short of its Content-Length (a TLS record error mid-body ends the stream
 * cleanly), a socket closed or reset, a connection that fails, a stream that stalls and a
 * server error (408, 429, 5xx) are network failures: retried after a short wait, resumed
 * with a Range request from the bytes already written when the server takes one (a 206),
 * and restarted from the first byte when it does not. Only a file of the full length is
 * hashed against the pin, so the checksum message means the bytes differ, never that the
 * network cut them short. A user's Cancel is never retried.
 *
 * The caller owns the temporary file: it renames it into place when this resolves, and
 * deletes it when this throws, so nothing unverified is ever installed.
 */

import { createHash, type Hash } from 'node:crypto'
import { createWriteStream, writeFileSync, type WriteStream } from 'node:fs'

export const CHECKSUM_MISMATCH_MESSAGE =
  'The downloaded file did not match the expected checksum. Try the download again.'

export const DOWNLOAD_INTERRUPTED_MESSAGE =
  'The download was interrupted. Check your connection and try again.'

/** The waits before the second and third attempts: three attempts in all. */
const DEFAULT_RETRY_DELAYS_MS: readonly number[] = [1_000, 3_000]

/** How long a response may send nothing before the attempt is given up as stalled. */
const DEFAULT_STALL_TIMEOUT_MS = 60_000

/** Statuses a server sends when it is busy or failing for a moment, not refusing the file. */
const RETRYABLE_STATUSES = new Set([408, 429, 500, 502, 503, 504])

export interface FileDownloadOptions {
  url: string
  tempPath: string
  fetch: (url: string, init?: RequestInit) => Promise<Response>
  /** The user's Cancel. Its abort is rethrown as is and never retried. */
  signal: AbortSignal
  /** Lowercase hex. Without it the file is length-checked only. */
  sha256?: string
  /**
   * The file's pinned length, where the caller knows it. It stands in for a missing
   * Content-Length when telling a body cut short from a whole one, and a whole response of
   * another length is refused like a checksum mismatch, since its bytes differ from the pin.
   */
  expectedBytes?: number
  /** The bytes in the temporary file so far, and the file's length (0 when unknown). */
  onBytes: (received: number, total: number) => void
  /** The message for a status the server answered with instead of the file. */
  httpErrorMessage: (status: number, statusText: string) => string
  /** The wait before each retry; one more attempt than it has entries. */
  retryDelaysMs?: readonly number[]
  stallTimeoutMs?: number
  log?: (message: string, data: Record<string, unknown>) => void
}

/** A failure the next attempt may not have, with what to tell the user if none is left. */
class NetworkFailure extends Error {
  constructor(
    detail: string,
    readonly userMessage: string = DOWNLOAD_INTERRUPTED_MESSAGE
  ) {
    super(detail)
  }
}

/** What the temporary file holds, carried from one attempt to the next. */
interface Progress {
  received: number
  /** The whole file's length, from Content-Length or Content-Range; 0 when unknown. */
  total: number
  acceptsRanges: boolean
  hash: Hash | null
}

export async function downloadWithRetries(
  options: FileDownloadOptions
): Promise<void> {
  const delays = options.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS
  const progress: Progress = {
    received: 0,
    total: 0,
    acceptsRanges: false,
    hash: null,
  }
  restart(progress, options)

  for (let attempt = 1; ; attempt++) {
    options.signal.throwIfAborted()
    try {
      await fetchOnce(progress, options)
      break
    } catch (err) {
      if (options.signal.aborted) throw options.signal.reason
      if (!(err instanceof NetworkFailure)) throw err
      const delay = delays[attempt - 1]
      options.log?.('download interrupted', {
        url: options.url,
        attempt,
        received: progress.received,
        total: progress.total,
        detail: err.message,
        retrying: delay !== undefined,
      })
      if (delay === undefined) throw new Error(err.userMessage, { cause: err })
      await waitUnlessAborted(delay, options.signal)
    }
  }

  // Thrown before the caller's rename, so nothing that differs from the pin is installed.
  if (
    options.expectedBytes !== undefined &&
    progress.received !== options.expectedBytes
  ) {
    options.log?.('size mismatch', {
      url: options.url,
      expected: options.expectedBytes,
      actual: progress.received,
    })
    throw new Error(CHECKSUM_MISMATCH_MESSAGE)
  }
  if (progress.hash && options.sha256) {
    const actual = progress.hash.digest('hex')
    if (actual !== options.sha256) {
      options.log?.('sha256 mismatch', {
        url: options.url,
        expected: options.sha256,
        actual,
      })
      throw new Error(CHECKSUM_MISMATCH_MESSAGE)
    }
  }
}

/** Empty the temporary file and start the hash again. */
function restart(progress: Progress, options: FileDownloadOptions): void {
  writeFileSync(options.tempPath, '')
  progress.received = 0
  progress.hash = options.sha256 ? createHash('sha256') : null
}

/**
 * One request, appending to the temporary file. Resolves only with the whole file written;
 * throws a `NetworkFailure` for anything the next attempt may not hit.
 */
async function fetchOnce(
  progress: Progress,
  options: FileDownloadOptions
): Promise<void> {
  const stall = new AbortController()
  const signal = AbortSignal.any([options.signal, stall.signal])
  const stallTimeoutMs = options.stallTimeoutMs ?? DEFAULT_STALL_TIMEOUT_MS
  let stallTimer: ReturnType<typeof setTimeout> | undefined
  const armStallTimer = () => {
    clearTimeout(stallTimer)
    stallTimer = setTimeout(() => stall.abort(), stallTimeoutMs)
  }

  const resumeFrom =
    progress.acceptsRanges && progress.received > 0 ? progress.received : 0
  if (resumeFrom === 0 && progress.received > 0) restart(progress, options)

  armStallTimer()
  try {
    let response: Response
    try {
      response = await options.fetch(options.url, {
        signal,
        headers: resumeFrom > 0 ? { Range: `bytes=${resumeFrom}-` } : undefined,
      })
    } catch (err) {
      throw asNetworkFailure(err, options.signal, stall.signal)
    }

    if (response.status === 206 && resumeFrom > 0) {
      const range = parseContentRange(response.headers.get('Content-Range'))
      if (!range || range.start !== resumeFrom) {
        await response.body?.cancel().catch(() => {})
        progress.acceptsRanges = false
        throw new NetworkFailure(
          `resume answered with Content-Range ${response.headers.get('Content-Range')}`
        )
      }
      if (range.total > 0) progress.total = range.total
      else progress.total ||= options.expectedBytes ?? 0
    } else if (response.ok && response.status !== 206) {
      if (progress.received > 0) restart(progress, options)
      progress.total = fullLength(response) || (options.expectedBytes ?? 0)
      progress.acceptsRanges = /\bbytes\b/i.test(
        response.headers.get('Accept-Ranges') ?? ''
      )
    } else if (response.status === 416) {
      // The bytes kept are not a prefix the server agrees with: start over.
      await response.body?.cancel().catch(() => {})
      restart(progress, options)
      progress.acceptsRanges = false
      throw new NetworkFailure('range not satisfiable')
    } else {
      await response.body?.cancel().catch(() => {})
      const message = options.httpErrorMessage(
        response.status,
        response.statusText
      )
      if (RETRYABLE_STATUSES.has(response.status)) {
        throw new NetworkFailure(`HTTP ${response.status}`, message)
      }
      throw new Error(message)
    }
    if (!response.body) {
      throw new NetworkFailure(`HTTP ${response.status} with no body`)
    }

    await appendBody(
      response.body,
      progress,
      options,
      armStallTimer,
      stall.signal
    )
  } finally {
    clearTimeout(stallTimer)
  }

  if (progress.total > 0 && progress.received !== progress.total) {
    const detail = `received ${progress.received} of ${progress.total} bytes`
    // More than the length promised is no prefix to resume from.
    if (progress.received > progress.total) restart(progress, options)
    throw new NetworkFailure(detail)
  }
}

async function appendBody(
  body: ReadableStream<Uint8Array>,
  progress: Progress,
  options: FileDownloadOptions,
  armStallTimer: () => void,
  stallSignal: AbortSignal
): Promise<void> {
  const reader = body.getReader()
  const out = createWriteStream(options.tempPath, { flags: 'a' })
  let complete = false
  try {
    while (true) {
      let chunk: Awaited<ReturnType<typeof reader.read>>
      try {
        chunk = await reader.read()
      } catch (err) {
        throw asNetworkFailure(err, options.signal, stallSignal)
      }
      if (chunk.done) break
      armStallTimer()
      // A failed write (a full disk) is not the network's, so it is thrown as is.
      await write(out, chunk.value)
      // Hashed while it streams, so checking a 1.5 GB file costs no second read.
      progress.hash?.update(chunk.value)
      progress.received += chunk.value.length
      options.onBytes(progress.received, progress.total)
    }
    complete = true
  } finally {
    if (!complete) {
      await reader.cancel().catch(() => {})
      await end(out).catch(() => {})
    }
  }
  await end(out)
}

/**
 * The whole file's length from a 200, or 0 when it is unknown: no Content-Length, or a
 * Content-Encoding, where the header counts the encoded bytes and the body yields decoded ones.
 */
function fullLength(response: Response): number {
  const encoding = response.headers.get('Content-Encoding')
  if (encoding && encoding.toLowerCase() !== 'identity') return 0
  const length = Number(response.headers.get('Content-Length') ?? '')
  return Number.isSafeInteger(length) && length > 0 ? length : 0
}

function parseContentRange(
  header: string | null
): { start: number; total: number } | null {
  const match = /^bytes (\d+)-\d+\/(\d+|\*)$/i.exec(header?.trim() ?? '')
  if (!match) return null
  return {
    start: Number(match[1]),
    total: match[2] === '*' ? 0 : Number(match[2]),
  }
}

/**
 * Anything `fetch` or the body throws is the network's, unless the user cancelled: then it
 * is the user's abort, which is never retried.
 */
function asNetworkFailure(
  err: unknown,
  userSignal: AbortSignal,
  stallSignal: AbortSignal
): unknown {
  if (userSignal.aborted) return userSignal.reason
  if (stallSignal.aborted) return new NetworkFailure('stalled')
  return new NetworkFailure(err instanceof Error ? err.message : String(err))
}

function write(out: WriteStream, chunk: Uint8Array): Promise<void> {
  return new Promise((resolve, reject) => {
    out.write(chunk, (err) => (err ? reject(err) : resolve()))
  })
}

function end(out: WriteStream): Promise<void> {
  return new Promise((resolve, reject) => {
    out.end((err?: Error | null) => (err ? reject(err) : resolve()))
  })
}

function waitUnlessAborted(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason)
      return
    }
    const onAbort = () => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal.addEventListener('abort', onAbort, { once: true })
  })
}
