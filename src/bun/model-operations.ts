/**
 * Downloading and removing Speech Model weights, for the window and the command line alike.
 *
 * One download per Speech Model at a time. A second request for weights already on their way
 * joins the running download instead of starting another, whichever surface asked first, so
 * the window's Models page shows a command-line download and `codictate models download`
 * waits on one the window started. Every download and every removal ends in the same heal
 * pass (ADR-0005): an availability change is what it corrects.
 *
 * The app asks too (`'app'`): at boot, for the new weights of a selected Speech Model whose
 * update is pending (`speechModelUpdatesToDownloadAtLaunch`), and for the weights of a
 * selection an older build shipped inside the app (`selectedSpeechModelsToDownloadAtLaunch`). Its download runs like the
 * window's (progress on the Models page, the window's Cancel stops it, nobody else's release
 * does) but never selects anything when it lands. The window's Update of a pending update is
 * the app's download too, so it selects nothing either.
 *
 * Removing weights stops their download first, and deletes only once the store has wound it
 * down, so a partial download is gone with the rest and nothing lands after the delete.
 *
 * A request right after a Cancel never joins the cancelled download. It starts a new one,
 * but only once the store has finished winding the old one down: `modelManager` keys its
 * abort controller and its temp file by Speech Model, so two downloads of the same weights
 * overlapping would delete each other's files.
 *
 * No platform imports: the weights store, the window pushes and the heal pass come in as
 * deps, so the tests need no app.
 */

import type { ModelDownloadProgress } from '../shared/types'

/** The part of `modelManager` this module drives. */
export interface SpeechModelStore {
  downloadModel(
    modelId: string,
    onProgress: (fraction: number, done: boolean, error?: string) => void
  ): Promise<void>
  cancelDownload(modelId: string): void
  deleteModel(modelId: string): boolean
}

export type ModelDownloadRequester = 'window' | 'command-line' | 'app'

export type ModelDownloadOutcome =
  | { status: 'installed' }
  | { status: 'cancelled' }
  | { status: 'failed'; message: string }

export interface ModelDownload {
  /** The shared download's progress from now on, as a fraction of 1. Returns unsubscribe. */
  onProgress(listener: (fraction: number) => void): () => void
  /** Settles after the heal pass when the weights landed, so a next command sees it. */
  result: Promise<ModelDownloadOutcome>
  /**
   * This requester no longer wants the weights. The download stops when nobody else asked
   * for it: a window that asked keeps it running, since the window has its own Cancel.
   */
  release(): void
}

export interface ModelOperations {
  download(modelId: string, requester: ModelDownloadRequester): ModelDownload
  /** The window's Cancel: stops the download for everyone waiting on it. */
  cancelDownload(modelId: string): void
  /**
   * Stops a running download of the weights, deletes them and runs the heal pass. False when
   * there was nothing to delete.
   */
  remove(modelId: string): Promise<boolean>
}

/**
 * The pending updates boot downloads: those of a Speech Model the user selected, for
 * Dictation or for File Transcription. Any other keeps its old install until the user
 * presses Update on the Models page, since nothing waits on it.
 */
export function speechModelUpdatesToDownloadAtLaunch(
  awaitingUpdate: readonly string[],
  selectedSpeechModelIds: readonly string[]
): string[] {
  return awaitingUpdate.filter((id) => selectedSpeechModelIds.includes(id))
}

/**
 * The Speech Model older builds shipped inside the app (ADR-0015), which their users have
 * selected with no download of their own. Only for recognising such a selection at launch:
 * nothing else treats it differently.
 */
export const FORMERLY_SHIPPED_SPEECH_MODEL_ID = 'large-v3-turbo-q5_0'

/**
 * The missing weights boot downloads for a selection: the Speech Model older builds shipped
 * inside the app, selected for Dictation or for File Transcription, and not installed. That
 * is a user upgrading from such a build, whose weights went with the old app (ADR-0015).
 * Asked before the boot heal pass, which then keeps the selection while the download runs.
 *
 * Never on a fresh install (onboarding not finished), where onboarding makes the choice and
 * downloads it, and never for any other missing Speech Model: weights deleted behind the
 * app's back are healed away as ever (ADR-0005), not fetched again. A Speech Model whose
 * update is pending has its own launch download (`speechModelUpdatesToDownloadAtLaunch`).
 */
export function selectedSpeechModelsToDownloadAtLaunch(
  selectedSpeechModelIds: readonly string[],
  state: {
    onboardingCompleted: boolean
    isModelAvailable(speechModelId: string): boolean
    isModelUpdatePending?(speechModelId: string): boolean
  }
): string[] {
  if (!state.onboardingCompleted) return []
  return selectedSpeechModelIds.filter(
    (id, index) =>
      id === FORMERLY_SHIPPED_SPEECH_MODEL_ID &&
      selectedSpeechModelIds.indexOf(id) === index &&
      !state.isModelAvailable(id) &&
      state.isModelUpdatePending?.(id) !== true
  )
}

export interface ModelOperationsDeps {
  store: SpeechModelStore
  /** To the window, when one is open. Never throws. */
  pushProgress(progress: ModelDownloadProgress): void
  pushAvailability(data: { modelId: string; available: boolean }): void
  /** The heal pass, the settings push and the tray sync that follow an availability change. */
  onAvailabilityChanged(): Promise<void>
  /**
   * Whether the Speech Model's update is pending (`modelManager.isModelUpdatePending`): the
   * window's download of it is the app's, which selects nothing. Absent means none.
   */
  isUpdatePending?(modelId: string): boolean
  log(event: string, data?: Record<string, unknown>): void
}

