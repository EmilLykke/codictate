import { mkdirSync } from 'fs'
import { dirname } from 'node:path'
import {
  DEFAULT_MAX_RECORDING_DURATION_SECONDS,
  isValidMaxRecordingDurationSeconds,
  type RecordingDurationPresetSeconds,
} from '../../shared/recording-duration-presets'
import { isSupportedShortcutId } from '../../shared/shortcut-options'
import { isValidTranscriptionLanguageId } from '../../shared/transcription-languages'
import {
  resolveMicrophone,
  type MicrophoneChoice,
} from '../../shared/microphone'
import type {
  AppSettings,
  AudioDeviceDetails,
  DeviceInfo,
  AudioDuckingSettings,
  AudioDuckingSettingsPatch,
  DictationFailureNotice,
  DictionaryCandidate,
  DictionaryEntry,
  DictionarySettings,
  DictionarySettingsPatch,
  FileTranscriptionSettings,
  FileTranscriptionSettingsPatch,
  FileTranscriptionSettingsState,
  FormatterModelTier,
  FormattingRuntimeSettings,
  FormattingSettings,
  FormattingSettingsPatch,
  GeneralSettingsPatch,
  HistorySettingsPatch,
  RecordingIndicatorMode,
  StatsSettingsPatch,
  ShortcutId,
  StreamTranscriptionMode,
  ThemePreference,
  TranscriptionSettingsPatch,
} from '../../shared/types'
import {
  DEFAULT_MODEL_ID,
  SPEECH_MODELS,
  coerceTranscriptionLanguageIdForModel,
} from '../../shared/speech-models'
import type { PlatformCapabilities } from '../../shared/platform'
import { WORDS_PER_CAPTION_CHOICES } from '../../shared/transcript-cues'
import {
  buildDictationPlan,
  getDictationReadiness,
  isStreamCapableModelId,
  type BlockedDictationPlan,
  type DictationAvailability,
  type DictationPlan,
  type DictationPlanInput,
  type DictationReadiness,
} from '../../shared/dictation-plan'
import {
  applyFileTranscriptionSettingsPatch,
  applyRunnableDictationPatch,
  fileTranscriptionTranslateReadiness,
  healDictationSettings,
  healFileTranscriptionSettings,
  type FileTranscriptionHealContext,
  type RunnableDictationSettings,
  type SettingsHealAnnouncement,
} from '../../shared/settings-heal'
import {
  FORMATTING_MODE_ORDER,
  isValidDocumentStructure,
  isValidDocumentTone,
  isValidEmailClosingStyle,
  isValidEmailGreetingStyle,
  isValidFormattingModeId,
  isValidImessageTone,
  isValidSlackTone,
  type FormattingModeId,
} from '../../shared/formatting-modes'
import {
  persistedSpeechModel,
  persistedTranscriptionLanguageId,
} from './persisted-speech-model'
import {
  BUILTIN_DICTIONARY_ENTRIES,
  SerializedSnapshotWriter,
  formattingSettingsAfterPatch,
  legacyMigrationPlan,
  withBuiltinDictionaryEntries,
} from './state-helpers'
import { disableDebug, enableDebug, log } from '../utils/logger'
import { isPunctuationRestorationReachable } from '../utils/punctuation/punctuation-warmup'
import { selectedSpeechModelsToDownloadAtLaunch } from '../model-operations'
import {
  fileTranscriptionPlanInput,
  selectFileTranscription,
} from '../file-transcription/plan'
import {
  invalidateDictionaryCandidatesForText as getInvalidatedDictionaryCandidatesForText,
  parseDictionaryCandidates,
  stageDictionaryCandidate,
} from '../utils/dictionary/auto-learn-candidates'

/**
 * Per-call overrides for `AppConfig.getDictationPlanFor`. Ids are already validated against
 * the catalogs by the caller; `null` or absent means "the user's setting".
 */
export interface DictationPlanOverrides {
  speechModelId?: string | null
  transcriptionLanguageId?: string | null
  /** Build a Batch Dictation plan whatever the Live Transcription setting says. */
  forceBatch?: boolean
}

export interface AppConfigPaths {
  readonly mainConfig: string
  readonly dictionaryConfig: string
  readonly legacyConfig: string
  readonly defaultHistory: string
}

export interface AppConfigDependencies {
  readonly paths: AppConfigPaths
  readonly getPlatformCapabilities: () => PlatformCapabilities
  readonly isModelAvailable: (id: string) => boolean
  /** A Speech Model waiting on its update (`DictationAvailability.isModelUpdatePending`). */
  readonly isModelUpdatePending?: (id: string) => boolean
  /** Nothing is downloading its update (`DictationAvailability.isModelUpdateNotDownloading`). */
  readonly isModelUpdateNotDownloading?: (id: string) => boolean
  /** A Speech Model whose weights are on their way (`DictationAvailability.isModelDownloadPending`). */
  readonly isModelDownloadPending?: (id: string) => boolean
  /** Nothing is running that download (`DictationAvailability.isModelDownloadNotRunning`). */
  readonly isModelDownloadNotRunning?: (id: string) => boolean
  /**
   * `load()` names the selected Speech Models the app downloads at launch
   * (`selectedSpeechModelsToDownloadAtLaunch`) before its heal pass, so that pass keeps them
   * selected (`modelManager.awaitLaunchDownloads`). Absent means none are.
   */
  readonly awaitLaunchDownloads?: (ids: readonly string[]) => void
  readonly getModelAvailability: () => Record<string, boolean>
  readonly detectFormattingAvailable: () => boolean
  readonly isFormatterModelInstalled: (tier: FormatterModelTier) => boolean
  /** The Punctuation Model is fully on disk with its pinned hashes. */
  readonly isPunctuationModelInstalled: () => boolean
}

const RECORDING_INDICATOR_MODES = new Set<RecordingIndicatorMode>([
  'off',
  'always',
  'when-active',
])

function isValidRecordingIndicatorMode(
  id: unknown
): id is RecordingIndicatorMode {
  return (
    typeof id === 'string' &&
    RECORDING_INDICATOR_MODES.has(id as RecordingIndicatorMode)
  )
}

function normalizeDictionaryKey(
  kind: DictionaryEntry['kind'],
  text: string,
  from?: string
): string {
  const normalizedText = text.trim().toLowerCase()
  if (kind === 'replacement') {
    return `replacement:${(from ?? '').trim().toLowerCase()}=>${normalizedText}`
  }
  return `fuzzy:${normalizedText}`
}

function defaultEnabledModes(): FormattingSettings['enabledModes'] {
  return {
    email: false,
    imessage: false,
    slack: false,
    document: false,
  }
}

function defaultFormattingSettings(
  available: boolean,
  modelAvailability: Record<FormatterModelTier, boolean>
): FormattingSettings {
  return {
    enabled: false,
    enabledModes: defaultEnabledModes(),
    forceModeId: null,
    formatterModelTier: 'fast',
    available,
    modelAvailability,
    s1: { styling: 'semi-formal', structure: 'lists' },
    email: {
      includeSenderName: false,
      greetingStyle: 'auto',
      closingStyle: 'auto',
      customGreeting: '',
      customClosing: '',
    },
    imessage: {
      tone: 'neutral',
      allowEmoji: false,
      // Default to LLM polish (not the deterministic bypass). Was true when
      // the backend was Apple Intelligence (slow / unreliable); the local
      // llama-completion run is ~1s, so the LLM is the better default now.
      lightweight: false,
    },
    slack: {
      tone: 'professional',
      allowEmoji: false,
      useMarkdown: true,
      lightweight: false,
    },
    document: {
      tone: 'neutral',
      structure: 'prose',
      lightweight: false,
    },
  }
}

function defaultAudioDuckingSettings(): AudioDuckingSettings {
  return {
    level: 0,
    includeHeadphones: true,
    includeSpeakers: true,
  }
}

function defaultDictionarySettings(): DictionarySettings {
  return {
    entries: BUILTIN_DICTIONARY_ENTRIES.map((entry) => ({ ...entry })),
    autoLearn: true,
    candidates: [],
  }
}

/**
 * The persisted File Transcription Settings, or `null` when the file holds none this build
 * can read - in which case they follow the Dictation's, as they do until the user first
 * changes one.
 *
 * Validated only for shape and vocabulary. Whether the Speech Model can run is the heal
 * pass's question, asked right after.
 */
function persistedFileTranscriptionSettings(
  raw: unknown
): FileTranscriptionSettings | null {
  if (raw === null || typeof raw !== 'object') return null
  const value = raw as Record<string, unknown>
  // Any id is kept, even one this build's catalog has dropped: the heal pass then switches it
  // to the Dictation's Speech Model and says so, rather than it happening here in silence.
  if (
    typeof value.speechModelId !== 'string' ||
    value.speechModelId.trim() === ''
  ) {
    return null
  }
  return {
    speechModelId: value.speechModelId,
    transcriptionLanguageId:
      typeof value.transcriptionLanguageId === 'string' &&
      isValidTranscriptionLanguageId(value.transcriptionLanguageId)
        ? value.transcriptionLanguageId
        : 'auto',
    translateToEnglish: value.translateToEnglish === true,
  }
}

interface PersistedMainSettings {
  audioDeviceName: string | null
  audioDeviceId: string | null
  shortcutId: ShortcutId
  shortcutHoldOnlyId: ShortcutId | null
  funModeEnabled: boolean
  soundEffectsEnabled: boolean
  commandLineControl: boolean
  transcriptionLanguageId: string
  maxRecordingDuration: RecordingDurationPresetSeconds
  /** `null` when none is selected (ADR-0015). */
  speechModelId: string | null
  translateToEnglish: boolean
  translateDefaultLanguageId: string
  onboardingCompleted: boolean
  recordingIndicatorMode: RecordingIndicatorMode
  recordingIndicatorPosition: { x: number; y: number } | null
  showDockIcon: boolean
  streamMode: boolean
  streamTranscriptionMode: StreamTranscriptionMode
  addPunctuation: boolean
  userDisplayName: string
  formatting: Omit<FormattingSettings, 'available' | 'modelAvailability'>
  audioDucking: AudioDuckingSettings
  historyEnabled: boolean
  historyStoragePath: string
  historyMaxEntries: number
  historySaveAudio: boolean
  statsEnabled: boolean
  statsBackfillDone: boolean
  themePreference: ThemePreference
  /** `null` while the File Transcription Settings follow the Dictation's. */
  fileTranscription: FileTranscriptionSettings | null
  lastTranscriptExportFolder: string | null
  /** Words per Caption; `null` for Automatic. */
  wordsPerCaption: number | null
  debugMode: false
}

