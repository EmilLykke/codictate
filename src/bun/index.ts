import { readdirSync } from 'node:fs'
import { homedir, userInfo } from 'node:os'
import { join } from 'node:path'
import Electrobun, { Updater, Utils } from 'electrobun/bun'
import type { PermissionState, SettingsPane } from '../shared/types'
import { findDevices, type AudioDeviceSnapshot } from './utils/audio/devices'
import { duckDelayAfterStartChimeMs } from './utils/sound/play-sound'
import { restoreLeftoverAudioDucking } from './utils/audio/audio-ducking'
import { checkMicrophoneAuthorization } from './utils/audio/check-mic-authorization'
import { checkNativePermissions } from './utils/keyboard/check-native-permissions'
import { createProductionAppConfig } from './AppConfig/production'
import { setupApplicationMenu } from './setup-menu'
import { setupTray } from './setup-tray'
import { setupRecording } from './setup-recording'
import { setupWindow } from './setup-window'
import { createDockIcon } from './utils/window/dock-icon'
import {
  setupIndicatorWindow,
  type IndicatorWindowHandle,
} from './setup-indicator-window'
import { setOnAutoDisable, log } from './utils/logger'
import { HistoryManager } from './utils/history/history-manager'
import { StatsManager } from './utils/stats/stats-manager'
import {
  APP_DATA_DIR,
  DEV_DATA_ROOT,
  RECORDING_PATH,
  getPlatformCapabilities,
} from './platform/runtime'
import { modelManager } from './utils/whisper/model-manager'
import { speechModelUpdatesToDownloadAtLaunch } from './model-operations'
import { SPEECH_MODELS } from '../shared/speech-models'
import { killParakeetSessions } from './utils/whisper/engines/parakeet-session'
import { appPunctuationRestorer } from './utils/punctuation/app-punctuation-restorer'
import { createPunctuationWarmup } from './utils/punctuation/punctuation-warmup'
import {
  createEkkoWarmup,
  installEkkoWarmup,
} from './utils/whisper/ekko-warmup'
import { warmUpEkko } from './utils/whisper/engines/ekko-engine'
import type {
  BlockedDictationPlan,
  DictationPlan,
} from '../shared/dictation-plan'
import type { FailedTranscription } from './utils/whisper/engines/transcription'
import { resolveAppIdentity } from './command-line/app-identity'
import {
  commandLineEndpoint,
  readHiddenLaunchMarker,
  removeHiddenLaunchMarker,
  hiddenLaunchMarkerPath,
} from './command-line/endpoint'
import {
  createCommandHandlers,
  deferredCommandHandlers,
} from './command-line/handlers'
import type { CommandHandlers } from './command-line/session'
import type { CommandLineDictationControl } from './dictation/command-line-dictation'
import {
  startCommandLineServer,
  type CommandLineServer,
  type CommandLineStart,
} from './command-line/transport'
import {
  createFileTranscriptionQueue,
  productionFileTranscriptionDeps,
} from './file-transcription'

/**
 * Single instance, before anything else boots (`command-line/single-instance.ts`). Starting
 * the command-line server is the claim: when another Codictate with this bundle identifier
 * holds the instance lock or the endpoint, it is asked to show its window and this one quits
 * without touching config, models, keyboard, tray or window. Otherwise this instance serves
 * the socket now, so a client already waiting for a hidden launch can connect; its request
 * waits in `deferredCommandHandlers` until the app below is ready to answer.
 */
const appIdentity = await resolveAppIdentity()

function currentUsername(): string {
  try {
    return userInfo().username
  } catch {
    return process.env.USERNAME || process.env.USER || 'user'
  }
}

if (DEV_DATA_ROOT !== null)
  log('app', 'CODICTATE_DATA_ROOT is set: all app data lives under it', {
    root: DEV_DATA_ROOT,
  })

const cliEndpoint = commandLineEndpoint({
  platform: process.platform,
  appDataDir: APP_DATA_DIR,
  identifier: appIdentity.identifier,
  username: currentUsername(),
  uid: process.getuid?.() ?? -1,
})

let resolveCommandHandlers: (handlers: CommandHandlers) => void = () => {}
const commandHandlersReady = new Promise<CommandHandlers>((resolve) => {
  resolveCommandHandlers = resolve
})

const hiddenLaunchMarker = hiddenLaunchMarkerPath(
  APP_DATA_DIR,
  appIdentity.identifier
)
/** The command line asked for this launch: boot to the tray, with no window. */
const launchedHidden = readHiddenLaunchMarker(hiddenLaunchMarker, Date.now())

