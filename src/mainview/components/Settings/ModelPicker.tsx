import { useState } from "react";
import { motion } from "motion/react";
import {
  PARAKEET_ENGINE_ID,
  RECOMMENDED_MULTILINGUAL_SPEECH_MODEL_ID,
  SPEECH_MODELS,
  type SpeechModel,
  formatModelSize,
  parakeetSupportedLanguagesTooltipText,
} from "../../../shared/speech-models";
import { MODEL_RATINGS } from "../../../shared/model-ratings";
import { TRANSCRIPTION_LANGUAGE_OPTIONS } from "../../../shared/transcription-languages";
import { InstantTooltip } from "../Common/InstantTooltip";
import {
  RecommendedBadge,
  accuracyStatLabel,
  listedLanguageCount,
  parseModelTags,
} from "./ModelBrowseModal";

/** One short line per Speech Model for pickers; the catalog description is the fallback. */
export const SHORT_DESC: Record<string, string> = {
  // The two Parakeet Speech Models (ADR-0013). Bare "Parakeet" in the UI means NVIDIA's
  // original alone, so Fluid Speech Pro says whose fine-tune it is.
  "parakeet-tdt-0.6b-v3": "NVIDIA's original. Fastest, 25 European languages.",
  "fluid-speech-pro-q4_k":
    "FluidVoice's Parakeet fine-tune. Most accurate, 25 European languages.",
  "small.en-q5_1": "Best lightweight English. 475 MB RAM.",
  "medium.en-q5_0": "Best English accuracy. 1.1 GB RAM.",
  "small-q5_1": "Lightweight multilingual. 475 MB RAM.",
  "large-v3-turbo-q5_0": "Daily driver multilingual. 800 MB RAM.",
  // No longer curated (it decodes on the `nt-vad` path, ADR-0010), but kept: users who
  // downloaded it while it was curated still see it in this list.
  "large-v3-q5_0": "Highest accuracy, multilingual. 2.0 GB RAM.",
  // The five hviske Quantizations differ only in size and speed. The Benchmark Run
  // 2026-08-18_08-17-28_hviske-vs-main-models measured Danish WER from 11.29 to 11.67
  // across all five, a spread inside the noise on 197 utterances, so the model card's
  // claim of one WER for every Quantization holds and the trade-off is the whole story.
  // RAM figures are that run's average peak RSS, not estimates.
  "hviske-v5-tiny-f16": "Danish only, full precision. 601 MB RAM.",
  "hviske-v5-tiny-q8_0": "Danish only, near-full precision. 368 MB RAM.",
  "hviske-v5-tiny-q6_k": "Danish only, balanced. 332 MB RAM.",
  "hviske-v5-tiny-q5_0": "Danish only, compact. 282 MB RAM.",
  "hviske-v5-tiny-q4_k": "Danish only, smallest and fastest. 253 MB RAM.",
  // Edda's three Quantizations measured 7.51 to 7.53 Danish WER on all 927 FLEURS da_dk
  // clips (Benchmark Run 2026-10-08_06-42-10_edda-v0-2-danish), so again size and speed are
  // the whole trade-off. RAM is that run's average peak RSS.
  "edda-v0.2-f16":
    "Danish only, most accurate Danish, full precision. 1.9 GB RAM.",
  "edda-v0.2-q8_0":
    "Danish only, most accurate Danish, near-full precision. 1.1 GB RAM.",
  "edda-v0.2-q5_0": "Danish only, most accurate Danish, compact. 787 MB RAM.",
  // ekko measured 9.91 WER on the same 927 clips, scored on its Raw Transcript before
  // Punctuation Restoration (Benchmark Run 2026-10-30_06-58-37_ekko-v1-tiny-danish). RAM is
  // that run's average peak RSS.
  "ekko-v1-tiny-q5_0":
    "Danish only, fastest Danish, adds punctuation. 300 MB RAM.",
  // The two curated Cohere Transcribe Speech Models (ADR-0014). Not benchmarked yet, so
  // they compare only with each other. No Nordic language, so Danish is called out.
  "cohere-transcribe-2-nano-q8_0": "Small and quick. 14 languages, no Danish.",
  "cohere-transcribe-2-q4_k":
    "Larger and more accurate. 14 languages, no Danish.",
};

