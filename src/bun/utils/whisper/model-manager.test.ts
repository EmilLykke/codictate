/**
 * The Speech Model store (`ModelManager`) for the ekko Speech Engine: ekko counts as
 * installed only with its GGUF *and* the Punctuation Model (ekko-pnc) on disk, its download
 * fetches both as one, and deleting it keeps ekko-pnc. Run on a temporary models directory
 * with a fake `fetch` and a small pinned Punctuation Model table, since the real files are
 * 152 MB; the real table and Mirror URLs are what the reachability manual check covers.
 */

import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildDictationPlan } from '../../../shared/dictation-plan'
import type { DictationAvailability } from '../../../shared/dictation-plan'
import { healDictationSettings } from '../../../shared/settings-heal'
import {
  DEFAULT_MODEL_ID,
  getSpeechModel,
  singleFileModelDownloadUrl,
} from '../../../shared/speech-models'
import type { PunctuationModelFile } from '../punctuation/punctuation-model-files'
import { ModelManager } from './model-manager'

const EKKO = 'ekko-v1-tiny-q5_0'
const HVISKE = 'hviske-v5-tiny-q5_0'
const ekko = getSpeechModel(EKKO)!
const ekkoUrl = singleFileModelDownloadUrl(ekko)

// sha256 of the ASCII strings, from `printf %s <text> | shasum -a 256`.
const ABC_SHA256 =
  'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
const XYZ_SHA256 =
  '3608bca1e44ea6c4d268eb6db02260269892c0b42b86bbf1e77a6fa16c3c9282'

const PUNCTUATION_FILES: readonly PunctuationModelFile[] = [
  { path: 'pnc.int8.onnx', bytes: 3, sha256: ABC_SHA256, runtime: true },
  { path: 'config.json', bytes: 3, sha256: XYZ_SHA256, runtime: true },
  { path: 'LICENSES/NOTICE', bytes: 3, sha256: ABC_SHA256, runtime: false },
]
const PUNCTUATION_MIRROR: Record<string, string> = {
  'https://pnc.test/pnc.int8.onnx': 'abc',
  'https://pnc.test/config.json': 'xyz',
  'https://pnc.test/LICENSES/NOTICE': 'abc',
}

/** Stands in for the real GGUF: six bytes whose sha256 the store is told to expect. */
const GGUF_BODY = 'abcdef'
const GGUF_SHA256 =
  'bef57ec7f53a6d40beb640a780a639c83bc29ac8a9816f1fc6c5c6dcd93c4721'

/** Serves `files` by URL; a URL it does not hold is a 404. Records what was asked for. */
function fakeFetch(files: Record<string, string>) {
  const requested: string[] = []
  const fetch = async (url: string | URL | Request) => {
    requested.push(String(url))
    const body = files[String(url)]
    if (body === undefined) {
      return new Response('Not Found', { status: 404, statusText: 'Not Found' })
    }
    return new Response(body, {
      status: 200,
      headers: { 'Content-Length': String(body.length) },
    })
  }
  return { fetch, requested }
}

let modelsDir: string
let punctuationDir: string
beforeEach(() => {
  modelsDir = mkdtempSync(join(tmpdir(), 'codictate-model-manager-'))
  punctuationDir = join(modelsDir, 'ekko-pnc')
})
afterEach(() => {
  rmSync(modelsDir, { recursive: true, force: true })
})

function store(files: Record<string, string>) {
  const { fetch, requested } = fakeFetch(files)
  const manager = new ModelManager({
    modelsDir,
    fetch,
    // The real entry's sha256 is the 128 MiB GGUF's; this one is GGUF_BODY's.
    speechModel: (id) =>
      id === EKKO ? { ...ekko, sha256: GGUF_SHA256 } : getSpeechModel(id),
    punctuationModel: {
      dir: punctuationDir,
      files: PUNCTUATION_FILES,
      urlFor: (file) => `https://pnc.test/${file.path}`,
    },
  })
  return { manager, requested }
}

const everything = { [ekkoUrl]: GGUF_BODY, ...PUNCTUATION_MIRROR }

function putGguf(): void {
  writeFileSync(join(modelsDir, ekko.artifactName), GGUF_BODY)
}

