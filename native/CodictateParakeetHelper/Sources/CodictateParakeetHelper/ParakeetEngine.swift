@preconcurrency import AVFoundation
import CParakeet
import Foundation

/// One transcription: the text as the model wrote it (before ITN) and its words with the
/// seconds each was said, from parakeet.cpp's word timestamps.
struct ParakeetTranscript {
  struct Word {
    let text: String
    let start: Double
    let end: Double
  }

  let text: String
  let words: [Word]
}

/// The Parakeet Speech Model, loaded once per process through parakeet.cpp's C API
/// (`include/parakeet_capi.h`, linked statically from the pinned, patched source build).
///
/// The model is a `.gguf` file. On Apple silicon the patched loader maps it and hands the
/// mapping to Metal as the weight buffer, so a load costs no copy of the weights.
/// Calls are synchronous and run one at a time.
final class ParakeetEngine: @unchecked Sendable {
  private let ctx: OpaquePointer
  private let lock = NSLock()

  /// Codictate's Parakeet models run with their own attention. `PARAKEET_ATT_CONTEXT` is what
  /// ekko's `parakeet-cli` needs, and an inherited value would quietly change these models'
  /// output, so it never reaches this process's loader.
  init(modelPath: String) throws {
    unsetenv("PARAKEET_ATT_CONTEXT")

    var isDirectory: ObjCBool = false
    guard FileManager.default.fileExists(atPath: modelPath, isDirectory: &isDirectory) else {
      throw ParakeetEngineError("model file not found: \(modelPath)")
    }
    guard !isDirectory.boolValue else {
      throw ParakeetEngineError("model must be a .gguf file, got a directory: \(modelPath)")
    }
    guard let ctx = parakeet_capi_load(modelPath) else {
      throw ParakeetEngineError(
        "failed to load \(modelPath): \(String(cString: parakeet_capi_load_error()))")
    }
    guard parakeet_capi_model_kind(ctx) == PARAKEET_MODEL_KIND_ASR else {
      parakeet_capi_free(ctx)
      throw ParakeetEngineError("\(modelPath) is not a speech recognition model")
    }
    self.ctx = ctx
  }

  /// Runs the model once on a second of silence, so the GPU pipelines are built before the
  /// first real request. Only for the resident modes; a one-shot `transcribe` would just
  /// pay for it twice.
  func warmUp() {
    _ = try? transcribe(samples: [Float](repeating: 0, count: 16_000))
  }

  /// Transcribes 16 kHz mono float samples. Fewer than 10 ms gives an empty transcript.
  ///
  /// Audio longer than `maxSegmentSamples` is cut at pauses (`longAudioCuts`) and the pieces
  /// are transcribed one after another, their word times moved back onto the whole
  /// recording's clock. Whole, a long recording would run full attention over all of it:
  /// 5 minutes peaked at 3 GB and took 4x longer than in pieces, and parakeet.cpp only
  /// switches to local attention itself past about 11 minutes.
  func transcribe(samples: [Float]) throws -> ParakeetTranscript {
    guard samples.count > Self.maxSegmentSamples else {
      return try transcribeSegment(samples[...])
    }
    var text: [String] = []
    var words: [ParakeetTranscript.Word] = []
    var start = 0
    for end in longAudioCuts(samples, maxSegment: Self.maxSegmentSamples) {
      let part = try transcribeSegment(samples[start..<end])
      let offset = Double(start) / 16_000
      if !part.text.isEmpty { text.append(part.text) }
      words += part.words.map {
        ParakeetTranscript.Word(text: $0.text, start: $0.start + offset, end: $0.end + offset)
      }
      start = end
    }
    return ParakeetTranscript(text: text.joined(separator: " "), words: words)
  }

  /// The longest audio transcribed in one piece: 30 s, parakeet.cpp's own segmenter cap.
  /// On 10 minutes of LibriSpeech, 30 s and 45 s pieces scored the same WER as the old
  /// FluidAudio engine (2.09%) at a 360 MB peak; 20 s pieces lost a sentence (4.05%), and
  /// 60 to 120 s pieces cost up to 800 MB for no consistent gain.
  static let maxSegmentSamples = 30 * 16_000

  private func transcribeSegment(_ samples: ArraySlice<Float>) throws -> ParakeetTranscript {
    guard samples.count >= 160 else { return ParakeetTranscript(text: "", words: []) }

    lock.lock()
    defer { lock.unlock() }

    // One clip through the batch entry point: the C API's only PCM call that returns word
    // timestamps. `decoder` 0 is the model's own head (TDT for Parakeet).
    var count = Int32(samples.count)
    let json: UnsafeMutablePointer<CChar>? = samples.withUnsafeBufferPointer { buffer in
      parakeet_capi_transcribe_pcm_batch_json(ctx, buffer.baseAddress, &count, 1, 16_000, 0)
    }
    guard let json else {
      throw ParakeetEngineError(
        "transcription failed: \(String(cString: parakeet_capi_last_error(ctx)))")
    }
    defer { parakeet_capi_free_string(json) }
    return try Self.parse(Data(bytes: json, count: strlen(json)))
  }

