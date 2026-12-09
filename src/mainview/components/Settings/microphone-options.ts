import type { DeviceInfo } from '../../../shared/types'

/**
 * The Microphone pickers' view of `DeviceInfo` (docs/agents/microphone-and-audio-ducking.md).
 * Pure: the list and the resolved Microphone come from the main process, which already applied
 * the fallback, so nothing here chooses a Microphone.
 */

export interface MicrophoneOption {
  /** The helper index as a string, the value `setAudioDevice` takes back. */
  value: string
  label: string
}

/** Every connected Microphone, in helper index order. */
export function microphoneOptions(
  info: DeviceInfo | undefined
): MicrophoneOption[] {
  if (!info) return []
  return Object.entries(info.devices)
    .map(([index, name]) => ({ value: index, label: name }))
    .sort((a, b) => Number(a.value) - Number(b.value))
}

/**
 * The Microphone a Dictation would use right now (the pick, or the fallback while the pick is
 * missing), as an option value. Empty when it is not in the list, so no row shows as chosen.
 */
export function selectedMicrophoneValue(info: DeviceInfo | undefined): string {
  if (!info) return ''
  const value = String(info.selectedDevice)
  return info.devices[value] !== undefined ? value : ''
}

/**
 * `DeviceInfo` as it reads once the user picked `index`, shown before the main process pushes
 * its own: the pick is connected, so no fallback is in use.
 */
export function withMicrophonePicked(
  info: DeviceInfo,
  index: number
): DeviceInfo {
  return { ...info, selectedDevice: index, missingPickName: null }
}