function putPunctuationModel(): void {
  mkdirSync(join(punctuationDir, 'LICENSES'), { recursive: true })
  writeFileSync(join(punctuationDir, 'pnc.int8.onnx'), 'abc')
  writeFileSync(join(punctuationDir, 'config.json'), 'xyz')
  writeFileSync(join(punctuationDir, 'LICENSES/NOTICE'), 'abc')
}

interface Progress {
  fraction: number
  done: boolean
  error?: string
}

async function download(manager: ModelManager, modelId = EKKO) {
  const events: Progress[] = []
  await manager.downloadModel(modelId, (fraction, done, error) =>
    events.push(
      error === undefined ? { fraction, done } : { fraction, done, error }
    )
  )
  return events
}

const last = (events: Progress[]) => events[events.length - 1]

function availabilityFrom(manager: ModelManager): DictationAvailability {
  return {
    isModelAvailable: (id) => manager.isModelAvailable(id),
    streamSupported: true,
    punctuationModelInstalled: manager.isPunctuationModelInstalled(),
  }
}

const settings = (speechModelId: string, addPunctuation = false) => ({
  speechModelId,
  transcriptionLanguageId: 'da',
  translateDefaultLanguageId: 'auto',
  translateToEnglish: false,
  streamMode: false,
  addPunctuation,
})

describe('ekko availability', () => {
  test('is installed with its GGUF and the Punctuation Model both on disk', () => {
    putGguf()
    putPunctuationModel()
    const { manager } = store({})
    expect(manager.isModelAvailable(EKKO)).toBe(true)
    expect(manager.getAvailabilityMap()[EKKO]).toBe(true)
  })

  test('is not installed with the GGUF alone', () => {
    putGguf()
    const { manager } = store({})
    expect(manager.isModelAvailable(EKKO)).toBe(false)
    expect(manager.getAvailabilityMap()[EKKO]).toBe(false)
  })

  test('is not installed with the Punctuation Model alone', () => {
    putPunctuationModel()
    const { manager } = store({})
    expect(manager.isModelAvailable(EKKO)).toBe(false)
  })

  test('without ekko-pnc an ekko Dictation is blocked as not installed, and the heal moves the selection', () => {
    putGguf()
    const { manager } = store({})
    const availability = availabilityFrom(manager)

    const plan = buildDictationPlan(settings(EKKO), availability)
    if (plan.status !== 'blocked') throw new Error('expected a blocked plan')
    expect(plan.reason).toBe('speech_model_not_installed')

    // Nothing else is installed here, so the selection is left empty (ADR-0015).
    const healed = healDictationSettings(settings(EKKO), availability)
    expect(healed.settings.speechModelId).toBeNull()
    expect(healed.announcements.map((a) => a.reason)).toEqual([
      'speech_model_not_installed',
    ])
  })
})

/**
 * No Speech Model ships with the app (ADR-0015): Large V3 Turbo q5, the default, is a download
 * from whisper.cpp's repo like the other stock Whisper weights, and can be removed.
 */
