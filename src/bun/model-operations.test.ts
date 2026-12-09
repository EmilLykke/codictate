import { describe, expect, test } from 'bun:test'
import type { ModelDownloadProgress } from '../shared/types'
import {
  createModelOperations,
  selectedSpeechModelsToDownloadAtLaunch,
  speechModelUpdatesToDownloadAtLaunch,
  type SpeechModelStore,
} from './model-operations'

type Progress = (fraction: number, done: boolean, error?: string) => void

/** A weights store whose downloads only move when the test says so. */
class FakeStore implements SpeechModelStore {
  starts: string[] = []
  cancels: string[] = []
  deletes: string[] = []
  deleteAnswer = true
  readonly callbacks = new Map<string, Progress>()

  downloadModel(modelId: string, onProgress: Progress) {
    this.starts.push(modelId)
    this.callbacks.set(modelId, onProgress)
    return Promise.resolve()
  }
  cancelDownload(modelId: string) {
    this.cancels.push(modelId)
    this.callbacks.get(modelId)?.(0, true, 'Cancelled')
  }
  deleteModel(modelId: string) {
    this.deletes.push(modelId)
    return this.deleteAnswer
  }
  report(modelId: string, fraction: number, done = false, error?: string) {
    this.callbacks.get(modelId)!(fraction, done, error)
  }
}

function setup(updatesPending: readonly string[] = []) {
  const store = new FakeStore()
  const pushed: ModelDownloadProgress[] = []
  const availability: { modelId: string; available: boolean }[] = []
  let heals = 0
  const operations = createModelOperations({
    store,
    pushProgress: (p) => pushed.push(p),
    pushAvailability: (a) => availability.push(a),
    onAvailabilityChanged: async () => {
      heals += 1
    },
    isUpdatePending: (id) => updatesPending.includes(id),
    log: () => {},
  })
  return {
    store,
    pushed,
    availability,
    operations,
    get heals() {
      return heals
    },
  }
}

