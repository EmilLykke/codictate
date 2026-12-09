import { useCallback, useEffect, useRef, useState } from 'react'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import type { AppSettings } from '../../../shared/types'
import {
  DEFAULT_MODEL_ID,
  SPEECH_MODEL_IDS,
} from '../../../shared/speech-models'
import { speechModelSelectionPatch } from '../../../shared/speech-model-selection'
import { appEvents } from '../../app-events'
import {
  downloadWhisperModel,
  fetchSettings,
  updateTranscriptionSettings,
} from '../../rpc'
import {
  afterFailedSelection,
  speechModelChoiceNeed,
  type OnboardingSpeechModelDownload,
  type SpeechModelChoiceNeed,
} from './onboarding-speech-model'

/**
 * The Speech Model chosen on the first onboarding screen, kept until onboarding completes. A
 * closed window is rebuilt from scratch while the main process keeps downloading, and a quit
 * app loses the download altogether; this is what tells the next window a choice was made.
 */
const CHOICE_STORAGE_KEY = 'codictate-onboarding-speech-model'

/**
 * How long a window that finds a remembered choice and nothing installed listens for the
 * download's progress before it shows the choice screen again. Progress is pushed for every
 * chunk received, so a running download speaks well inside this.
 */
const RUNNING_DOWNLOAD_GRACE_MS = 1500

/** The pause before trying a refused selection write again. */
const SELECTION_RETRY_DELAY_MS = 500

function readRememberedChoice(): string | null {
  try {
    const id = localStorage.getItem(CHOICE_STORAGE_KEY)
    return id !== null && SPEECH_MODEL_IDS.includes(id) ? id : null
  } catch {
    return null
  }
}

function writeRememberedChoice(id: string | null): void {
  try {
    if (id === null) localStorage.removeItem(CHOICE_STORAGE_KEY)
    else localStorage.setItem(CHOICE_STORAGE_KEY, id)
  } catch {
    // Storage is a convenience here; onboarding works without it.
  }
}

/**
 * Select an Installed Speech Model the way the Settings Models page does. False when the
 * main process refused the write or could not be asked.
 */
async function selectSpeechModel(
  queryClient: QueryClient,
  modelId: string
): Promise<boolean> {
  try {
    const current =
      queryClient.getQueryData<AppSettings>(['settings']) ??
      (await fetchSettings())
    if (current.speechModelId === modelId) return true
    const patch = speechModelSelectionPatch(current, modelId)
    queryClient.setQueryData(['settings'], { ...current, ...patch })
    const ok = await updateTranscriptionSettings(patch)
    if (!ok) queryClient.setQueryData(['settings'], await fetchSettings())
    return ok
  } catch {
    return false
  }
}

export interface OnboardingSpeechModel {
  /**
   * Onboarding is not completed, nothing is installed and nothing is downloading: the first
   * onboarding screen, the Speech Model choice, is what the window shows.
   */
  needsChoice: boolean
  /**
   * `needsChoice`'s reason, plus `choose-again`: the tracked download failed with nothing
   * installed, so the choice screen can offer Retry or another Speech Model.
   */
  choice: SpeechModelChoiceNeed
  /**
   * Listening for a download an earlier window of this setup left running, before deciding
   * whether the choice screen is needed. The window shows its loading state meanwhile.
   */
  checking: boolean
  /** The download onboarding is waiting for, or `null`. */
  download: OnboardingSpeechModelDownload | null
  /** The selected Speech Model is installed, so the try-out Dictation can run. */
  ready: boolean
  /** The Speech Model chosen in an earlier, unfinished setup, if any. */
  rememberedChoice: string | null
  /** Start the chosen Speech Model's download; it is selected once installed. */
  choose: (modelId: string) => void
  /** Start a failed download again, or the selection of the installed one. */
  retry: () => void
}

/**
 * The first-launch Speech Model (ADR-0015): which one the user chose, its download, and its
 * selection once installed. Lives in App rather than in a screen because the download runs
 * on behind the permission screen and the first onboarding steps, and its completion has to
 * select the Speech Model whichever of them is showing. The Settings Models page does that
 * selection for a window download, but it is not mounted until onboarding completes.
 */