interface PersistedDictionarySettings {
  entries: DictionaryEntry[]
  autoLearn: boolean
  candidates: DictionaryCandidate[]
}

export class AppConfig {
  private audioDeviceName: string | null
  private audioDeviceId: string | null
  private shortcutId: ShortcutId
  private shortcutHoldOnlyId: ShortcutId | null
  private debugMode: boolean
  private funModeEnabled: boolean
  private soundEffectsEnabled: boolean
  /**
   * Command-Line Control: may the `codictate` command start a Dictation or change settings.
   * Off until the user turns it on (ADR-0009). File Transcription and status never need it.
   */
  private commandLineControl: boolean
  private transcriptionLanguageId: string
  private maxRecordingDuration: RecordingDurationPresetSeconds
  /** `null` when none is selected, which is when none is installed (ADR-0015). */
  private speechModelId: string | null
  private translateToEnglish: boolean
  private translateDefaultLanguageId: string
  private onboardingCompleted: boolean
  private recordingIndicatorMode: RecordingIndicatorMode
  private recordingIndicatorPosition: { x: number; y: number } | null
  private showDockIcon: boolean
  private streamMode: boolean
  private streamTranscriptionMode: StreamTranscriptionMode
  private addPunctuation: boolean
  private userDisplayName: string
  private formatting: FormattingSettings
  private audioDucking: AudioDuckingSettings
  private dictionary: DictionarySettings
  private historyEnabled: boolean
  private historyStoragePath: string
  private historyMaxEntries: number
  private historySaveAudio: boolean
  private statsEnabled: boolean
  private statsBackfillDone: boolean
  private themePreference: ThemePreference
  /**
   * The File Transcription Settings once the user has chosen them. `null` while they follow
   * the Dictation's: they start out as the Dictation settings, so nothing changes until the
   * user picks something else. The first accepted `updateFileTranscriptionSettings` makes
   * them their own, from the Dictation values of that moment plus the patch.
   */
  private fileTranscription: FileTranscriptionSettings | null = null
  /**
   * What the most recent heal pass changed in the File Transcription Settings. Kept apart
   * from `healAnnouncements` because it is shown on the Transcribe page, not in Settings, and
   * dismissed there. In memory only, for the same reason.
   */
  private fileHealAnnouncements: SettingsHealAnnouncement[] = []
  /** Where the last Transcript Export was saved, so the next folder picker opens there. */
  private lastTranscriptExportFolder: string | null = null
  /** Words per Caption last chosen in the Save menu; `null` for Automatic. */
  private wordsPerCaption: number | null = null
  private _recentlyAppliedEntries: DictionaryEntry[] = []
  private recordingIndicatorOnboardingPreviewMode: RecordingIndicatorMode | null =
    null
  /**
   * What the most recent heal pass changed behind the user's back, carried in the settings
   * payload so the window can say it out loud. In memory only: an announcement describes one
   * moment, and replaying it after a restart would be a lie.
   */
  private healAnnouncements: SettingsHealAnnouncement[] = []

  /**
   * The last Dictation that refused to start, carried in the same settings payload for the
   * same reason. In memory only, and cleared by the first press that runs - which is the
   * whole promise a blocked plan makes.
   */
  private blockedDictation: BlockedDictationPlan | null = null

  /**
   * The last Dictation that started and then produced nothing. Same slot in the settings
   * payload, same in-memory lifetime - and deliberately not the same correction: a failed run
   * does not trigger the heal pass, because the configuration was runnable. ADR-0006.
   */
  private dictationFailure: DictationFailureNotice | null = null
  private readonly mainWriter: SerializedSnapshotWriter<string>
  private readonly dictionaryWriter: SerializedSnapshotWriter<string>

  /**
   * Wired at boot. Everything derived from the `(settings, availability)` pair that lives
   * outside this class - the Punctuation Model's and ekko's background loads - has to hear
   * about every change to either half, and there are two entry points rather than one: a
   * transcription settings write, and the heal pass that runs at boot, on a download, on a
   * delete and after a blocked Dictation.
   *
   * A callback rather than a direct call, so that `AppConfig` stays the settings adapter and
   * needs to know nothing about what the observer loads.
   */
  private readonly runnableDictationObservers: (() => void)[] = []

  constructor(private readonly dependencies: AppConfigDependencies) {
    this.mainWriter = new SerializedSnapshotWriter<string>(async (snapshot) => {
      mkdirSync(dirname(this.dependencies.paths.mainConfig), {
        recursive: true,
      })
      await Bun.write(this.dependencies.paths.mainConfig, snapshot)
    })
    this.dictionaryWriter = new SerializedSnapshotWriter<string>(
      async (snapshot) => {
        mkdirSync(dirname(this.dependencies.paths.dictionaryConfig), {
          recursive: true,
        })
        await Bun.write(this.dependencies.paths.dictionaryConfig, snapshot)
      }
    )
    this.audioDeviceName = null
    this.audioDeviceId = null
    this.shortcutId = 'option-space'
    this.shortcutHoldOnlyId = null
    this.debugMode = false
    this.funModeEnabled = false
    this.soundEffectsEnabled = true
    this.commandLineControl = false
    this.transcriptionLanguageId = 'auto'
    this.maxRecordingDuration = DEFAULT_MAX_RECORDING_DURATION_SECONDS
    // A fresh install selects nothing: no Speech Model ships with the app (ADR-0015), and
    // onboarding's download is the first one.
    this.speechModelId = null
    this.translateToEnglish = false
    this.translateDefaultLanguageId = 'auto'
    this.onboardingCompleted = false
    this.recordingIndicatorMode = 'always'
    this.recordingIndicatorPosition = null
    this.showDockIcon = true
    this.streamMode = false
    this.streamTranscriptionMode = 'vad'
    this.addPunctuation = false
    this.userDisplayName = ''
    this.formatting = defaultFormattingSettings(
      this.dependencies.detectFormattingAvailable(),
      {
        fast: this.dependencies.isFormatterModelInstalled('fast'),
        quality: this.dependencies.isFormatterModelInstalled('quality'),
        's1-mini': this.dependencies.isFormatterModelInstalled('s1-mini'),
      }
    )
    this.audioDucking = defaultAudioDuckingSettings()
    this.dictionary = defaultDictionarySettings()
    this.historyEnabled = false
    this.historyStoragePath = ''
    this.historyMaxEntries = 250
    this.historySaveAudio = false
    this.statsEnabled = false
    this.statsBackfillDone = false
    this.themePreference = 'dark'
  }

  private getPersistedMainSettings(): PersistedMainSettings {
    return {
      audioDeviceName: this.audioDeviceName,
      audioDeviceId: this.audioDeviceId,
      shortcutId: this.shortcutId,
      shortcutHoldOnlyId: this.shortcutHoldOnlyId,
      funModeEnabled: this.funModeEnabled,
      soundEffectsEnabled: this.soundEffectsEnabled,
      commandLineControl: this.commandLineControl,
      transcriptionLanguageId: this.transcriptionLanguageId,
      maxRecordingDuration: this.maxRecordingDuration,
      speechModelId: this.speechModelId,
      translateToEnglish: this.translateToEnglish,
      translateDefaultLanguageId: this.translateDefaultLanguageId,
      onboardingCompleted: this.onboardingCompleted,
      recordingIndicatorMode: this.recordingIndicatorMode,
      recordingIndicatorPosition: this.recordingIndicatorPosition,
      showDockIcon: this.showDockIcon,
      streamMode: this.streamMode,
      streamTranscriptionMode: this.streamTranscriptionMode,
      addPunctuation: this.addPunctuation,
      userDisplayName: this.userDisplayName,
      formatting: {
        enabled: this.formatting.enabled,
        enabledModes: { ...this.formatting.enabledModes },
        forceModeId: this.formatting.forceModeId,
        formatterModelTier: this.formatting.formatterModelTier,
        s1: { ...this.formatting.s1 },
        email: { ...this.formatting.email },
        imessage: { ...this.formatting.imessage },
        slack: { ...this.formatting.slack },
        document: { ...this.formatting.document },
      },
      audioDucking: { ...this.audioDucking },
      historyEnabled: this.historyEnabled,
      historyStoragePath: this.historyStoragePath,
      historyMaxEntries: this.historyMaxEntries,
      historySaveAudio: this.historySaveAudio,
      statsEnabled: this.statsEnabled,
      statsBackfillDone: this.statsBackfillDone,
      themePreference: this.themePreference,
      fileTranscription:
        this.fileTranscription === null ? null : { ...this.fileTranscription },
      lastTranscriptExportFolder: this.lastTranscriptExportFolder,
      wordsPerCaption: this.wordsPerCaption,
      debugMode: false,
    }
  }

  private async saveMain(): Promise<void> {
    const snapshot = JSON.stringify(this.getPersistedMainSettings(), null, 2)
    await this.mainWriter.write(snapshot)
  }

  private async saveDictionary(): Promise<void> {
    // Every path that persists the dictionary passes through here, including auto-learning
    // helpers that do not call updateDictionarySettings.
    this.ensureBuiltinDictionaryEntries()
    const snapshot: PersistedDictionarySettings = {
      entries: this.dictionary.entries.map((entry) => ({ ...entry })),
      autoLearn: this.dictionary.autoLearn,
      candidates: this.dictionary.candidates.map((candidate) => ({
        ...candidate,
      })),
    }
    await this.dictionaryWriter.write(JSON.stringify(snapshot, null, 2))
  }

  private async saveAll(): Promise<void> {
    await Promise.all([this.saveMain(), this.saveDictionary()])
  }