const commandLineStart: CommandLineStart = await startCommandLineServer(
  cliEndpoint,
  deferredCommandHandlers(commandHandlersReady),
  (message, data) => log('command-line', message, data),
  { showRunningApp: !launchedHidden }
).catch((error: unknown) => ({ status: 'unavailable' as const, error }))

if (commandLineStart.status === 'another-instance') {
  console.log(
    launchedHidden
      ? 'Codictate is already running.'
      : 'Codictate is already running; asked it to show its window.'
  )
  Utils.quit()
  // `quit` exits the process; never let the rest of boot run in the meantime.
  await new Promise<never>(() => {})
}

const commandLineServer: CommandLineServer | null =
  commandLineStart.status === 'serving' ? commandLineStart.server : null
if (commandLineStart.status === 'unavailable') {
  // Still the only instance: this is not another app holding the endpoint, so the app runs
  // without its command line, and the client reports it as unavailable.
  console.error('Command line server failed to start:', commandLineStart.error)
  log('command-line', 'server failed to start', {
    err: String(commandLineStart.error),
  })
}

// Left in place briefly so a second instance racing this one also boots hidden (see
// `readHiddenLaunchMarker`); a stale marker is removed at once.
if (launchedHidden) {
  setTimeout(() => removeHiddenLaunchMarker(hiddenLaunchMarker), 15_000)
} else {
  removeHiddenLaunchMarker(hiddenLaunchMarker)
}

const DEV_SERVER_PORT = 5173
const DEV_SERVER_URL = `http://localhost:${DEV_SERVER_PORT}`

const INPUT_MONITORING_PREFS_URL =
  'x-apple.systempreferences:com.apple.preference.security?Privacy_ListenEvent'

function checkDocumentsPermission(): boolean {
  try {
    readdirSync(join(homedir(), 'Documents'))
    return true
  } catch {
    return false
  }
}

/** Only touch ~/Documents (TCC) once the user has completed the step before it.
 *  Permission order: Accessibility → Documents → Microphone → Input Monitoring.
 *  So we probe as soon as accessibility is granted (or all native perms are done). */
function shouldProbeDocuments(
  p: Pick<PermissionState, 'inputMonitoring' | 'microphone' | 'accessibility'>
): boolean {
  return p.accessibility
}

function mergeDocumentsField(
  nativeSlice: Pick<
    PermissionState,
    'inputMonitoring' | 'microphone' | 'accessibility'
  >,
  previousDocuments: boolean
): boolean {
  if (shouldProbeDocuments(nativeSlice)) return checkDocumentsPermission()
  return previousDocuments
}

async function getMainViewUrl(): Promise<string> {
  const channel = await Updater.localInfo.channel()
  if (channel === 'dev') {
    try {
      await fetch(DEV_SERVER_URL, { method: 'HEAD' })
      console.log(`HMR enabled: Using Vite dev server at ${DEV_SERVER_URL}`)
      return DEV_SERVER_URL
    } catch {
      console.log(
        "Vite dev server not running. Run 'bun run dev:hmr' for HMR support."
      )
    }
  }
  return 'views://mainview/index.html'
}

const url = await getMainViewUrl()

// Before the first availability read: a Core ML install whose replacement GGUF is already
// verified on disk (ADR-0013) goes now. `isModelAvailable` is a pure question, so this is the
// boot half of the write work (the other half runs when a download finishes). A Core ML
// install whose GGUF is not here yet stays, and makes its Speech Model "update pending": the
// heal pass in `AppConfig.load()` keeps that selection, and its download starts below.
modelManager.reconcileInstalls()

export const UserAppConfig = createProductionAppConfig()
await UserAppConfig.load()

/**
 * One File Transcription queue for the command line and the window. A File Transcription
 * blocked by Add punctuation with its Punctuation Model gone runs the heal pass, as a blocked
 * Dictation does, then shows the window the switch turned off. The heal changes the settings
 * before its first await, so the refusal that says so is already true.
 */
const fileTranscriptions = createFileTranscriptionQueue(
  productionFileTranscriptionDeps(UserAppConfig, () => {
    UserAppConfig.healRunnableSettings()
      .then(() => pushSettingsToWebview())
      .catch((err) =>
        log('file-transcription', 'heal after a blocked plan failed', {
          err: String(err),
        })
      )
  })
)

const historyManager = new HistoryManager(() =>
  UserAppConfig.getHistoryStoragePath()
)