describe('Large V3 Turbo q5, downloaded like any Speech Model', () => {
  const q5 = getSpeechModel(DEFAULT_MODEL_ID)!
  const q5Url = singleFileModelDownloadUrl(q5)

  function q5Store(files: Record<string, string>) {
    const { fetch, requested } = fakeFetch(files)
    const manager = new ModelManager({
      modelsDir,
      fetch,
      // The real entry's sha256 is the 574 MB file's; this one is GGUF_BODY's.
      speechModel: (id) =>
        id === DEFAULT_MODEL_ID
          ? { ...q5, sha256: GGUF_SHA256 }
          : getSpeechModel(id),
    })
    return { manager, requested }
  }

  test('is not installed until downloaded, then is, at its own path', async () => {
    const { manager, requested } = q5Store({ [q5Url]: GGUF_BODY })
    expect(manager.isModelAvailable(DEFAULT_MODEL_ID)).toBe(false)
    expect(last(await download(manager, DEFAULT_MODEL_ID))).toEqual({
      fraction: 1,
      done: true,
    })
    expect(requested).toEqual([q5Url])
    expect(manager.isModelAvailable(DEFAULT_MODEL_ID)).toBe(true)
    expect(manager.getModelPath(DEFAULT_MODEL_ID)).toBe(
      join(modelsDir, q5.artifactName)
    )
  })

  test('can be removed', () => {
    const { manager } = q5Store({})
    writeFileSync(join(modelsDir, q5.artifactName), GGUF_BODY)
    expect(manager.deleteModel(DEFAULT_MODEL_ID)).toBe(true)
    expect(manager.isModelAvailable(DEFAULT_MODEL_ID)).toBe(false)
  })

  test('a launch download keeps it pending until it lands; removing it ends the wait', async () => {
    const { manager } = q5Store({ [q5Url]: GGUF_BODY })
    expect(manager.isModelDownloadPending(DEFAULT_MODEL_ID)).toBe(false)
    manager.awaitLaunchDownloads([DEFAULT_MODEL_ID])
    expect(manager.launchDownloadsAwaited()).toEqual([DEFAULT_MODEL_ID])
    expect(manager.isModelDownloadPending(DEFAULT_MODEL_ID)).toBe(true)
    // Nothing runs it before boot starts it.
    expect(manager.isModelDownloadNotRunning(DEFAULT_MODEL_ID)).toBe(true)

    await download(manager, DEFAULT_MODEL_ID)
    expect(manager.isModelDownloadPending(DEFAULT_MODEL_ID)).toBe(false)
    expect(manager.launchDownloadsAwaited()).toEqual([])

    manager.deleteModel(DEFAULT_MODEL_ID)
    expect(manager.isModelDownloadPending(DEFAULT_MODEL_ID)).toBe(false)
  })

  test('a failed launch download stays pending, with nothing running it', async () => {
    const { manager } = q5Store({})
    manager.awaitLaunchDownloads([DEFAULT_MODEL_ID])
    expect(last(await download(manager, DEFAULT_MODEL_ID)).error).toBeDefined()
    expect(manager.isModelDownloadPending(DEFAULT_MODEL_ID)).toBe(true)
    expect(manager.isModelDownloadNotRunning(DEFAULT_MODEL_ID)).toBe(true)
  })

  test('an installed Speech Model is never owed a launch download', () => {
    const { manager } = q5Store({})
    writeFileSync(join(modelsDir, q5.artifactName), GGUF_BODY)
    manager.awaitLaunchDownloads([DEFAULT_MODEL_ID])
    expect(manager.launchDownloadsAwaited()).toEqual([])
    expect(manager.isModelDownloadPending(DEFAULT_MODEL_ID)).toBe(false)
  })
})

describe('deleting ekko', () => {
  test('removes the GGUF only: ekko-pnc stays, and a hviske Dictation keeps Add punctuation', () => {
    putGguf()
    putPunctuationModel()
    writeFileSync(join(modelsDir, getSpeechModel(HVISKE)!.artifactName), 'w')
    const { manager } = store({})

    expect(manager.deleteModel(EKKO)).toBe(true)

    expect(existsSync(join(modelsDir, ekko.artifactName))).toBe(false)
    expect(manager.isModelAvailable(EKKO)).toBe(false)
    expect(manager.isPunctuationModelInstalled()).toBe(true)

    const availability = availabilityFrom(manager)
    const hviske = settings(HVISKE, true)
    expect(healDictationSettings(hviske, availability).unchanged).toBe(true)
    const plan = buildDictationPlan(hviske, availability)
    if (plan.status !== 'runnable') throw new Error('expected a runnable plan')
    expect(plan.punctuationRestoration).toBe(true)
  })
})

