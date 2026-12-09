import { DropdownSelect } from "../Common/DropdownSelect";
import { MicrophoneIcon } from "../Common/MicrophoneIcon";
import {
  microphoneOptions,
  selectedMicrophoneValue,
} from "../Settings/microphone-options";
import { useMicrophone } from "../Settings/useMicrophone";

/**
 * The try-out step's Microphone picker: the same list, resolved Microphone and save path as
 * Settings > Audio, as one compact select. It shows the Microphone a Dictation would use right
 * now, which is the fallback while the user's pick is unplugged.
 */
export function MicrophoneSelect() {
  const { deviceInfo, loading, pick } = useMicrophone();
  const options = microphoneOptions(deviceInfo);

  if (!loading && options.length === 0) {
    return (
      <p className="mb-5 flex items-center justify-center gap-1.5 text-[13px] leading-snug text-overlay/40">
        <MicrophoneIcon size={13} className="shrink-0" />
        No microphone found
      </p>
    );
  }

  return (
    <div className="mb-5 w-full">
      <DropdownSelect
        value={selectedMicrophoneValue(deviceInfo)}
        options={options}
        onChange={(value) => void pick(Number(value))}
        disabled={loading}
        ariaLabel="Microphone"
        placeholder="Microphone"
        align="start"
        icon={<MicrophoneIcon size={14} className="shrink-0 text-overlay/45" />}
      />
    </div>
  );
}