const statsManager = new StatsManager(() =>
  UserAppConfig.getHistoryStoragePath()
)

// The boot heal that used to live here - one field-specific check for Translate to English
// and another for Live Transcription - is now `AppConfig.load()`'s own heal pass over the
// whole runnable slice, so there is a single definition of what "runnable" means.

let deviceSnapshot: AudioDeviceSnapshot = await findDevices()
let devices = deviceSnapshot.devices
duckDelayAfterStartChimeMs()
// A volume a killed helper left lowered comes back before anything else can record.
await restoreLeftoverAudioDucking()

let currentPermissions: PermissionState = {
  inputMonitoring: false,
  microphone: false,
  accessibility: false,
  documents: false,
}

function allPermissionsGranted(p: PermissionState): boolean {
  return p.inputMonitoring && p.microphone && p.accessibility && p.documents
}

// Forward-declared — closures capture by reference, so they'll be
// initialised by the time any callback actually fires.
// eslint-disable-next-line prefer-const
let trayHandlers: ReturnType<typeof setupTray>
// eslint-disable-next-line prefer-const
let menuHandlers: ReturnType<typeof setupApplicationMenu>

const indicatorRef: { current: IndicatorWindowHandle | null } = {
  current: null,
}

const pushInitialState = () => {
  win.send.updateStatus({ status: 'ready' })
  indicatorRef.current?.onAppStatus('ready')
  win.send.updatePermissions(currentPermissions)
  // Push availability for every Speech Model so the UI knows what's downloaded.
  for (const model of SPEECH_MODELS) {
    win.send.updateModelAvailability({
      modelId: model.id,
      available: modelManager.isModelAvailable(model.id),
    })
  }
  keyboard.checkPermissions()
}

const onApplyUpdate = async () => {
  if (!Updater.updateInfo()?.updateReady) {
    // UI state is stale — re-run the full check so state syncs back up.
    void checkForUpdates()
    return
  }
  try {
    await Updater.applyUpdate()
  } catch (e) {
    console.error('Failed to apply update:', e)
    try {
      win.send.updateCheckStatus({
        state: 'error',
        message: 'Failed to apply update. Please restart the app manually.',
      })
    } catch {
      /* window may be closed */
    }
  }
}

const win = setupWindow({
  url,
  appConfig: UserAppConfig,
  openWindowOnLaunch: !launchedHidden,
  dockIcon: createDockIcon({
    supportsDockIcon: getPlatformCapabilities().supportsDockIcon,
    showDockIcon: () => UserAppConfig.getShowDockIcon(),
    isVisible: () => Utils.isDockIconVisible(),
    setVisible: (visible) => Utils.setDockIconVisible(visible),
  }),
  getCurrentDeviceSnapshot: () => deviceSnapshot,
  getPermissions: async () => {
    let accessibility = currentPermissions.accessibility
    let inputMonitoring = currentPermissions.inputMonitoring
    let microphone = currentPermissions.microphone
    try {
      const fresh = await checkNativePermissions()
      accessibility = fresh.accessibility
      inputMonitoring = fresh.inputMonitoring
      microphone = fresh.microphone
    } catch {
      // KeyListener binary unavailable — fall back to mic-only check
      try {
        microphone = await checkMicrophoneAuthorization()
      } catch {
        /* MicRecorder also unavailable — keep previous values */
      }
    }
    const nativeSlice = { accessibility, inputMonitoring, microphone }
    currentPermissions = {
      ...nativeSlice,
      documents: mergeDocumentsField(nativeSlice, currentPermissions.documents),
    }
    if (keyboard.isAlive) keyboard.checkPermissions()
    return currentPermissions
  },
  onSettingsChanged: async () => {
    await keyboard.stopActiveParakeetStream()
    keyboard.stop()
    keyboard = startKeyboard()
    win.send.updateSettings(UserAppConfig.getSettings())
    trayHandlers.refreshTrayShortcutTitle()
  },
  onAudioDeviceSelected: async (index) => {
    const deviceName = devices[index.toString()]
    const deviceId = deviceSnapshot.details[index.toString()]?.id ?? null
    await UserAppConfig.setAudioDevice(deviceName, deviceId)
    trayHandlers.rebuildDeviceMenu(index)
    menuHandlers.rebuildDeviceMenu(index)
  },
  onSetDebugMode: async (enabled) => {
    await UserAppConfig.updateGeneralSettings({ debugMode: enabled })
    win.send.updateSettings(UserAppConfig.getSettings())
  },
  onTriggerUpdateCheck: () => checkForUpdates(),
  onApplyUpdate: onApplyUpdate,
  // Re-push app state whenever the window is re-opened after being closed.
  onNewWindowReady: () => pushInitialState(),
  onTranscriptionMenuSync: () => {
    trayHandlers.rebuildDeviceMenu(
      UserAppConfig.resolveAudioDevice(deviceSnapshot.details)
    )
  },
  onTranslateChanged: () => {
    trayHandlers.syncTranslateState()
  },
  onStreamModeChanged: () => {
    if (!UserAppConfig.getStreamMode()) {
      void keyboard.stopActiveParakeetStream()
    }
    trayHandlers.syncStreamModeState()
  },
  onFormattingModeChanged: () => {
    trayHandlers.syncFormattingModeState()
  },
  historyManager,
  statsManager,
  fileTranscriptions,
  onTriggerPermissionPrompt: (pane: SettingsPane) => {
    if (pane === 'inputMonitoring') {
      if (keyboard.isAlive) {
        keyboard.requestInputMonitoringPrompt()
      }
      Bun.spawn(['open', INPUT_MONITORING_PREFS_URL])
      return
    }
    if (pane === 'documents') {
      if (shouldProbeDocuments(currentPermissions)) {
        currentPermissions = {
          ...currentPermissions,
          documents: checkDocumentsPermission(),
        }
        win.send.updatePermissions(currentPermissions)
      }
      return
    }
    if (!keyboard.isAlive) return
    switch (pane) {
      case 'accessibility':
        keyboard.promptAccessibility()
        break
      case 'microphone':
        keyboard.requestMicrophone()
        break
    }
  },
  onRecordingIndicatorModeChanged: () => {
    indicatorRef.current?.onConfigChanged()
  },
  onOnboardingCompleted: () => {
    indicatorRef.current?.onConfigChanged()
  },
  onOnboardingIndicatorPreviewChanged: () => {
    indicatorRef.current?.onConfigChanged()
  },
})

