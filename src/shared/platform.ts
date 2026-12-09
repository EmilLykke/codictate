export type PlatformRuntime = 'macos' | 'windows' | 'linux'

export interface PlatformCapabilities {
  platform: PlatformRuntime
  supportsMacPermissionFlow: boolean
  supportsStreamMode: boolean
  supportsFormatting: boolean
  supportsCorrectionObserver: boolean
  supportsNativeIndicator: boolean
  /** macOS: the app has a Dock icon that "Show icon in Dock" can hide. */
  supportsDockIcon: boolean
}

export function platformDisplayName(platform: PlatformRuntime): string {
  switch (platform) {
    case 'macos':
      return 'macOS'
    case 'windows':
      return 'Windows'
    case 'linux':
      return 'Linux'
  }
}
