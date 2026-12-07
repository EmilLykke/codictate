@preconcurrency import AVFoundation
import CoreAudio
import Darwin
import Foundation

// MARK: - Helpers

/// Bun sets `CODICTATE_STREAM_DEBUG_ID` when spawning stream mode so stderr lines match TS `streamDebugId`.
private enum StreamSessionLog {
  /// One Parakeet helper process per stream; tag is set once in `streamCommand` before any logging.
  nonisolated(unsafe) static var stderrTag: String = ""
}

private func logPhase(_ msg: String) {
  let tag = StreamSessionLog.stderrTag
  let line =
    tag.isEmpty
    ? "[CodictateParakeetHelper] \(msg)\n"
    : "[CodictateParakeetHelper]\(tag) \(msg)\n"
  FileHandle.standardError.write(Data(line.utf8))
  fflush(__stderrp)
}

/// Set `CODICTATE_LIVE_DEBUG=1` in the environment (app inherits it when spawning the helper)
/// to log partial vs commit decisions on stderr — surfaced in Bun logs as `parakeet stderr`.
private func logLiveDebug(_ msg: String) {
  guard liveStreamDebugEnabled() else { return }
  logPhase("stream [live][debug] \(msg)")
}

private func liveStreamDebugEnabled() -> Bool {
  let v = ProcessInfo.processInfo.environment["CODICTATE_LIVE_DEBUG"]?.lowercased() ?? ""
  return v == "1" || v == "true" || v == "yes"
}

private func debugSnippet(_ s: String, maxLen: Int = 100) -> String {
  let t = s.replacingOccurrences(of: "\n", with: " ")
  if t.count <= maxLen { return t }
  return String(t.prefix(maxLen)) + "…"
}

private func emitJSON(_ obj: [String: Any]) {
  var data = try! JSONSerialization.data(withJSONObject: obj)
  data.append(0x0a)
  FileHandle.standardOutput.write(data)
  fflush(__stdoutp)
}

private func usage() -> Never {
  let msg = """
    Usage:
      CodictateParakeetHelper transcribe <wavPath> <model.gguf>
      CodictateParakeetHelper transcribe-session <model.gguf>
      CodictateParakeetHelper stream <vad|live> <model.gguf> [deviceIndex]
    """
  FileHandle.standardError.write(Data(msg.utf8))
  FileHandle.standardError.write(Data([0x0a]))
  exitNow(2)
}

/// Ends the process without running static destructors. ggml's Metal device, torn down from
/// one at exit, waits for its residency keep-alive thread, which sleeps in 500 ms steps:
/// a plain `exit` adds up to half a second after the answer is already written.
private func exitNow(_ code: Int32) -> Never {
  fflush(__stdoutp)
  fflush(__stderrp)
  _exit(code)
}

private func transcribeFile(_ engine: ParakeetEngine, _ path: String) throws -> ParakeetTranscript {
  try engine.transcribe(samples: readAudioFile16kMono(URL(fileURLWithPath: path)))
}

private func joinTranscript(_ prefix: String, _ suffix: String) -> String {
  if prefix.isEmpty { return suffix }
  if suffix.isEmpty { return prefix }
  return prefix + " " + suffix
}

private func padToMinimumTranscribeLength(
  _ samples: [Float], minimum: Int = 16_000
) -> [Float] {
  if samples.count >= minimum { return samples }
  return samples + Array(repeating: 0, count: minimum - samples.count)
}

/// Live mode: full-buffer ASR sometimes returns empty (trailing silence / edge cases) while
/// partials were non-empty — without a fallback the UI keeps stale `injectedDisplay` vs
/// `committedText` and the next utterance looks like every other phrase was dropped.
private func resolveLiveUtteranceText(finalRaw: String, lastPartial: String) -> String {
  let f = finalRaw.trimmingCharacters(in: .whitespacesAndNewlines)
  if !f.isEmpty { return f }
  return lastPartial.trimmingCharacters(in: .whitespacesAndNewlines)
}

/// Spoken-form ASR → written-form (numbers, money, dates, etc.) via NeMo ITN
/// ([FluidInference/text-processing-rs](https://github.com/FluidInference/text-processing-rs),
/// built by pre-build and linked through CNemoTextProcessing).
/// Used for one-shot `transcribe` and stream **VAD** only — live stream stays raw for stable partials.
private func applyInverseTextNormalization(_ raw: String) -> String {
  let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
  guard !trimmed.isEmpty else { return "" }
  return NemoTextProcessing.normalizeSentence(trimmed)
}