  private applyPersistedMain(raw: Record<string, unknown>): void {
    const platform = this.dependencies.getPlatformCapabilities().platform
    if (raw.audioDeviceName !== undefined) {
      this.audioDeviceName =
        typeof raw.audioDeviceName === 'string' || raw.audioDeviceName === null
          ? raw.audioDeviceName
          : this.audioDeviceName
    }
    if (raw.audioDeviceId !== undefined) {
      this.audioDeviceId =
        typeof raw.audioDeviceId === 'string' || raw.audioDeviceId === null
          ? raw.audioDeviceId
          : this.audioDeviceId
    }
    // `audioDevice`, the helper's index, is no longer read: indices shift when a device is
    // plugged in or out, and recorded from whichever mic landed on the old number.
    if (isSupportedShortcutId(raw.shortcutId, platform)) {
      this.shortcutId = raw.shortcutId
    }
    if (
      raw.shortcutHoldOnlyId !== undefined &&
      raw.shortcutHoldOnlyId !== null &&
      isSupportedShortcutId(raw.shortcutHoldOnlyId, platform)
    ) {
      this.shortcutHoldOnlyId = raw.shortcutHoldOnlyId
    } else if (raw.shortcutHoldOnlyId === null) {
      this.shortcutHoldOnlyId = null
    }
    if (typeof raw.funModeEnabled === 'boolean') {
      this.funModeEnabled = raw.funModeEnabled
    }
    if (typeof raw.soundEffectsEnabled === 'boolean') {
      this.soundEffectsEnabled = raw.soundEffectsEnabled
    }
    if (typeof raw.commandLineControl === 'boolean') {
      this.commandLineControl = raw.commandLineControl
    }
    // Configs from before this setting have no field: the Dock icon stays shown.
    if (typeof raw.showDockIcon === 'boolean') {
      this.showDockIcon = raw.showDockIcon
    }
    const persistedLanguage = persistedTranscriptionLanguageId(raw)
    if (persistedLanguage !== null) {
      this.transcriptionLanguageId = persistedLanguage
    }
    if (
      typeof raw.maxRecordingDuration === 'number' &&
      isValidMaxRecordingDurationSeconds(raw.maxRecordingDuration)
    ) {
      this.maxRecordingDuration = raw.maxRecordingDuration
    }
    // Reads the pre-rename key too. See persisted-speech-model.ts, which owns both key names
    // and is tested without a filesystem. A config with no Speech Model key at all was written
    // by a build that shipped Large V3 Turbo q5 inside the app and selected it by default;
    // `load()` downloads it when it is not installed. An id this build does not know selects
    // nothing: no launch download, and the heal pass picks an Installed Speech Model or leaves
    // the selection empty.
    const persistedModel = persistedSpeechModel(raw)
    this.speechModelId =
      persistedModel.kind === 'selected'
        ? persistedModel.id
        : persistedModel.kind === 'missing'
          ? DEFAULT_MODEL_ID
          : null
    if (typeof raw.translateToEnglish === 'boolean') {
      this.translateToEnglish = raw.translateToEnglish
    }
    if (
      typeof raw.translateDefaultLanguageId === 'string' &&
      isValidTranscriptionLanguageId(raw.translateDefaultLanguageId)
    ) {
      this.translateDefaultLanguageId = raw.translateDefaultLanguageId
    } else {
      this.translateDefaultLanguageId = 'auto'
    }
    if (raw.onboardingCompleted === true) this.onboardingCompleted = true
    else if (raw.onboardingCompleted === false) this.onboardingCompleted = false
    // Existing installs predate this field and must not re-enter first-run onboarding.
    else this.onboardingCompleted = true
    if (isValidRecordingIndicatorMode(raw.recordingIndicatorMode)) {
      this.recordingIndicatorMode = raw.recordingIndicatorMode
    }
    if (
      raw.recordingIndicatorPosition !== null &&
      typeof raw.recordingIndicatorPosition === 'object' &&
      raw.recordingIndicatorPosition !== undefined &&
      Number.isFinite((raw.recordingIndicatorPosition as { x: unknown }).x) &&
      Number.isFinite((raw.recordingIndicatorPosition as { y: unknown }).y)
    ) {
      this.recordingIndicatorPosition = {
        x: Number((raw.recordingIndicatorPosition as { x: unknown }).x),
        y: Number((raw.recordingIndicatorPosition as { y: unknown }).y),
      }
    } else if (raw.recordingIndicatorPosition === null) {
      this.recordingIndicatorPosition = null
    }
    if (
      this.shortcutHoldOnlyId !== null &&
      this.shortcutHoldOnlyId === this.shortcutId
    ) {
      this.shortcutHoldOnlyId = null
    }
    if (typeof raw.streamMode === 'boolean') this.streamMode = raw.streamMode
    if (typeof raw.addPunctuation === 'boolean') {
      this.addPunctuation = raw.addPunctuation
    }
    // `parakeetCoreMlReady` in an older config is ignored and dropped on the next save. It
    // recorded a Parakeet Preparation, which is retired: parakeet.cpp has nothing to prepare
    // (ADR-0013).
    if (
      raw.streamTranscriptionMode === 'live' ||
      raw.streamTranscriptionMode === 'vad'
    ) {
      this.streamTranscriptionMode = raw.streamTranscriptionMode
    }
    if (typeof raw.userDisplayName === 'string') {
      this.userDisplayName = raw.userDisplayName.trim()
    }
    if (
      raw.themePreference === 'system' ||
      raw.themePreference === 'light' ||
      raw.themePreference === 'dark'
    ) {
      this.themePreference = raw.themePreference
    }
    if (typeof raw.debugMode === 'boolean') {
      this.debugMode = raw.debugMode
      if (this.debugMode) enableDebug()
    }
    this.fileTranscription = persistedFileTranscriptionSettings(
      raw.fileTranscription
    )
    if (
      typeof raw.lastTranscriptExportFolder === 'string' &&
      raw.lastTranscriptExportFolder.trim() !== ''
    ) {
      this.lastTranscriptExportFolder = raw.lastTranscriptExportFolder
    }
    this.wordsPerCaption = WORDS_PER_CAPTION_CHOICES.includes(
      raw.wordsPerCaption as number
    )
      ? (raw.wordsPerCaption as number)
      : null

    if (raw.formatting && typeof raw.formatting === 'object') {
      const formatting = raw.formatting as Record<string, unknown>
      if (typeof formatting.enabled === 'boolean') {
        this.formatting.enabled = formatting.enabled
      }
      if (formatting.forceModeId === null) {
        this.formatting.forceModeId = null
      } else if (isValidFormattingModeId(formatting.forceModeId)) {
        this.formatting.forceModeId = formatting.forceModeId
      }
      const validTiers: FormatterModelTier[] = ['fast', 'quality', 's1-mini']
      if (
        validTiers.includes(formatting.formatterModelTier as FormatterModelTier)
      ) {
        this.formatting.formatterModelTier =
          formatting.formatterModelTier as FormatterModelTier
      }
      if (formatting.s1 && typeof formatting.s1 === 'object') {
        const s1 = formatting.s1 as Record<string, unknown>
        if (
          s1.styling === 'casual' ||
          s1.styling === 'semi-casual' ||
          s1.styling === 'semi-formal' ||
          s1.styling === 'formal'
        ) {
          this.formatting.s1.styling = s1.styling
        }
        if (s1.structure === 'prose' || s1.structure === 'lists') {
          this.formatting.s1.structure = s1.structure
        }
      }
      if (
        formatting.enabledModes &&
        typeof formatting.enabledModes === 'object'
      ) {
        const next = defaultEnabledModes()
        for (const id of FORMATTING_MODE_ORDER) {
          const value = (formatting.enabledModes as Record<string, unknown>)[id]
          if (typeof value === 'boolean') next[id] = value
        }
        this.formatting.enabledModes = next
      }
      if (formatting.email && typeof formatting.email === 'object') {
        const email = formatting.email as Record<string, unknown>
        if (typeof email.includeSenderName === 'boolean') {
          this.formatting.email.includeSenderName = email.includeSenderName
        }
        if (isValidEmailGreetingStyle(email.greetingStyle)) {
          this.formatting.email.greetingStyle = email.greetingStyle
        }
        if (isValidEmailClosingStyle(email.closingStyle)) {
          this.formatting.email.closingStyle = email.closingStyle
        }
        if (typeof email.customGreeting === 'string') {
          this.formatting.email.customGreeting = email.customGreeting
        }
        if (typeof email.customClosing === 'string') {
          this.formatting.email.customClosing = email.customClosing
        }
      }
      if (formatting.imessage && typeof formatting.imessage === 'object') {
        const imessage = formatting.imessage as Record<string, unknown>
        if (isValidImessageTone(imessage.tone)) {
          this.formatting.imessage.tone = imessage.tone
        }
        if (typeof imessage.allowEmoji === 'boolean') {
          this.formatting.imessage.allowEmoji = imessage.allowEmoji
        }
        if (typeof imessage.lightweight === 'boolean') {
          this.formatting.imessage.lightweight = imessage.lightweight
        }
      }
      if (formatting.slack && typeof formatting.slack === 'object') {
        const slack = formatting.slack as Record<string, unknown>
        if (isValidSlackTone(slack.tone)) {
          this.formatting.slack.tone = slack.tone
        }
        if (typeof slack.allowEmoji === 'boolean') {
          this.formatting.slack.allowEmoji = slack.allowEmoji
        }
        if (typeof slack.useMarkdown === 'boolean') {
          this.formatting.slack.useMarkdown = slack.useMarkdown
        }
        if (typeof slack.lightweight === 'boolean') {
          this.formatting.slack.lightweight = slack.lightweight
        }
      }
      if (formatting.document && typeof formatting.document === 'object') {
        const document = formatting.document as Record<string, unknown>
        if (isValidDocumentTone(document.tone)) {
          this.formatting.document.tone = document.tone
        }
        if (isValidDocumentStructure(document.structure)) {
          this.formatting.document.structure = document.structure
        }
        if (typeof document.lightweight === 'boolean') {
          this.formatting.document.lightweight = document.lightweight
        }
      }
    }

    if (raw.audioDucking && typeof raw.audioDucking === 'object') {
      const audioDucking = raw.audioDucking as Record<string, unknown>
      if (
        typeof audioDucking.level === 'number' &&
        Number.isFinite(audioDucking.level) &&
        audioDucking.level >= 0 &&
        audioDucking.level <= 100
      ) {
        this.audioDucking.level = Math.round(audioDucking.level)
      }
      if (typeof audioDucking.includeHeadphones === 'boolean') {
        this.audioDucking.includeHeadphones = audioDucking.includeHeadphones
      }
      if (typeof audioDucking.includeSpeakers === 'boolean') {
        this.audioDucking.includeSpeakers = audioDucking.includeSpeakers
      } else if (typeof audioDucking.includeBuiltInSpeakers === 'boolean') {
        this.audioDucking.includeSpeakers = audioDucking.includeBuiltInSpeakers
      }
    }

    if (typeof raw.historyEnabled === 'boolean') {
      this.historyEnabled = raw.historyEnabled
    }
    if (typeof raw.historyStoragePath === 'string') {
      this.historyStoragePath = raw.historyStoragePath
    }
    if (typeof raw.historyMaxEntries === 'number') {
      this.historyMaxEntries = raw.historyMaxEntries
    }
    if (typeof raw.historySaveAudio === 'boolean') {
      this.historySaveAudio = raw.historySaveAudio
    }
    if (typeof raw.statsEnabled === 'boolean') {
      this.statsEnabled = raw.statsEnabled
    }
    if (typeof raw.statsBackfillDone === 'boolean') {
      this.statsBackfillDone = raw.statsBackfillDone
    }
  }

