/**
 * The Dock icon rule (macOS only, issue #111). With "Show icon in Dock" on, the icon always
 * shows. With it off, the icon shows only while the main window exists (a minimized window
 * still exists) and hides once it is closed. The menu bar icon always stays, so the app is
 * still reachable. Only the main window counts: the recording indicator is a separate native
 * helper process and never affects the Dock.
 *
 * Returns `null` on a platform with no Dock, where the Dock API must never be called.
 */
export function dockIconVisible(inputs: {
  supportsDockIcon: boolean
  showDockIcon: boolean
  mainWindowExists: boolean
}): boolean | null {
  if (!inputs.supportsDockIcon) return null
  return inputs.showDockIcon || inputs.mainWindowExists
}

export interface DockIcon {
  /**
   * Bring the Dock icon in line with the rule for the given main window state. Returns true
   * when this call just showed an icon that was hidden: the app switched from an accessory
   * app back to a regular one, so a window opened now may need activating again.
   */
  sync: (mainWindowExists: boolean) => boolean
}

export function createDockIcon(deps: {
  supportsDockIcon: boolean
  showDockIcon: () => boolean
  isVisible: () => boolean
  setVisible: (visible: boolean) => void
}): DockIcon {
  return {
    sync(mainWindowExists) {
      const visible = dockIconVisible({
        supportsDockIcon: deps.supportsDockIcon,
        showDockIcon: deps.showDockIcon(),
        mainWindowExists,
      })
      if (visible === null) return false
      // Read back rather than tracked: Electrobun's reopen handler shows the icon natively.
      if (deps.isVisible() === visible) return false
      deps.setVisible(visible)
      return visible
    },
  }
}