/// Builds an AVAudioConverter from `source` format → 16 kHz mono Float32.
private func makeConverter(from source: AVAudioFormat) -> AVAudioConverter? {
  guard
    let target = AVAudioFormat(
      commonFormat: .pcmFormatFloat32,
      sampleRate: 16_000,
      channels: 1,
      interleaved: false)
  else { return nil }
  return AVAudioConverter(from: source, to: target)
}

private final class AudioFeedState: @unchecked Sendable {
  private let lock = NSLock()
  private var hasFed = false

  func claimInput() -> Bool {
    lock.lock()
    defer { lock.unlock() }
    if hasFed { return false }
    hasFed = true
    return true
  }
}

/// Convert one hardware-format `AVAudioPCMBuffer` to a 16 kHz mono `[Float]`.
private func convert(_ buffer: AVAudioPCMBuffer, using converter: AVAudioConverter) -> [Float] {
  let ratio = 16_000 / buffer.format.sampleRate
  let capacity = AVAudioFrameCount(Double(buffer.frameLength) * ratio + 32)
  guard
    let out = AVAudioPCMBuffer(
      pcmFormat: converter.outputFormat,
      frameCapacity: capacity)
  else { return [] }

  var err: NSError?
  let feedState = AudioFeedState()
  converter.convert(to: out, error: &err) { _, status in
    if !feedState.claimInput() {
      status.pointee = .noDataNow
      return nil
    }
    status.pointee = .haveData
    return buffer
  }
  guard err == nil, let ch = out.floatChannelData else { return [] }
  let n = Int(out.frameLength)
  var samples = [Float](repeating: 0, count: n)
  for i in 0..<n { samples[i] = ch[0][i] }
  return samples
}

// MARK: - Input device selection

private func coreAudioInputChannelCount(_ id: AudioDeviceID) -> Int {
  var address = AudioObjectPropertyAddress(
    mSelector: kAudioDevicePropertyStreamConfiguration,
    mScope: kAudioDevicePropertyScopeInput,
    mElement: kAudioObjectPropertyElementMain)
  var size: UInt32 = 0
  guard AudioObjectGetPropertyDataSize(id, &address, 0, nil, &size) == noErr, size > 0
  else { return 0 }
  let raw = UnsafeMutableRawPointer.allocate(
    byteCount: Int(size), alignment: MemoryLayout<AudioBufferList>.alignment)
  defer { raw.deallocate() }
  guard AudioObjectGetPropertyData(id, &address, 0, nil, &size, raw) == noErr else { return 0 }
  let buffers = UnsafeMutableAudioBufferListPointer(raw.assumingMemoryBound(to: AudioBufferList.self))
  return buffers.reduce(0) { $0 + Int($1.mNumberChannels) }
}

private func coreAudioDeviceName(_ id: AudioDeviceID) -> String {
  var address = AudioObjectPropertyAddress(
    mSelector: kAudioObjectPropertyName,
    mScope: kAudioObjectPropertyScopeGlobal,
    mElement: kAudioObjectPropertyElementMain)
  var name: Unmanaged<CFString>?
  var size = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
  guard AudioObjectGetPropertyData(id, &address, 0, nil, &size, &name) == noErr,
    let name
  else { return "Device \(id)" }
  return name.takeRetainedValue() as String
}

private func coreAudioDeviceUID(_ id: AudioDeviceID) -> String? {
  var address = AudioObjectPropertyAddress(
    mSelector: kAudioDevicePropertyDeviceUID,
    mScope: kAudioObjectPropertyScopeGlobal,
    mElement: kAudioObjectPropertyElementMain)
  var uid: Unmanaged<CFString>?
  var size = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
  guard AudioObjectGetPropertyData(id, &address, 0, nil, &size, &uid) == noErr, let uid
  else { return nil }
  return uid.takeRetainedValue() as String
}

/// Input devices in the order `MicRecorder --list-devices` numbers them: every Core Audio
/// device with at least one input channel, sorted by `AudioDeviceID`. The Microphone reaches
/// this helper as its device UID, or as an index into that list for a device without one, so
/// it must stay identical to `listInputDevices` in `src/bun/utils/audio/MicRecorder.swift`.
private func listInputDeviceIDs() -> [AudioDeviceID] {
  var address = AudioObjectPropertyAddress(
    mSelector: kAudioHardwarePropertyDevices,
    mScope: kAudioObjectPropertyScopeGlobal,
    mElement: kAudioObjectPropertyElementMain)
  let system = AudioObjectID(kAudioObjectSystemObject)
  var size: UInt32 = 0
  guard AudioObjectGetPropertyDataSize(system, &address, 0, nil, &size) == noErr else { return [] }
  var ids = [AudioDeviceID](repeating: 0, count: Int(size) / MemoryLayout<AudioDeviceID>.size)
  guard AudioObjectGetPropertyData(system, &address, 0, nil, &size, &ids) == noErr else { return [] }
  return ids.filter { coreAudioInputChannelCount($0) > 0 }.sorted()
}

