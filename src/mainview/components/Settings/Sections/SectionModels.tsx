import { useMemo, useState } from "react";
import type { AppSettings } from "../../../../shared/types";
import {
  SPEECH_MODELS,
  BROWSABLE_SPEECH_MODELS,
  COHERE_ENGINE_ID,
  EKKO_ENGINE_ID,
  PARAKEET_ENGINE_ID,
  speechModelOfferedOn,
} from "../../../../shared/speech-models";
import { ModelPicker } from "../ModelPicker";
import { ModelBrowseModal } from "../ModelBrowseModal";
import { AddPunctuationSwitch } from "../AddPunctuationSwitch";
import { openExternalUrl } from "../../../rpc";

type Props = {
  settings: AppSettings;
  modelAvailability: Record<string, boolean>;
  downloadProgress: Record<string, number>;
  onModelSelect: (modelId: string) => void;
  onModelDownload: (modelId: string) => void;
  onCancelDownload: (modelId: string) => void;
  onModelDelete: (modelId: string) => void;
};

export function SectionModels({
  settings,
  modelAvailability,
  downloadProgress,
  onModelSelect,
  onModelDownload,
  onCancelDownload,
  onModelDelete,
}: Props) {
  const [isBrowseOpen, setIsBrowseOpen] = useState(false);

  // Curated whisper.cpp models, plus anything the user has already downloaded - hviske and
  // ekko included, even though neither is ever curated. An ekko counts as downloaded only
  // with its Punctuation Model on disk too, and its delete removes the GGUF alone.
  //
  // Listing an installed model is management, not promotion: promotion is what `curated`
  // and the browse modal decide, and an hviske model only becomes available by being
  // deliberately downloaded from there. Leaving it out was a defect rather than a choice -
  // this is the only surface with a delete affordance, so a downloaded hviske model had no
  // way back off disk and its 150-500 MB stayed unreclaimable.
  const whisperModels = useMemo(
    () =>
      SPEECH_MODELS.filter((m) =>
        m.engine === "whisper_cpp"
          ? m.curated || modelAvailability[m.id]
          : (m.engine === "hviske" || m.engine === EKKO_ENGINE_ID) &&
            modelAvailability[m.id],
      ),
    [modelAvailability],
  );
  // The curated Cohere Transcribe Speech Models (Nano q8_0 and Transcribe 2 q4_k), plus any
  // other Quantization the user downloaded from the browse modal, so it can be removed here
  // (the same reasoning as hviske above).
  const platform = settings.capabilities.platform;
  const cohereModels = useMemo(
    () =>
      SPEECH_MODELS.filter(
        (m) =>
          m.engine === COHERE_ENGINE_ID &&
          speechModelOfferedOn(m, platform) &&
          (m.curated || modelAvailability[m.id]),
      ),
    [modelAvailability, platform],
  );
  // Parakeet V3 and Fluid Speech Pro, each where this platform offers it (Fluid Speech Pro is
  // macOS only for now).
  const parakeetModels = useMemo(
    () =>
      SPEECH_MODELS.filter(
        (m) =>
          m.engine === PARAKEET_ENGINE_ID && speechModelOfferedOn(m, platform),
      ),
    [platform],
  );

  // What the browse row promises: the browsable models not already in a list above.
  const hiddenBrowsableCount = useMemo(() => {
    const shown = new Set(
      [...whisperModels, ...cohereModels, ...parakeetModels].map((m) => m.id),
    );
    return BROWSABLE_SPEECH_MODELS.filter((m) => !shown.has(m.id)).length;
  }, [whisperModels, cohereModels, parakeetModels]);

  return (
    <div className="min-w-0">
      <div className="mb-6">
        <div className="flex items-start justify-between">
          <h2 className="text-[28px] tracking-tight text-overlay/90">Models</h2>
          <button
            type="button"
            onClick={() => openExternalUrl("https://codictate.app/about")}
            className="flex items-center gap-1.5 mt-2 text-[13px] text-overlay/40 hover:text-accent-blue/70 transition-colors cursor-pointer"
          >
            View benchmarks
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
              <path d="M15 3h6v6" />
              <path d="M10 14 21 3" />
              <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
            </svg>
          </button>
        </div>
        <p className="mt-3 text-[14px] text-overlay/44 leading-relaxed font-sans font-normal">
          Speech-to-text engines that power your dictation.
        </p>
      </div>

      <div className="mb-6">
        <BrowseModelsRow
          hiddenCount={hiddenBrowsableCount}
          onOpen={() => setIsBrowseOpen(true)}
        />
      </div>

      <AddPunctuationSwitch settings={settings} />

      <div className="mb-8">
        <h2 className="text-[14px] text-overlay/48 font-medium uppercase tracking-wider mb-3">
          Whisper
        </h2>
        <ModelPicker
          value={settings.speechModelId}
          models={whisperModels}
          modelAvailability={modelAvailability}
          downloadProgress={downloadProgress}
          onSelect={onModelSelect}
          onDownload={onModelDownload}
          onCancelDownload={onCancelDownload}
          onDelete={onModelDelete}
        />
      </div>

      {cohereModels.length > 0 && (
        <div className="mb-8">
          <h2 className="text-[14px] text-overlay/48 font-medium uppercase tracking-wider mb-3">
            Cohere Transcribe
          </h2>
          <ModelPicker
            value={settings.speechModelId}
            models={cohereModels}
            modelAvailability={modelAvailability}
            downloadProgress={downloadProgress}
            onSelect={onModelSelect}
            onDownload={onModelDownload}
            onCancelDownload={onCancelDownload}
            onDelete={onModelDelete}
          />
        </div>
      )}

      <div className="mb-8">
        <h2 className="text-[14px] text-overlay/48 font-medium uppercase tracking-wider mb-3">
          Parakeet Speech Models
        </h2>
        <ModelPicker
          value={settings.speechModelId}
          models={parakeetModels}
          modelAvailability={modelAvailability}
          updatesPending={settings.speechModelUpdatesPending}
          downloadProgress={downloadProgress}
          onSelect={onModelSelect}
          onDownload={onModelDownload}
          onCancelDownload={onCancelDownload}
          onDelete={onModelDelete}
        />
      </div>

      <ModelBrowseModal
        isOpen={isBrowseOpen}
        onClose={() => setIsBrowseOpen(false)}
        models={BROWSABLE_SPEECH_MODELS}
        modelAvailability={modelAvailability}
        downloadProgress={downloadProgress}
        onDownload={onModelDownload}
        onCancelDownload={onCancelDownload}
      />
    </div>
  );
}