  /// Reads `{"text", "words":[{"w","start","end"}]}`, the one element of the batch array.
  private static func parse(_ data: Data) throws -> ParakeetTranscript {
    guard
      let array = try JSONSerialization.jsonObject(with: data) as? [[String: Any]],
      let doc = array.first,
      let text = doc["text"] as? String
    else {
      throw ParakeetEngineError("unexpected transcription JSON")
    }
    let words = (doc["words"] as? [[String: Any]] ?? []).compactMap { word -> ParakeetTranscript.Word? in
      guard
        let w = word["w"] as? String,
        let start = (word["start"] as? NSNumber)?.doubleValue,
        let end = (word["end"] as? NSNumber)?.doubleValue
      else { return nil }
      return ParakeetTranscript.Word(text: w, start: start, end: end)
    }
    return ParakeetTranscript(text: text, words: words)
  }
}

/// Where to cut audio longer than `maxSegment` samples: the end index of each piece, the last
/// one `samples.count`. Each cut lies in the back third of the piece it ends, at the centre of
/// the quietest 100 ms there, which in speech is a pause between words.
func longAudioCuts(_ samples: [Float], maxSegment: Int) -> [Int] {
  var cuts: [Int] = []
  var start = 0
  while samples.count - start > maxSegment {
    let cut = pauseCut(samples, start: start, maxSegment: maxSegment)
    cuts.append(cut)
    start = cut
  }
  cuts.append(samples.count)
  return cuts
}

/// Where to end a piece of at most `maxSegment` samples that starts at `start`: the centre of
/// the quietest 100 ms in the piece's back third, which in speech is a pause between words.
/// `start + maxSegment` when the piece is too short to search. `samples` must hold at least
/// `start + maxSegment` samples.
func pauseCut(_ samples: [Float], start: Int, maxSegment: Int) -> Int {
  quietestPoint(samples, from: start + maxSegment * 2 / 3, to: start + maxSegment)
}

/// The centre of the quietest 100 ms that lies wholly in `samples[from..<to]`, searched in 10 ms
/// steps; `to` when the range is shorter than 100 ms.
func quietestPoint(_ samples: [Float], from: Int, to: Int) -> Int {
  let window = 1_600  // 100 ms
  let hop = 160  // 10 ms
  var best = to
  var bestEnergy = Float.infinity
  var position = from
  while position <= to - window {
    var energy: Float = 0
    for i in position..<(position + window) { energy += samples[i] * samples[i] }
    // `<=`: of two equally quiet windows the later one, so pieces stay long.
    if energy <= bestEnergy {
      bestEnergy = energy
      best = position + window / 2
    }
    position += hop
  }
  return best
}

struct ParakeetEngineError: Error, CustomStringConvertible {
  let description: String
  init(_ description: String) { self.description = description }
}

/// Decodes an audio file to 16 kHz mono Float32, the input `ParakeetEngine` takes. Any format
/// AVFoundation reads, at any rate and channel count; channels are mixed down to one.
func readAudioFile16kMono(_ url: URL) throws -> [Float] {
  let file = try AVAudioFile(forReading: url)
  let source = file.processingFormat
  guard
    let target = AVAudioFormat(
      commonFormat: .pcmFormatFloat32, sampleRate: 16_000, channels: 1, interleaved: false),
    let converter = AVAudioConverter(from: source, to: target)
  else {
    throw ParakeetEngineError("cannot convert \(url.path) to 16 kHz mono")
  }
  converter.downmix = true

  let chunkFrames: AVAudioFrameCount = 65_536
  guard let input = AVAudioPCMBuffer(pcmFormat: source, frameCapacity: chunkFrames) else {
    throw ParakeetEngineError("cannot allocate an audio buffer")
  }
  let ratio = 16_000 / source.sampleRate
  let outCapacity = AVAudioFrameCount(Double(chunkFrames) * ratio) + 1_024
  guard let output = AVAudioPCMBuffer(pcmFormat: target, frameCapacity: outCapacity) else {
    throw ParakeetEngineError("cannot allocate an audio buffer")
  }

  var samples: [Float] = []
  samples.reserveCapacity(Int(Double(file.length) * ratio) + 1_024)
  var readError: Error?
  var endOfFile = false

  while true {
    output.frameLength = 0
    var conversionError: NSError?
    let status = converter.convert(to: output, error: &conversionError) { _, inputStatus in
      // AVAudioFile throws, not returns 0 frames, when asked to read at its end.
      if endOfFile || file.framePosition >= file.length {
        endOfFile = true
        inputStatus.pointee = .endOfStream
        return nil
      }
      do {
        try file.read(into: input, frameCount: chunkFrames)
      } catch {
        readError = error
        endOfFile = true
        inputStatus.pointee = .endOfStream
        return nil
      }
      if input.frameLength == 0 {
        endOfFile = true
        inputStatus.pointee = .endOfStream
        return nil
      }
      inputStatus.pointee = .haveData
      return input
    }
    if let conversionError { throw conversionError }
    if let readError { throw readError }
    if let channel = output.floatChannelData?[0], output.frameLength > 0 {
      samples.append(contentsOf: UnsafeBufferPointer(start: channel, count: Int(output.frameLength)))
    }
    if status == .endOfStream || status == .error { break }
  }
  return samples
}