/**
 * The tooltip listing a Speech Model's languages, A to Z. Parakeet keeps its own shared
 * wording; anything else that lists several (Cohere Transcribe) gets this one.
 */
function supportedLanguagesTooltipText(model: SpeechModel): string {
  if (model.engine === PARAKEET_ENGINE_ID)
    return parakeetSupportedLanguagesTooltipText(model.label);
  const ids = new Set<string>(model.supportedTranscriptionLanguageIds ?? []);
  const labels = TRANSCRIPTION_LANGUAGE_OPTIONS.filter((o) =>
    ids.has(o.id),
  ).map((o) => o.label);
  return `${model.label} supports ${listedLanguageCount(model)} languages:\n${labels.join(", ")}.`;
}

function StatBar({
  label,
  value,
  max = 10,
}: {
  label: string;
  value: number;
  max?: number;
}) {
  const pct = Math.round((value / max) * 100);
  return (
    <div className="flex items-center gap-2">
      <span className="text-[13px] text-overlay/45 w-22 text-right whitespace-nowrap">
        {label}
      </span>
      <div className="h-[5px] w-20 rounded-full bg-overlay/10 overflow-hidden">
        <div
          className="h-full rounded-full bg-accent-blue/50 transition-all duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export function ModelPicker({
  value,
  models,
  modelAvailability,
  updatesPending = [],
  downloadProgress,
  onSelect,
  onDownload,
  onCancelDownload,
  onDelete,
}: {
  /** The selected Speech Model, or `null` when none is installed and so none selected. */
  value: string | null;
  models?: SpeechModel[];
  modelAvailability: Record<string, boolean>;
  /**
   * Speech Models whose update is pending (`AppSettings.speechModelUpdatesPending`): not
   * installed and not selectable, but their old install is on disk, so the row offers Update
   * and Remove. Update is the download, which selects nothing.
   */
  updatesPending?: readonly string[];
  downloadProgress: Record<string, number>;
  onSelect: (modelId: string) => void;
  onDownload: (modelId: string) => void;
  onCancelDownload: (modelId: string) => void;
  onDelete: (modelId: string) => void;
}) {
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  // Across the whole catalog, not this picker's `models`: Settings shows several pickers.
  const isOnlySpeechModel = (modelId: string) =>
    !SPEECH_MODELS.some(
      (m) =>
        m.id !== modelId &&
        (modelAvailability[m.id] === true || updatesPending.includes(m.id)),
    );

  return (
    <div className="flex flex-col gap-2">
      {(models ?? SPEECH_MODELS).map((model) => {
        const isSelected = model.id === value;
        const isAvailable = modelAvailability[model.id] ?? false;
        const progress = downloadProgress[model.id];
        const isDownloading = progress !== undefined;
        const isUpdatePending =
          !isAvailable && updatesPending.includes(model.id);
        // Every Installed Speech Model is removable, the last one included (ADR-0015). An
        // update pending is removable too, while its download runs included: Remove stops the
        // download and deletes the old install.
        const isDeletable = isAvailable || isUpdatePending;
        const isPendingDelete = confirmDelete === model.id;
        const stats = MODEL_RATINGS[model.id];
        // SHORT_DESC covers the curated models, large-v3-q5_0, the hviske and Edda Quantizations and ekko. Anything else
        // reaching this picker is an extra Quantization downloaded from the browse modal, and
        // falls back to its catalog description rather than rendering a blank line. The two
        // are written in different registers (catalog descriptions carry an engine prefix),
        // so the fallback reads as slightly out of place by design, not by accident.
        const desc = SHORT_DESC[model.id] ?? model.description;
        // None for Parakeet: Parakeet V3's curated id carries no Quantization, so the tag would
        // read "full" for a q4_k GGUF on macOS, and the browse-only Quantizations name theirs
        // in the label ("Parakeet V3 Q8").
        const quantTag =
          model.engine === PARAKEET_ENGINE_ID ? null : parseModelTags(model)[0];
        const isStream =
          model.modeSupport === "both" || model.modeSupport === "stream";
        const isMultilang =
          !model.supportedTranscriptionLanguageIds ||
          model.supportedTranscriptionLanguageIds.length > 1;
        // A model that lists its languages says how many, except Parakeet, whose
        // description already does. Whisper lists none and stays "Multi-language".
        const languageCount = listedLanguageCount(model);
        const languagesLabel =
          languageCount > 1 && model.engine !== PARAKEET_ENGINE_ID
            ? `${languageCount} languages`
            : "Multi-language";

        return (
          <div
            key={model.id}
            className={`relative rounded-xl border transition-colors duration-200 overflow-hidden ${
              isSelected
                ? "border-overlay/18 bg-surface-3"
                : "border-overlay/8 bg-surface-1 opacity-65"
            } ${isAvailable && !isSelected ? "hover:opacity-90 hover:border-overlay/14 hover:bg-surface-2 cursor-pointer" : ""}`}
            onClick={() => {
              if (confirmDelete) {
                setConfirmDelete(null);
                return;
              }
              if (isAvailable) onSelect(model.id);
            }}
          >
            <div className="px-4 pt-3.5 pb-3">
              {/* Top: name + badge | stats */}
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`text-[16px] font-semibold transition-colors duration-200 ${
                        isSelected ? "text-overlay/85" : "text-overlay/60"
                      }`}
                    >
                      {model.label}
                    </span>
                    {quantTag && (
                      <span className="px-1.5 py-0.5 rounded text-[11px] font-medium bg-overlay/8 text-overlay/45">
                        {quantTag}
                      </span>
                    )}
                    {model.id === RECOMMENDED_MULTILINGUAL_SPEECH_MODEL_ID && (
                      <RecommendedBadge>
                        Recommended for multilingual
                      </RecommendedBadge>
                    )}
                    {isSelected && isAvailable && (
                      <span className="flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-accent-blue/15 text-accent-blue/80 border border-accent-blue/20">
                        <svg
                          width="10"
                          height="10"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="3"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                        Active
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-[14px] text-overlay/48 leading-snug">
                    {desc}
                  </p>
                  {isUpdatePending && (
                    <p className="mt-1 text-[13px] text-overlay/40 leading-snug">
                      Installed for an older version. Update to use it.
                    </p>
                  )}
                </div>

                {stats && (
                  <div className="flex flex-col gap-1 shrink-0 pt-0.5">
                    <StatBar
                      label={accuracyStatLabel(model)}
                      value={stats.accuracy}
                    />
                    <StatBar label="speed" value={stats.speed} />
                    <StatBar label="languages" value={stats.languages} />
                  </div>
                )}
              </div>

              {/* Bottom: capabilities | size + action */}
              <div className="flex items-center justify-between mt-3">
                <div className="flex items-center gap-2">
                  {isMultilang && (
                    <span className="flex items-center gap-1 text-[13px] text-overlay/48">
                      <svg
                        width="13"
                        height="13"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <circle cx="12" cy="12" r="10" />
                        <path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20" />
                        <path d="M2 12h20" />
                      </svg>
                      {languagesLabel}
                      {languageCount > 1 && (
                        <InstantTooltip
                          text={supportedLanguagesTooltipText(model)}
                          side="bottom"
                          tooltipClassName="pointer-events-auto w-[min(100vw-2rem,26rem)] max-h-[min(55vh,22rem)] overflow-y-auto whitespace-pre-line"
                        >
                          <button
                            type="button"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center justify-center rounded text-overlay/48 hover:text-overlay/70 transition-colors cursor-pointer"
                            aria-label="Supported languages"
                          >
                            <svg
                              width="14"
                              height="14"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              aria-hidden
                            >
                              <circle cx="12" cy="12" r="10" />
                              <path d="M12 16v-4" />
                              <path d="M12 8h.01" />
                            </svg>
                          </button>
                        </InstantTooltip>
                      )}
                    </span>
                  )}
                  {model.translationSupport && (
                    <span className="flex items-center gap-1 text-[13px] text-overlay/48">
                      <svg
                        width="13"
                        height="13"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="m5 8 6 6" />
                        <path d="m4 14 6-6 2-3" />
                        <path d="M2 5h12" />
                        <path d="M7 2h1" />
                        <path d="m22 22-5-10-5 10" />
                        <path d="M14 18h6" />
                      </svg>
                      Translate
                    </span>
                  )}
                  {isStream && (
                    <span className="flex items-center gap-1 text-[13px] text-overlay/48">
                      <svg
                        width="13"
                        height="13"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M2 10v3" />
                        <path d="M6 6v11" />
                        <path d="M10 3v18" />
                        <path d="M14 8v7" />
                        <path d="M18 5v13" />
                        <path d="M22 10v3" />
                      </svg>
                      Live
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2.5">
                  <span className="text-[13px] text-overlay/35 tabular-nums">
                    {formatModelSize(model.downloadSizeMB)}
                  </span>

                  {!isAvailable && !isDownloading && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onDownload(model.id);
                      }}
                      className="shrink-0 px-2.5 py-1 rounded-lg text-[12px] font-medium border border-overlay/12 hover:border-overlay/22 bg-surface-1 hover:bg-surface-3 text-overlay/48 hover:text-overlay/68 transition-colors duration-200 cursor-pointer"
                      aria-label={
                        isUpdatePending
                          ? `Update ${model.label} model`
                          : `Download ${model.label} model`
                      }
                    >
                      {isUpdatePending ? "Update" : "Download"}
                    </button>
                  )}

                  {isDeletable && !isPendingDelete && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setConfirmDelete(model.id);
                      }}
                      className="shrink-0 px-2.5 py-1 rounded-lg text-[12px] font-medium border border-accent-red/30 bg-accent-red/8 text-accent-red/70 hover:border-accent-red/40 hover:bg-accent-red/14 hover:text-accent-red/90 transition-colors duration-200 cursor-pointer"
                      aria-label={`Remove ${model.label} model`}
                    >
                      Remove
                    </button>
                  )}

                  {isDeletable && isPendingDelete && (
                    <div className="flex items-center gap-2">
                      {isOnlySpeechModel(model.id) && (
                        <span className="max-w-56 text-right text-[12px] leading-snug text-accent-red/70">
                          This is your only Speech Model. Dictation stops
                          working until you install another.
                        </span>
                      )}
                      <span className="text-[12px] text-overlay/30">Sure?</span>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmDelete(null);
                          if (isSelected) {
                            const fallback = (models ?? SPEECH_MODELS).find(
                              (m) =>
                                m.id !== model.id &&
                                (modelAvailability[m.id] ?? false),
                            );
                            if (fallback) onSelect(fallback.id);
                          }
                          onDelete(model.id);
                        }}
                        className="text-[12px] font-medium text-accent-red/75 hover:text-accent-red transition-colors cursor-pointer"
                      >
                        Delete
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmDelete(null);
                        }}
                        className="text-[12px] font-medium text-overlay/28 hover:text-overlay/50 transition-colors cursor-pointer"
                      >
                        Keep
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {isDownloading && (
              <div className="px-4 pb-3">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[12px] text-overlay/30 tabular-nums">
                    {Math.round(progress * 100)}%
                  </span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onCancelDownload(model.id);
                    }}
                    className="text-[12px] font-medium text-overlay/28 hover:text-overlay/50 transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
                <div className="h-1 rounded-full bg-overlay/10 overflow-hidden">
                  <motion.div
                    className="h-full rounded-full bg-accent-blue/40"
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.round(progress * 100)}%` }}
                    transition={{ duration: 0.2 }}
                  />
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