/**
 * The way into the browse modal, at the top of the section: a full-width row in the model
 * cards' language so it reads as part of the list rather than a footnote.
 *
 * Radii are concentric: the card's 12px corner minus its 6px inset is the tile's 6px.
 */
function BrowseModelsRow({
  hiddenCount,
  onOpen,
}: {
  hiddenCount: number;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-haspopup="dialog"
      className="group flex w-full items-center gap-3.5 rounded-xl border border-overlay/10 bg-surface-1 p-1.5 pr-4 text-left outline-none cursor-pointer transition-[scale,border-color,background-color] duration-150 ease-[cubic-bezier(0.2,0,0,1)] hover:border-overlay/16 hover:bg-surface-2 active:scale-[0.96] focus-visible:ring-2 focus-visible:ring-accent-blue/40 motion-reduce:transition-none motion-reduce:active:scale-100"
    >
      <span className="flex size-11 shrink-0 items-center justify-center rounded-md bg-accent-blue/12 text-accent-blue/85 transition-colors duration-150 group-hover:bg-accent-blue/18">
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          <path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z" />
          <path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65" />
          <path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65" />
        </svg>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold text-overlay/80">
          Browse all models
        </span>
        <span className="mt-0.5 block truncate text-[13px] text-overlay/45 tabular-nums">
          {hiddenCount > 0
            ? `${hiddenCount} more · every Whisper size, Danish models, Cohere Transcribe`
            : "Every model is already listed above"}
        </span>
      </span>
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
        className="shrink-0 text-overlay/35 transition-[color,translate] duration-150 ease-[cubic-bezier(0.2,0,0,1)] group-hover:translate-x-0.5 group-hover:text-overlay/60 motion-reduce:transition-none"
      >
        <path d="m9 18 6-6-6-6" />
      </svg>
    </button>
  );
}