  private parseDictionaryEntries(value: unknown): DictionaryEntry[] {
    if (!Array.isArray(value)) return []
    const seen = new Set<string>()
    const parsed: DictionaryEntry[] = []
    for (const entry of value) {
      if (typeof entry === 'string') {
        const text = entry.trim()
        if (!text) continue
        const key = normalizeDictionaryKey('fuzzy', text)
        if (seen.has(key)) continue
        seen.add(key)
        parsed.push({ kind: 'fuzzy', text, source: 'manual' })
        continue
      }
      if (!entry || typeof entry !== 'object') continue
      const record = entry as Record<string, unknown>
      const source =
        record.source === 'auto' ? ('auto' as const) : ('manual' as const)
      const kind =
        record.kind === 'replacement'
          ? ('replacement' as const)
          : ('fuzzy' as const)
      const textValue =
        typeof record.text === 'string'
          ? record.text
          : typeof record.word === 'string'
            ? record.word
            : ''
      const text = textValue.trim()
      if (!text) continue
      const from =
        kind === 'replacement' && typeof record.from === 'string'
          ? record.from.trim()
          : undefined
      if (kind === 'replacement' && !from) continue
      const key = normalizeDictionaryKey(kind, text, from)
      if (seen.has(key)) continue
      seen.add(key)
      const confidence =
        typeof record.confidence === 'number' &&
        Number.isFinite(record.confidence)
          ? record.confidence
          : undefined
      const timesApplied =
        typeof record.timesApplied === 'number' &&
        Number.isFinite(record.timesApplied)
          ? record.timesApplied
          : undefined
      const timesAccepted =
        typeof record.timesAccepted === 'number' &&
        Number.isFinite(record.timesAccepted)
          ? record.timesAccepted
          : undefined
      const timesReverted =
        typeof record.timesReverted === 'number' &&
        Number.isFinite(record.timesReverted)
          ? record.timesReverted
          : undefined
      const confidenceFields =
        confidence !== undefined
          ? { confidence, timesApplied, timesAccepted, timesReverted }
          : {}
      parsed.push(
        kind === 'replacement'
          ? { kind, from, text, source, ...confidenceFields }
          : { kind, text, source, ...confidenceFields }
      )
    }
    return parsed
  }

  private applyDictionarySettings(raw: Record<string, unknown>): void {
    if (Array.isArray(raw.entries)) {
      this.dictionary.entries = this.parseDictionaryEntries(raw.entries)
    }
    if (typeof raw.autoLearn === 'boolean') {
      this.dictionary.autoLearn = raw.autoLearn
    }
    if (Array.isArray(raw.candidates)) {
      this.dictionary.candidates = parseDictionaryCandidates(raw.candidates)
    }
    this.ensureBuiltinDictionaryEntries()
  }

  private ensureBuiltinDictionaryEntries(): void {
    this.dictionary.entries = withBuiltinDictionaryEntries(
      this.dictionary.entries
    )
  }

  private applyLegacyMainSettings(raw: Record<string, unknown>): void {
    this.applyPersistedMain(raw)

    if (typeof raw.formattingEnabled === 'boolean') {
      this.formatting.enabled = raw.formattingEnabled
    } else if (typeof raw.formattingModeId === 'string') {
      this.formatting.enabled = raw.formattingModeId !== 'none'
    }
    if (
      raw.formattingEnabledModes &&
      typeof raw.formattingEnabledModes === 'object'
    ) {
      const next = defaultEnabledModes()
      for (const id of FORMATTING_MODE_ORDER) {
        const value = (raw.formattingEnabledModes as Record<string, unknown>)[
          id
        ]
        if (typeof value === 'boolean') next[id] = value
      }
      this.formatting.enabledModes = next
    } else if (raw.formattingModeId === 'email') {
      this.formatting.enabledModes = { ...defaultEnabledModes(), email: true }
    }
    if (raw.formattingForceModeId === null) {
      this.formatting.forceModeId = null
    } else if (isValidFormattingModeId(raw.formattingForceModeId)) {
      this.formatting.forceModeId = raw.formattingForceModeId
    }
    if (typeof raw.formattingEmailIncludeSenderName === 'boolean') {
      this.formatting.email.includeSenderName =
        raw.formattingEmailIncludeSenderName
    }
    if (isValidEmailGreetingStyle(raw.formattingEmailGreetingStyle)) {
      this.formatting.email.greetingStyle = raw.formattingEmailGreetingStyle
    }
    if (isValidEmailClosingStyle(raw.formattingEmailClosingStyle)) {
      this.formatting.email.closingStyle = raw.formattingEmailClosingStyle
    }
    if (typeof raw.formattingEmailCustomGreeting === 'string') {
      this.formatting.email.customGreeting = raw.formattingEmailCustomGreeting
    }
    if (typeof raw.formattingEmailCustomClosing === 'string') {
      this.formatting.email.customClosing = raw.formattingEmailCustomClosing
    }
    if (isValidImessageTone(raw.formattingImessageTone)) {
      this.formatting.imessage.tone = raw.formattingImessageTone
    }
    if (typeof raw.formattingImessageAllowEmoji === 'boolean') {
      this.formatting.imessage.allowEmoji = raw.formattingImessageAllowEmoji
    }
    if (typeof raw.formattingImessageLightweight === 'boolean') {
      this.formatting.imessage.lightweight = raw.formattingImessageLightweight
    }
    if (isValidSlackTone(raw.formattingSlackTone)) {
      this.formatting.slack.tone = raw.formattingSlackTone
    }
    if (typeof raw.formattingSlackAllowEmoji === 'boolean') {
      this.formatting.slack.allowEmoji = raw.formattingSlackAllowEmoji
    }
    if (typeof raw.formattingSlackUseMarkdown === 'boolean') {
      this.formatting.slack.useMarkdown = raw.formattingSlackUseMarkdown
    }
    if (typeof raw.formattingSlackLightweight === 'boolean') {
      this.formatting.slack.lightweight = raw.formattingSlackLightweight
    }
    if (isValidDocumentTone(raw.formattingDocumentTone)) {
      this.formatting.document.tone = raw.formattingDocumentTone
    }
    if (isValidDocumentStructure(raw.formattingDocumentStructure)) {
      this.formatting.document.structure = raw.formattingDocumentStructure
    }
    if (typeof raw.formattingDocumentLightweight === 'boolean') {
      this.formatting.document.lightweight = raw.formattingDocumentLightweight
    }
    if (
      typeof raw.audioDuckingLevel === 'number' &&
      Number.isFinite(raw.audioDuckingLevel) &&
      raw.audioDuckingLevel >= 0 &&
      raw.audioDuckingLevel <= 100
    ) {
      this.audioDucking.level = Math.round(raw.audioDuckingLevel)
    }
    if (typeof raw.audioDuckingIncludeHeadphones === 'boolean') {
      this.audioDucking.includeHeadphones = raw.audioDuckingIncludeHeadphones
    }
    if (typeof raw.audioDuckingIncludeBuiltInSpeakers === 'boolean') {
      this.audioDucking.includeSpeakers = raw.audioDuckingIncludeBuiltInSpeakers
    }
  }

  private applyLegacyDictionarySettings(raw: Record<string, unknown>): void {
    if (Array.isArray(raw.dictionaryEntries)) {
      this.dictionary.entries = this.parseDictionaryEntries(
        raw.dictionaryEntries
      )
    }
    if (typeof raw.dictionaryAutoLearn === 'boolean') {
      this.dictionary.autoLearn = raw.dictionaryAutoLearn
    }
    this.ensureBuiltinDictionaryEntries()
  }

  public async load() {
    await this.loadFromDisk()

    // Before the heal pass: a selection whose weights shipped inside the app in an older build
    // is downloaded at launch (ADR-0015), and the pass must keep it selected while that runs
    // rather than empty it.
    this.dependencies.awaitLaunchDownloads?.(
      selectedSpeechModelsToDownloadAtLaunch(this.getSelectedSpeechModelIds(), {
        onboardingCompleted: this.onboardingCompleted,
        isModelAvailable: this.dependencies.isModelAvailable,
        isModelUpdatePending: this.dependencies.isModelUpdatePending,
      })
    )

    // Weights can vanish between two launches - a Finder delete, a failed disk, a
    // cloud-storage eviction - with no settings write to notice it. Boot is the one place
    // that always gets to look, so the same heal pass runs here rather than a second
    // field-by-field definition of the same thing.
    await this.healRunnableSettings()
  }

  private async loadFromDisk() {
    try {
      const [hasMain, hasDictionary, hasLegacy] = await Promise.all([
        Bun.file(this.dependencies.paths.mainConfig).exists(),
        Bun.file(this.dependencies.paths.dictionaryConfig).exists(),
        Bun.file(this.dependencies.paths.legacyConfig).exists(),
      ])

      if (hasMain) {
        const raw = (await Bun.file(
          this.dependencies.paths.mainConfig
        ).json()) as Record<string, unknown>
        this.applyPersistedMain(raw)
      }
      if (hasDictionary) {
        const raw = (await Bun.file(
          this.dependencies.paths.dictionaryConfig
        ).json()) as Record<string, unknown>
        this.applyDictionarySettings(raw)
      }

      const migration = legacyMigrationPlan(hasMain, hasDictionary, hasLegacy)
      if (migration.main || migration.dictionary) {
        const raw = (await Bun.file(
          this.dependencies.paths.legacyConfig
        ).json()) as Record<string, unknown>
        if (migration.main) this.applyLegacyMainSettings(raw)
        if (migration.dictionary) this.applyLegacyDictionarySettings(raw)
      }

      if (!hasMain && !hasDictionary && !hasLegacy) {
        log('config', 'using default app config', {
          shortcutId: this.shortcutId,
          streamMode: this.streamMode,
          streamTranscriptionMode: this.streamTranscriptionMode,
        })
        return
      }

      if (migration.main && migration.dictionary) await this.saveAll()
      else if (migration.main) await this.saveMain()
      else if (migration.dictionary) await this.saveDictionary()

      log('config', 'loaded app config', {
        shortcutId: this.shortcutId,
        shortcutHoldOnlyId: this.shortcutHoldOnlyId ?? undefined,
        streamMode: this.streamMode,
        streamTranscriptionMode: this.streamTranscriptionMode,
        translateToEnglish: this.translateToEnglish,
        transcriptionLanguageId: this.transcriptionLanguageId,
        formattingEnabled: this.formatting.enabled,
        formattingForceModeId: this.formatting.forceModeId,
      })
    } catch {
      log('config', 'using default app config', {
        shortcutId: this.shortcutId,
        streamMode: this.streamMode,
        streamTranscriptionMode: this.streamTranscriptionMode,
      })
    }
  }