indicatorRef.current = setupIndicatorWindow({
  getSettings: () => UserAppConfig.getSettings(),
  getRecordingIndicatorPosition: () =>
    UserAppConfig.getRecordingIndicatorPosition(),
  saveRecordingIndicatorPosition: async (x, y) => {
    await UserAppConfig.updateGeneralSettings({
      recordingIndicatorPosition: { x, y },
    })
  },
  getOnboardingIndicatorPreviewMode: () =>
    UserAppConfig.getRecordingIndicatorOnboardingPreviewMode(),
})

// When the 5-minute auto-disable fires, sync the state back to AppConfig and
// push the updated settings so the UI toggle turns itself off.
setOnAutoDisable(async () => {
  await UserAppConfig.updateGeneralSettings({ debugMode: false })
  win.send.updateSettings(UserAppConfig.getSettings())
})

const onDeviceSelected = (device: number) => {
  trayHandlers.rebuildDeviceMenu(device)
  menuHandlers.rebuildDeviceMenu(device)
  win.send.updateDevice(
    UserAppConfig.getDeviceInfo(devices, deviceSnapshot.details)
  )
}

function startDeviceMonitor() {
  let snapshot = JSON.stringify(deviceSnapshot)
  setInterval(async () => {
    const newDeviceSnapshot = await findDevices()
    const newSnapshot = JSON.stringify(newDeviceSnapshot)
    if (newSnapshot === snapshot) return
    snapshot = newSnapshot
    deviceSnapshot = newDeviceSnapshot
    devices = newDeviceSnapshot.devices
    const selected = UserAppConfig.resolveAudioDevice(newDeviceSnapshot.details)
    trayHandlers.updateDeviceList(
      newDeviceSnapshot.devices,
      selected,
      newDeviceSnapshot.details
    )
    menuHandlers.updateDeviceList(
      newDeviceSnapshot.devices,
      selected,
      newDeviceSnapshot.details
    )
    win.send.updateDevice(
      UserAppConfig.getDeviceInfo(
        newDeviceSnapshot.devices,
        newDeviceSnapshot.details
      )
    )
  }, 5000)
}

const onOpenSettings = () => {
  win.getOrCreateWindow(() => win.send.openSettingsScreen()).focus()
}

/**
 * "Transcribe File…" in the tray and the app menu: the native dialog first, then the window
 * on the Transcribe page, where the queue and the transcripts are. Nothing opens on cancel.
 */
