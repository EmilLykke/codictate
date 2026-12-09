/**
 * One Speech Model file over a lossy network (`downloadWithRetries`): a body cut short of its
 * Content-Length, a socket closed mid-body, a refused connection or a stalled stream is
 * retried, resumed with a Range request where the server allows it, and only a file of the
 * full length is checked against its sha256. Run against a fake `fetch` on a temporary file.
 */

import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  CHECKSUM_MISMATCH_MESSAGE,
  DOWNLOAD_INTERRUPTED_MESSAGE,
  downloadWithRetries,
  type FileDownloadOptions,
} from './file-download'

const URL = 'https://models.test/model.gguf'
/** Six bytes whose sha256 the download is told to expect. */
const BODY = 'abcdef'
const BODY_SHA256 =
  'bef57ec7f53a6d40beb640a780a639c83bc29ac8a9816f1fc6c5c6dcd93c4721'

/**
 * What the fake server does with one request.
 * - `full`: the rest of the file.
 * - `truncate`: stops cleanly after `at` bytes of the file, though its Content-Length promised
 *   the rest (what a TLS record error mid-body looks like to `fetch`).
 * - `drop`: errors the body after `at` bytes, as Bun does when the socket closes.
 * - `refuse`: `fetch` itself rejects.
 * - `stall`: sends up to `at`, then nothing until the request is aborted.
 * - a number: that HTTP status.
 */
type Reply =
  | 'full'
  | { truncate: number }
  | { drop: number }
  | 'refuse'
  | { stall: number }
  | number

interface Request {
  range: string | null
}

/**
 * Serves `body`, one scripted reply per request (the last repeats). With `ranges`, a Range
 * request gets a 206 from that offset; without, it gets the whole file again, as a server
 * that ignores Range does.
 */
function fakeServer(
  replies: Reply[],
  { ranges = true, body = BODY }: { ranges?: boolean; body?: string } = {}
) {
  const requests: Request[] = []
  const fetch = async (url: string, init?: RequestInit): Promise<Response> => {
    expect(url).toBe(URL)
    const range = new Headers(init?.headers).get('Range')
    requests.push({ range })
    const reply = replies[Math.min(requests.length - 1, replies.length - 1)]
    init?.signal?.throwIfAborted()
    if (reply === 'refuse') {
      throw new Error('The socket connection was closed unexpectedly.')
    }
    if (typeof reply === 'number') {
      return new Response('', { status: reply, statusText: `Status ${reply}` })
    }

    const from = ranges && range ? Number(/bytes=(\d+)-/.exec(range)![1]) : 0
    const rest = new TextEncoder().encode(body.slice(from))
    const headers: Record<string, string> = {
      'Content-Length': String(rest.length),
    }
    if (ranges) headers['Accept-Ranges'] = 'bytes'
    if (from > 0) {
      headers['Content-Range'] =
        `bytes ${from}-${body.length - 1}/${body.length}`
    }

    // Absolute offsets into the file, so a resumed request is cut where the script says.
    const stopAt =
      reply === 'full'
        ? body.length
        : 'truncate' in reply
          ? reply.truncate
          : 'drop' in reply
            ? reply.drop
            : reply.stall
    const sent = rest.slice(0, Math.max(0, stopAt - from))
    let next = 0
    const stream = new ReadableStream<Uint8Array>(
      {
        start(controller) {
          init?.signal?.addEventListener('abort', () =>
            controller.error(init.signal!.reason)
          )
        },
        // One byte per chunk, so progress is reported along the way.
        pull(controller) {
          if (next < sent.length) {
            controller.enqueue(new Uint8Array([sent[next++]]))
          } else if (reply === 'full' || 'truncate' in reply) {
            controller.close()
          } else if ('drop' in reply) {
            controller.error(
              new Error('The socket connection was closed unexpectedly.')
            )
          } else {
            // A stall: nothing more until the request is aborted.
            return new Promise<void>(() => {})
          }
        },
      },
      { highWaterMark: 0 }
    )
    return new Response(stream, {
      status: from > 0 ? 206 : 200,
      headers,
    })
  }
  return { fetch, requests }
}

