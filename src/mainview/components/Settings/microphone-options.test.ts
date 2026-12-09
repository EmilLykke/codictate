import { describe, expect, test } from 'bun:test'
import type { DeviceInfo } from '../../../shared/types'
import {
  microphoneOptions,
  selectedMicrophoneValue,
  withMicrophonePicked,
} from './microphone-options'

const info = (patch: Partial<DeviceInfo> = {}): DeviceInfo => ({
  devices: {
    '0': 'MacBook Pro Microphone',
    '2': 'AirPods Pro',
    '10': 'USB Mic',
  },
  selectedDevice: 0,
  selectedDeviceId: 'BuiltInMicrophoneDevice',
  missingPickName: null,
  ...patch,
})

describe('microphoneOptions', () => {
  test('lists every device in helper index order', () => {
    expect(microphoneOptions(info())).toEqual([
      { value: '0', label: 'MacBook Pro Microphone' },
      { value: '2', label: 'AirPods Pro' },
      { value: '10', label: 'USB Mic' },
    ])
  })

  test('is empty while loading and with no devices', () => {
    expect(microphoneOptions(undefined)).toEqual([])
    expect(microphoneOptions(info({ devices: {} }))).toEqual([])
  })
})

describe('selectedMicrophoneValue', () => {
  test('is the Microphone in use, including the fallback for a missing pick', () => {
    expect(selectedMicrophoneValue(info({ selectedDevice: 2 }))).toBe('2')
    expect(
      selectedMicrophoneValue(
        info({ selectedDevice: 0, missingPickName: 'Studio Mic' })
      )
    ).toBe('0')
  })

  test('is empty when the Microphone in use is not listed', () => {
    expect(selectedMicrophoneValue(undefined)).toBe('')
    expect(
      selectedMicrophoneValue(info({ devices: {}, selectedDevice: 0 }))
    ).toBe('')
    expect(selectedMicrophoneValue(info({ selectedDevice: 5 }))).toBe('')
  })
})

describe('withMicrophonePicked', () => {
  test('selects the pick and clears the missing pick', () => {
    const before = info({ selectedDevice: 0, missingPickName: 'Studio Mic' })
    const after = withMicrophonePicked(before, 10)
    expect(after.selectedDevice).toBe(10)
    expect(after.missingPickName).toBeNull()
    expect(after.devices).toBe(before.devices)
    expect(before.selectedDevice).toBe(0)
  })
})