const onTranscribeFile = () => {
  void win.chooseAndTranscribeFiles().then((queued) => {
    if (queued === 0) return
    win
      .getOrCreateWindow(() => win.send.navigate({ tab: 'transcribe' }))
      .focus()
  })
}

Electrobun.events.on('reopen', () => {
  win.getOrCreateWindow().focus()
})

menuHandlers = setupApplicationMenu(
  devices,
  deviceSnapshot.details,
  UserAppConfig,
  () => win.getOrCreateWindow(),
  onDeviceSelected,
  onOpenSettings,
  onTranscribeFile
)

const pushSettingsToWebview = () =>
  win.send.updateSettings(UserAppConfig.getSettings())

/**
 * The Punctuation Model's background load: at launch and on every settle
 * of the settings and availability, it loads the Punctuation Model when a Dictation or File
 * Transcription with the current selections would restore punctuation, so the first
 * punctuated Dictation does not pay for the load.
 */
const ensurePunctuationWarm = createPunctuationWarmup({
  restorer: appPunctuationRestorer(),
  isReachable: () => UserAppConfig.isPunctuationRestorationReachable(),
})
/**
 * ekko's background load (`ekko-warmup.ts`): at launch, when ekko becomes the Dictation's
 * selection and when its download finishes, one `parakeet-cli` run on half a second of silence,
 * so the first ekko Dictation does not pay `parakeet-cli`'s setup. The Dictation's selection
 * only; a File Transcription selection starts nothing. Parakeet has no such load: it loads
 * while the user speaks.
 */
const ekkoWarmup = createEkkoWarmup({
  dictationPlan: () => UserAppConfig.getDictationPlan(),
  load: (target, signal) =>
    warmUpEkko(modelManager.getModelPath(target.speechModelId), { signal }),
})
installEkkoWarmup(ekkoWarmup)
UserAppConfig.observeRunnableDictationSettings(ensurePunctuationWarm)
UserAppConfig.observeRunnableDictationSettings(() => ekkoWarmup.ensureWarm())

trayHandlers = setupTray(
  (onAction) => win.getOrCreateWindow(onAction),
  devices,
  deviceSnapshot.details,
  UserAppConfig,
  () => {
    void (async () => {
      await keyboard.stopActiveParakeetStream()
      keyboard.stop()
      setTimeout(() => Utils.quit(), 150)
    })()
  },
  onDeviceSelected,
  onOpenSettings,
  onApplyUpdate,
  () => checkForUpdates(),
  // onTranscriptionLanguageChanged, onFormattingModeChanged, onModelChanged
  pushSettingsToWebview,
  pushSettingsToWebview,
  pushSettingsToWebview,
  onTranscribeFile
)

/**
 * A blocked Dictation, on the surface the user is actually looking at.
 *
 * The tray error state and the error chime are handled inside `setupRecording`, which owns
 * both. What is left is the sentence: a native notification when the main window is closed,
 * and the in-window banner when it is open. The banner arrives the way heal announcements
 * already do - `AppSettings.blockedDictation` rides the settings push and `HealNotices`
 * renders it - rather than through a second channel.
 *
 * Then the heal pass, because a blocked plan means the world changed underneath settings that
 * were runnable when they were written. Correcting them here is what makes the next press
 * work, and what stops Settings claiming a deleted Speech Model is still selected.
 */
const reportDictationPlan = async (plan: DictationPlan): Promise<void> => {
  if (plan.status !== 'blocked') {
    // A Dictation is starting, so the last notice - blocked or failed - is stale.
    const cleared = UserAppConfig.clearBlockedDictation()
    const clearedFailure = UserAppConfig.clearFailedDictation()
    if (cleared || clearedFailure) pushSettingsToWebview()
    return
  }

  UserAppConfig.recordBlockedDictation(plan)
  const windowOpen = win.hasWindow()
  await UserAppConfig.healRunnableSettings()
  pushSettingsToWebview()
  trayHandlers.syncTranslateState()
  trayHandlers.syncStreamModeState()
  if (!windowOpen) notifyBlockedDictation(plan)
}

/**
 * A Dictation that started and then produced nothing, on the same two surfaces.
 *
 * The error chime and the tray error state are `setupRecording`'s, exactly as for a blocked
 * plan. What differs is the third thing `reportDictationPlan` does and this does not: there
 * is no heal pass. The configuration was runnable - it ran - so a crashed helper is not a
 * settings problem, and healing on every crash would let a flaky helper rewrite settings the
 * user chose. ADR-0006.
 */