describe('downloading ekko', () => {
  test('fetches the GGUF and then ekko-pnc as one download with one progress value', async () => {
    const { manager, requested } = store(everything)
    const events = await download(manager)

    // Weighted by bytes: the 6-byte GGUF, then ekko-pnc's three 3-byte files, out of 15.
    expect(events).toEqual([
      { fraction: 6 / 15, done: false },
      { fraction: 9 / 15, done: false },
      { fraction: 12 / 15, done: false },
      { fraction: 1, done: false },
      { fraction: 1, done: true },
    ])
    expect(requested).toEqual([
      ekkoUrl,
      'https://pnc.test/pnc.int8.onnx',
      'https://pnc.test/config.json',
      'https://pnc.test/LICENSES/NOTICE',
    ])
    expect(manager.isModelAvailable(EKKO)).toBe(true)
    expect(manager.isPunctuationModelInstalled()).toBe(true)
  })

  test('fetches only the GGUF when ekko-pnc is already installed', async () => {
    putPunctuationModel()
    const { manager, requested } = store(everything)
    const events = await download(manager)

    expect(requested).toEqual([ekkoUrl])
    expect(last(events)).toEqual({ fraction: 1, done: true })
    expect(manager.isModelAvailable(EKKO)).toBe(true)
  })

  test('a GGUF that fails its sha256 is never installed, and ekko-pnc is not fetched', async () => {
    const { manager, requested } = store({
      ...everything,
      [ekkoUrl]: 'abcdeF',
    })
    const events = await download(manager)

    expect(last(events)).toEqual({
      fraction: 0,
      done: true,
      error:
        'The downloaded file did not match the expected checksum. Try the download again.',
    })
    expect(requested).toEqual([ekkoUrl])
    expect(readdirSync(modelsDir)).toEqual([])
  })

  test('when ekko-pnc fails the verified GGUF stays, the error shows, and ekko is not installed', async () => {
    const { manager } = store({ [ekkoUrl]: GGUF_BODY })
    const events = await download(manager)

    expect(last(events)).toEqual({
      fraction: 0,
      done: true,
      error:
        'Could not download the Danish punctuation model from emillykkegrann/ekko-pnc-ONNX ' +
        '(HTTP 404 for https://pnc.test/pnc.int8.onnx). Check your connection and try again.',
    })
    expect(readFileSync(join(modelsDir, ekko.artifactName), 'utf8')).toBe(
      GGUF_BODY
    )
    expect(existsSync(punctuationDir)).toBe(false)
    expect(manager.isModelAvailable(EKKO)).toBe(false)
  })

  test('a retry after ekko-pnc failed fetches only ekko-pnc', async () => {
    await download(store({ [ekkoUrl]: GGUF_BODY }).manager)

    const { manager, requested } = store(everything)
    const events = await download(manager)

    expect(requested).toEqual([
      'https://pnc.test/pnc.int8.onnx',
      'https://pnc.test/config.json',
      'https://pnc.test/LICENSES/NOTICE',
    ])
    expect(events).toEqual([
      { fraction: 1 / 3, done: false },
      { fraction: 2 / 3, done: false },
      { fraction: 1, done: false },
      { fraction: 1, done: true },
    ])
    expect(manager.isModelAvailable(EKKO)).toBe(true)
  })

  test('a cancel during ekko-pnc reports Cancelled and keeps the GGUF', async () => {
    const { fetch: serve } = fakeFetch(everything)
    // The user presses Cancel the moment the GGUF is in and ekko-pnc starts.
    const cancel = { press: () => {} }
    const fetch = async (url: string, init?: RequestInit) => {
      if (url.startsWith('https://pnc.test/')) {
        cancel.press()
        init?.signal?.throwIfAborted()
      }
      return serve(url)
    }
    const manager = new ModelManager({
      modelsDir,
      fetch,
      speechModel: (id) =>
        id === EKKO ? { ...ekko, sha256: GGUF_SHA256 } : getSpeechModel(id),
      punctuationModel: {
        dir: punctuationDir,
        files: PUNCTUATION_FILES,
        urlFor: (file) => `https://pnc.test/${file.path}`,
      },
    })
    cancel.press = () => manager.cancelDownload(EKKO)
    const events = await download(manager)

    expect(last(events)).toEqual({
      fraction: 0,
      done: true,
      error: 'Cancelled',
    })
    expect(existsSync(join(modelsDir, ekko.artifactName))).toBe(true)
    expect(manager.isModelAvailable(EKKO)).toBe(false)
  })
})

// ── Parakeet (ADR-0013) ─────────────────────────────────────────────────────────

const PARAKEET = 'parakeet-tdt-0.6b-v3'
const FLUID_SPEECH_PRO = 'fluid-speech-pro-q4_k'
const parakeet = getSpeechModel(PARAKEET)!
const fluidSpeechPro = getSpeechModel(FLUID_SPEECH_PRO)!
const parakeetUrl = singleFileModelDownloadUrl(parakeet)
const fluidUrl = singleFileModelDownloadUrl(fluidSpeechPro)