private func getDefaultInputDevice() -> AudioDeviceID {
  var id = AudioDeviceID(0)
  var size = UInt32(MemoryLayout<AudioDeviceID>.size)
  var address = AudioObjectPropertyAddress(
    mSelector: kAudioHardwarePropertyDefaultInputDevice,
    mScope: kAudioObjectPropertyScopeGlobal,
    mElement: kAudioObjectPropertyElementMain)
  _ = AudioObjectGetPropertyData(
    AudioObjectID(kAudioObjectSystemObject), &address, 0, nil, &size, &id)
  return id
}

/// The mic the user selected in Codictate, so Live Transcription records from the same device as
/// batch Dictation (and as the Windows helper does).
///
/// Without a `deviceRef` this is the system default input, which is not necessarily the selected
/// mic: with a MacBook lid closed the default is often the built-in microphone, which then
/// delivers silence. A `deviceRef` that does not name a current input device is an error, never
/// a quiet switch to the default.
private func resolveStreamInputDevice(deviceRef: String?, mode: String) throws -> AudioDeviceID {
  guard let deviceRef else {
    let id = getDefaultInputDevice()
    logPhase("stream [\(mode)]: input device: system default (\(coreAudioDeviceName(id)))")
    return id
  }
  let devices = listInputDeviceIDs()
  let index =
    devices.firstIndex(where: { coreAudioDeviceUID($0) == deviceRef })
    ?? Int(deviceRef).flatMap { devices.indices.contains($0) ? $0 : nil }
  guard let index else {
    throw NSError(
      domain: "CodictateParakeet", code: 5,
      userInfo: [
        NSLocalizedDescriptionKey:
          "Input device \(deviceRef) not found (\(devices.count) input devices)"
      ])
  }
  logPhase("stream [\(mode)]: input device #\(index): \(coreAudioDeviceName(devices[index]))")
  return devices[index]
}

/// Captures one input device through an input-only AUHAL and hands out 16 kHz mono chunks.
///
/// Not AVAudioEngine: its input node starts out bound to the system default input, and opening
/// it, even before `kAudioOutputUnitProperty_CurrentDevice` points it elsewhere, is enough to
/// switch AirPods that are the default input into their call profile, so the user's music drops
/// out mid-Dictation. An AUHAL with output disabled and its device set before
/// `AudioUnitInitialize` opens the chosen device and nothing else. Same as `DeviceRecorder` in
/// `src/bun/utils/audio/MicRecorder.swift`.
private final class StreamInputCapture: @unchecked Sendable {
  private var unit: AudioUnit?
  private let capture: AVAudioPCMBuffer
  private let converter: AVAudioConverter
  private let onSamples: @Sendable ([Float]) -> Void