const reportFailedDictation = async (
  failure: FailedTranscription
): Promise<void> => {
  UserAppConfig.recordFailedDictation(failure)
  const windowOpen = win.hasWindow()
  pushSettingsToWebview()
  if (!windowOpen) notifyFailedDictation(failure)
}

/**
 * The blocked reason as a native notification, for the closed-window case. Electrobun's
 * notification path is the same call on macOS and Windows; a platform without it must not
 * cost the user their Dictation, so a failure here is logged and nothing else.
 */
function notifyBlockedDictation(plan: BlockedDictationPlan): void {
  try {
    Utils.showNotification({
      title:
        plan.mode === 'live'
          ? 'Live transcription could not start'
          : 'Dictation could not start',
      body: plan.message,
    })
  } catch (err) {
    log('shortcut', 'blocked dictation notification failed', {
      err: String(err),
      reason: plan.reason,
    })
  }
}

/** The same, for a Dictation that failed after it started. */
function notifyFailedDictation(failure: FailedTranscription): void {
  try {
    Utils.showNotification({
      title: 'Dictation failed',
      body: failure.message,
    })
  } catch (err) {
    log('whisper', 'failed dictation notification failed', {
      err: String(err),
      reason: failure.reason,
    })
  }
}

let permissionPoll: ReturnType<typeof setInterval> | null = null
let lastKeyboardRespawnMs = 0
const KEYBOARD_RESPAWN_MIN_MS = 30_000

// After the user grants Input Monitoring in System Settings, macOS requires the
// KeyListener process to restart before CGPreflightListenEventAccess() returns true.
// We restart it — but only once all other permissions are done and IM is the sole
// remaining step. Restarting earlier would be pointless (IM hasn't been touched yet)
// and could cause confusion during earlier permission steps.
const IM_TCC_REFRESH_GRACE_MS = 8_000
let imRefreshScheduled = false

const ACCESSIBILITY_TCC_REFRESH_GRACE_MS = 3_000
let accessibilityRefreshScheduled = false

function startKeyboard() {
  return setupRecording(
    UserAppConfig,
    trayHandlers,
    (status) => {
      win.send.updateStatus({ status })
      indicatorRef.current?.onAppStatus(status)
    },
    (nativePermissions) => {
      currentPermissions = {
        ...nativePermissions,
        documents: mergeDocumentsField(
          nativePermissions,
          currentPermissions.documents
        ),
      }
      win.send.updatePermissions(currentPermissions)

      if (allPermissionsGranted(currentPermissions)) {
        if (permissionPoll) {
          clearInterval(permissionPoll)
          permissionPoll = null
        }
        imRefreshScheduled = false
        accessibilityRefreshScheduled = false
        return
      }

      // Only poll for permission changes when something is still outstanding.
      if (!permissionPoll) {
        permissionPoll = setInterval(() => {
          if (allPermissionsGranted(currentPermissions)) {
            clearInterval(permissionPoll!)
            permissionPoll = null
            imRefreshScheduled = false
            accessibilityRefreshScheduled = false
            return
          }

          // Restart KeyListener for accessibility TCC refresh when accessibility
          // is not yet detected. macOS TCC sometimes needs a process restart
          // before AXIsProcessTrusted() reflects a newly granted permission.
          if (
            !currentPermissions.accessibility &&
            !accessibilityRefreshScheduled &&
            keyboard.isAlive
          ) {
            accessibilityRefreshScheduled = true
            setTimeout(() => {
              if (!currentPermissions.accessibility && keyboard.isAlive) {
                void (async () => {
                  await keyboard.stopActiveParakeetStream()
                  keyboard.stop()
                  keyboard = startKeyboard()
                })()
              }
              accessibilityRefreshScheduled = false
            }, ACCESSIBILITY_TCC_REFRESH_GRACE_MS)
            return
          }

          // Restart KeyListener for IM TCC refresh ONLY when IM is the last step.
          // (Accessibility + Documents + Microphone must all be done first.)
          const imIsLastStep =
            currentPermissions.accessibility &&
            currentPermissions.documents &&
            currentPermissions.microphone &&
            !currentPermissions.inputMonitoring

          if (imIsLastStep && !imRefreshScheduled && keyboard.isAlive) {
            imRefreshScheduled = true
            setTimeout(() => {
              if (
                !allPermissionsGranted(currentPermissions) &&
                !currentPermissions.inputMonitoring &&
                keyboard.isAlive
              ) {
                void (async () => {
                  await keyboard.stopActiveParakeetStream()
                  keyboard.stop()
                  keyboard = startKeyboard()
                })()
              }
            }, IM_TCC_REFRESH_GRACE_MS)
            return
          }

          if (keyboard.isAlive) {
            keyboard.checkPermissions()
          } else {
            const now = Date.now()
            if (now - lastKeyboardRespawnMs >= KEYBOARD_RESPAWN_MIN_MS) {
              lastKeyboardRespawnMs = now
              keyboard = startKeyboard()
            }
          }
        }, 3000)
      }
    },
    () => deviceSnapshot,
    () => {
      win.send.updateSettings(UserAppConfig.getSettings())
    },
    async (transcript) => {
      if (!UserAppConfig.getHistoryEnabled()) return
      try {
        await historyManager.saveEntry(RECORDING_PATH, transcript, {
          saveAudio: UserAppConfig.getHistorySaveAudio(),
          maxEntries: UserAppConfig.getHistoryMaxEntries(),
        })
        try {
          win.send.historyEntryAdded({})
        } catch {
          /* window may be closed */
        }
      } catch (err) {
        log('history', 'save failed in pipeline', { err: String(err) })
      }
    },
    // Stats record what ran, and the Dictation Outcome is where that lives now: `engineId`
    // and `languageId` were copied off the Dictation Plan before the run. They used to be
    // re-read from live config *after* it, which the user can change mid-transcription - so a
    // stats row could name a Speech Model that had never produced a word of it.
    async (outcome) => {
      if (!UserAppConfig.getStatsEnabled()) return
      const rawWords = outcome.raw.trim().split(/\s+/)
      const outputWords = outcome.output.trim().split(/\s+/)
      await statsManager.saveSession({
        timestamp: Date.now(),
        rawWordCount: rawWords[0] === '' ? 0 : rawWords.length,
        outputWordCount: outputWords[0] === '' ? 0 : outputWords.length,
        durationMs: outcome.durationMs,
        engineId: outcome.engineId,
        formattingUsed: outcome.formattingUsed,
        punctuationRestored: outcome.punctuationRestored,
        languageId: outcome.languageId,
      })
      try {
        win.send.statsUpdated({})
      } catch {
        /* window may be closed */
      }
    },
    reportDictationPlan,
    reportFailedDictation
  )
}