  public getSettings(): AppSettings {
    const dictionaryEntries = this.dictionary.entries.map((entry) => ({
      ...entry,
    }))
    const dictionaryCandidates = this.dictionary.candidates.map(
      (candidate) => ({
        ...candidate,
      })
    )
    return {
      capabilities: this.dependencies.getPlatformCapabilities(),
      shortcutId: this.shortcutId,
      shortcutHoldOnlyId: this.shortcutHoldOnlyId,
      maxRecordingDuration: this.maxRecordingDuration,
      debugMode: this.debugMode,
      funModeEnabled: this.funModeEnabled,
      soundEffectsEnabled: this.soundEffectsEnabled,
      commandLineControl: this.commandLineControl,
      transcriptionLanguageId: this.transcriptionLanguageId,
      speechModelId: this.speechModelId,
      translateToEnglish: this.translateToEnglish,
      translateDefaultLanguageId: this.translateDefaultLanguageId,
      onboardingCompleted: this.onboardingCompleted,
      recordingIndicatorMode: this.recordingIndicatorMode,
      recordingIndicatorPosition: this.recordingIndicatorPosition,
      showDockIcon: this.showDockIcon,
      streamMode: this.streamMode,
      streamTranscriptionMode: this.streamTranscriptionMode,
      addPunctuation: this.addPunctuation,
      userDisplayName: this.userDisplayName,
      formatting: {
        ...this.formatting,
        enabledModes: { ...this.formatting.enabledModes },
        email: { ...this.formatting.email },
        imessage: { ...this.formatting.imessage },
        slack: { ...this.formatting.slack },
        document: { ...this.formatting.document },
      },
      audioDucking: { ...this.audioDucking },
      dictionary: {
        entries: dictionaryEntries,
        autoLearn: this.dictionary.autoLearn,
        candidates: dictionaryCandidates,
      },
      history: {
        enabled: this.historyEnabled,
        storagePath:
          this.historyStoragePath || this.dependencies.paths.defaultHistory,
        maxEntries: this.historyMaxEntries,
        saveAudio: this.historySaveAudio,
      },
      stats: {
        enabled: this.statsEnabled,
      },
      themePreference: this.themePreference,
      modelAvailability: this.dependencies.getModelAvailability(),
      speechModelUpdatesPending: this.speechModelUpdatesPending(),
      punctuationModelInstalled:
        this.dependencies.isPunctuationModelInstalled(),
      healAnnouncements: this.getHealAnnouncements(),
      dictationReadiness: this.getDictationReadiness(),
      fileTranscription: this.getFileTranscriptionSettingsState(),
      wordsPerCaption: this.wordsPerCaption,
      blockedDictation: this.getBlockedDictation(),
      dictationFailure: this.getDictationFailure(),
    }
  }

  private speechModelUpdatesPending(): string[] {
    const pending = this.dependencies.isModelUpdatePending
    if (pending === undefined) return []
    return SPEECH_MODELS.filter((model) => pending(model.id)).map(
      (model) => model.id
    )
  }

  /**
   * Every Speech Model a selection names: the Dictation's (Live Transcription's too) and
   * File Transcription's. What boot downloads a pending update for, and the weights of a
   * selection a build that shipped them inside the app left behind.
   */
  public getSelectedSpeechModelIds(): string[] {
    const ids = [
      this.speechModelId,
      this.getFileTranscriptionSettings().speechModelId,
    ].filter((id): id is string => id !== null)
    return ids.filter((id, index) => ids.indexOf(id) === index)
  }

  /**
   * The `(settings, availability)` pair ADR-0005 is built on. `modelManager` and the platform
   * probe are read here and nowhere deeper, which is what keeps the heal pass itself pure.
   */
  private dictationAvailability(): DictationAvailability {
    return {
      isModelAvailable: this.dependencies.isModelAvailable,
      isModelUpdatePending: this.dependencies.isModelUpdatePending,
      isModelUpdateNotDownloading:
        this.dependencies.isModelUpdateNotDownloading,
      isModelDownloadPending: this.dependencies.isModelDownloadPending,
      isModelDownloadNotRunning: this.dependencies.isModelDownloadNotRunning,
      streamSupported:
        this.dependencies.getPlatformCapabilities().supportsStreamMode,
      punctuationModelInstalled:
        this.dependencies.isPunctuationModelInstalled(),
    }
  }

  private runnableDictationSettings(): RunnableDictationSettings {
    return {
      speechModelId: this.speechModelId,
      transcriptionLanguageId: this.transcriptionLanguageId,
      translateDefaultLanguageId: this.translateDefaultLanguageId,
      translateToEnglish: this.translateToEnglish,
      streamMode: this.streamMode,
      addPunctuation: this.addPunctuation,
    }
  }

  private applyRunnableDictationSettings(
    next: RunnableDictationSettings
  ): void {
    this.speechModelId = next.speechModelId
    this.transcriptionLanguageId = next.transcriptionLanguageId
    this.translateDefaultLanguageId = next.translateDefaultLanguageId
    this.translateToEnglish = next.translateToEnglish
    this.streamMode = next.streamMode
    this.addPunctuation = next.addPunctuation
  }

  private recordHealAnnouncements(
    announcements: SettingsHealAnnouncement[]
  ): void {
    if (announcements.length === 0) return
    this.healAnnouncements = announcements
    for (const announcement of announcements) {
      log('config', 'healed settings', {
        target: announcement.target,
        reason: announcement.reason,
      })
    }
  }

  /**
   * Register one of the observers above, and fire it once immediately. Each registration
   * adds one; every settle calls them all, in the order they registered.
   *
   * The immediate call is deliberate: `load()` has already healed by the time boot gets here,
   * so the current selection is the first change the observer needs to hear about.
   */
  public observeRunnableDictationSettings(observer: () => void): void {
    this.runnableDictationObservers.push(observer)
    observer()
  }

  private notifyRunnableDictationSettled(): void {
    for (const observer of this.runnableDictationObservers) observer()
  }

  /**
   * The availability arm of the enforcement: run after a Speech Model is downloaded or
   * deleted, and at boot. It corrects rather than refuses, because someone deleting
   * multi-gigabyte weights wants the disk space, not an argument.
   *
   * Returns what has to be said out loud, so the caller can also resync the tray and stop a
   * Live Transcription that just lost its Speech Model.
   */
  public async healRunnableSettings(options?: {
    /**
     * Retire an earlier correction if this pass finds nothing left to heal.
     *
     * Only the availability callers pass this. A correction is worth saying once and then
     * leaving on screen, so an ordinary settings write must not wipe it half a second after
     * it appeared - but a Speech Model finishing its download is the user fixing the very
     * thing the correction was about, and a notice that outlives its cause is just wrong.
     */
    retireSettledAnnouncements?: boolean
  }): Promise<SettingsHealAnnouncement[]> {
    const result = healDictationSettings(
      this.runnableDictationSettings(),
      this.dictationAvailability()
    )
    if (!result.unchanged) {
      this.applyRunnableDictationSettings(result.settings)
      this.recordHealAnnouncements(result.announcements)
    } else if (
      options?.retireSettledAnnouncements === true &&
      this.healAnnouncements.length > 0
    ) {
      this.healAnnouncements = []
    }

    // After the Dictation heal, so a missing file selection falls back to a Dictation Speech
    // Model that is installed. One save covers both.
    const fileChanged = this.healFileTranscriptionSettings(options)

    if (!result.unchanged || fileChanged) await this.saveMain()
    // Notified either way: still a settled `(settings, availability)` pair, and the
    // availability half may be what moved - a finished download changes nothing about the
    // settings and is exactly the moment a background load becomes possible.
    this.notifyRunnableDictationSettled()
    return result.announcements
  }

  private fileTranscriptionHealContext(): FileTranscriptionHealContext {
    return {
      dictationSpeechModelId: this.speechModelId,
      translateDefaultLanguageId: this.translateDefaultLanguageId,
    }
  }

  /**
   * The File Transcription half of the heal pass, run after the Dictation half (and after a
   * Dictation settings write, which can move the translate default under them). Settings that
   * still follow the Dictation's are already healed by the Dictation half, so only chosen
   * ones are healed here. Returns true when anything changed, so the caller saves.
   */
  private healFileTranscriptionSettings(options?: {
    retireSettledAnnouncements?: boolean
  }): boolean {
    if (this.fileTranscription === null) {
      if (options?.retireSettledAnnouncements === true) {
        this.fileHealAnnouncements = []
      }
      return false
    }
    const result = healFileTranscriptionSettings(
      this.fileTranscription,
      this.fileTranscriptionHealContext(),
      this.dictationAvailability()
    )
    if (result.unchanged) {
      if (
        options?.retireSettledAnnouncements === true &&
        this.fileHealAnnouncements.length > 0
      ) {
        this.fileHealAnnouncements = []
      }
      return false
    }
    this.fileTranscription = result.settings
    if (result.announcements.length > 0) {
      this.fileHealAnnouncements = result.announcements
      for (const announcement of result.announcements) {
        log('config', 'healed file transcription settings', {
          target: announcement.target,
          reason: announcement.reason,
        })
      }
    }
    return true
  }