  init(device: AudioDeviceID, onSamples: @escaping @Sendable ([Float]) -> Void) throws {
    func check(_ status: OSStatus, _ what: String) throws {
      guard status == noErr else {
        throw NSError(
          domain: "CodictateParakeet", code: 6,
          userInfo: [NSLocalizedDescriptionKey: "\(what): OSStatus \(status)"])
      }
    }
    self.onSamples = onSamples

    var description = AudioComponentDescription(
      componentType: kAudioUnitType_Output, componentSubType: kAudioUnitSubType_HALOutput,
      componentManufacturer: kAudioUnitManufacturer_Apple, componentFlags: 0,
      componentFlagsMask: 0)
    guard let component = AudioComponentFindNext(nil, &description) else {
      throw NSError(
        domain: "CodictateParakeet", code: 6,
        userInfo: [NSLocalizedDescriptionKey: "No HAL output audio component"])
    }
    var created: AudioUnit?
    try check(AudioComponentInstanceNew(component, &created), "AudioComponentInstanceNew")
    guard let unit = created else {
      throw NSError(domain: "CodictateParakeet", code: 6)
    }
    self.unit = unit

    let u32 = UInt32(MemoryLayout<UInt32>.size)
    var on: UInt32 = 1
    var off: UInt32 = 0
    try check(
      AudioUnitSetProperty(unit, kAudioOutputUnitProperty_EnableIO, kAudioUnitScope_Input, 1, &on, u32),
      "Enable input")
    try check(
      AudioUnitSetProperty(unit, kAudioOutputUnitProperty_EnableIO, kAudioUnitScope_Output, 0, &off, u32),
      "Disable output")
    var deviceId = device
    try check(
      AudioUnitSetProperty(
        unit, kAudioOutputUnitProperty_CurrentDevice, kAudioUnitScope_Global, 0, &deviceId,
        UInt32(MemoryLayout<AudioDeviceID>.size)),
      "Cannot select input device \(coreAudioDeviceName(device))")

    // The device side of element 1; the client side gets the same rate and channels as
    // deinterleaved Float32, since an AUHAL does not convert the sample rate of its input.
    var hardware = AudioStreamBasicDescription()
    var asbdSize = UInt32(MemoryLayout<AudioStreamBasicDescription>.size)
    try check(
      AudioUnitGetProperty(unit, kAudioUnitProperty_StreamFormat, kAudioUnitScope_Input, 1, &hardware, &asbdSize),
      "Read device format")
    guard hardware.mSampleRate > 0, hardware.mChannelsPerFrame > 0,
      let client = AVAudioFormat(
        standardFormatWithSampleRate: hardware.mSampleRate, channels: hardware.mChannelsPerFrame),
      let converter = makeConverter(from: client)
    else {
      throw NSError(
        domain: "CodictateParakeet", code: 3,
        userInfo: [NSLocalizedDescriptionKey: "Cannot create audio converter"])
    }
    self.converter = converter
    var clientDescription = client.streamDescription.pointee
    try check(
      AudioUnitSetProperty(
        unit, kAudioUnitProperty_StreamFormat, kAudioUnitScope_Output, 1, &clientDescription, asbdSize),
      "Set client format")

    try check(AudioUnitInitialize(unit), "AudioUnitInitialize")
    var maxFrames: UInt32 = 4096
    var maxFramesSize = u32
    _ = AudioUnitGetProperty(
      unit, kAudioUnitProperty_MaximumFramesPerSlice, kAudioUnitScope_Global, 0, &maxFrames,
      &maxFramesSize)
    guard let capture = AVAudioPCMBuffer(pcmFormat: client, frameCapacity: max(maxFrames, 4096))
    else { throw NSError(domain: "CodictateParakeet", code: 6) }
    self.capture = capture

    var callback = AURenderCallbackStruct(
      inputProc: { refCon, flags, timestamp, bus, frames, _ in
        Unmanaged<StreamInputCapture>.fromOpaque(refCon).takeUnretainedValue()
          .render(flags: flags, timestamp: timestamp, bus: bus, frames: frames)
      },
      inputProcRefCon: Unmanaged.passUnretained(self).toOpaque())
    try check(
      AudioUnitSetProperty(
        unit, kAudioOutputUnitProperty_SetInputCallback, kAudioUnitScope_Global, 0, &callback,
        UInt32(MemoryLayout<AURenderCallbackStruct>.size)),
      "Set input callback")
  }

  func start() throws {
    guard let unit else { return }
    let status = AudioOutputUnitStart(unit)
    guard status == noErr else {
      throw NSError(
        domain: "CodictateParakeet", code: 7,
        userInfo: [NSLocalizedDescriptionKey: "AudioOutputUnitStart: OSStatus \(status)"])
    }
  }

  func stop() {
    guard let unit else { return }
    AudioOutputUnitStop(unit)
    AudioUnitUninitialize(unit)
    AudioComponentInstanceDispose(unit)
    self.unit = nil
  }

  /// On the device's IO thread, one call at a time.
  private func render(
    flags: UnsafeMutablePointer<AudioUnitRenderActionFlags>,
    timestamp: UnsafePointer<AudioTimeStamp>, bus: UInt32, frames: UInt32
  ) -> OSStatus {
    guard let unit, frames <= capture.frameCapacity else { return noErr }
    capture.frameLength = frames
    let buffers = UnsafeMutableAudioBufferListPointer(capture.mutableAudioBufferList)
    for index in 0..<buffers.count {
      buffers[index].mDataByteSize = frames * UInt32(MemoryLayout<Float32>.size)
    }
    let status = AudioUnitRender(unit, flags, timestamp, bus, frames, capture.mutableAudioBufferList)
    guard status == noErr else { return status }
    let samples = convert(capture, using: converter)
    if !samples.isEmpty { onSamples(samples) }
    return noErr
  }
}

private enum StreamSignalHandlers {
  nonisolated(unsafe) static var sigint: DispatchSourceSignal?
  nonisolated(unsafe) static var sigterm: DispatchSourceSignal?
}

/// Whether the host has asked the stream to stop. Set from the signal queue, read by the loop.
private final class StreamStop: @unchecked Sendable {
  private let lock = NSLock()
  private var requests = 0

