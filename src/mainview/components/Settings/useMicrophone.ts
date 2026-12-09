import { useCallback } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { fetchDevices, setAudioDevice } from '../../rpc'
import { withMicrophonePicked } from './microphone-options'

/**
 * The Microphone list and the user's pick, shared by Settings > Audio and onboarding. Reads the
 * `["devices"]` cache App.tsx already fills, which the main process's `updateDevice` keeps
 * current as devices come and go. `pick` saves through `setAudioDevice`, which stores the
 * device's name and stable id; the fallback never writes the pick.
 */
export function useMicrophone() {
  const queryClient = useQueryClient()
  const { data: deviceInfo, isPending } = useQuery({
    queryKey: ['devices'],
    queryFn: fetchDevices,
  })

  const pick = useCallback(
    async (index: number) => {
      if (!deviceInfo) return
      queryClient.setQueryData(
        ['devices'],
        withMicrophonePicked(deviceInfo, index)
      )
      await setAudioDevice(index)
    },
    [deviceInfo, queryClient]
  )

  return { deviceInfo, loading: isPending, pick }
}