let keyboard = startKeyboard()

/**
 * The command line's handle on Dictation. `keyboard` is replaced on every settings change
 * and permission refresh, so the handlers reach the current one through this.
 */
const dictationControl: CommandLineDictationControl = {
  startCommandLineDictation: (options) =>
    keyboard.startCommandLineDictation(options),
  stopAnyDictation: () => keyboard.stopAnyDictation(),
  getActiveDictation: () => keyboard.getActiveDictation(),
}

resolveCommandHandlers(
  createCommandHandlers({
    app: appIdentity,
    isOnboardingCompleted: () =>
      UserAppConfig.getSettings().onboardingCompleted,
    // The permission helpers report a boolean, so "not granted" cannot tell denied from
    // not yet asked.
    getMicrophone: () =>
      currentPermissions.microphone ? 'granted' : 'unknown',
    getCommandLineControl: () => UserAppConfig.getCommandLineControl(),
    // The cached state can be stale after the user grants access; ask afresh when it says no.
    isMicrophoneGranted: async () =>
      currentPermissions.microphone ||
      (await checkMicrophoneAuthorization().catch(() => false)),
    dictation: dictationControl,
    notify: (notification) => Utils.showNotification(notification),
    getSpeechModelId: () => UserAppConfig.getSpeechModelId(),
    getTranscriptionLanguageId: () =>
      UserAppConfig.getTranscriptionLanguageId(),
    isModelAvailable: (id) => modelManager.isModelAvailable(id),
    isModelOffered: (id) => modelManager.isModelOffered(id),
    isModelUpdatePending: (id) => modelManager.isModelUpdatePending(id),
    fileTranscriptions,
    fileSettings: UserAppConfig,
    showMainWindow: () => {
      win.getOrCreateWindow().focus()
    },
    getStreamMode: () => UserAppConfig.getStreamMode(),
    // The sync a write from Settings or the tray gets: the window hears either way, then the
    // tray menu, and a Live Transcription that was just switched off stops.
    updateTranscriptionSettings: async (patch) => {
      const ok = await UserAppConfig.updateTranscriptionSettings(patch)
      pushSettingsToWebview()
      if (!ok) return false
      trayHandlers.syncModelState()
      if (!UserAppConfig.getStreamMode()) {
        void keyboard.stopActiveParakeetStream()
      }
      return true
    },
    models: win.models,
  })
)