let dir: string
let tempPath: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'codictate-file-download-'))
  tempPath = join(dir, 'model.gguf.tmp')
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

function options(
  fetch: FileDownloadOptions['fetch'],
  overrides: Partial<FileDownloadOptions> = {}
) {
  const progress: [number, number][] = []
  const opts: FileDownloadOptions = {
    url: URL,
    tempPath,
    fetch,
    signal: new AbortController().signal,
    sha256: BODY_SHA256,
    onBytes: (received, total) => progress.push([received, total]),
    httpErrorMessage: (status, statusText) => `HTTP ${status} ${statusText}`,
    retryDelaysMs: [0, 0],
    ...overrides,
  }
  return { opts, progress }
}

const written = () => readFileSync(tempPath, 'utf8')

describe('a download cut short', () => {
  test('resumes from the bytes it has with a Range request, and passes its sha256', async () => {
    const { fetch, requests } = fakeServer([{ truncate: 3 }, 'full'])
    const { opts, progress } = options(fetch)
    await downloadWithRetries(opts)

    expect(written()).toBe(BODY)
    expect(requests).toEqual([{ range: null }, { range: 'bytes=3-' }])
    expect(progress).toEqual([
      [1, 6],
      [2, 6],
      [3, 6],
      [4, 6],
      [5, 6],
      [6, 6],
    ])
  })

  test('restarts from the first byte when the server does not take Range requests', async () => {
    const { fetch, requests } = fakeServer([{ truncate: 3 }, 'full'], {
      ranges: false,
    })
    const { opts, progress } = options(fetch)
    await downloadWithRetries(opts)

    expect(written()).toBe(BODY)
    expect(requests).toEqual([{ range: null }, { range: null }])
    expect(progress.map(([received]) => received)).toEqual([
      1, 2, 3, 1, 2, 3, 4, 5, 6,
    ])
  })

  test('a socket closed mid-body is retried', async () => {
    const { fetch, requests } = fakeServer([{ drop: 4 }, 'full'])
    await downloadWithRetries(options(fetch).opts)

    expect(written()).toBe(BODY)
    expect(requests).toEqual([{ range: null }, { range: 'bytes=4-' }])
  })

  test('a connection that fails before any response is retried', async () => {
    const { fetch, requests } = fakeServer(['refuse', 'full'])
    await downloadWithRetries(options(fetch).opts)

    expect(written()).toBe(BODY)
    expect(requests).toHaveLength(2)
  })

  test('a stream that stalls is given up on and retried', async () => {
    const { fetch, requests } = fakeServer([{ stall: 2 }, 'full'])
    await downloadWithRetries(options(fetch, { stallTimeoutMs: 20 }).opts)

    expect(written()).toBe(BODY)
    expect(requests).toEqual([{ range: null }, { range: 'bytes=2-' }])
  })

  test('a server error is retried', async () => {
    const { fetch, requests } = fakeServer([503, 'full'])
    await downloadWithRetries(options(fetch).opts)

    expect(written()).toBe(BODY)
    expect(requests).toHaveLength(2)
  })

  test('cut short on every attempt, it is a network failure after three, never a checksum one', async () => {
    const { fetch, requests } = fakeServer([
      { truncate: 2 },
      { truncate: 4 },
      { truncate: 5 },
    ])
    const { opts } = options(fetch)

    await expect(downloadWithRetries(opts)).rejects.toThrow(
      DOWNLOAD_INTERRUPTED_MESSAGE
    )
    expect(requests).toEqual([
      { range: null },
      { range: 'bytes=2-' },
      { range: 'bytes=4-' },
    ])
  })

  test('a server error on every attempt keeps its HTTP message', async () => {
    const { fetch, requests } = fakeServer([503])
    await expect(downloadWithRetries(options(fetch).opts)).rejects.toThrow(
      'HTTP 503 Status 503'
    )
    expect(requests).toHaveLength(3)
  })
})