  /**
   * The one answer to "can Translate to English / Live Transcription run right now",
   * computed here because `dictationAvailability()` reads the filesystem and carries a
   * predicate that cannot cross the RPC bridge. Shipped as plain data in `getSettings()`.
   */
  private getDictationReadiness(): DictationReadiness {
    return getDictationReadiness(
      this.runnableDictationSettings(),
      this.dictationAvailability(),
      this.punctuationSelections()
    )
  }

  /**
   * The whole run decision for one press of the Dictation Shortcut: which Speech Model,
   * Speech Engine, crispasr backend and Transcription Language will run, or the closed reason
   * nothing will. The Dictation path consumes this and re-derives none of it.
   *
   * Built fresh on every press rather than cached, because the availability half is a
   * filesystem question and weights can vanish between two presses with no settings write in
   * between. That case is the entire reason a blocked plan exists.
   */
  public getDictationPlan(): DictationPlan {
    return buildDictationPlan(
      this.runnableDictationSettings(),
      this.dictationAvailability()
    )
  }

  /**
   * The same plan, for a Dictation started from the command line with per-call overrides.
   *
   * The overrides apply to this one plan and never write settings. A Speech Model override
   * coerces the Transcription Language for that Speech Model, exactly as a settings change
   * would, unless a language override is given too (the caller has already coerced that
   * one). `forceBatch` turns Live Transcription off for this plan, because a Dictation that
   * hands its text back has to be a Batch Dictation. So does a Speech Model override that
   * cannot run Live Transcription: the caller chose that Speech Model for this one Dictation,
   * and a Batch Dictation is what it can run. That is the Live Transcription setting not
   * applying to an explicit per-call choice, not a substitution: the plan still runs exactly
   * the Speech Model asked for. Everything else, including Translate to English, is the
   * user's settings, so an override that cannot run with them is a blocked plan, never a
   * substitution (ADR-0005).
   */
  public getDictationPlanFor(overrides: DictationPlanOverrides): DictationPlan {
    const settings = this.runnableDictationSettings()
    const override = overrides.speechModelId ?? null
    const speechModelId = override ?? settings.speechModelId
    const transcriptionLanguageId =
      overrides.transcriptionLanguageId ??
      (override === null
        ? settings.transcriptionLanguageId
        : coerceTranscriptionLanguageIdForModel(
            override,
            settings.transcriptionLanguageId
          ))
    return buildDictationPlan(
      {
        ...settings,
        speechModelId,
        transcriptionLanguageId,
        streamMode:
          overrides.forceBatch === true ||
          (override !== null && !isStreamCapableModelId(override))
            ? false
            : settings.streamMode,
      },
      this.dictationAvailability()
    )
  }

  /**
   * Would a Batch Dictation or a File Transcription with the current selections restore
   * punctuation: the trigger for the Punctuation Model's background load
   * (`punctuation-warmup.ts`). Asked of the Dictation Plan itself, for both selections, so
   * the warm-up and the run cannot disagree.
   */
  public isPunctuationRestorationReachable(): boolean {
    return isPunctuationRestorationReachable(
      this.punctuationSelections(),
      this.dictationAvailability()
    )
  }

  /**
   * The selections Add punctuation applies to, the Dictation's first: the Dictation's
   * settings, and a File Transcription with no overrides as the queue would plan it
   * (`selectFileTranscription`, `fileTranscriptionPlanInput`). Shared by the warm-up trigger
   * and the switch's readiness, so the switch shows exactly when either run could punctuate.
   */
  private punctuationSelections(): [
    DictationPlanInput,
    ...DictationPlanInput[],
  ] {
    const dictation = this.runnableDictationSettings()
    const file = selectFileTranscription(this, {})
    // Settings are validated on every load and write, so a failure is a broken catalog.
    return file.status === 'ok'
      ? [dictation, fileTranscriptionPlanInput(file.selection)]
      : [dictation]
  }

  /**
   * Remember a Dictation that refused to start, so the window can show it in the banner slot
   * the heal announcements already use. Not persisted: the next press either works or blocks
   * again.
   */
  public recordBlockedDictation(plan: BlockedDictationPlan): void {
    this.blockedDictation = { ...plan }
    log('config', 'dictation blocked', {
      mode: plan.mode,
      reason: plan.reason,
    })
  }

  /** Retires the notice once a Dictation runs. Returns true when there was one to retire. */
  public clearBlockedDictation(): boolean {
    if (this.blockedDictation === null) return false
    this.blockedDictation = null
    return true
  }

  private getBlockedDictation(): BlockedDictationPlan | null {
    return this.blockedDictation === null ? null : { ...this.blockedDictation }
  }

  /**
   * Remember a Dictation that ran and produced nothing, for the same banner slot. Not
   * persisted, and no heal pass: the settings were runnable, so there is nothing to correct.
   */
  public recordFailedDictation(failure: DictationFailureNotice): void {
    this.dictationFailure = {
      reason: failure.reason,
      message: failure.message,
    }
    log('config', 'dictation failed', { reason: failure.reason })
  }

  /** Retires the notice once a Dictation runs. Returns true when there was one to retire. */
  public clearFailedDictation(): boolean {
    if (this.dictationFailure === null) return false
    this.dictationFailure = null
    return true
  }

  private getDictationFailure(): DictationFailureNotice | null {
    return this.dictationFailure === null ? null : { ...this.dictationFailure }
  }

  /**
   * Retire a correction because the user said they had read it. Returns true when there was
   * one to retire, so the caller only pushes settings when something actually changed.
   */
  public dismissHealAnnouncements(): boolean {
    if (this.healAnnouncements.length === 0) return false
    this.healAnnouncements = []
    return true
  }

  /**
   * The Speech Model, Transcription Language and Translate to English File Transcriptions
   * use. Kept runnable by the heal pass, so a File Transcription can run them as they are.
   * Until the user first changes one, these are the Dictation's current values.
   */
  public getFileTranscriptionSettings(): FileTranscriptionSettings {
    if (this.fileTranscription === null) {
      return {
        speechModelId: this.speechModelId,
        transcriptionLanguageId: this.transcriptionLanguageId,
        translateToEnglish: this.translateToEnglish,
      }
    }
    return { ...this.fileTranscription }
  }

  /** As the Transcribe page is shipped them: with their own readiness and announcements. */
  private getFileTranscriptionSettingsState(): FileTranscriptionSettingsState {
    const settings = this.getFileTranscriptionSettings()
    return {
      ...settings,
      translateReadiness: fileTranscriptionTranslateReadiness(
        settings,
        this.fileTranscriptionHealContext(),
        this.dictationAvailability()
      ),

      healAnnouncements: this.fileHealAnnouncements.map((announcement) => ({
        ...announcement,
      })),
    }
  }

  /** The source language Translate to English uses when the Transcription Language is `auto`. */
  public getTranslateDefaultLanguageId(): string {
    return this.translateDefaultLanguageId
  }

  /**
   * Write the File Transcription Settings. `false`, and nothing written, when the patch is
   * malformed or asks for something that cannot run: a Speech Model that is not installed, a
   * Transcription Language that Speech Model cannot take, or Translate to English where it
   * cannot run. A correction the patch did not ask for (switching to a Speech Model that
   * cannot translate turns Translate off) is applied and announced on the Transcribe page.
   */
  public async updateFileTranscriptionSettings(
    patch: FileTranscriptionSettingsPatch
  ): Promise<boolean> {
    // The patch arrives over RPC, so its shape is checked before anything reads it.
    if (
      (patch.speechModelId !== undefined &&
        typeof patch.speechModelId !== 'string') ||
      (patch.transcriptionLanguageId !== undefined &&
        typeof patch.transcriptionLanguageId !== 'string') ||
      (patch.translateToEnglish !== undefined &&
        typeof patch.translateToEnglish !== 'boolean')
    ) {
      return false
    }

    const outcome = applyFileTranscriptionSettingsPatch(
      this.getFileTranscriptionSettings(),
      {
        ...(patch.speechModelId !== undefined
          ? { speechModelId: patch.speechModelId }
          : {}),
        ...(patch.transcriptionLanguageId !== undefined
          ? { transcriptionLanguageId: patch.transcriptionLanguageId }
          : {}),
        ...(patch.translateToEnglish !== undefined
          ? { translateToEnglish: patch.translateToEnglish }
          : {}),
      },
      this.fileTranscriptionHealContext(),
      this.dictationAvailability()
    )

    if (outcome.kind === 'refused') {
      log('config', 'file transcription settings write refused', {
        targets: outcome.refusedTargets,
        reasons: outcome.announcements.map((a) => a.reason),
      })
      // As for a Dictation write: the patch is dropped, but whatever availability broke
      // underneath it still gets corrected.
      await this.healRunnableSettings()
      return false
    }

    // The first accepted write makes them the user's own: `current` was the Dictation
    // values while they followed, so this stores those plus the patch, and they stop following.
    this.fileTranscription = outcome.settings
    if (outcome.announcements.length > 0) {
      this.fileHealAnnouncements = outcome.announcements
    }
    await this.saveMain()
    // The File Transcription selection decides whether Punctuation Restoration is reachable
    // too, so the settings observer hears about it like a Dictation write.
    this.notifyRunnableDictationSettled()
    return true
  }

  /** Like `dismissHealAnnouncements`, for the File Transcription Settings' announcements. */
  public dismissFileTranscriptionHealAnnouncements(): boolean {
    if (this.fileHealAnnouncements.length === 0) return false
    this.fileHealAnnouncements = []
    return true
  }

  /** Words per Caption last chosen in the Save menu; `null` for Automatic. */
  public getWordsPerCaption(): number | null {
    return this.wordsPerCaption
  }

  /**
   * Remember the Save menu's Words per Caption: one it offers, or `null` for Automatic.
   * `false`, and nothing written, for anything else. Not a File Transcription Setting, so
   * choosing it never stops those following the Dictation's.
   */
  public async setWordsPerCaption(value: number | null): Promise<boolean> {
    if (value !== null && !WORDS_PER_CAPTION_CHOICES.includes(value)) {
      return false
    }
    if (value === this.wordsPerCaption) return true
    this.wordsPerCaption = value
    await this.saveMain()
    return true
  }

  /** The folder the last Transcript Export was saved in, if any. */
  public getLastTranscriptExportFolder(): string | null {
    return this.lastTranscriptExportFolder
  }

  public async setLastTranscriptExportFolder(folder: string): Promise<void> {
    if (folder.trim() === '' || folder === this.lastTranscriptExportFolder) {
      return
    }
    this.lastTranscriptExportFolder = folder
    await this.saveMain()
  }

