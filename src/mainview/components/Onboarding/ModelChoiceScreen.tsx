import { useCallback, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { motion, useReducedMotion } from "motion/react";
import type { AppSettings } from "../../../shared/types";
import {
  browsableSpeechModelsOn,
  formatModelSize,
  getSpeechModel,
} from "../../../shared/speech-models";
import {
  WordmarkCodictate,
  wordmarkCodictateTypographyClass,
} from "../Brand/WordmarkCodictate";
import { WindowTitleBar } from "../Common/WindowTitleBar";
import { ModelBrowseModal } from "../Settings/ModelBrowseModal";
import { BrowseModelsRow } from "../Settings/Sections/SectionModels";
import {
  initialSpeechModelChoice,
  speechModelChoiceLine,
  speechModelChoices,
  type OnboardingSpeechModelDownload,
} from "./onboarding-speech-model";
import {
  ContinueButton,
  STEP_WIDE_COLUMN_CLASS,
  StepHeading,
} from "./OnboardingStep";

const EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

const NO_DOWNLOADS: Record<string, number> = {};

/**
 * The first screen of first launch (ADR-0015): no Speech Model ships with the app, so the
 * user picks one and its download starts. Three fixed Speech Models are offered
 * (`ONBOARDING_SPEECH_MODEL_IDS`) with `DEFAULT_MODEL_ID` preselected; the browse modal
 * reaches every other one. There is no skip.
 *
 * Shown again with `failure` when that download failed before anything was installed, with
 * the failed choice preselected, so the user can retry it or pick another.
 */
export function ModelChoiceScreen({
  settings,
  rememberedChoice,
  failure = null,
  onChoose,
}: {
  settings: AppSettings;
  rememberedChoice: string | null;
  failure?: Extract<OnboardingSpeechModelDownload, { status: "failed" }> | null;
  onChoose: (modelId: string) => void;
}) {
  const platform = settings.capabilities.platform;
  const reduceMotion = useReducedMotion();
  const preferredChoice = failure?.modelId ?? rememberedChoice;
  const choices = useMemo(
    () => speechModelChoices(platform, preferredChoice),
    [platform, preferredChoice],
  );
  const browsable = useMemo(
    () => browsableSpeechModelsOn(platform),
    [platform],
  );
  const [selectedId, setSelectedId] = useState(() =>
    initialSpeechModelChoice(choices, preferredChoice),
  );
  const [isBrowseOpen, setIsBrowseOpen] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const submit = useCallback(
    (modelId: string) => {
      if (submitted) return;
      setSubmitted(true);
      onChoose(modelId);
    },
    [onChoose, submitted],
  );

  const onOptionKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
      const step =
        event.key === "ArrowDown" || event.key === "ArrowRight"
          ? 1
          : event.key === "ArrowUp" || event.key === "ArrowLeft"
            ? -1
            : 0;
      if (step === 0) return;
      event.preventDefault();
      const next = (index + step + choices.length) % choices.length;
      setSelectedId(choices[next].id);
      optionRefs.current[next]?.focus();
    },
    [choices],
  );

  const failedName =
    failure === null
      ? null
      : (getSpeechModel(failure.modelId)?.label ?? "your Speech Model");
  const retrying = failure !== null && selectedId === failure.modelId;

  // The document never scrolls: macOS would draw its own white scrollbar on the black page
  // when a mouse is attached. The inner panel scrolls instead, as in AppLayout.
  return (
    <div className="relative h-screen w-full overflow-hidden bg-codictate-page text-codictate-foreground select-none">
      <WindowTitleBar platform={platform} />
      <div className="h-full overflow-y-auto">
        <div className="flex min-h-full flex-col items-center justify-center px-6 py-10 sm:px-8 lg:px-12">
          <div className="mx-auto flex w-full max-w-[620px] flex-col items-center">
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

            <motion.div
              initial={reduceMotion ? false : { opacity: 0, x: 12 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.3, ease: EASE }}
              className={STEP_WIDE_COLUMN_CLASS}
            >
              <StepHeading
                id="speech-model-choice-title"
                title="Choose a Speech Model"
                line="It runs on your computer. Switch anytime in Settings."
              />

              <div
                role="radiogroup"
                aria-labelledby="speech-model-choice-title"
                className="flex flex-col gap-2"
              >
                {choices.map((model, index) => {
                  const selected = model.id === selectedId;
                  return (
                    <button
                      key={model.id}
                      ref={(el) => {
                        optionRefs.current[index] = el;
                      }}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      tabIndex={selected ? 0 : -1}
                      disabled={submitted}
                      onClick={() => setSelectedId(model.id)}
                      onKeyDown={(e) => onOptionKeyDown(e, index)}
                      className={`flex w-full items-center gap-3.5 rounded-xl border px-4 py-3.5 text-left outline-none cursor-pointer transition-[scale,border-color,background-color] duration-150 ease-[cubic-bezier(0.2,0,0,1)] active:scale-[0.96] focus-visible:ring-2 focus-visible:ring-overlay/15 disabled:cursor-default disabled:active:scale-100 motion-reduce:transition-none motion-reduce:active:scale-100 ${
                        selected
                          ? "border-overlay/22 bg-surface-3"
                          : "border-overlay/11 bg-surface-1 hover:border-overlay/16 hover:bg-surface-2"
                      }`}
                    >
                      <span
                        aria-hidden
                        className={`flex size-4 shrink-0 items-center justify-center rounded-full border transition-colors duration-200 ${
                          selected ? "border-overlay/60" : "border-overlay/22"
                        }`}
                      >
                        {selected && (
                          <span className="size-2 rounded-full bg-overlay/80" />
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span
                          className={`block text-[15px] font-medium ${selected ? "text-overlay/88" : "text-overlay/62"}`}
                        >
                          {model.label}
                        </span>
                        <span className="mt-0.5 block text-[14px] text-overlay/40 leading-snug">
                          {speechModelChoiceLine(model)}
                        </span>
                      </span>
                      <span className="shrink-0 text-[13px] text-overlay/35 tabular-nums">
                        {formatModelSize(model.downloadSizeMB)}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="mt-3">
                <BrowseModelsRow
                  hiddenCount={browsable.length - choices.length}
                  onOpen={() => setIsBrowseOpen(true)}
                  disabled={submitted}
                />
              </div>

              {failure !== null && (
                <div className="mt-4 text-center">
                  <p
                    role="alert"
                    className="text-[14px] text-accent-amber/70 leading-snug"
                  >
                    The download of {failedName} stopped. Check your internet
                    connection and try again, or choose another model.
                  </p>
                  {failure.error !== "" && (
                    <p className="mt-1 text-[13px] text-overlay/35 leading-snug select-text">
                      {failure.error}
                    </p>
                  )}
                </div>
              )}

              <ContinueButton
                disabled={submitted}
                onClick={() => submit(selectedId)}
              >
                {retrying ? "Retry download" : "Download and continue"}
              </ContinueButton>
            </motion.div>
          </div>
        </div>
      </div>

      <ModelBrowseModal
        isOpen={isBrowseOpen}
        onClose={() => setIsBrowseOpen(false)}
        models={browsable}
        modelAvailability={settings.modelAvailability}
        downloadProgress={NO_DOWNLOADS}
        onDownload={(modelId) => {
          setIsBrowseOpen(false);
          submit(modelId);
        }}
        onCancelDownload={() => {}}
      />
    </div>
  );
}