describe('createModelOperations', () => {
  test('a second request joins the running download', async () => {
    const s = setup()
    const fromCommandLine = s.operations.download('m', 'command-line')
    const fractions: number[] = []
    fromCommandLine.onProgress((f) => fractions.push(f))
    s.store.report('m', 0.1)
    expect(s.pushed[s.pushed.length - 1]).toMatchObject({
      requestedByWindow: false,
    })

    s.operations.download('m', 'window')
    expect(s.store.starts).toEqual(['m'])
    s.store.report('m', 0.5)
    expect(s.pushed[s.pushed.length - 1]).toMatchObject({
      modelId: 'm',
      progressFraction: 0.5,
      done: false,
      requestedByWindow: true,
    })
    expect(fractions).toEqual([0.1, 0.5])

    s.store.report('m', 1, true)
    expect(await fromCommandLine.result).toEqual({ status: 'installed' })
    expect(s.heals).toBe(1)
  })

  test('the heal pass runs before a finished download settles', async () => {
    const s = setup()
    const download = s.operations.download('m', 'command-line')
    s.store.report('m', 1, true)
    let healsAtSettle = -1
    await download.result.then(() => {
      healsAtSettle = s.heals
    })
    expect(healsAtSettle).toBe(1)
  })

  test('released by its only requester, the download stops', async () => {
    const s = setup()
    const download = s.operations.download('m', 'command-line')
    download.release()
    download.release()
    expect(s.store.cancels).toEqual(['m'])
    expect(await download.result).toEqual({ status: 'cancelled' })
    expect(s.heals).toBe(0)
  })

  test('a window that asked for it keeps it running', () => {
    const s = setup()
    s.operations.download('m', 'window')
    const download = s.operations.download('m', 'command-line')
    download.release()
    expect(s.store.cancels).toEqual([])
  })

  test('an update the app started keeps running when a command line releases it, and selects nothing', async () => {
    const s = setup()
    const update = s.operations.download('m', 'app')
    const fromCommandLine = s.operations.download('m', 'command-line')
    fromCommandLine.release()
    update.release()
    expect(s.store.cancels).toEqual([])
    s.store.report('m', 0.5)
    // Not the window's: the window shows its progress but does not select it when it lands.
    expect(s.pushed[s.pushed.length - 1]).toMatchObject({
      modelId: 'm',
      requestedByWindow: false,
    })
    s.store.report('m', 1, true)
    expect(await update.result).toEqual({ status: 'installed' })
    expect(s.heals).toBe(1)
  })

  test("the window's Cancel stops an update the app started", async () => {
    const s = setup()
    const update = s.operations.download('m', 'app')
    s.operations.cancelDownload('m')
    expect(await update.result).toEqual({ status: 'cancelled' })
  })

  test("the window's Cancel stops it for the command line too", async () => {
    const s = setup()
    const download = s.operations.download('m', 'command-line')
    s.operations.cancelDownload('m')
    expect(await download.result).toEqual({ status: 'cancelled' })
  })

  test('a store that throws still tells the window the download ended', async () => {
    const s = setup()
    s.store.downloadModel = (modelId: string) => {
      s.store.starts.push(modelId)
      return Promise.reject(new Error('EACCES: models folder'))
    }
    const download = s.operations.download('m', 'window')
    expect(await download.result).toEqual({
      status: 'failed',
      message: 'EACCES: models folder',
    })
    expect(s.pushed).toEqual([
      {
        modelId: 'm',
        progressFraction: 0,
        done: true,
        error: 'EACCES: models folder',
        requestedByWindow: true,
      },
    ])
  })

  test('a store that reported the end and then threw pushes no second end', async () => {
    const s = setup()
    s.store.downloadModel = (_modelId: string, onProgress: Progress) => {
      onProgress(0, true, 'Network down')
      return Promise.reject(new Error('late throw'))
    }
    const download = s.operations.download('m', 'window')
    expect(await download.result).toEqual({
      status: 'failed',
      message: 'Network down',
    })
    await Promise.resolve()
    expect(s.pushed.filter((p) => p.done)).toHaveLength(1)
  })

  test('a failure carries its message, and the next request starts afresh', async () => {
    const s = setup()
    const download = s.operations.download('m', 'command-line')
    s.store.report('m', 0, true, 'HTTP 404')
    expect(await download.result).toEqual({
      status: 'failed',
      message: 'HTTP 404',
    })
    s.operations.download('m', 'command-line')
    expect(s.store.starts).toEqual(['m', 'm'])
  })

  describe('a request right after Cancel', () => {
    /**
     * Like `modelManager`: a cancel only aborts, and the download reports and returns later,
     * after it has removed its temp file.
     */
    class SlowCancelStore extends FakeStore {
      readonly returns = new Map<string, (() => void)[]>()
      override downloadModel(modelId: string, onProgress: Progress) {
        this.starts.push(modelId)
        this.callbacks.set(modelId, onProgress)
        return new Promise<void>((resolve) => {
          const list = this.returns.get(modelId) ?? []
          list.push(resolve)
          this.returns.set(modelId, list)
        })
      }
      override cancelDownload(modelId: string) {
        this.cancels.push(modelId)
      }
      /** The oldest download of `modelId` reports `done` and returns. */
      windDown(modelId: string, error?: string) {
        this.callbacks.get(modelId)!(0, true, error)
        this.returns.get(modelId)!.shift()!()
      }
    }

    function slowSetup() {
      const store = new SlowCancelStore()
      const pushed: ModelDownloadProgress[] = []
      const operations = createModelOperations({
        store,
        pushProgress: (p) => pushed.push(p),
        pushAvailability: () => {},
        onAvailabilityChanged: async () => {},
        log: () => {},
      })
      return { store, pushed, operations }
    }

    const flush = async () => {
      for (let i = 0; i < 10; i++) await Promise.resolve()
    }

    test('does not join the cancelled download, and starts once it has wound down', async () => {
      const s = slowSetup()
      const first = s.operations.download('m', 'window')
      s.operations.cancelDownload('m')
      const second = s.operations.download('m', 'window')
      await flush()
      // The cancelled one still holds the store's temp file: nothing new yet.
      expect(s.store.starts).toEqual(['m'])

      s.store.windDown('m', 'Cancelled')
      expect(await first.result).toEqual({ status: 'cancelled' })
      await flush()
      expect(s.store.starts).toEqual(['m', 'm'])

      // A third request joins the fresh download, not the old one.
      const third = s.operations.download('m', 'command-line')
      await flush()
      expect(s.store.starts).toEqual(['m', 'm'])

      s.store.callbacks.get('m')!(1, true)
      expect(await second.result).toEqual({ status: 'installed' })
      expect(await third.result).toEqual({ status: 'installed' })
    })

    test('remove stops a running download and deletes once it has wound down', async () => {
      const s = slowSetup()
      const download = s.operations.download('m', 'app')
      let removed: boolean | undefined
      void s.operations.remove('m').then((answer) => {
        removed = answer
      })
      await flush()
      expect(s.store.cancels).toEqual(['m'])
      // The store still holds its temp file: nothing deleted yet.
      expect(s.store.deletes).toEqual([])

      s.store.windDown('m', 'Cancelled')
      expect(await download.result).toEqual({ status: 'cancelled' })
      await flush()
      expect(s.store.deletes).toEqual(['m'])
      expect(removed).toBe(true)
    })

    test('cancelled again before it began, it never reaches the store', async () => {
      const s = slowSetup()
      s.operations.download('m', 'window')
      s.operations.cancelDownload('m')
      const second = s.operations.download('m', 'window')
      s.operations.cancelDownload('m')
      s.store.windDown('m', 'Cancelled')
      expect(await second.result).toEqual({ status: 'cancelled' })
      await flush()
      expect(s.store.starts).toEqual(['m'])
      expect(s.pushed[s.pushed.length - 1]).toMatchObject({
        modelId: 'm',
        done: true,
      })
    })
  })

  test("the window's Update of a pending update selects nothing, and outlives a command line's release", async () => {
    const s = setup(['m'])
    s.operations.download('m', 'window')
    const cli = s.operations.download('m', 'command-line')
    cli.release()
    expect(s.store.cancels).toEqual([])
    s.store.report('m', 0.5)
    expect(s.pushed[s.pushed.length - 1]).toMatchObject({
      modelId: 'm',
      requestedByWindow: false,
    })
    // A Speech Model with no pending update is the window's, which selects it when it lands.
    s.operations.download('other', 'window')
    s.store.report('other', 0.5)
    expect(s.pushed[s.pushed.length - 1]).toMatchObject({
      modelId: 'other',
      requestedByWindow: true,
    })
  })

  test('remove pushes availability and heals; nothing to delete does neither', async () => {
    const s = setup()
    expect(await s.operations.remove('m')).toBe(true)
    expect(s.availability).toEqual([{ modelId: 'm', available: false }])
    expect(s.heals).toBe(1)
    s.store.deleteAnswer = false
    expect(await s.operations.remove('m')).toBe(false)
    expect(s.heals).toBe(1)
  })
})