  /// Counts a request and returns how many there have been, this one included.
  func request() -> Int {
    lock.lock()
    defer { lock.unlock() }
    requests += 1
    return requests
  }

  var isRequested: Bool {
    lock.lock()
    defer { lock.unlock() }
    return requests > 0
  }
}

/// The first SIGINT or SIGTERM (the host stopping the Dictation) runs `onStop`, which ends the
/// audio stream: the loop then reads what was already captured, finishes the open segment,
/// types it and returns, and the helper exits. A second signal exits at once.
private func installStreamStopHandlers(_ stop: StreamStop, onStop: @escaping @Sendable () -> Void) {
  signal(SIGPIPE, SIG_IGN)

  let handler: @convention(block) () -> Void = {
    guard stop.request() == 1 else { exitNow(0) }
    logPhase("stream: stop requested, finishing the open segment")
    onStop()
  }

  let sigint = DispatchSource.makeSignalSource(signal: SIGINT, queue: .global(qos: .userInitiated))
  sigint.setEventHandler(handler: handler)
  signal(SIGINT, SIG_IGN)
  sigint.resume()

  let sigterm = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .global(qos: .userInitiated))
  sigterm.setEventHandler(handler: handler)
  signal(SIGTERM, SIG_IGN)
  sigterm.resume()

  StreamSignalHandlers.sigint = sigint
  StreamSignalHandlers.sigterm = sigterm
}

// MARK: - Main

@main
struct CodictateParakeetHelperMain {
  static func main() async {
    do {
      try await run()
    } catch {
      let line = "codictate-parakeet-helper: \(error)\n"
      FileHandle.standardError.write(Data(line.utf8))
      exitNow(1)
    }
    exitNow(0)
  }

  static func run() async throws {
    var args = CommandLine.arguments
    args.removeFirst()
    guard let cmd = args.first else { usage() }
    args.removeFirst()

    switch cmd {
    case "transcribe": try await transcribeCommand(args)
    case "transcribe-session": try await transcribeSessionCommand(args)
    case "stream": try await streamCommand(args)
    default: usage()
    }
  }

  // MARK: - transcribe (single WAV → JSON)

  static func transcribeCommand(_ args: [String]) async throws {
    guard args.count >= 2 else { usage() }
    let wavPath = args[0]
    let modelPath = args[1]

    logPhase("loading model…")
    let engine = try ParakeetEngine(modelPath: modelPath)

    logPhase("transcribing…")
    let result = try transcribeFile(engine, wavPath)
    let text = applyInverseTextNormalization(result.text)
    logPhase("done")
    var final: [String: Any] = ["kind": "final", "text": text]
    if let timing = spokenWordTiming(transcript: text, words: result.words) {
      final["timing"] = timing
    }
    emitJSON(final)
  }

  /// The batch `final` line's optional `timing`: the words as spoken, before ITN, with when each
  /// was said (seconds, rounded to ms). Spoken, not written, because ITN rewrites words ("twenty
  /// one" → "21") after the model timed them; the app lines the written words back up with these
  /// (`parakeet-timings.ts`). `nil` when there is no transcript or no timings, so the field is
  /// omitted and the line reads exactly as it did before.
  private static func spokenWordTiming(
    transcript: String, words: [ParakeetTranscript.Word]
  ) -> [String: Any]? {
    guard !transcript.isEmpty, !words.isEmpty else { return nil }
    // Decimal, not Double: JSONSerialization writes a Double's 17 digits (0.23999999999999999).
    func ms(_ seconds: TimeInterval) -> Decimal {
      Decimal(Int64((seconds * 1000).rounded())) / 1000
    }
    let items: [[String: Any]] = words.compactMap { word in
      guard word.start.isFinite, word.end.isFinite, word.start >= 0 else { return nil }
      return [
        "text": word.text,
        "start": ms(word.start),
        "end": ms(max(word.start, word.end)),
      ]
    }
    guard !items.isEmpty else { return nil }
    return ["unit": "spoken-word", "items": items]
  }

  // MARK: - transcribe-session (one model load, sequential WAV requests over NDJSON)

  /// Both fields optional, so a request with a readable `id` and a bad `audioPath` can still be
  /// answered with an `error` for that `id`.
  private struct TranscribeSessionRequest: Decodable {
    let id: Int?
    let audioPath: String?
  }

