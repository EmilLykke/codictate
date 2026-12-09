import { motion } from "motion/react";
import { MicrophoneIcon } from "../Common/MicrophoneIcon";

interface DevicePickerProps {
  devices: Record<string, string>;
  selectedDevice: number;
  onChange: (index: number) => void;
}

export function DevicePicker({
  devices,
  selectedDevice,
  onChange,
}: DevicePickerProps) {
  const entries = Object.entries(devices);

  if (entries.length === 0) {
    return (
      <div className="flex items-center gap-3 px-4 py-3 rounded-xl border border-overlay/11 bg-surface-1">
        <MicrophoneIcon size={14} className="text-overlay/38 shrink-0" />
        <span className="text-[17px] text-overlay/50 font-sans">
          No microphones found
        </span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1">
      {entries.map(([indexStr, name]) => {
        const index = Number(indexStr);
        const isActive = index === selectedDevice;
        return (
          <motion.button
            key={indexStr}
            onClick={() => onChange(index)}
            className={`relative flex items-center gap-3 px-4 py-3 rounded-xl border transition-colors duration-200 cursor-pointer text-left ${
              isActive
                ? "border-overlay/26 bg-surface-2"
                : "border-overlay/11 bg-surface-1 hover:border-overlay/16 hover:bg-surface-2"
            }`}
          >
            <div
              className="shrink-0 w-4 h-4 rounded-full border flex items-center justify-center transition-colors duration-200"
              style={{
                borderColor: isActive
                  ? "var(--overlay-38)"
                  : "var(--overlay-18)",
              }}
            >
              {isActive && (
                <motion.div
                  initial={{ scale: 0 }}
                  animate={{ scale: 1 }}
                  transition={{ type: "spring", stiffness: 500, damping: 25 }}
                  className="w-2 h-2 rounded-full bg-overlay/60"
                />
              )}
            </div>

            <MicrophoneIcon
              size={13}
              className={`shrink-0 transition-colors duration-200 ${isActive ? "text-overlay/45" : "text-overlay/32"}`}
            />

            <span
              className={`text-[17px] font-medium truncate font-sans transition-colors duration-200 ${isActive ? "text-overlay/72" : "text-overlay/52"}`}
            >
              {name}
            </span>
          </motion.button>
        );
      })}
    </div>
  );
}