describe('speechModelUpdatesToDownloadAtLaunch', () => {
  test('downloads a pending update only for a selected Speech Model', () => {
    expect(
      speechModelUpdatesToDownloadAtLaunch(['parakeet'], ['large', 'parakeet'])
    ).toEqual(['parakeet'])
    expect(
      speechModelUpdatesToDownloadAtLaunch(['parakeet'], ['large'])
    ).toEqual([])
    expect(speechModelUpdatesToDownloadAtLaunch([], ['parakeet'])).toEqual([])
  })
})

/**
 * ADR-0015: a user upgrading from a build that shipped Large V3 Turbo q5 inside the app still
 * has it selected, and its weights went with the old app.
 */
describe('selectedSpeechModelsToDownloadAtLaunch', () => {
  const Q5 = 'large-v3-turbo-q5_0'
  const state = (
    overrides: Partial<
      Parameters<typeof selectedSpeechModelsToDownloadAtLaunch>[1]
    > = {}
  ) => ({
    onboardingCompleted: true,
    isModelAvailable: () => false,
    ...overrides,
  })

  test('downloads the formerly shipped Speech Model when it is selected and missing', () => {
    expect(selectedSpeechModelsToDownloadAtLaunch([Q5], state())).toEqual([Q5])
    expect(
      selectedSpeechModelsToDownloadAtLaunch(['parakeet', Q5, Q5], state())
    ).toEqual([Q5])
  })

  test('never on a fresh install: onboarding makes the choice', () => {
    expect(
      selectedSpeechModelsToDownloadAtLaunch(
        [Q5],
        state({ onboardingCompleted: false })
      )
    ).toEqual([])
  })

  test('not when it is installed, or its update is pending', () => {
    expect(
      selectedSpeechModelsToDownloadAtLaunch(
        [Q5],
        state({ isModelAvailable: (id) => id === Q5 })
      )
    ).toEqual([])
    expect(
      selectedSpeechModelsToDownloadAtLaunch(
        [Q5],
        state({ isModelUpdatePending: (id) => id === Q5 })
      )
    ).toEqual([])
  })

  test('never for any other missing selection: that heals as deleted weights', () => {
    expect(
      selectedSpeechModelsToDownloadAtLaunch(['small-q5_1'], state())
    ).toEqual([])
  })
})
