import AppKit
import ApplicationServices
import Foundation

/// Serializes clipboard + Cmd+V injection so stream pastes never overlap. Stream modes only ever
/// add text: nothing here deletes from the focused field.
enum StreamInjection {
  private static let queue = DispatchQueue(
    label: "com.codictate.parakeethelper.stream-inject",
    qos: .userInteractive
  )

  private static func pasteViaCmdV() {
    let src = CGEventSource(stateID: .hidSystemState)
    let vKey: CGKeyCode = 0x09
    guard
      let keyDown = CGEvent(keyboardEventSource: src, virtualKey: vKey, keyDown: true),
      let keyUp = CGEvent(keyboardEventSource: src, virtualKey: vKey, keyDown: false)
    else { return }
    // Force a plain Cmd+V regardless of any shortcut modifier still held physically.
    keyDown.flags = .maskCommand
    keyUp.flags = .maskCommand
    keyDown.post(tap: .cgSessionEventTap)
    keyUp.post(tap: .cgSessionEventTap)
  }

  static func pasteOnly(_ text: String) async {
    await withCheckedContinuation { (cont: CheckedContinuation<Void, Never>) in
      queue.async {
        NSPasteboard.general.clearContents()
        _ = NSPasteboard.general.setString(text, forType: .string)
        // Tiny yield so NSPasteboard wins over the subsequent Cmd+V (was 50ms).
        Thread.sleep(forTimeInterval: 0.012)
        pasteViaCmdV()
        cont.resume()
      }
    }
  }
}