describe('a pinned size', () => {
  /** Sends `body` with no Content-Length, as a chunked response does. */
  const noLength = (body: string) => async () =>
    new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(body))
          controller.close()
        },
      })
    )

  test('with no Content-Length, a body short of the pinned size is a network failure', async () => {
    const { opts } = options(noLength(BODY.slice(0, 4)), {
      expectedBytes: BODY.length,
    })
    await expect(downloadWithRetries(opts)).rejects.toThrow(
      DOWNLOAD_INTERRUPTED_MESSAGE
    )
  })

  test('a whole response of another size than the pinned one is a checksum mismatch', async () => {
    const { fetch, requests } = fakeServer(['full'], { body: 'abcdefg' })
    const { opts } = options(fetch, { expectedBytes: BODY.length })
    await expect(downloadWithRetries(opts)).rejects.toThrow(
      CHECKSUM_MISMATCH_MESSAGE
    )
    expect(requests).toHaveLength(1)
  })

  test('progress counts against the pinned size when the response gives none', async () => {
    const { opts, progress } = options(noLength(BODY), {
      expectedBytes: BODY.length,
    })
    await downloadWithRetries(opts)
    expect(written()).toBe(BODY)
    expect(progress[progress.length - 1]).toEqual([6, 6])
  })
})

describe('what is not retried', () => {
  test('a file of the full length that fails its sha256 is a checksum mismatch, first time', async () => {
    const { fetch, requests } = fakeServer(['full'], { body: 'abcdeF' })
    await expect(downloadWithRetries(options(fetch).opts)).rejects.toThrow(
      CHECKSUM_MISMATCH_MESSAGE
    )
    expect(requests).toHaveLength(1)
  })

  test('a refused download (404) is reported as it is', async () => {
    const { fetch, requests } = fakeServer([404])
    await expect(downloadWithRetries(options(fetch).opts)).rejects.toThrow(
      'HTTP 404 Status 404'
    )
    expect(requests).toHaveLength(1)
  })

  test('a Cancel mid-body stops the download', async () => {
    const controller = new AbortController()
    const { fetch, requests } = fakeServer([{ stall: 3 }])
    const { opts } = options(fetch, {
      signal: controller.signal,
      onBytes: (received) => {
        if (received === 3) controller.abort()
      },
    })

    const error = await downloadWithRetries(opts).catch((err: unknown) => err)
    expect((error as Error).name).toBe('AbortError')
    expect(requests).toHaveLength(1)
  })

  test('a Cancel while waiting to retry stops the download, with no further request', async () => {
    const controller = new AbortController()
    const { fetch, requests } = fakeServer([{ truncate: 3 }, 'full'])
    const { opts } = options(fetch, {
      signal: controller.signal,
      retryDelaysMs: [60_000, 60_000],
      onBytes: (received) => {
        // The last byte of the cut-short body is in: the download is about to wait.
        if (received === 3) setTimeout(() => controller.abort(), 10)
      },
    })

    const error = await downloadWithRetries(opts).catch((err: unknown) => err)
    expect((error as Error).name).toBe('AbortError')
    expect(requests).toHaveLength(1)
  })

  test('a Cancel during the resumed attempt is not retried', async () => {
    const controller = new AbortController()
    const { fetch, requests } = fakeServer([{ truncate: 2 }, { stall: 4 }])
    const { opts } = options(fetch, {
      signal: controller.signal,
      onBytes: (received) => {
        if (received === 4) controller.abort()
      },
    })

    const error = await downloadWithRetries(opts).catch((err: unknown) => err)
    expect((error as Error).name).toBe('AbortError')
    expect(requests).toHaveLength(2)
  })
})