  /// Loads the model once, writes `ready`, then answers each request line with a `final` that
  /// carries the same text and `timing` as `transcribe`. A Batch Dictation spawns it when its
  /// recording starts, so the load happens while the user speaks; the benchmark uses it to
  /// load once for many Samples. Exits when stdin closes.
  ///
  /// A request that fails (unreadable WAV, a transcription throw, an empty `audioPath`) is
  /// answered with `{"kind":"error","id":…,"message":…}` and the loop keeps reading, so one bad
  /// request never takes the loaded model down with it. A line with no readable `id` cannot be
  /// answered; it is logged to stderr and skipped.
  static func transcribeSessionCommand(_ args: [String]) async throws {
    guard let modelPath = args.first else { usage() }

    logPhase("transcribe session: loading model…")
    let engine = try ParakeetEngine(modelPath: modelPath)
    engine.warmUp()
    emitJSON(["kind": "ready"])

    let decoder = JSONDecoder()
    while let line = readLine() {
      if line.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { continue }
      guard
        let request = try? decoder.decode(TranscribeSessionRequest.self, from: Data(line.utf8)),
        let id = request.id, id >= 0
      else {
        logPhase("transcribe session: skipped a request with no readable id: \(debugSnippet(line))")
        continue
      }
      guard let audioPath = request.audioPath, !audioPath.isEmpty else {
        emitJSON(["kind": "error", "id": id, "message": "request has no audioPath"])
        continue
      }

      logPhase("transcribe session: request \(id)…")
      do {
        let result = try transcribeFile(engine, audioPath)
        let text = applyInverseTextNormalization(result.text)
        var final: [String: Any] = ["kind": "final", "id": id, "text": text]
        if let timing = spokenWordTiming(transcript: text, words: result.words) {
          final["timing"] = timing
        }
        emitJSON(final)
      } catch {
        logPhase("transcribe session: request \(id) failed: \(error.localizedDescription)")
        emitJSON(["kind": "error", "id": id, "message": error.localizedDescription])
      }
    }

    logPhase("transcribe session: stdin closed")
  }

  // MARK: - stream (mic → inject text locally; no stdout protocol)

  /// Stream modes capture from the mic, transcribe with Parakeet TDT, and inject text
  /// into the focused app via the same clipboard + Cmd+V path as KeyListener.
  /// Stdout is unused; the Bun host only spawns/stops this process.
  ///
  /// **vad** — RMS VAD, one batch transcription per utterance (silence commit), paste + space.
  ///
  /// **live** — Re-transcribe the growing buffer on a cadence (≥1s audio, no partial padding),
  ///            updating the focused field with append-or-LCP-replace. Raw ASR text (no ITN).
  static func streamCommand(_ args: [String]) async throws {
    guard args.count >= 2 else { usage() }
    let mode = args[0]
    let modelPath = args[1]
    let deviceRef = args.count >= 3 ? args[2] : nil

    if let sid = ProcessInfo.processInfo.environment["CODICTATE_STREAM_DEBUG_ID"]?
      .trimmingCharacters(in: .whitespacesAndNewlines),
      !sid.isEmpty
    {
      StreamSessionLog.stderrTag = " [s\(sid)]"
    } else {
      StreamSessionLog.stderrTag = ""
    }

    // Audio Ducking is not this helper's job: Codictate runs `MicRecorder duck` beside it.
    // A stop ends the audio stream; the mode loop drains it, finishes and returns.
    let (audioStream, audioContinuation) = AsyncStream<[Float]>.makeStream()
    let stop = StreamStop()
    installStreamStopHandlers(stop) { audioContinuation.finish() }

    // Capture starts before the model loads. A load takes up to a second, and about 7 s the
    // first time a helper binary compiles its Metal shaders, and a mic opened only after that
    // loses everything said in the meantime. The stream is unbounded, so every chunk waits
    // there until the loop reads it: a slow load costs latency, never speech.
    let device = try resolveStreamInputDevice(deviceRef: deviceRef, mode: mode)
    let capture = try StreamInputCapture(device: device) { samples in
      audioContinuation.yield(samples)
    }
    try capture.start()
    defer { capture.stop() }
    logPhase("stream [\(mode)]: capturing")

    logPhase("stream [\(mode)]: loading model…")
    let engine = try ParakeetEngine(modelPath: modelPath)
    engine.warmUp()
    logPhase("stream [\(mode)]: model ready")

    if mode == "vad" {
      await runVadMode(engine: engine, audioStream: audioStream)
    } else {
      try await runLiveMode(engine: engine, audioStream: audioStream, stop: stop)
    }
    logPhase("stream [\(mode)]: finished")
  }

  // MARK: VAD mode