  private getHealAnnouncements(): SettingsHealAnnouncement[] {
    return this.healAnnouncements.map((announcement) => ({ ...announcement }))
  }

  public getFormattingRuntimeSettings(): FormattingRuntimeSettings {
    return {
      enabled: this.formatting.enabled,
      enabledModes: { ...this.formatting.enabledModes },
      forceModeId: this.formatting.forceModeId,
      modelInstalled:
        this.formatting.modelAvailability[this.formatting.formatterModelTier],
      transcriptionLanguageId: this.transcriptionLanguageId,
      userDisplayName: this.userDisplayName,
      formatterModelTier: this.formatting.formatterModelTier,
      s1: { ...this.formatting.s1 },
      email: { ...this.formatting.email },
      imessage: { ...this.formatting.imessage },
      slack: { ...this.formatting.slack },
      document: { ...this.formatting.document },
    }
  }

  /** Re-check whether each formatter model GGUF exists on disk. */
  public refreshFormatterModelInstalled(): void {
    this.formatting.modelAvailability = {
      fast: this.dependencies.isFormatterModelInstalled('fast'),
      quality: this.dependencies.isFormatterModelInstalled('quality'),
      's1-mini': this.dependencies.isFormatterModelInstalled('s1-mini'),
    }
  }

  public async updateGeneralSettings(
    patch: GeneralSettingsPatch
  ): Promise<boolean> {
    const platform = this.dependencies.getPlatformCapabilities().platform
    if (
      patch.shortcutId !== undefined &&
      !isSupportedShortcutId(patch.shortcutId, platform)
    ) {
      return false
    }
    if (patch.shortcutHoldOnlyId !== undefined) {
      if (
        patch.shortcutHoldOnlyId !== null &&
        !isSupportedShortcutId(patch.shortcutHoldOnlyId, platform)
      ) {
        return false
      }
      const shortcutId = patch.shortcutId ?? this.shortcutId
      if (patch.shortcutHoldOnlyId === shortcutId) return false
    }
    if (
      patch.recordingIndicatorMode !== undefined &&
      !RECORDING_INDICATOR_MODES.has(patch.recordingIndicatorMode)
    ) {
      return false
    }
    if (
      patch.commandLineControl !== undefined &&
      typeof patch.commandLineControl !== 'boolean'
    ) {
      return false
    }
    if (
      patch.showDockIcon !== undefined &&
      typeof patch.showDockIcon !== 'boolean'
    ) {
      return false
    }
    if (
      patch.themePreference !== undefined &&
      patch.themePreference !== 'system' &&
      patch.themePreference !== 'light' &&
      patch.themePreference !== 'dark'
    ) {
      return false
    }
    if (patch.recordingIndicatorPosition !== undefined) {
      const pos = patch.recordingIndicatorPosition
      if (
        pos !== null &&
        (!Number.isFinite(pos.x) || !Number.isFinite(pos.y))
      ) {
        return false
      }
    }

    if (patch.shortcutId !== undefined) this.shortcutId = patch.shortcutId
    if (patch.shortcutHoldOnlyId !== undefined) {
      this.shortcutHoldOnlyId = patch.shortcutHoldOnlyId
    }
    if (
      this.shortcutHoldOnlyId !== null &&
      this.shortcutHoldOnlyId === this.shortcutId
    ) {
      this.shortcutHoldOnlyId = null
    }
    if (patch.debugMode !== undefined) {
      this.debugMode = patch.debugMode
      if (patch.debugMode) enableDebug()
      else disableDebug()
    }
    if (patch.funModeEnabled !== undefined) {
      this.funModeEnabled = patch.funModeEnabled
    }
    if (patch.soundEffectsEnabled !== undefined) {
      this.soundEffectsEnabled = patch.soundEffectsEnabled
    }
    if (patch.commandLineControl !== undefined) {
      this.commandLineControl = patch.commandLineControl
    }
    if (patch.userDisplayName !== undefined) {
      this.userDisplayName = patch.userDisplayName.trim()
      if (this.userDisplayName) {
        this.formatting.email.includeSenderName = true
      }
    }
    if (patch.onboardingCompleted !== undefined) {
      this.onboardingCompleted = patch.onboardingCompleted
      if (this.onboardingCompleted) {
        this.recordingIndicatorOnboardingPreviewMode = null
      }
    }
    if (patch.recordingIndicatorMode !== undefined) {
      this.recordingIndicatorMode = patch.recordingIndicatorMode
    }
    if (patch.recordingIndicatorPosition !== undefined) {
      this.recordingIndicatorPosition = patch.recordingIndicatorPosition
    }
    if (patch.showDockIcon !== undefined) {
      this.showDockIcon = patch.showDockIcon
    }
    if (patch.themePreference !== undefined) {
      this.themePreference = patch.themePreference
    }
    await this.saveMain()
    return true
  }

  public async updateTranscriptionSettings(
    patch: TranscriptionSettingsPatch
  ): Promise<boolean> {
    // Vocabulary checks first: these fields have a fixed set of legal values and nothing to
    // do with what is installed. `speechModelId` used to be checked here too; an unknown or
    // uninstalled Speech Model is now the heal pass's business, below, because the field-level
    // version of that check was exactly the "patch valid, result invalid" gap.
    if (
      patch.transcriptionLanguageId !== undefined &&
      !isValidTranscriptionLanguageId(patch.transcriptionLanguageId)
    ) {
      return false
    }
    if (
      patch.maxRecordingDuration !== undefined &&
      !isValidMaxRecordingDurationSeconds(patch.maxRecordingDuration)
    ) {
      return false
    }
    if (
      patch.translateDefaultLanguageId !== undefined &&
      !isValidTranscriptionLanguageId(patch.translateDefaultLanguageId)
    ) {
      return false
    }
    if (
      patch.streamTranscriptionMode !== undefined &&
      patch.streamTranscriptionMode !== 'live' &&
      patch.streamTranscriptionMode !== 'vad'
    ) {
      return false
    }
    if (
      patch.addPunctuation !== undefined &&
      typeof patch.addPunctuation !== 'boolean'
    ) {
      return false
    }

    // Validate the object the patch would produce, not the fields in the patch. This is the
    // only write path that touches the runnable slice, so it is the only one that has to.
    const outcome = applyRunnableDictationPatch(
      this.runnableDictationSettings(),
      {
        ...(patch.speechModelId !== undefined
          ? { speechModelId: patch.speechModelId }
          : {}),
        ...(patch.transcriptionLanguageId !== undefined
          ? { transcriptionLanguageId: patch.transcriptionLanguageId }
          : {}),
        ...(patch.translateDefaultLanguageId !== undefined
          ? { translateDefaultLanguageId: patch.translateDefaultLanguageId }
          : {}),
        ...(patch.translateToEnglish !== undefined
          ? { translateToEnglish: patch.translateToEnglish }
          : {}),
        ...(patch.streamMode !== undefined
          ? { streamMode: patch.streamMode }
          : {}),
        ...(patch.addPunctuation !== undefined
          ? { addPunctuation: patch.addPunctuation }
          : {}),
      },
      this.dictationAvailability()
    )

    if (outcome.kind === 'refused') {
      log('config', 'transcription settings write refused', {
        targets: outcome.refusedTargets,
        reasons: outcome.announcements.map((a) => a.reason),
      })
      // The patch is dropped, but whatever availability broke underneath it still gets
      // corrected: refusing a write is no reason to leave the config unrunnable.
      await this.healRunnableSettings()
      return false
    }

    if (patch.maxRecordingDuration !== undefined) {
      this.maxRecordingDuration = patch.maxRecordingDuration
    }
    if (patch.streamTranscriptionMode !== undefined) {
      this.streamTranscriptionMode = patch.streamTranscriptionMode
    }
    this.applyRunnableDictationSettings(outcome.settings)
    this.recordHealAnnouncements(outcome.announcements)
    // The File Transcription Settings borrow the translate default, so a Dictation write can
    // leave them unrunnable: Translate to English from automatic detection with no default.
    this.healFileTranscriptionSettings()

    await this.saveMain()
    this.notifyRunnableDictationSettled()
    return true
  }

  public async updateFormattingSettings(
    patch: FormattingSettingsPatch
  ): Promise<boolean> {
    const next = formattingSettingsAfterPatch(this.formatting, patch)
    if (next === null) return false
    if (patch.formatterModelTier !== undefined) {
      next.modelAvailability = {
        fast: this.dependencies.isFormatterModelInstalled('fast'),
        quality: this.dependencies.isFormatterModelInstalled('quality'),
        's1-mini': this.dependencies.isFormatterModelInstalled('s1-mini'),
      }
    }
    this.formatting = next
    await this.saveMain()
    return true
  }

  public async updateAudioDuckingSettings(
    patch: AudioDuckingSettingsPatch
  ): Promise<boolean> {
    if (
      patch.level !== undefined &&
      (!Number.isFinite(patch.level) || patch.level < 0 || patch.level > 100)
    ) {
      return false
    }
    this.audioDucking = {
      ...this.audioDucking,
      ...patch,
      ...(patch.level !== undefined ? { level: Math.round(patch.level) } : {}),
    }
    await this.saveMain()
    return true
  }

  public async updateDictionarySettings(
    patch: DictionarySettingsPatch
  ): Promise<boolean> {
    if (patch.entries !== undefined) {
      this.dictionary.entries = this.parseDictionaryEntries(patch.entries)
    }
    if (patch.autoLearn !== undefined) {
      this.dictionary.autoLearn = patch.autoLearn
    }
    if (patch.candidates !== undefined) {
      this.dictionary.candidates = parseDictionaryCandidates(patch.candidates)
    }
    await this.saveDictionary()
    return true
  }

  public getHistoryEnabled(): boolean {
    return this.historyEnabled
  }

  public getHistoryStoragePath(): string {
    return this.historyStoragePath || this.dependencies.paths.defaultHistory
  }

  public getHistorySaveAudio(): boolean {
    return this.historySaveAudio
  }

  public getHistoryMaxEntries(): number {
    return this.historyMaxEntries
  }