interface RunningDownload {
  requestedByWindow: boolean
  /** The app asked for it (a pending update): it keeps running when command lines release. */
  requestedByApp: boolean
  commandLineHolders: number
  cancelled: boolean
  listeners: Set<(fraction: number) => void>
  result: Promise<ModelDownloadOutcome>
  /** Resolves when the store's `downloadModel` has returned, cleanup included. */
  storeSettled: Promise<void>
}

export function createModelOperations(
  deps: ModelOperationsDeps
): ModelOperations {
  const running = new Map<string, RunningDownload>()

  const healAfterAvailabilityChange = async () => {
    try {
      await deps.onAvailabilityChanged()
    } catch (err) {
      deps.log('heal after availability change failed', { err: String(err) })
    }
  }

  const cancel = (modelId: string) => {
    const entry = running.get(modelId)
    if (entry) entry.cancelled = true
    deps.store.cancelDownload(modelId)
  }

  /** `after`: a cancelled download of the same weights the store is still winding down. */
  const start = (
    modelId: string,
    after: Promise<void> | null
  ): RunningDownload => {
    let settle!: (outcome: ModelDownloadOutcome) => void
    let storeSettled!: () => void
    const entry: RunningDownload = {
      requestedByWindow: false,
      requestedByApp: false,
      commandLineHolders: 0,
      cancelled: false,
      listeners: new Set(),
      result: new Promise((resolve) => {
        settle = resolve
      }),
      storeSettled: new Promise((resolve) => {
        storeSettled = resolve
      }),
    }
    running.set(modelId, entry)

    const finish = async (error: string | undefined) => {
      if (running.get(modelId) === entry) running.delete(modelId)
      if (error === undefined) {
        // The heal pass also settles the runnable-settings observer, which is what starts
        // ekko's warm-up when the weights that just landed are the selected ones.
        await healAfterAvailabilityChange()
        settle({ status: 'installed' })
      } else if (entry.cancelled) {
        settle({ status: 'cancelled' })
      } else {
        settle({ status: 'failed', message: error })
      }
    }

    const begin = () => {
      if (entry.cancelled) {
        // Cancelled while it waited for the previous one: the store never saw it.
        storeSettled()
        deps.pushProgress({
          modelId,
          progressFraction: 0,
          done: true,
          error: 'Cancelled',
          requestedByWindow: entry.requestedByWindow,
        })
        void finish('Cancelled')
        return
      }
      runInStore()
    }

    // Whether the store reported the end. The window's only way to learn a download ended is
    // a done event, so a store that throws instead gets one pushed for it below.
    let reportedDone = false
    const runInStore = () =>
      deps.store
        .downloadModel(modelId, (fraction, done, error) => {
          if (done) reportedDone = true
          deps.pushProgress({
            modelId,
            progressFraction: fraction,
            done,
            error,
            requestedByWindow: entry.requestedByWindow,
          })
          if (!done) {
            for (const listener of entry.listeners) listener(fraction)
            return
          }
          void finish(error)
        })
        .catch((err: unknown) => {
          deps.log('model download threw', { modelId, err: String(err) })
          if (reportedDone) return
          reportedDone = true
          const message = err instanceof Error ? err.message : 'Download failed'
          deps.pushProgress({
            modelId,
            progressFraction: 0,
            done: true,
            error: message,
            requestedByWindow: entry.requestedByWindow,
          })
          void finish(message)
        })
        .finally(storeSettled)

    if (after === null) begin()
    else void after.then(begin)
    return entry
  }

  return {
    download(modelId, asked) {
      // An update keeps the selection the user has, so the window's Update selects nothing.
      const requester =
        asked === 'window' && deps.isUpdatePending?.(modelId) === true
          ? 'app'
          : asked
      const current = running.get(modelId)
      const entry =
        current === undefined
          ? start(modelId, null)
          : current.cancelled
            ? start(modelId, current.storeSettled)
            : current
      if (requester === 'window') entry.requestedByWindow = true
      else if (requester === 'app') entry.requestedByApp = true
      else entry.commandLineHolders += 1

      let released = requester !== 'command-line'
      const ownListeners = new Set<(fraction: number) => void>()
      return {
        onProgress(listener) {
          entry.listeners.add(listener)
          ownListeners.add(listener)
          return () => {
            entry.listeners.delete(listener)
            ownListeners.delete(listener)
          }
        },
        result: entry.result,
        release() {
          for (const listener of ownListeners) entry.listeners.delete(listener)
          ownListeners.clear()
          if (released) return
          released = true
          entry.commandLineHolders -= 1
          if (
            running.get(modelId) === entry &&
            entry.commandLineHolders === 0 &&
            !entry.requestedByWindow &&
            !entry.requestedByApp
          ) {
            cancel(modelId)
          }
        },
      }
    },

    cancelDownload: cancel,

    async remove(modelId) {
      // A download of these weights stops first, and the store finishes winding it down
      // (its temp file removed, nothing renamed into place) before anything is deleted.
      const downloading = running.get(modelId)
      if (downloading !== undefined) {
        cancel(modelId)
        await downloading.storeSettled
      }
      // Deleting weights is never refused, so the configuration is what gets corrected: a
      // dangling selection, a Translate toggle with nothing to translate with, a Live
      // Transcription switched on without Parakeet.
      if (!deps.store.deleteModel(modelId)) return false
      deps.pushAvailability({ modelId, available: false })
      await healAfterAvailabilityChange()
      return true
    },
  }
}
