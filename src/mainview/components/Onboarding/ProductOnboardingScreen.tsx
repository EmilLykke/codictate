"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { motion, AnimatePresence, useReducedMotion } from "motion/react";
import { Switch } from "../Common/Switch";
import { TileGroup, type TileOption } from "../Common/TileGroup";
import type {
  AppSettings,
  AppStatus,
  RecordingIndicatorMode,
  ShortcutId,
} from "../../../shared/types";
import {
  type OnboardingWritingStyle,
  formattingTonesFromOnboardingStyle,
} from "../../../shared/formatting-modes";
import { shortcutDisplayKeys } from "../../../shared/shortcut-options";
import {
  completeOnboarding,
  setOnboardingIndicatorPreview,
  setRecordingIndicatorMode,
  setShortcut,
  setTranscriptionLanguage,
  setTranslateDefaultLanguage,
  setFormattingEmailGreetingStyle,
  setFormattingEmailClosingStyle,
  setFormattingImessageTone,
  setFormattingImessageAllowEmoji,
  setFormattingImessageLightweight,
  setFormattingSlackTone,
  setFormattingSlackAllowEmoji,
  setFormattingSlackLightweight,
  setFormattingDocumentTone,
  setFormattingDocumentLightweight,
} from "../../rpc";
import { appEvents } from "../../app-events";
import {
  WordmarkCodictate,
  wordmarkCodictateTypographyClass,
} from "../Brand/WordmarkCodictate";
import { ShortcutPicker } from "../Settings/ShortcutPicker";
import { LanguagePicker } from "../Settings/LanguagePicker";
import { RecordingOrb } from "../Common/RecordingOrb";
import { WindowTitleBar } from "../Common/WindowTitleBar";
import type { OnboardingSpeechModel } from "./useOnboardingSpeechModel";
import { MicrophoneSelect } from "./MicrophoneSelect";
import {
  SpeechModelDownloadBar,
  SpeechModelDownloadPanel,
} from "./SpeechModelDownloadPanel";
import {
  ContinueButton,
  STEP_COLUMN_CLASS,
  STEP_WIDE_COLUMN_CLASS,
  StepHeading,
} from "./OnboardingStep";

const EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

/** The steps in order. The name lives in Settings > General, not here. */
const SHORTCUT_STEP = 0;
const LANGUAGE_STEP = 1;
const TRY_OUT_STEP = 2;
const INDICATOR_STEP = 3;
const WRITING_STYLE_STEP = 4;
const STEP_COUNT = 5;

type Step =
  | typeof SHORTCUT_STEP
  | typeof LANGUAGE_STEP
  | typeof TRY_OUT_STEP
  | typeof INDICATOR_STEP
  | typeof WRITING_STYLE_STEP;

const WRITING_STYLE_OPTIONS: TileOption<OnboardingWritingStyle>[] = [
  {
    value: "casual",
    label: "very casual",
    sublabel: "No Caps + Less punctuation",
    previewVariant: "bubble",
    preview:
      "hey are you free for lunch tomorrow? let's do 12 if that works for you",
  },
  {
    value: "natural",
    label: "Casual",
    sublabel: "Caps + Less punctuation",
    previewVariant: "bubble",
    preview:
      "Hey are you free for lunch tomorrow? Let's do 12 if that works for you",
  },
  {
    value: "formal",
    label: "Formal.",
    labelFont: "serif",
    sublabel: "Caps + Punctuation",
    previewVariant: "bubble",
    preview:
      "Hey, are you free for lunch tomorrow? Let's do 12 if that works for you.",
  },
];

const INDICATOR_ONBOARDING_OPTIONS: readonly {
  mode: RecordingIndicatorMode;
  label: string;
  hint: string;
}[] = [
  { mode: "always", label: "Always on", hint: "Stays in the corner." },
  {
    mode: "when-active",
    label: "Only while dictating",
    hint: "Hides when you're done.",
  },
  { mode: "off", label: "Off", hint: "Nothing on your desktop." },
] as const;