/** A store for `platform` whose Parakeet GGUFs are GGUF_BODY (the real ones are 644 MiB). */
function parakeetStore(
  files: Record<string, string>,
  platform: 'macos' | 'windows' = 'macos'
) {
  const { fetch, requested } = fakeFetch(files)
  const manager = new ModelManager({
    modelsDir,
    fetch,
    platform,
    speechModel: (id) => {
      const model = getSpeechModel(id)
      return model?.engine === 'parakeet'
        ? { ...model, sha256: GGUF_SHA256 }
        : model
    },
    punctuationModel: {
      dir: punctuationDir,
      files: PUNCTUATION_FILES,
      urlFor: (file) => `https://pnc.test/${file.path}`,
    },
  })
  return { manager, requested }
}

/** The Core ML install FluidAudio read, as a Mac that ran it still holds it. */
function putCoreMlInstall(folder = PARAKEET): string {
  const dir = join(modelsDir, folder)
  mkdirSync(join(dir, 'Encoder.mlmodelc'), { recursive: true })
  writeFileSync(join(dir, 'Encoder.mlmodelc', 'weight.bin'), 'old')
  writeFileSync(join(dir, 'parakeet_vocab.json'), '{}')
  return dir
}

const livePlanSettings = {
  ...settings(PARAKEET),
  transcriptionLanguageId: 'auto',
  streamMode: true,
}

function availabilityWithUpdates(manager: ModelManager): DictationAvailability {
  return {
    ...availabilityFrom(manager),
    isModelUpdatePending: (id) => manager.isModelUpdatePending(id),
  }
}

describe('Parakeet on macOS: one GGUF per Speech Model', () => {
  test('is installed with its GGUF on disk, and the helper is handed the file', () => {
    const { manager } = parakeetStore({})
    expect(manager.isModelAvailable(PARAKEET)).toBe(false)
    writeFileSync(join(modelsDir, parakeet.artifactName), GGUF_BODY)
    expect(manager.isModelAvailable(PARAKEET)).toBe(true)
    expect(manager.getParakeetModelPath(PARAKEET)).toBe(
      join(modelsDir, 'parakeet-tdt-0.6b-v3-q4_k.gguf')
    )
    expect(manager.getModelPath(FLUID_SPEECH_PRO)).toBe(
      join(modelsDir, 'fluid-speech-pro-q4_k.gguf')
    )
  })

  test('downloads Fluid Speech Pro from its Mirror, checked against its sha256', async () => {
    const { manager, requested } = parakeetStore({ [fluidUrl]: GGUF_BODY })
    const events = await download(manager, FLUID_SPEECH_PRO)
    expect(last(events)).toEqual({ fraction: 1, done: true })
    expect(requested).toEqual([fluidUrl])
    expect(manager.isModelAvailable(FLUID_SPEECH_PRO)).toBe(true)
  })

  test('a GGUF that fails its sha256 is never installed', async () => {
    const { manager } = parakeetStore({ [parakeetUrl]: 'tampered' })
    const events = await download(manager, PARAKEET)
    expect(last(events).error).toContain('checksum')
    expect(manager.isModelAvailable(PARAKEET)).toBe(false)
    expect(readdirSync(modelsDir).filter((f) => f.endsWith('.tmp'))).toEqual([])
  })
})

describe('a Speech Model download over a lossy network', () => {
  /**
   * Serves Parakeet V3's GGUF (GGUF_BODY) with its full Content-Length, but cuts the first
   * `cutShort` bodies off after three bytes, as a TLS record error mid-body does. Takes no
   * Range requests, so each retry starts over.
   */
  function lossyStore(cutShort: number) {
    let served = 0
    const manager = new ModelManager({
      modelsDir,
      platform: 'macos',
      fetch: async () => {
        served++
        const body = served <= cutShort ? GGUF_BODY.slice(0, 3) : GGUF_BODY
        const response = new Response(body, { status: 200 })
        response.headers.set('Content-Length', String(GGUF_BODY.length))
        return response
      },
      speechModel: (id) => {
        const model = getSpeechModel(id)
        return model?.engine === 'parakeet'
          ? { ...model, sha256: GGUF_SHA256 }
          : model
      },
      downloadRetryDelaysMs: [0, 0],
    })
    return { manager, served: () => served }
  }

  test('a GGUF cut short once is fetched again and installed', async () => {
    const { manager, served } = lossyStore(1)
    const events = await download(manager, PARAKEET)

    expect(last(events)).toEqual({ fraction: 1, done: true })
    expect(served()).toBe(2)
    expect(manager.isModelAvailable(PARAKEET)).toBe(true)
    expect(readdirSync(modelsDir)).toEqual([parakeet.artifactName])
  })

  test('a GGUF cut short every time is a network failure, not a checksum one, and leaves nothing', async () => {
    const { manager, served } = lossyStore(Infinity)
    const events = await download(manager, PARAKEET)

    expect(last(events)).toEqual({
      fraction: 0,
      done: true,
      error:
        'The download was interrupted. Check your connection and try again.',
    })
    expect(served()).toBe(3)
    expect(manager.isModelAvailable(PARAKEET)).toBe(false)
    expect(readdirSync(modelsDir)).toEqual([])
  })
})

