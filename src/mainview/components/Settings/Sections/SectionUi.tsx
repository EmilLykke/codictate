import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type {
  AppSettings,
  RecordingIndicatorMode,
} from "../../../../shared/types";
import {
  fetchSettings,
  setRecordingIndicatorMode,
  setShowDockIcon,
} from "../../../rpc";
import { platformDisplayName } from "../../../../shared/platform";
import { Switch } from "../../Common/Switch";
import { VoiceActivityCore } from "../../Common/VoiceActivityCore";
import { useTheme } from "../../../hooks/useTheme";

type Props = {
  settings: AppSettings;
};

const INDICATOR_OPTIONS = [
  {
    mode: "off" as const,
    label: "Off",
    hint: "No floating indicator on the desktop.",
  },
  {
    mode: "when-active" as const,
    label: "When recording",
    hint: "Shows while dictating or transcribing.",
  },
  {
    mode: "always" as const,
    label: "Always",
    hint: "Always visible in the corner (subtle when idle).",
  },
];

export function SectionUi({ settings }: Props) {
  const queryClient = useQueryClient();
  const { resolved: theme } = useTheme();
  const indicatorComingSoon = !settings.capabilities.supportsNativeIndicator;

  const handleRecordingIndicatorModeChange = useCallback(
    async (mode: RecordingIndicatorMode) => {
      queryClient.setQueryData(["settings"], {
        ...settings,
        recordingIndicatorMode: mode,
      });
      const ok = await setRecordingIndicatorMode(mode);
      if (!ok) {
        const fresh = await fetchSettings();
        queryClient.setQueryData(["settings"], fresh);
      }
    },
    [queryClient, settings],
  );

  const handleShowDockIconToggle = useCallback(async () => {
    const next = !settings.showDockIcon;
    queryClient.setQueryData(["settings"], (old: AppSettings | undefined) =>
      old ? { ...old, showDockIcon: next } : old,
    );
    const ok = await setShowDockIcon(next);
    if (!ok) {
      queryClient.setQueryData(["settings"], await fetchSettings());
    }
  }, [queryClient, settings.showDockIcon]);

  return (
    <>
      <div className="mb-8 flex justify-center">
        <div
          className={`flex h-16 w-16 items-center justify-center rounded-full border border-overlay/10 shadow-lg ${theme === "dark" ? "bg-black shadow-black/40" : "bg-white shadow-black/10"}`}
        >
          <VoiceActivityCore
            status="recording"
            variant="indicator"
            theme={theme}
          />
        </div>
      </div>

      <div className="mb-8">
        <h2 className="text-[14px] text-overlay/48 font-medium uppercase tracking-wider mb-3">
          Recording indicator
        </h2>
        <div className="flex flex-col gap-2">
          {indicatorComingSoon && (
            <div className="rounded-xl border border-accent-amber/25 bg-accent-amber/8 px-4 py-3">
              <span className="inline-flex rounded-full border border-accent-amber/28 bg-accent-amber/10 px-2 py-0.5 text-[13px] font-medium uppercase tracking-wide text-accent-amber/75">
                Coming soon on{" "}
                {platformDisplayName(settings.capabilities.platform)}
              </span>
              <p className="mt-2 text-[13px] text-overlay/60 leading-snug">
                The floating desktop indicator will arrive after the Windows
                dictation core is in place.
              </p>
            </div>
          )}
          {INDICATOR_OPTIONS.map(({ mode, label, hint }) => {
            const selected = settings.recordingIndicatorMode === mode;
            return (
              <button
                key={mode}
                type="button"
                disabled={indicatorComingSoon}
                onClick={() => handleRecordingIndicatorModeChange(mode)}
                className={`w-full text-left rounded-xl border px-4 py-3.5 transition-colors duration-200 ${
                  selected
                    ? "border-overlay/22 bg-surface-3"
                    : "border-overlay/11 bg-surface-1 hover:border-overlay/16 hover:bg-surface-2"
                } ${indicatorComingSoon ? "cursor-not-allowed opacity-55" : "cursor-pointer"}`}
              >
                <span
                  className={`block text-[17px] font-medium ${selected ? "text-overlay/88" : "text-overlay/62"}`}
                >
                  {label}
                </span>
                <span className="mt-0.5 block text-[13px] text-overlay/40 leading-snug">
                  {hint}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {settings.capabilities.supportsDockIcon && (
        <div className="mb-8">
          <h2 className="text-[14px] text-overlay/48 font-medium uppercase tracking-wider mb-3">
            Dock
          </h2>
          <div className="rounded-xl border border-overlay/11 bg-surface-1 overflow-hidden">
            <div className="flex items-center gap-3 px-4 py-3.5">
              <div className="flex-1 min-w-0">
                <span
                  className={`block text-[17px] font-medium ${settings.showDockIcon ? "text-overlay/78" : "text-overlay/58"}`}
                >
                  Show icon in Dock
                </span>
                <span className="mt-0.5 block text-[13px] text-overlay/40 leading-snug">
                  Hidden while Codictate's window is closed.
                </span>
              </div>
              <Switch
                checked={settings.showDockIcon}
                onCheckedChange={() => void handleShowDockIconToggle()}
                aria-label="Toggle Show icon in Dock"
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