// Push initial app state once the first window's RPC bridge is live.
setTimeout(pushInitialState, 500)

// A selected Speech Model whose old weights no longer load (Parakeet V3's Core ML install on
// a Mac that ran FluidAudio, ADR-0013) gets its new weights now, through the same download
// the Models page shows, so the user sees its progress and can cancel it there. Its selection
// was kept by the heal pass; a press meanwhile says what it is waiting for. When it lands,
// the download's own heal pass and `reconcileInstalls()` remove the old install. Once per
// launch: when it fails or is cancelled, nothing is downloading it, and the press and
// readiness tell the user to press Update on the Models page. An update nobody selected
// waits for that Update: nothing is blocked by it, so it costs no 644 MB at every launch.
for (const modelId of speechModelUpdatesToDownloadAtLaunch(
  modelManager.modelsAwaitingUpdate(),
  UserAppConfig.getSelectedSpeechModelIds()
)) {
  log('model-manager', 'downloading the update of an installed Speech Model', {
    modelId,
  })
  void win.models.download(modelId, 'app').result.then((outcome) =>
    log('model-manager', 'Speech Model update finished', {
      modelId,
      ...outcome,
    })
  )
}

// A user upgrading from a build that shipped Large V3 Turbo q5 inside the app (ADR-0015) still
// has it selected, and its weights went with the old app. `AppConfig.load()` named it to
// `modelManager.awaitLaunchDownloads` before its heal pass, which therefore kept the
// selection; the download starts here, through the same path as the update above: progress on
// the Models page, cancellable there, selecting nothing (it is already selected). A press
// meanwhile says it waits for the download. Once per launch: when it fails or is cancelled,
// the press and readiness tell the user to press Download on the Models page. A fresh install
// owes nothing: onboarding chooses and downloads the first Speech Model.
for (const modelId of modelManager.launchDownloadsAwaited()) {
  log('model-manager', 'downloading a selected Speech Model that is missing', {
    modelId,
  })
  void win.models.download(modelId, 'app').result.then((outcome) =>
    log('model-manager', 'selected Speech Model download finished', {
      modelId,
      ...outcome,
    })
  )
}

startDeviceMonitor()

Electrobun.events.on('before-quit', () => {
  // First, and synchronously: a decoder or Speech Engine left running would outlive the app.
  fileTranscriptions.cancelAll()
  killParakeetSessions()
  ekkoWarmup.stop()
  win.removeDroppedFiles()
  trayHandlers.setTrayIdle()
  void (async () => {
    await keyboard.stopActiveParakeetStream()
    keyboard.stop()
  })()
  indicatorRef.current?.dispose()
  commandLineServer?.close()
})
process.on('exit', () => {
  killParakeetSessions()
  ekkoWarmup.stop()
  keyboard.stop()
  commandLineServer?.close()
})

async function checkForUpdates() {
  const sendStatus = (
    state: Parameters<typeof win.send.updateCheckStatus>[0]
  ) => {
    try {
      win.send.updateCheckStatus(state)
    } catch {
      /* window may be closed */
    }
  }

  try {
    const channel = await Updater.localInfo.channel()
    if (channel === 'dev') {
      sendStatus({ state: 'up-to-date', message: 'Running in dev mode' })
      return
    }

    trayHandlers.setUpdateChecking()
    sendStatus({ state: 'checking' })

    const updateInfo = await Updater.checkForUpdate()
    if (!updateInfo.updateAvailable) {
      trayHandlers.resetUpdateState()
      sendStatus({ state: 'up-to-date' })
      return
    }

    sendStatus({ state: 'downloading' })
    await Updater.downloadUpdate()

    if (Updater.updateInfo()?.updateReady) {
      trayHandlers.showUpdateReady()
      sendStatus({ state: 'ready' })
    } else {
      trayHandlers.resetUpdateState()
      sendStatus({ state: 'idle' })
    }
  } catch (e) {
    console.error('Update check failed:', e)
    trayHandlers.resetUpdateState()
    sendStatus({
      state: 'error',
      message: 'Could not reach the update server',
    })
  }
}

// First check 10 s after launch, then every 4 hours.
setTimeout(checkForUpdates, 10_000)
setInterval(checkForUpdates, 4 * 60 * 60 * 1_000)

console.log('Codictate started!')