describe('the browse-only Parakeet Quantizations on macOS', () => {
  const PARAKEET_Q8 = 'parakeet-tdt-0.6b-v3-q8_0'
  const parakeetQ8Url = singleFileModelDownloadUrl(getSpeechModel(PARAKEET_Q8)!)

  test("download from parakeet.cpp's repo and install under the Model ID", async () => {
    const { manager, requested } = parakeetStore({ [parakeetQ8Url]: GGUF_BODY })
    const events = await download(manager, PARAKEET_Q8)
    expect(last(events)).toEqual({ fraction: 1, done: true })
    expect(requested).toEqual([
      'https://huggingface.co/mudler/parakeet-cpp-gguf/resolve/07a08a3a405d20c5434b9a1442f6e6cf571f57ad/tdt-0.6b-v3-q8_0.gguf',
    ])
    expect(manager.isModelAvailable(PARAKEET_Q8)).toBe(true)
    expect(manager.getParakeetModelPath(PARAKEET_Q8)).toBe(
      join(modelsDir, 'parakeet-tdt-0.6b-v3-q8_0.gguf')
    )
    expect(existsSync(join(modelsDir, 'tdt-0.6b-v3-q8_0.gguf'))).toBe(false)
    // Its own file: Parakeet V3 q4_k is still not installed.
    expect(manager.isModelAvailable(PARAKEET)).toBe(false)
  })

  test('are never an update pending, and installing one leaves a Core ML install alone', async () => {
    const { manager } = parakeetStore({ [parakeetQ8Url]: GGUF_BODY })
    const coreMl = putCoreMlInstall()
    expect(manager.isModelUpdatePending(PARAKEET_Q8)).toBe(false)
    await download(manager, PARAKEET_Q8)
    expect(existsSync(coreMl)).toBe(true)
    expect(manager.isModelUpdatePending(PARAKEET)).toBe(true)
    expect(manager.modelsAwaitingUpdate()).toEqual([PARAKEET])
  })

  test('delete removes only their own GGUF', async () => {
    const { manager } = parakeetStore({ [parakeetQ8Url]: GGUF_BODY })
    writeFileSync(join(modelsDir, parakeet.artifactName), GGUF_BODY)
    await download(manager, PARAKEET_Q8)
    expect(manager.deleteModel(PARAKEET_Q8)).toBe(true)
    expect(manager.isModelAvailable(PARAKEET_Q8)).toBe(false)
    expect(manager.isModelAvailable(PARAKEET)).toBe(true)
  })
})