  public async updateHistorySettings(
    patch: HistorySettingsPatch
  ): Promise<boolean> {
    if (patch.enabled !== undefined) {
      this.historyEnabled = patch.enabled
    }
    if (patch.storagePath !== undefined) {
      this.historyStoragePath = patch.storagePath
    }
    if (patch.maxEntries !== undefined) {
      this.historyMaxEntries = patch.maxEntries
    }
    if (patch.saveAudio !== undefined) {
      this.historySaveAudio = patch.saveAudio
    }
    await this.saveMain()
    return true
  }

  public getStatsEnabled(): boolean {
    return this.statsEnabled
  }

  public isStatsBackfillDone(): boolean {
    return this.statsBackfillDone
  }

  public async markStatsBackfillDone(): Promise<void> {
    this.statsBackfillDone = true
    await this.saveMain()
  }

  public async updateStatsSettings(
    patch: StatsSettingsPatch
  ): Promise<boolean> {
    if (patch.enabled !== undefined) {
      this.statsEnabled = patch.enabled
    }
    await this.saveMain()
    return true
  }

  /** The Microphone a Dictation records from right now, or `null` with none connected. */
  public resolveMicrophone(
    details: Record<string, AudioDeviceDetails>
  ): MicrophoneChoice | null {
    return resolveMicrophone(
      { id: this.audioDeviceId, name: this.audioDeviceName },
      Object.values(details)
    )
  }

  /** The index of the Microphone in use, for the pickers' checkmark. */
  public resolveAudioDevice(
    details: Record<string, AudioDeviceDetails>
  ): number {
    return this.resolveMicrophone(details)?.device.index ?? 0
  }

  /** What the device pickers show: the list, the Microphone in use, and a missing pick. */
  public getDeviceInfo(
    devices: Record<string, string>,
    details: Record<string, AudioDeviceDetails>
  ): DeviceInfo {
    const choice = this.resolveMicrophone(details)
    return {
      devices,
      deviceDetails: details,
      selectedDevice: choice?.device.index ?? 0,
      selectedDeviceId: choice?.device.id ?? null,
      missingPickName:
        choice !== null && !choice.isPick ? this.audioDeviceName : null,
    }
  }

  public async setAudioDevice(name: string, id: string | null) {
    this.audioDeviceName = name
    this.audioDeviceId = id
    await this.saveMain()
  }

  public getTranscriptionLanguageId(): string {
    return this.transcriptionLanguageId
  }

  // `getTranscriptionWhisperCode` and `getRuntimeTranscriptionWhisperCode` are gone. They
  // were AppConfig's own copy of "which language does the run actually use", including the
  // translate-from-auto rule, and their one caller was the transcription path. That answer
  // now lives on the Dictation Plan (`languageCode` / `transcriptionLanguageId`), which is
  // also what stats record. ADR-0005: nothing re-derives the run.

  public getShortcutId(): ShortcutId {
    return this.shortcutId
  }

  public getShortcutHoldOnlyId(): ShortcutId | null {
    return this.shortcutHoldOnlyId
  }

  public getFunModeEnabled(): boolean {
    return this.funModeEnabled
  }

  public getSoundEffectsEnabled(): boolean {
    return this.soundEffectsEnabled
  }

  public getCommandLineControl(): boolean {
    return this.commandLineControl
  }

  public getShowDockIcon(): boolean {
    return this.showDockIcon
  }

  public getMaxRecordingDurationSeconds(): number {
    return this.maxRecordingDuration
  }

  /** `null` when none is selected, which is when none is installed (ADR-0015). */
  public getSpeechModelId(): string | null {
    return this.speechModelId
  }

  public getFormattingEnabled(): boolean {
    return this.formatting.enabled
  }

  public getFormattingForceModeId(): FormattingModeId | null {
    return this.formatting.forceModeId
  }

  public getAudioDuckingLevel(): number {
    return this.audioDucking.level
  }

  public getAudioDuckingIncludeHeadphones(): boolean {
    return this.audioDucking.includeHeadphones
  }

  public getAudioDuckingIncludeSpeakers(): boolean {
    return this.audioDucking.includeSpeakers
  }

  /** The Add punctuation switch. Global; only an hviske selection reads it. */
  public getAddPunctuation(): boolean {
    return this.addPunctuation
  }

  public getStreamMode(): boolean {
    return this.streamMode
  }

  public getStreamTranscriptionMode(): StreamTranscriptionMode {
    return this.streamTranscriptionMode
  }

  public setRecordingIndicatorOnboardingPreview(
    active: boolean,
    mode?: RecordingIndicatorMode
  ): void {
    if (!active) {
      this.recordingIndicatorOnboardingPreviewMode = null
      return
    }
    const resolved =
      mode !== undefined && RECORDING_INDICATOR_MODES.has(mode)
        ? mode
        : this.recordingIndicatorMode
    this.recordingIndicatorOnboardingPreviewMode = resolved
  }

  public getRecordingIndicatorOnboardingPreviewMode(): RecordingIndicatorMode | null {
    return this.recordingIndicatorOnboardingPreviewMode
  }

  public getRecordingIndicatorPosition(): { x: number; y: number } | null {
    return this.recordingIndicatorPosition
  }

  public getDictionaryEntries(): DictionaryEntry[] {
    return this.dictionary.entries.map((entry) => ({ ...entry }))
  }

  private async addDictionaryEntry(
    entry: Omit<DictionaryEntry, 'source'>,
    source: 'manual' | 'auto' = 'manual'
  ): Promise<boolean> {
    const text = entry.text.trim()
    const from = entry.kind === 'replacement' ? entry.from?.trim() : undefined
    if (!text) return false
    if (entry.kind === 'replacement' && !from) return false
    const key = normalizeDictionaryKey(entry.kind, text, from)
    if (
      this.dictionary.entries.some(
        (candidate) =>
          normalizeDictionaryKey(
            candidate.kind,
            candidate.text,
            candidate.from
          ) === key
      )
    ) {
      if (entry.kind === 'replacement') {
        const normalizedFrom = from?.trim().toLowerCase()
        this.dictionary.candidates = this.dictionary.candidates.filter(
          (candidate) =>
            !(
              candidate.from.trim().toLowerCase() === normalizedFrom &&
              candidate.to.trim().toLowerCase() === text.trim().toLowerCase()
            )
        )
        await this.saveDictionary()
      }
      return true
    }
    const nextEntries = [
      ...this.dictionary.entries,
      entry.kind === 'replacement'
        ? { kind: 'replacement' as const, from, text, source }
        : { kind: 'fuzzy' as const, text, source },
    ]
    const nextCandidates =
      entry.kind === 'replacement'
        ? this.dictionary.candidates.filter(
            (candidate) =>
              !(
                candidate.from.trim().toLowerCase() ===
                  from?.trim().toLowerCase() &&
                candidate.to.trim().toLowerCase() === text.trim().toLowerCase()
              )
          )
        : this.dictionary.candidates
    return this.updateDictionarySettings({
      entries: nextEntries,
      candidates: nextCandidates,
    })
  }

  public notifyAppliedEntries(entries: DictionaryEntry[]): void {
    this._recentlyAppliedEntries = entries
  }

  public async acceptPreviouslyAppliedEntries(): Promise<void> {
    if (this._recentlyAppliedEntries.length === 0) return
    let changed = false
    for (const applied of this._recentlyAppliedEntries) {
      if (applied.confidence === undefined) continue
      const idx = this.dictionary.entries.findIndex(
        (e) =>
          e.kind === applied.kind &&
          e.text === applied.text &&
          e.from === applied.from
      )
      if (idx === -1) continue
      const entry = this.dictionary.entries[idx]
      this.dictionary.entries[idx] = {
        ...entry,
        confidence: (entry.confidence ?? 1) + 1,
        timesAccepted: (entry.timesAccepted ?? 0) + 1,
      }
      changed = true
    }
    this._recentlyAppliedEntries = []
    if (changed) await this.saveDictionary()
  }

  private async _decrementEntryConfidence(
    applied: DictionaryEntry
  ): Promise<void> {
    const idx = this.dictionary.entries.findIndex(
      (e) =>
        e.kind === applied.kind &&
        e.text === applied.text &&
        e.from === applied.from
    )
    if (idx === -1) return
    const entry = this.dictionary.entries[idx]
    if (entry.confidence === undefined) return
    const nextConfidence = entry.confidence - 1
    if (nextConfidence <= 0) {
      this.dictionary.entries = this.dictionary.entries.filter(
        (_, i) => i !== idx
      )
    } else {
      this.dictionary.entries[idx] = {
        ...entry,
        confidence: nextConfidence,
        timesReverted: (entry.timesReverted ?? 0) + 1,
      }
    }
    await this.saveDictionary()
  }

  public async stageAutoLearnCorrection(
    original: string,
    corrected: string
  ): Promise<
    'ignored' | 'staged' | 'committed' | 'already-committed' | 'reverted'
  > {
    const revertedEntry = this._recentlyAppliedEntries.find(
      (e) =>
        e.confidence !== undefined &&
        e.text.toLowerCase() === original.toLowerCase() &&
        corrected.toLowerCase() !== original.toLowerCase()
    )
    if (revertedEntry) {
      this._recentlyAppliedEntries = this._recentlyAppliedEntries.filter(
        (e) =>
          !(
            e.kind === revertedEntry.kind &&
            e.text === revertedEntry.text &&
            e.from === revertedEntry.from
          )
      )
      await this._decrementEntryConfidence(revertedEntry)
      return 'reverted'
    }

    const result = stageDictionaryCandidate({
      candidates: this.dictionary.candidates,
      entries: this.dictionary.entries,
      original,
      corrected,
    })

    if (result.outcome === 'ignored') return result.outcome

    if (result.outcome === 'committed' && result.committedEntry) {
      this.dictionary.candidates = result.candidates
      return (await this.addDictionaryEntry(result.committedEntry, 'auto'))
        ? 'committed'
        : 'ignored'
    }

    if (result.outcome === 'staged' || result.outcome === 'already-committed') {
      this.dictionary.candidates = result.candidates
      await this.saveDictionary()
    }

    return result.outcome
  }

  public async invalidateDictionaryCandidatesForText(
    text: string
  ): Promise<DictionaryCandidate[]> {
    const result = getInvalidatedDictionaryCandidatesForText(
      this.dictionary.candidates,
      text
    )
    if (result.removed.length === 0) return []
    this.dictionary.candidates = result.candidates
    await this.saveDictionary()
    return result.removed
  }

  public getDictionaryAutoLearn(): boolean {
    return this.dictionary.autoLearn
  }
}