/** The try-out's status under the orb. */
const TRY_OUT_STATUS_LABEL: Record<AppStatus, string> = {
  ready: "Ready",
  recording: "Listening…",
  streaming: "Listening…",
  transcribing: "Transcribing…",
};

/** Concrete language for translate-default picker (never `auto`). */
function initialTranslateDefaultDraft(s: AppSettings): string {
  if (s.translateDefaultLanguageId !== "auto") {
    return s.translateDefaultLanguageId;
  }
  if (s.transcriptionLanguageId !== "auto") {
    return s.transcriptionLanguageId;
  }
  return "en";
}

/** A key cap small enough to sit inside a line of text. */
function InlineKey({ children }: { children: string }) {
  return (
    <kbd className="inline-flex h-6 min-w-6 items-center justify-center rounded-md border border-overlay/18 bg-surface-1 px-1.5 font-mono text-[13px] leading-none text-overlay/70 shadow-[0_1px_2px_rgba(0,0,0,0.06)]">
      {children}
    </kbd>
  );
}

export function ProductOnboardingScreen({
  settings,
  speechModel,
}: {
  settings: AppSettings;
  /**
   * The first-launch Speech Model and its download (ADR-0015). Absent in the dev preview,
   * which treats the selected Speech Model as ready.
   */
  speechModel?: OnboardingSpeechModel;
}) {
  const modelReady = speechModel?.ready ?? true;
  const modelDownload = speechModel?.download ?? null;
  const retryModelDownload = speechModel?.retry;
  const platform = settings.capabilities.platform;
  const reduceMotion = useReducedMotion();
  const queryClient = useQueryClient();
  const [step, setStep] = useState<Step>(SHORTCUT_STEP);
  const [shortcutDraft, setShortcutDraft] = useState<ShortcutId>(
    settings.shortcutId,
  );
  const [languageDraft, setLanguageDraft] = useState(() =>
    initialTranslateDefaultDraft(settings),
  );
  const [status, setStatus] = useState<AppStatus>("ready");
  const [busy, setBusy] = useState(false);
  const [dictationTrialComplete, setDictationTrialComplete] = useState(false);
  const [indicatorDraft, setIndicatorDraft] =
    useState<RecordingIndicatorMode>("always");
  const [writingStyleDraft, setWritingStyleDraft] =
    useState<OnboardingWritingStyle>("natural");
  const [emojiDraft, setEmojiDraft] = useState(false);
  const dictationEngagedRef = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    return appEvents.on("status", (s) => setStatus(s));
  }, []);

  const mergeSettings = useCallback(
    (patch: Partial<AppSettings>) => {
      queryClient.setQueryData(
        ["settings"],
        (old: AppSettings | undefined) => ({
          ...(old ?? settings),
          ...patch,
        }),
      );
    },
    [queryClient, settings],
  );

  // The try-out starts over when the step opens and again when the Speech Model it waits for
  // becomes ready, which is also when its box first appears to focus.
  useEffect(() => {
    if (step === TRY_OUT_STEP && modelReady) {
      dictationEngagedRef.current = false;
      setDictationTrialComplete(false);
      const t = window.setTimeout(() => textareaRef.current?.focus(), 200);
      return () => window.clearTimeout(t);
    }
  }, [step, modelReady]);

  useEffect(() => {
    // Only a Dictation with the chosen Speech Model counts as the try-out. A Live
    // Transcription reports `streaming` instead of `recording`.
    if (step !== TRY_OUT_STEP || dictationTrialComplete || !modelReady) return;
    if (
      status === "recording" ||
      status === "streaming" ||
      status === "transcribing"
    ) {
      dictationEngagedRef.current = true;
    } else if (status === "ready" && dictationEngagedRef.current) {
      setDictationTrialComplete(true);
    }
  }, [status, step, dictationTrialComplete, modelReady]);

  useEffect(() => {
    if (step !== INDICATOR_STEP) {
      void setOnboardingIndicatorPreview({ active: false });
      return;
    }
    void setOnboardingIndicatorPreview({ active: true, mode: indicatorDraft });
  }, [step, indicatorDraft]);

  useEffect(() => {
    return () => {
      void setOnboardingIndicatorPreview({ active: false });
    };
  }, []);

  useEffect(() => {
    setShortcutDraft(settings.shortcutId);
  }, [settings.shortcutId]);

  const handleShortcutContinue = useCallback(async () => {
    setBusy(true);
    try {
      const ok = await setShortcut(shortcutDraft);
      if (ok) {
        mergeSettings({ shortcutId: shortcutDraft });
        setStep(LANGUAGE_STEP);
      }
    } finally {
      setBusy(false);
    }
  }, [mergeSettings, shortcutDraft]);

  const handleLanguageContinue = useCallback(async () => {
    setBusy(true);
    try {
      const okDefault = await setTranslateDefaultLanguage(languageDraft);
      if (!okDefault) return;
      const okAuto = await setTranscriptionLanguage("auto");
      if (!okAuto) return;
      mergeSettings({
        translateDefaultLanguageId: languageDraft,
        transcriptionLanguageId: "auto",
      });
      setStep(TRY_OUT_STEP);
    } finally {
      setBusy(false);
    }
  }, [languageDraft, mergeSettings]);

  const handleTryDictationContinue = useCallback(() => {
    if (!dictationTrialComplete) return;
    setStep(INDICATOR_STEP);
  }, [dictationTrialComplete]);

  const handleIndicatorContinue = useCallback(async () => {
    setBusy(true);
    try {
      const okMode = await setRecordingIndicatorMode(indicatorDraft);
      if (!okMode) return;
      mergeSettings({ recordingIndicatorMode: indicatorDraft });
      setStep(WRITING_STYLE_STEP);
    } finally {
      setBusy(false);
    }
  }, [mergeSettings, indicatorDraft]);

  const handleFinishOnboarding = useCallback(async () => {
    setBusy(true);
    try {
      const tones = formattingTonesFromOnboardingStyle(writingStyleDraft);
      const results = await Promise.all([
        setFormattingEmailGreetingStyle("auto"),
        setFormattingEmailClosingStyle("auto"),
        setFormattingImessageTone(tones.imessage),
        setFormattingSlackTone(tones.slack),
        setFormattingDocumentTone(tones.document),
        setFormattingImessageAllowEmoji(emojiDraft),
        setFormattingSlackAllowEmoji(emojiDraft),
        setFormattingImessageLightweight(true),
        setFormattingSlackLightweight(true),
        setFormattingDocumentLightweight(true),
      ]);
      if (results.some((ok) => !ok)) return;
      mergeSettings({
        formatting: {
          ...settings.formatting,
          email: {
            ...settings.formatting.email,
            greetingStyle: "auto",
            closingStyle: "auto",
          },
          imessage: {
            ...settings.formatting.imessage,
            tone: tones.imessage,
            allowEmoji: emojiDraft,
            lightweight: true,
          },
          slack: {
            ...settings.formatting.slack,
            tone: tones.slack,
            allowEmoji: emojiDraft,
            lightweight: true,
          },
          document: {
            ...settings.formatting.document,
            tone: tones.document,
            lightweight: true,
          },
        },
      });
      const ok = await completeOnboarding();
      if (ok) {
        mergeSettings({ onboardingCompleted: true });
      }
    } finally {
      setBusy(false);
    }
  }, [emojiDraft, mergeSettings, writingStyleDraft]);

  const displayKeys = useMemo(
    () => shortcutDisplayKeys(shortcutDraft, platform),
    [shortcutDraft, platform],
  );

  // Steps slide in from the right; with reduced motion they only fade.
  const stepMotion = {
    initial: { opacity: 0, x: reduceMotion ? 0 : 12 },
    animate: { opacity: 1, x: 0 },
    exit: { opacity: 0, x: reduceMotion ? 0 : -10 },
    transition: { duration: reduceMotion ? 0.15 : 0.3, ease: EASE },
  };

  // The document never scrolls: macOS would draw its own white scrollbar on the black page
  // when a mouse is attached. The inner panel scrolls instead, as in AppLayout.
  return (
    <div className="relative h-screen w-full overflow-hidden bg-codictate-page text-codictate-foreground select-none">
      <WindowTitleBar platform={platform} />
      <div className="h-full overflow-y-auto">
        <div className="flex min-h-full flex-col items-center justify-center px-6 py-10 sm:px-8 lg:px-12">
          <div className="mx-auto flex w-full max-w-[820px] flex-col items-center">
            <motion.div
              initial={reduceMotion ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, ease: EASE }}
              className="flex flex-col items-center mb-8"
            >
              <WordmarkCodictate
                as="h1"
                className={`text-[36px] ${wordmarkCodictateTypographyClass}`}
              />
            </motion.div>

            <div className="flex gap-2 mb-3">
              <span className="sr-only">
                Step {step + 1} of {STEP_COUNT}
              </span>
              {Array.from({ length: STEP_COUNT }, (_, i) => (
                <div
                  key={i}
                  aria-hidden
                  className={`h-1 rounded-full transition-[width,background-color] duration-300 motion-reduce:transition-none ${
                    step === i
                      ? "w-8 bg-overlay/45"
                      : step > i
                        ? "w-1.5 bg-accent-emerald/50"
                        : "w-1.5 bg-surface-3"
                  }`}
                />
              ))}
            </div>

            {/* The download runs on behind the steps; the try-out step shows it in full. */}
            <div className="mb-4 flex min-h-5 items-center justify-center">
              {step !== TRY_OUT_STEP && !modelReady && retryModelDownload && (
                <SpeechModelDownloadBar
                  download={modelDownload}
                  onRetry={retryModelDownload}
                />
              )}
            </div>

            <AnimatePresence mode="wait">
              {step === SHORTCUT_STEP && (
                <motion.div
                  key="s-shortcut"
                  {...stepMotion}
                  className={STEP_COLUMN_CLASS}
                >
                  <StepHeading
                    title="Choose your dictation shortcut"
                    line="Works in any app."
                  />
                  <ShortcutPicker
                    value={shortcutDraft}
                    onChange={setShortcutDraft}
                    platform={platform}
                  />
                  <ContinueButton
                    disabled={busy}
                    onClick={() => void handleShortcutContinue()}
                  />
                </motion.div>
              )}

              {step === LANGUAGE_STEP && (
                <motion.div
                  key="s-language"
                  {...stepMotion}
                  className={STEP_COLUMN_CLASS}
                >
                  <StepHeading
                    title="What language do you speak?"
                    line="Translate Mode turns it into English."
                  />
                  <LanguagePicker
                    value={languageDraft}
                    onChange={setLanguageDraft}
                    excludeAuto
                    ariaLabel="Default language for translate mode"
                  />
                  <ContinueButton
                    disabled={busy}
                    onClick={() => void handleLanguageContinue()}
                  />
                </motion.div>
              )}

              {step === TRY_OUT_STEP && (
                <motion.div
                  key="s-try-out"
                  {...stepMotion}
                  className={STEP_COLUMN_CLASS}
                >
                  <StepHeading
                    title="Try it out"
                    line={
                      <span className="inline-flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1">
                        Hold
                        <span className="inline-flex items-center gap-1">
                          {displayKeys.map((key, i) => (
                            <InlineKey key={`onb-try-${i}-${key}`}>
                              {key}
                            </InlineKey>
                          ))}
                        </span>
                        and speak, then let go.
                      </span>
                    }
                  />
                  {/* A wrong Microphone shows up here first, so it can be changed here. */}
                  <MicrophoneSelect />
                  {modelReady ? (
                    <>
                      <div className="mb-4 flex flex-col items-center">
                        <RecordingOrb status={status} />
                        <span
                          role="status"
                          className="mt-1 text-[13px] leading-snug text-overlay/45"
                        >
                          {TRY_OUT_STATUS_LABEL[status]}
                        </span>
                      </div>
                      <textarea
                        ref={textareaRef}
                        rows={3}
                        aria-label="Try-out dictation"
                        placeholder="Your dictation appears here…"
                        className="block w-full resize-none rounded-xl border border-overlay/12 bg-surface-1 px-4 py-3 text-[15px] leading-relaxed text-overlay/85 placeholder:text-overlay/25 outline-none focus-visible:border-overlay/22 focus-visible:ring-2 focus-visible:ring-overlay/10 select-text"
                      />
                    </>
                  ) : (
                    <SpeechModelDownloadPanel
                      download={modelDownload}
                      onRetry={retryModelDownload ?? (() => {})}
                    />
                  )}
                  <ContinueButton
                    disabled={busy || !dictationTrialComplete}
                    onClick={handleTryDictationContinue}
                  />
                </motion.div>
              )}

              {step === INDICATOR_STEP && (
                <motion.div
                  key="s-indicator"
                  {...stepMotion}
                  className={STEP_COLUMN_CLASS}
                >
                  <StepHeading
                    id="onboarding-indicator-title"
                    title="Pick a recording indicator"
                    line="It shows on your desktop while you dictate."
                  />
                  <div
                    role="radiogroup"
                    aria-labelledby="onboarding-indicator-title"
                    className="flex w-full flex-col gap-2"
                  >
                    {INDICATOR_ONBOARDING_OPTIONS.map(
                      ({ mode, label, hint }) => {
                        const selected = indicatorDraft === mode;
                        return (
                          <button
                            key={mode}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            onClick={() => setIndicatorDraft(mode)}
                            className={`w-full text-left rounded-xl border px-4 py-3 cursor-pointer outline-none transition-[scale,border-color,background-color] duration-150 ease-[cubic-bezier(0.2,0,0,1)] active:scale-[0.96] focus-visible:ring-2 focus-visible:ring-overlay/15 motion-reduce:transition-none motion-reduce:active:scale-100 ${
                              selected
                                ? "border-overlay/22 bg-surface-3"
                                : "border-overlay/11 bg-surface-1 hover:border-overlay/16 hover:bg-surface-2"
                            }`}
                          >
                            <span
                              className={`block text-[15px] font-medium ${selected ? "text-overlay/88" : "text-overlay/62"}`}
                            >
                              {label}
                            </span>
                            <span className="mt-0.5 block text-[14px] text-overlay/40 leading-snug">
                              {hint}
                            </span>
                          </button>
                        );
                      },
                    )}
                  </div>
                  <ContinueButton
                    disabled={busy}
                    onClick={() => void handleIndicatorContinue()}
                  />
                </motion.div>
              )}

              {step === WRITING_STYLE_STEP && (
                <motion.div
                  key="s-style"
                  {...stepMotion}
                  className={STEP_WIDE_COLUMN_CLASS}
                >
                  <StepHeading
                    title="How do you usually write?"
                    line="Sets the tone for polished messages."
                  />
                  <TileGroup
                    value={writingStyleDraft}
                    onChange={setWritingStyleDraft}
                    options={WRITING_STYLE_OPTIONS}
                    maxColumns={3}
                    ariaLabel="Default overall tone for auto-polish"
                  />

                  <div className="mt-4 w-full rounded-xl border border-overlay/11 bg-surface-1 px-4 py-3">
                    <div className="flex items-center gap-3">
                      <div className="flex-1 min-w-0">
                        <span className="block text-[15px] font-medium text-overlay/78">
                          Emoji
                        </span>
                        <span className="mt-0.5 block text-[14px] text-overlay/40 leading-snug">
                          In Messages and Slack.
                        </span>
                      </div>
                      <Switch
                        checked={emojiDraft}
                        onCheckedChange={() => setEmojiDraft((e) => !e)}
                        aria-label="Emoji in polished Messages and Slack"
                      />
                    </div>
                  </div>

                  <ContinueButton
                    disabled={busy}
                    onClick={() => void handleFinishOnboarding()}
                  >
                    Continue to Codictate
                  </ContinueButton>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>
    </div>
  );
}