describe('Parakeet on Windows', () => {
  test('a macOS-only Quantization is not offered, and deleting it keeps the ONNX install', () => {
    const { manager } = parakeetStore({}, 'windows')
    const onnxDir = manager.getParakeetModelPath(PARAKEET)
    mkdirSync(onnxDir, { recursive: true })
    writeFileSync(join(onnxDir, 'vocab.txt'), 'v')
    for (const id of ['parakeet-tdt-0.6b-v3-q8_0', 'fluid-speech-pro-f32']) {
      expect(manager.isModelOffered(id)).toBe(false)
      expect(manager.isModelAvailable(id)).toBe(false)
      expect(manager.deleteModel(id)).toBe(false)
    }
    expect(existsSync(join(onnxDir, 'vocab.txt'))).toBe(true)
  })

  test('Parakeet V3 is the ONNX directory, and Fluid Speech Pro is not offered', async () => {
    const { manager, requested } = parakeetStore({}, 'windows')
    expect(manager.getParakeetModelPath(PARAKEET)).toBe(
      join(modelsDir, 'parakeet-tdt-0.6b-v3-onnx')
    )
    expect(manager.isModelOffered(FLUID_SPEECH_PRO)).toBe(false)
    expect(manager.isModelOffered(PARAKEET)).toBe(true)
    // A file under its macOS name is not an install on Windows.
    writeFileSync(join(modelsDir, fluidSpeechPro.artifactName), GGUF_BODY)
    expect(manager.isModelAvailable(FLUID_SPEECH_PRO)).toBe(false)
    const events = await download(manager, FLUID_SPEECH_PRO)
    expect(last(events).error).toContain('not available on this platform')
    expect(requested).toEqual([])
  })

  test('a Core ML folder is never an update on Windows', () => {
    const { manager } = parakeetStore({}, 'windows')
    putCoreMlInstall()
    expect(manager.isModelUpdatePending(PARAKEET)).toBe(false)
    expect(manager.modelsAwaitingUpdate()).toEqual([])
  })
})

/**
 * The update from FluidAudio (ADR-0013). A Mac that ran Parakeet V3 holds its Core ML install
 * and no GGUF: the Speech Model is "update pending", the selection is kept, the press says it
 * is waiting, and the old install goes only once the verified GGUF is in place.
 */