export function useOnboardingSpeechModel(
  settings: AppSettings | undefined
): OnboardingSpeechModel {
  const queryClient = useQueryClient()
  const active = settings?.onboardingCompleted === false

  const [rememberedChoice] = useState(readRememberedChoice)
  const [checking, setChecking] = useState(() => rememberedChoice !== null)
  const [download, setDownload] =
    useState<OnboardingSpeechModelDownload | null>(null)
  // Installed by a download that finished before the settings push that reports it.
  const [justInstalled, setJustInstalled] = useState<ReadonlySet<string>>(
    () => new Set()
  )
  const trackedIdRef = useRef<string | null>(null)
  const anyInstalledRef = useRef(false)
  const fallbackSelectionRef = useRef<string | null>(null)
  const failedSelectionsRef = useRef(0)
  // Bumped to rerun the fallback selection after a refused write.
  const [selectionRetries, setSelectionRetries] = useState(0)
  // Selection gave up and reported it as a failed download; only Retry starts it again.
  const [selectionGaveUp, setSelectionGaveUp] = useState(false)

  const availability = settings?.modelAvailability
  const isInstalled = useCallback(
    (id: string) => availability?.[id] === true || justInstalled.has(id),
    [availability, justInstalled]
  )
  const anyInstalled =
    justInstalled.size > 0 ||
    Object.values(availability ?? {}).some((available) => available)
  const selectedId = settings?.speechModelId ?? ''
  const ready = !active || (selectedId !== '' && isInstalled(selectedId))

  useEffect(() => {
    anyInstalledRef.current = anyInstalled
  }, [anyInstalled])

  /**
   * Selects an Installed Speech Model. A refused write clears the guard that stops the
   * fallback effect repeating itself and reruns that effect shortly, a bounded number of
   * times; then it reports the failure with Retry, so the try-out step never waits forever.
   */
  const select = useCallback(
    async (modelId: string) => {
      fallbackSelectionRef.current = modelId
      if (await selectSpeechModel(queryClient, modelId)) {
        failedSelectionsRef.current = 0
        return
      }
      if (fallbackSelectionRef.current === modelId) {
        fallbackSelectionRef.current = null
      }
      failedSelectionsRef.current += 1
      if (afterFailedSelection(failedSelectionsRef.current) === 'retry') {
        window.setTimeout(
          () => setSelectionRetries((n) => n + 1),
          SELECTION_RETRY_DELAY_MS
        )
        return
      }
      failedSelectionsRef.current = 0
      setSelectionGaveUp(true)
      setDownload({
        status: 'failed',
        modelId,
        error: "Codictate couldn't switch to it. Try again.",
      })
    },
    [queryClient]
  )

  useEffect(() => {
    if (settings?.onboardingCompleted === true) writeRememberedChoice(null)
  }, [settings?.onboardingCompleted])

  useEffect(() => {
    if (!checking) return
    const timer = window.setTimeout(
      () => setChecking(false),
      RUNNING_DOWNLOAD_GRACE_MS
    )
    return () => window.clearTimeout(timer)
  }, [checking])

  useEffect(() => {
    if (!active) return
    return appEvents.on(
      'modelDownloadProgress',
      ({ modelId, progressFraction, done, error, requestedByWindow }) => {
        const tracked = trackedIdRef.current
        if (tracked === null) {
          // A window closed mid-setup is rebuilt empty while the main process keeps
          // downloading what it asked for: pick that download up. Only with nothing
          // installed, so a download started some other way never becomes the selection.
          if (done || !requestedByWindow || anyInstalledRef.current) return
          trackedIdRef.current = modelId
        } else if (tracked !== modelId) {
          return
        }
        if (!done) {
          setChecking(false)
          setDownload({
            status: 'downloading',
            modelId,
            fraction: progressFraction,
          })
          return
        }
        if (error !== undefined) {
          setDownload({ status: 'failed', modelId, error })
          return
        }
        trackedIdRef.current = null
        setJustInstalled((prev) => new Set(prev).add(modelId))
        setDownload(null)
        void select(modelId)
      }
    )
  }, [active, select])

  // Something is installed but nothing usable is selected, and no download is coming: a
  // download that finished while the window was closed, or an install from before this
  // setup. Select it, preferring the one the user chose, so the try-out Dictation can run.
  useEffect(() => {
    if (!active || ready || selectionGaveUp) return
    if (download?.status === 'downloading') return
    const target = [rememberedChoice, DEFAULT_MODEL_ID, ...SPEECH_MODEL_IDS]
      .filter((id): id is string => id !== null)
      .find(isInstalled)
    if (target === undefined || fallbackSelectionRef.current === target) return
    void select(target)
  }, [
    active,
    ready,
    download,
    rememberedChoice,
    isInstalled,
    select,
    selectionGaveUp,
    selectionRetries,
  ])

  const choose = useCallback((modelId: string) => {
    writeRememberedChoice(modelId)
    trackedIdRef.current = modelId
    setChecking(false)
    setDownload({ status: 'downloading', modelId, fraction: 0 })
    // Joins the download when one of the same weights is already running.
    downloadWhisperModel(modelId)
  }, [])

  const retry = useCallback(() => {
    if (download?.status !== 'failed') return
    if (selectionGaveUp) {
      setSelectionGaveUp(false)
      setDownload(null)
      void select(download.modelId)
      return
    }
    choose(download.modelId)
  }, [choose, download, select, selectionGaveUp])

  const choice = speechModelChoiceNeed({
    onboardingActive: active,
    anyInstalled,
    checking,
    download,
  })

  return {
    needsChoice: choice === 'choose',
    choice,
    checking: active && !anyInstalled && download === null && checking,
    download,
    ready,
    rememberedChoice,
    choose,
    retry,
  }
}
