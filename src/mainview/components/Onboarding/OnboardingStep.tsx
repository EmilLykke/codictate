import type { ReactNode } from "react";

/** The column every onboarding step's controls and Continue button sit in. */
export const STEP_COLUMN_CLASS = "mx-auto w-full max-w-[420px]";

/** A wider column for steps whose options carry more text: Speech Models, writing style. */
export const STEP_WIDE_COLUMN_CLASS = "mx-auto w-full max-w-[520px]";

/**
 * The heading and its one supporting line, the same on every onboarding screen. Copy rule:
 * one heading, at most one short line under it.
 */
export function StepHeading({
  id,
  title,
  line,
}: {
  id?: string;
  title: string;
  line?: ReactNode;
}) {
  return (
    <div className="mb-5 text-center">
      <h2
        id={id}
        className="text-[17px] font-medium leading-snug text-overlay/85 text-balance"
      >
        {title}
      </h2>
      {line !== undefined && (
        <div className="mt-1.5 text-[14px] leading-snug text-overlay/45 text-pretty">
          {line}
        </div>
      )}
    </div>
  );
}

/** The full-width primary button that ends every onboarding screen. */
export function ContinueButton({
  disabled,
  onClick,
  children = "Continue",
}: {
  disabled?: boolean;
  onClick: () => void;
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="mt-5 w-full py-3 rounded-xl text-[15px] font-medium bg-surface-4 border border-overlay/14 text-overlay/85 cursor-pointer outline-none transition-[scale,opacity] duration-150 ease-[cubic-bezier(0.2,0,0,1)] active:scale-[0.96] focus-visible:ring-2 focus-visible:ring-overlay/15 disabled:cursor-default disabled:opacity-40 disabled:active:scale-100 motion-reduce:transition-none motion-reduce:active:scale-100"
    >
      {children}
    </button>
  );
}