describe('the Parakeet V3 update on macOS', () => {
  test('a Core ML install with no GGUF is an update pending, not an install', () => {
    const { manager } = parakeetStore({})
    putCoreMlInstall()
    expect(manager.isModelAvailable(PARAKEET)).toBe(false)
    expect(manager.isModelUpdatePending(PARAKEET)).toBe(true)
    expect(manager.isModelUpdatePending(FLUID_SPEECH_PRO)).toBe(false)
    expect(manager.modelsAwaitingUpdate()).toEqual([PARAKEET])
  })

  test('so does an install still under the old -coreml folder name', () => {
    const { manager } = parakeetStore({})
    putCoreMlInstall('parakeet-tdt-0.6b-v3-coreml')
    expect(manager.isModelUpdatePending(PARAKEET)).toBe(true)
  })

  test('a folder of that name holding no Core ML model is not an update', () => {
    const { manager } = parakeetStore({})
    mkdirSync(join(modelsDir, PARAKEET))
    writeFileSync(join(modelsDir, PARAKEET, 'notes.txt'), 'mine')
    expect(manager.isModelUpdatePending(PARAKEET)).toBe(false)
  })

  test('the heal keeps the selection and Live Transcription; the press says it waits', () => {
    const { manager } = parakeetStore({})
    putCoreMlInstall()
    const availability = availabilityWithUpdates(manager)

    const healed = healDictationSettings(livePlanSettings, availability)
    expect(healed.unchanged).toBe(true)
    expect(healed.announcements).toEqual([])

    const plan = buildDictationPlan(livePlanSettings, availability)
    if (plan.status !== 'blocked') throw new Error('expected a blocked plan')
    expect(plan.reason).toBe('speech_model_update_pending')
  })

  test('the download installs the GGUF and only then removes the Core ML install', async () => {
    const { manager } = parakeetStore({ [parakeetUrl]: GGUF_BODY })
    const coreMl = putCoreMlInstall()
    const legacy = putCoreMlInstall('parakeet-tdt-0.6b-v3-coreml')
    // Boot: the GGUF is not there yet, so nothing is removed.
    manager.reconcileInstalls()
    expect(existsSync(coreMl)).toBe(true)

    const events = await download(manager, PARAKEET)
    expect(last(events)).toEqual({ fraction: 1, done: true })
    expect(manager.isModelAvailable(PARAKEET)).toBe(true)
    expect(existsSync(coreMl)).toBe(false)
    expect(existsSync(legacy)).toBe(false)
    expect(manager.isModelUpdatePending(PARAKEET)).toBe(false)

    const plan = buildDictationPlan(
      livePlanSettings,
      availabilityWithUpdates(manager)
    )
    expect(plan.status).toBe('runnable')
  })

  test('a failed download keeps the Core ML install and the pending update', async () => {
    const { manager } = parakeetStore({ [parakeetUrl]: 'tampered' })
    const coreMl = putCoreMlInstall()
    const events = await download(manager, PARAKEET)
    expect(last(events).error).toContain('checksum')
    expect(existsSync(coreMl)).toBe(true)
    expect(manager.isModelUpdatePending(PARAKEET)).toBe(true)
  })

  test('nothing downloading it is the state the press and readiness point at Update for', async () => {
    const { manager } = parakeetStore({ [parakeetUrl]: 'tampered' })
    putCoreMlInstall()
    const availability: DictationAvailability = {
      ...availabilityWithUpdates(manager),
      isModelUpdateNotDownloading: (id) =>
        manager.isModelUpdateNotDownloading(id),
    }
    // Before any download: an update nobody selected waits for Update.
    expect(manager.isModelUpdateNotDownloading(PARAKEET)).toBe(true)
    const idle = buildDictationPlan(livePlanSettings, availability)
    if (idle.status !== 'blocked') throw new Error('expected a blocked plan')
    expect(idle.updateNotDownloading).toBe(true)
    expect(idle.message).toContain('Press Update on Parakeet V3')

    // Running: the press says to follow it. Ended without installing, before the end is
    // reported, so the settings that end pushes carry it.
    let whileRunning: string | undefined
    let notDownloadingAtEnd: boolean | undefined
    await manager.downloadModel(PARAKEET, (_fraction, done) => {
      if (done) {
        notDownloadingAtEnd = manager.isModelUpdateNotDownloading(PARAKEET)
        return
      }
      const plan = buildDictationPlan(livePlanSettings, availability)
      if (plan.status === 'blocked') whileRunning = plan.message
    })
    expect(whileRunning).toContain('Follow the download')
    expect(notDownloadingAtEnd).toBe(true)

    const failed = buildDictationPlan(livePlanSettings, availability)
    if (failed.status !== 'blocked') throw new Error('expected a blocked plan')
    expect(failed.reason).toBe('speech_model_update_pending')
    expect(failed.updateNotDownloading).toBe(true)
    // The heal pass still keeps the selection and Live Transcription.
    expect(
      healDictationSettings(livePlanSettings, availability).unchanged
    ).toBe(true)
  })

  test('a Speech Model with no pending update is never "not downloading" an update', async () => {
    const { manager } = parakeetStore({ [parakeetUrl]: 'tampered' })
    await download(manager, PARAKEET)
    expect(manager.isModelUpdateNotDownloading(PARAKEET)).toBe(false)
  })

  test('at boot, a verified GGUF already on disk retires the Core ML install', () => {
    const { manager } = parakeetStore({})
    const coreMl = putCoreMlInstall()
    writeFileSync(join(modelsDir, parakeet.artifactName), GGUF_BODY)
    manager.reconcileInstalls()
    expect(existsSync(coreMl)).toBe(false)
    expect(readFileSync(join(modelsDir, parakeet.artifactName), 'utf8')).toBe(
      GGUF_BODY
    )
  })

  test('deleting Parakeet V3 removes the Core ML install too, ending the update', () => {
    const { manager } = parakeetStore({})
    const coreMl = putCoreMlInstall()
    expect(manager.deleteModel(PARAKEET)).toBe(true)
    expect(existsSync(coreMl)).toBe(false)
    expect(manager.isModelUpdatePending(PARAKEET)).toBe(false)

    // Now it heals as any deleted weights do.
    const healed = healDictationSettings(
      livePlanSettings,
      availabilityWithUpdates(manager)
    )
    // Nothing else is installed here, so the selection is left empty (ADR-0015).
    expect(healed.settings.speechModelId).toBeNull()
    expect(manager.deleteModel(PARAKEET)).toBe(false)
  })

  test('deleting it while pending removes a partial GGUF and the old temp folder too', () => {
    const { manager } = parakeetStore({})
    const coreMl = putCoreMlInstall()
    const coreMlTemp = putCoreMlInstall('parakeet-tdt-0.6b-v3.tmp')
    const partial = join(modelsDir, parakeet.artifactName + '.tmp')
    writeFileSync(partial, 'abc')
    expect(manager.deleteModel(PARAKEET)).toBe(true)
    expect(existsSync(coreMl)).toBe(false)
    expect(existsSync(coreMlTemp)).toBe(false)
    expect(existsSync(partial)).toBe(false)
    expect(manager.isModelUpdatePending(PARAKEET)).toBe(false)
  })
})