  static func runVadMode(engine: ParakeetEngine, audioStream: AsyncStream<[Float]>) async {
    // VAD parameters (16 kHz sample counts)
    let rmsThreshold: Float = 0.012   // energy gate
    let silenceCommit = 8_000         // 500 ms silence → commit utterance
    let minUtterance = 8_000          // 500 ms minimum to bother transcribing
    let maxUtterance = 16_000 * 30    // hard cap at 30 s

    var utterance: [Float] = []
    var inSpeech = false
    var silenceAccum = 0

    for await chunk in audioStream {
      let rms = sqrt(chunk.map { $0 * $0 }.reduce(0, +) / Float(chunk.count))

      if rms >= rmsThreshold {
        silenceAccum = 0
        if !inSpeech {
          inSpeech = true
          utterance = []
          logPhase("stream [vad]: speech start")
        }
        utterance.append(contentsOf: chunk)

        // Hard cap — force a transcription and keep going
        if utterance.count >= maxUtterance {
          await transcribeVadAndInject(engine: engine, samples: utterance)
          utterance = []
        }
      } else if inSpeech {
        utterance.append(contentsOf: chunk)
        silenceAccum += chunk.count

        if silenceAccum >= silenceCommit {
          inSpeech = false
          silenceAccum = 0
          logPhase("stream [vad]: speech end — transcribing \(utterance.count) samples")
          if utterance.count >= minUtterance {
            await transcribeVadAndInject(engine: engine, samples: utterance)
          }
          utterance = []
        }
      }
    }

    // Stopped: the utterance still open is the last thing said.
    if inSpeech, utterance.count >= minUtterance {
      logPhase("stream [vad]: stopped — transcribing \(utterance.count) samples")
      await transcribeVadAndInject(engine: engine, samples: utterance)
    }
  }

  private static func transcribeVadAndInject(engine: ParakeetEngine, samples: [Float]) async {
    do {
      let result = try engine.transcribe(samples: samples)
      let text = applyInverseTextNormalization(result.text)
      guard !text.isEmpty else { return }
      logPhase("stream [vad]: pasting \(text.count) chars")
      await StreamInjection.pasteOnly(text + " ")
    } catch {
      logPhase("stream [vad]: transcription error: \(error)")
    }
  }

  // MARK: Live mode

  private static func runLiveMode(
    engine: ParakeetEngine, audioStream: AsyncStream<[Float]>, stop: StreamStop
  ) async throws {
    if liveStreamDebugEnabled() {
      logPhase(
        "stream [live][debug] CODICTATE_LIVE_DEBUG on — logging partials, cuts, commits, discards")
    }

    // The 1s floor below dates from the old FluidAudio engine, which rejected < 1s of audio.
    // The 1s floor and padding are kept as tuned, not re-tuned for parakeet.cpp, which
    // takes any length. Do not zero-pad partial snapshots — padding
    // makes TDT hallucinate long junk, then finals are shorter and the UI deletes huge
    // spans. Partials only run on real ≥1s buffers; short tails are padded only once at
    // utterance end.
    let rmsThreshold: Float = 0.010
    // ~1.5s @ 16kHz — longer than brief phrase gaps so one PTT hold stays fewer segments / less churn.
    let silenceCommit = 24_000
    let minUtterance = 2_400
    // First partial waits for 1s of real audio (see above).
    let minSamplesForInfer = 16_000
    // How much new 16kHz audio between re-transcribe passes (~300ms). Smaller =
    // snappier UI but more GPU work; wall time is still dominated by TDT on long buffers.
    let minSamplesBetweenUpdates = 4_800
    let maxUtterance = 16_000 * 20

    var line = LiveLine()
    var utterance: [Float] = []
    var inSpeech = false
    /// Live mode only: increments when the RMS gate opens a new segment after a silence commit (same process).
    var utteranceSegmentIndex = 0
    var silenceAccum = 0
    var samplesSinceLastUpdate = 0

    // Ends after a stop, once every chunk captured before it has been read.
    for await chunk in audioStream {
      let rms = sqrt(chunk.map { $0 * $0 }.reduce(0, +) / Float(chunk.count))

      if rms >= rmsThreshold {
        silenceAccum = 0
        if !inSpeech {
          inSpeech = true
          utteranceSegmentIndex += 1
          utterance = []
          samplesSinceLastUpdate = 0
          logPhase(
            "stream [live]: segment #\(utteranceSegmentIndex) — voice active (same process)")
        }

        utterance.append(contentsOf: chunk)
        samplesSinceLastUpdate += chunk.count

        // After a stop the loop only drains what was captured; the one pass at the end
        // covers it, so a partial now would be typed only to be replaced.
        let shouldEmitUpdate =
          !stop.isRequested
          && utterance.count >= minSamplesForInfer
          && samplesSinceLastUpdate >= minSamplesBetweenUpdates
        if shouldEmitUpdate {
          samplesSinceLastUpdate = 0
          let partialText = try engine.transcribe(samples: utterance).text
          if await line.showPartial(partialText) {
            logLiveDebug(
              "partial utteranceSamples=\(utterance.count) text=\(debugSnippet(partialText))")
          } else {
            logLiveDebug(
              "ignore[partial] utteranceSamples=\(utterance.count) text=\(debugSnippet(partialText))")
          }
        }

        if utterance.count >= maxUtterance {
          // Cut at a pause, not at this sample: a cut here is usually mid-word, and
          // parakeet.cpp returns nothing or invented text for the first seconds of a segment
          // that starts mid-word. The rest is carried over as the start of the next segment.
          let cut = pauseCut(utterance, start: 0, maxSegment: utterance.count)
          let carried = Array(utterance[cut...])
          logLiveDebug(
            "cut[maxUtterance] at=\(seconds(cut))s of \(seconds(utterance.count))s carried=\(seconds(carried.count))s reason=quietest 100 ms in the last third"
          )
          try await commitLiveSegment(
            engine: engine, samples: Array(utterance[..<cut]), reason: "maxUtterance",
            line: &line)
          utterance = carried
          samplesSinceLastUpdate = 0
        }
      } else if inSpeech {
        utterance.append(contentsOf: chunk)
        silenceAccum += chunk.count

        if silenceAccum >= silenceCommit {
          inSpeech = false
          silenceAccum = 0
          logPhase(
            "stream [live]: segment #\(utteranceSegmentIndex) — silence commit (finalising)")
          if utterance.count >= minUtterance {
            try await commitLiveSegment(
              engine: engine, samples: utterance, reason: "silence", line: &line)
          } else {
            logLiveDebug(
              "discard[short] utteranceSamples=\(utterance.count) min=\(minUtterance) (no commit)")
            line.dropPartial()
          }
          utterance = []
          samplesSinceLastUpdate = 0
        }
      }
    }

    // Stopped. The open segment is the last thing said: without this pass it never reaches
    // the field, and its last partial saw the final word half spoken at best.
    if inSpeech, utterance.count >= minUtterance {
      logPhase("stream [live]: segment #\(utteranceSegmentIndex) — stopped (finalising)")
      try await commitLiveSegment(engine: engine, samples: utterance, reason: "stop", line: &line)
    }
  }

