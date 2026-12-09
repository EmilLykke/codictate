import { motion, useReducedMotion } from "motion/react";
import { getSpeechModel } from "../../../shared/speech-models";
import {
  downloadPercent,
  downloadedSizeText,
  type OnboardingSpeechModelDownload,
} from "./onboarding-speech-model";

/**
 * What the try-out step shows in place of its Dictation box until the chosen Speech Model is
 * installed and selected: the download's progress, or Retry when it failed.
 */
export function SpeechModelDownloadPanel({
  download,
  onRetry,
}: {
  download: OnboardingSpeechModelDownload | null;
  onRetry: () => void;
}) {
  const reduceMotion = useReducedMotion();
  const model =
    download === null ? undefined : getSpeechModel(download.modelId);
  const name = model?.label ?? "your Speech Model";

  if (download?.status === "failed") {
    return (
      <div className="w-full rounded-xl border border-overlay/11 bg-surface-1 px-5 py-5">
        <p role="alert" className="text-[15px] font-medium text-overlay/78">
          The download of {name} stopped.
        </p>
        <p className="mt-1 text-[14px] text-accent-amber/70 leading-snug">
          Check your internet connection.
        </p>
        {download.error !== "" && (
          <p className="mt-1 text-[13px] text-overlay/35 leading-snug select-text">
            {download.error}
          </p>
        )}
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 w-full py-2.5 rounded-xl text-[15px] font-medium bg-surface-4 border border-overlay/14 text-overlay/85 cursor-pointer outline-none transition-[scale] duration-150 ease-[cubic-bezier(0.2,0,0,1)] focus-visible:ring-2 focus-visible:ring-overlay/15 active:scale-[0.96] motion-reduce:transition-none motion-reduce:active:scale-100"
        >
          Retry
        </button>
      </div>
    );
  }

  if (download === null) {
    // Installed; the selection is on its way from the main process.
    return (
      <div
        role="status"
        className="w-full rounded-xl border border-overlay/11 bg-surface-1 px-5 py-5 text-center text-[14px] text-overlay/45"
      >
        Getting your Speech Model ready…
      </div>
    );
  }

  const percent = downloadPercent(download.fraction);
  const sizeText = downloadedSizeText(model, download.fraction);

  return (
    <div className="w-full rounded-xl border border-overlay/11 bg-surface-1 px-5 py-5">
      <div className="flex items-baseline justify-between gap-3">
        <p className="min-w-0 truncate text-[15px] font-medium text-overlay/78">
          Downloading {name}
        </p>
        <span className="shrink-0 text-[13px] text-overlay/45 tabular-nums">
          {sizeText ?? `${percent}%`}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={`Downloading ${name}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="mt-3 h-1.5 rounded-full bg-overlay/10 overflow-hidden"
      >
        <motion.div
          className="h-full rounded-full bg-accent-blue/45"
          initial={false}
          animate={{ width: `${percent}%` }}
          transition={reduceMotion ? { duration: 0 } : { duration: 0.2 }}
        />
      </div>
    </div>
  );
}

/**
 * A slim, wordless progress bar under the step dots while the download runs on behind the
 * steps before the try-out, or one short line with Retry when it failed.
 */
export function SpeechModelDownloadBar({
  download,
  onRetry,
}: {
  download: OnboardingSpeechModelDownload | null;
  onRetry: () => void;
}) {
  if (download === null) return null;
  const name = getSpeechModel(download.modelId)?.label ?? "Speech Model";
  if (download.status === "failed") {
    return (
      <p
        role="alert"
        className="text-center text-[13px] leading-5 text-accent-amber/60"
      >
        Download stopped.{" "}
        <button
          type="button"
          onClick={onRetry}
          aria-label={`Retry downloading ${name}`}
          className="rounded font-medium text-overlay/60 underline-offset-2 hover:text-overlay/80 hover:underline outline-none focus-visible:ring-2 focus-visible:ring-overlay/15 cursor-pointer"
        >
          Retry
        </button>
      </p>
    );
  }
  const percent = downloadPercent(download.fraction);
  // The bar alone reads as a second step indicator; the download glyph says what it is, and
  // the tooltip names the Speech Model for anyone who wonders which.
  return (
    <div
      className="flex items-center gap-2 text-overlay/40"
      title={`Downloading ${name}, ${percent}%`}
    >
      {/* Same width as the percentage on the other side, so the bar stays centred under the dots. */}
      <span className="flex w-8 justify-end">
        <svg
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
          className="shrink-0"
        >
          <path d="M12 3v12" />
          <path d="m7 10 5 5 5-5" />
          <path d="M5 21h14" />
        </svg>
      </span>
      <div
        role="progressbar"
        aria-label={`Downloading ${name}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="h-0.5 w-28 overflow-hidden rounded-full bg-overlay/10"
      >
        <div
          className="h-full rounded-full bg-overlay/35 transition-[width] duration-300 ease-out motion-reduce:transition-none"
          style={{ width: `${percent}%` }}
        />
      </div>
      <span className="w-8 text-[12px] leading-none tabular-nums" aria-hidden>
        {percent}%
      </span>
    </div>
  );
}
