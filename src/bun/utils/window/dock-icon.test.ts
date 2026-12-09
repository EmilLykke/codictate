import { describe, expect, test } from 'bun:test'
import { createDockIcon, dockIconVisible } from './dock-icon'

describe('dockIconVisible', () => {
  test('setting on: always shown, window or not', () => {
    for (const mainWindowExists of [true, false]) {
      expect(
        dockIconVisible({
          supportsDockIcon: true,
          showDockIcon: true,
          mainWindowExists,
        })
      ).toBe(true)
    }
  })

  test('setting off: shown only while the main window exists', () => {
    expect(
      dockIconVisible({
        supportsDockIcon: true,
        showDockIcon: false,
        mainWindowExists: true,
      })
    ).toBe(true)
    expect(
      dockIconVisible({
        supportsDockIcon: true,
        showDockIcon: false,
        mainWindowExists: false,
      })
    ).toBe(false)
  })

  test('no Dock on the platform: never decides', () => {
    for (const showDockIcon of [true, false]) {
      for (const mainWindowExists of [true, false]) {
        expect(
          dockIconVisible({
            supportsDockIcon: false,
            showDockIcon,
            mainWindowExists,
          })
        ).toBeNull()
      }
    }
  })
})

function fakeDock(options: { supported?: boolean; show: boolean }) {
  const state = {
    show: options.show,
    visible: true,
    calls: [] as boolean[],
  }
  const dock = createDockIcon({
    supportsDockIcon: options.supported ?? true,
    showDockIcon: () => state.show,
    isVisible: () => state.visible,
    setVisible: (visible) => {
      state.calls.push(visible)
      state.visible = visible
    },
  })
  return { state, dock }
}

describe('createDockIcon', () => {
  test('setting on: never hides, even with no window', () => {
    const { state, dock } = fakeDock({ show: true })
    expect(dock.sync(false)).toBe(false)
    expect(state.calls).toEqual([])
  })

  test('setting off: never hides while the main window exists', () => {
    const { state, dock } = fakeDock({ show: false })
    expect(dock.sync(true)).toBe(false)
    expect(state.calls).toEqual([])
    expect(state.visible).toBe(true)
  })

  test('setting off: hides on close, shows again before the window opens', () => {
    const { state, dock } = fakeDock({ show: false })
    expect(dock.sync(false)).toBe(false)
    expect(state.visible).toBe(false)
    expect(dock.sync(true)).toBe(true)
    expect(state.visible).toBe(true)
    expect(state.calls).toEqual([false, true])
  })

  test('turning the setting on while hidden shows the icon at once', () => {
    const { state, dock } = fakeDock({ show: false })
    dock.sync(false)
    state.show = true
    expect(dock.sync(false)).toBe(true)
    expect(state.visible).toBe(true)
  })

  test('turning the setting off with the window open keeps the icon until close', () => {
    const { state, dock } = fakeDock({ show: true })
    state.show = false
    dock.sync(true)
    expect(state.visible).toBe(true)
    dock.sync(false)
    expect(state.visible).toBe(false)
  })

  test('an icon shown natively (reopen) is not shown twice', () => {
    const { state, dock } = fakeDock({ show: false })
    dock.sync(false)
    state.visible = true
    expect(dock.sync(true)).toBe(false)
    expect(state.calls).toEqual([false])
  })

  test('no Dock on the platform: the API is never called', () => {
    const calls: string[] = []
    const dock = createDockIcon({
      supportsDockIcon: false,
      showDockIcon: () => false,
      isVisible: () => {
        calls.push('isVisible')
        return true
      },
      setVisible: () => {
        calls.push('setVisible')
      },
    })
    expect(dock.sync(false)).toBe(false)
    expect(dock.sync(true)).toBe(false)
    expect(calls).toEqual([])
  })
})