  /// One last pass over a finished segment, appended to the committed text. A final may be
  /// shorter than the partial on screen (the model hearing the last word whole); an empty one
  /// keeps the last partial.
  private static func commitLiveSegment(
    engine: ParakeetEngine, samples: [Float], reason: String, line: inout LiveLine
  ) async throws {
    let finalInput =
      samples.count >= 16_000 ? samples : padToMinimumTranscribeLength(samples)
    let rawFinal = try engine.transcribe(samples: finalInput).text
    let fallback =
      rawFinal.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
      && !line.partial.isEmpty
    let finalText = resolveLiveUtteranceText(finalRaw: rawFinal, lastPartial: line.partial)
    logLiveDebug(
      "commit[\(reason)] samples=\(finalInput.count) fallbackToPartial=\(fallback) text=\(debugSnippet(finalText))"
    )
    await line.commit(finalText)
  }

  private static func seconds(_ samples: Int) -> String {
    String(format: "%.2f", Double(samples) / 16_000)
  }
}

/// What Live Transcription has typed into the focused field: the committed segments, then the
/// partial of the open segment.
private struct LiveLine {
  private(set) var committed = ""
  private(set) var partial = ""
  private var displayed = ""

  /// Shows `raw` as the open segment's partial, or ignores it (returning false) when it is
  /// empty, unchanged, or only a shorter start of the partial on screen. Such a pass is a
  /// transient bad window (parakeet.cpp can stop at a sentence's full stop and leave the rest
  /// blank), and showing it would backspace words the user has already seen. A segment's
  /// final may still shorten the line.
  mutating func showPartial(_ raw: String) async -> Bool {
    let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    if text.isEmpty || text == partial { return false }
    if text.count < partial.count, partial.hasPrefix(text) { return false }
    partial = text
    await StreamInjection.updateLiveLine(
      displayed: &displayed, newFull: joinTranscript(committed, text))
    return true
  }

  /// Ends the open segment with `finalText`.
  mutating func commit(_ finalText: String) async {
    partial = ""
    guard !finalText.isEmpty else { return }
    committed = joinTranscript(committed, finalText)
    await StreamInjection.updateLiveLine(displayed: &displayed, newFull: committed)
  }

  /// Forgets the open segment's partial without committing it. It stays on screen until the
  /// next update replaces it, as before.
  mutating func dropPartial() {
    partial = ""
  }
}
