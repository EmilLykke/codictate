import Foundation

/// A word of Live Transcription, timed on the session's own clock: seconds of audio since the
/// helper started capturing.
struct LiveWord: Equatable {
  let text: String
  let start: Double
  let end: Double
}

/// What one step of Live Transcription commits: the words, and the text to type for them.
struct LiveCommit {
  var words: [LiveWord] = []
  var text = ""

  mutating func append(_ other: LiveCommit) {
    words += other.words
    text += other.text
  }
}

/// LocalAgreement-2: a word is committed once two passes in a row agree on it, and committed
/// words are final. Each pass re-transcribes a window that starts a little before the end of
/// the committed words, so its hypothesis repeats some committed words as left context; those
/// are dropped before the passes are compared.
struct LiveAgreement {
  /// The committed words, newest last. Only the recent ones are kept: they are needed for the
  /// left context and the next window's start, nothing older.
  private(set) var committed: [LiveWord] = []
  /// The last pass's words after the committed ones, waiting for a second pass to agree.
  private(set) var pending: [LiveWord] = []
  /// Passes in a row that skipped the pending words and were not taken in their place.
  private var holds = 0
  private static let maxHolds = 4

  /// The words of `hypothesis` after the committed words: the window's left context, which
  /// repeats committed words, is dropped. Word times move by up to ~0.3 s from one window to the
  /// next, so time alone misplaces the boundary: the context ends at the word that repeats the
  /// last committed word, starting within 0.6 s of it, and of those at the one that repeats the
  /// most committed words before it. Time decides only when no such word repeats.
  func uncommitted(_ hypothesis: [LiveWord]) -> [LiveWord] {
    Array(hypothesis[contextEnd(hypothesis, through: committed[...])...])
  }

  /// How `hypothesis` writes the committed `word`: its last word of left context when `word`
  /// is taken as the last committed word. Nil when the hypothesis has nothing in front of it.
  func rendering(of word: LiveWord, in hypothesis: [LiveWord]) -> LiveWord? {
    guard let index = committed.lastIndex(of: word) else { return nil }
    let end = contextEnd(hypothesis, through: committed[...index])
    return end > 0 ? hypothesis[end - 1] : nil
  }

  /// The number of words at the start of `hypothesis` that repeat `committed` (see
  /// `uncommitted`).
  private func contextEnd(_ hypothesis: [LiveWord], through committed: ArraySlice<LiveWord>) -> Int
  {
    guard let last = committed.last else { return 0 }
    let byTime = hypothesis.prefix { ($0.start + $0.end) / 2 < last.end }.count
    let tail = committed.suffix(8).map { Self.normalized($0.text) }
    let heard = hypothesis.map { Self.normalized($0.text) }
    var best = byTime
    var bestOverlap = 0
    for (index, word) in hypothesis.enumerated() {
      if word.start > last.start + 0.6 { break }
      if word.start < last.start - 0.6 { continue }
      let end = index + 1
      var overlap = 0
      while overlap < min(end, tail.count),
        heard[end - 1 - overlap] == tail[tail.count - 1 - overlap]
      {
        overlap += 1
      }
      if overlap > bestOverlap
        || (overlap == bestOverlap && overlap > 0 && abs(end - byTime) < abs(best - byTime))
      {
        best = end
        bestOverlap = overlap
      }
    }
    return best
  }

  /// Commits the longest run of words at the start of `hypothesis`'s uncommitted words that the
  /// previous pass also had, ignoring case and punctuation, with the newest pass's spelling. The
  /// last word the two passes share waits for a word after it, so a full stop the model
  /// writes at the edge of the audio is never typed before the sentence has really ended.
  ///
  /// A pass that agrees on nothing and starts after the pending words (it skipped them: Parakeet
  /// can go blank after a full stop for the rest of its window) does not replace them, for up to
  /// `maxHolds` passes in a row. Returns the newly committed words.
  mutating func agree(_ hypothesis: [LiveWord]) -> [LiveWord] {
    let current = uncommitted(hypothesis)
    var n = 0
    while n < min(current.count, pending.count) - 1,
      Self.normalized(current[n].text) == Self.normalized(pending[n].text)
    {
      n += 1
    }
    let newly = Array(current[..<n])
    commit(newly)
    if n == 0, skipsPending(current), holds < Self.maxHolds {
      holds += 1
    } else {
      holds = 0
      pending = Array(current[n...])
    }
    return newly
  }

  /// At a pause: commits the uncommitted words of `hypothesis`, the last one included, where the
  /// previous pass heard the same words; words it heard after the previous pass's are taken too.
  /// From the first word the two passes disagree on, nothing is committed and those words wait as
  /// pending. With no previous pass to compare, or one the pause pass skipped, it is `flush`.
  /// Returns the newly committed words and whether that was every uncommitted word.
  mutating func settle(_ hypothesis: [LiveWord]) -> (words: [LiveWord], all: Bool) {
    let current = uncommitted(hypothesis)
    var n = 0
    while n < min(current.count, pending.count),
      Self.normalized(current[n].text) == Self.normalized(pending[n].text)
    {
      n += 1
    }
    if pending.isEmpty || skipsPending(current) || n == min(current.count, pending.count) {
      return (flush(hypothesis), true)
    }
    let newly = Array(current[..<n])
    commit(newly)
    pending = Array(current[n...])
    holds = 0
    return (newly, false)
  }

  /// Commits every uncommitted word of a last pass. Pending words the last pass skipped come
  /// first, so a final that went blank where the previous pass heard words does not lose them.
  mutating func flush(_ hypothesis: [LiveWord]) -> [LiveWord] {
    var words = uncommitted(hypothesis)
    if skipsPending(words) {
      let first = words.first
      let skipped = pending.prefix {
        Self.normalized($0.text) != first.map { Self.normalized($0.text) }
          && $0.end <= first?.start ?? .infinity
      }
      words = Array(skipped) + words
    }
    commit(words)
    pending = []
    holds = 0
    return words
  }

  /// Forgets the pending words without committing them.
  mutating func dropPending() {
    pending = []
    holds = 0
  }

  /// Whether `current` (uncommitted words) leaves out the start of the pending words: it is
  /// empty, or its first word starts after the first pending word has ended.
  private func skipsPending(_ current: [LiveWord]) -> Bool {
    guard let first = pending.first else { return false }
    guard let start = current.first?.start else { return true }
    return start > first.end
  }

  private mutating func commit(_ words: [LiveWord]) {
    committed += words
    if committed.count > 64 { committed.removeFirst(committed.count - 64) }
  }

  private static func normalized(_ word: String) -> String {
    word.lowercased().filter { $0.isLetter || $0.isNumber }
  }
}

/// Joins committed words into the text to type after what is already typed: one space between
/// words, none before punctuation that belongs to the word in front of it, none after an
/// opening bracket or quote, and none at the very start.
struct LiveTyping {
  private var last: Character?

  private static let attachesLeft: Set<Character> = [
    ".", ",", ";", ":", "!", "?", "…", ")", "]", "}", "»", "”", "’", "%",
  ]
  private static let attachesRight: Set<Character> = ["(", "[", "{", "«", "“", "‘"]

  mutating func text(for words: [LiveWord]) -> String {
    var out = ""
    for word in words {
      let text = word.text.trimmingCharacters(in: .whitespacesAndNewlines)
      guard let first = text.first else { continue }
      if let last, !last.isWhitespace, !Self.attachesRight.contains(last),
        !Self.attachesLeft.contains(first)
      {
        out.append(" ")
      }
      out += text
      self.last = text.last
    }
    return out
  }
}

/// Live Transcription without the microphone or the field: audio in, text to type out.
///
/// An RMS gate opens a segment on speech and ends it after 1.5 s of quiet. While a segment is
/// open, about every 300 ms of new audio a pass re-transcribes the window, and the words two
/// passes in a row agree on are committed (`LiveAgreement`). Only committed words are typed,
/// and typed text is never taken back. After each commit the window moves up to a few seconds
/// before the end of the committed words, so a pass costs about the same however long the user
/// talks.
/// A segment's end, the 20 s window cap and the stop each run one last pass that commits
/// everything after the committed words.
///
/// A pause (0.6 s of quiet) runs one pass that commits the words after the committed ones too,
/// the last one included, where the pass before it heard the same words (`pausePass`), so the
/// last word before a pause is typed without waiting for the next one. Its trailing punctuation
/// is held back: the pass that commits the next words types it in front of them only if it still
/// writes it after that word, and the segment's end or the stop types it. A pause is often
/// mid-sentence, and a pass that hears quiet after a word tends to end the sentence there.
struct LiveTranscriber {
  struct Settings {
    var rmsThreshold: Float = 0.010
    /// ~1.5 s of quiet ends a segment.
    var silenceCommit = 24_000
    /// ~0.6 s of quiet types the words heard so far (`pausePass`).
    var pauseFlush = 9_600
    /// A segment shorter than this (150 ms) is dropped.
    var minUtterance = 2_400
    /// No pass until a segment holds 1 s of audio.
    var minSamplesForPass = 16_000
    /// New audio between passes (~300 ms).
    var samplesBetweenPasses = 4_800
    /// The window cap: a window that no commit has moved for 20 s is cut at a pause and its
    /// words committed.
    var maxWindow = 16_000 * 20
    /// The committed audio a window keeps in front of the uncommitted audio, at least. With 1 s,
    /// Danish passes drifted into German and English duplicated words at the window's start;
    /// 4 s and 6 s scored the same, and 4 s costs less per pass.
    var leftContext = 4.0
  }

  private let settings: Settings
  private let transcribe: ([Float]) throws -> ParakeetTranscript
  private let log: (String) -> Void

  private var agreement = LiveAgreement()
  private var typing = LiveTyping()
  /// The audio of the open segment from `windowStart` (a sample on the session's clock) on.
  private var window: [Float] = []
  private var windowStart = 0
  /// Samples fed so far: the session's clock.
  private var clock = 0
  private var inSpeech = false
  private var segment = 0
  private var segmentSamples = 0
  private var silence = 0
  private var sinceLastPass = 0
  /// A pause pass ran and no speech has come since: nothing new to hear until the user speaks.
  private var pauseFlushed = false
  /// A pause pass ran for this pause, whether or not it committed.
  private var pausePassed = false
  /// The trailing punctuation of the last word a pause pass committed, not typed yet.
  private var held: (word: LiveWord, marks: String)?

  init(
    settings: Settings = Settings(),
    transcribe: @escaping ([Float]) throws -> ParakeetTranscript,
    log: @escaping (String) -> Void = { _ in }
  ) {
    self.settings = settings
    self.transcribe = transcribe
    self.log = log
  }

  /// Feeds one chunk of 16 kHz mono audio and returns what it committed. `passes` false (after
  /// a stop, while the captured audio drains) skips the regular passes; a segment's end and the
  /// window cap still commit.
  mutating func feed(_ chunk: [Float], passes: Bool) throws -> LiveCommit {
    guard !chunk.isEmpty else { return LiveCommit() }
    let rms = sqrt(chunk.reduce(0) { $0 + $1 * $1 } / Float(chunk.count))
    if rms >= settings.rmsThreshold {
      silence = 0
      pauseFlushed = false
      pausePassed = false
      if !inSpeech {
        inSpeech = true
        segment += 1
        window = []
        windowStart = clock
        segmentSamples = 0
        sinceLastPass = 0
        log("segment #\(segment) opened at \(seconds(clock))s")
      }
    } else if inSpeech {
      silence += chunk.count
    } else {
      clock += chunk.count
      return LiveCommit()
    }
    window += chunk
    clock += chunk.count
    segmentSamples += chunk.count
    sinceLastPass += chunk.count

    if silence >= settings.silenceCommit {
      inSpeech = false
      silence = 0
      var out = LiveCommit()
      if pauseFlushed {
        // The pause pass already committed what was said; only its held punctuation is left.
        out = typed([], heard: [], at: .end)
      } else if segmentSamples >= settings.minUtterance {
        out = try lastPass(through: window.count, reason: "silence")
      } else {
        log("segment #\(segment) dropped: \(seconds(segmentSamples))s")
        agreement.dropPending()
        out = typed([], heard: [], at: .end)
      }
      pauseFlushed = false
      pausePassed = false
      window = []
      windowStart = clock
      return out
    }

    var out = LiveCommit()
    if passes, !pausePassed, silence >= settings.pauseFlush,
      segmentSamples >= settings.minUtterance
    {
      return try pausePass()
    }
    if passes, !pauseFlushed, segmentSamples >= settings.minSamplesForPass,
      sinceLastPass >= settings.samplesBetweenPasses
    {
      sinceLastPass = 0
      out.append(try pass())
    }
    if window.count >= settings.maxWindow {
      // Cut at a pause, not at this sample: a window that starts mid-word comes back empty or
      // invented from parakeet.cpp. The rest stays as the start of the next window.
      let cut = pauseCut(window, start: 0, maxSegment: window.count)
      log("cut[maxWindow] at \(seconds(windowStart + cut))s, window \(seconds(window.count))s")
      out.append(try lastPass(through: cut, reason: "maxWindow"))
    }
    return out
  }

  /// The stop: commits everything said in the open segment.
  mutating func finish() throws -> LiveCommit {
    guard inSpeech else { return LiveCommit() }
    inSpeech = false
    guard !pauseFlushed, segmentSamples >= settings.minUtterance, !window.isEmpty else {
      return typed([], heard: [], at: .end)
    }
    let out = try lastPass(through: window.count, reason: "stop")
    window = []
    return out
  }

  private mutating func pass() throws -> LiveCommit {
    let words = try timedWords(from: 0, to: window.count)
    let newly = agreement.agree(words)
    log(
      "pass window=\(seconds(windowStart))-\(seconds(windowStart + window.count))s "
        + "committed=\(newly.map(\.text).joined(separator: " ")) "
        + "pending=\(agreement.pending.map(\.text).joined(separator: " "))")
    moveWindow()
    return typed(newly, heard: words, at: .pass)
  }

  /// At a pause: commits the words heard after the committed ones without waiting for the word
  /// after the last one (`LiveAgreement.settle`), and keeps the audio as the next pass's left
  /// context. When it commits them all, regular passes stop until the user speaks again: they
  /// would only re-hear the pause. When it disagrees with the pass before it, the rest waits for
  /// the regular passes and the segment's end, as without a pause pass.
  ///
  /// A pass that hears only a hum (Mm-hmm, Mm-mm) commits nothing and leaves the pause to the
  /// regular passes and the segment's end. Parakeet writes one for a breath or a click that opens
  /// a segment, and the words said after it drop it.
  private mutating func pausePass() throws -> LiveCommit {
    pausePassed = true
    let words = try finalWords(through: window.count, reason: "pause")
    let heard = agreement.uncommitted(words)
    if !heard.isEmpty, heard.allSatisfy({ Self.isHum($0.text) }) {
      log("pause: only a hum, \(heard.map(\.text).joined(separator: " "))")
      return LiveCommit()
    }
    let (newly, all) = agreement.settle(words)
    log("commit[pause\(all ? "" : ", partly")] \(newly.map(\.text).joined(separator: " "))")
    pauseFlushed = all
    sinceLastPass = 0
    moveWindow()
    return typed(newly, heard: words, at: all ? .pause : .pass)
  }

  /// One last pass over `window[..<end]` that commits all its words after the committed ones,
  /// then drops that audio from the window.
  private mutating func lastPass(through end: Int, reason: String) throws -> LiveCommit {
    let words = try finalWords(through: end, reason: reason)
    let newly = agreement.flush(words)
    log("commit[\(reason)] \(newly.map(\.text).joined(separator: " "))")
    window.removeFirst(end)
    windowStart += end
    sinceLastPass = 0
    return typed(newly, heard: words, at: reason == "maxWindow" ? .pass : .end)
  }

  /// The words of a pass over `window[..<end]` whose words are all committed. When it hears
  /// nothing after the committed words and no earlier pass left pending words to fall back on, it
  /// runs once more on only the audio after the committed words: Parakeet can go blank for a whole
  /// window from one start, and hear the words from another.
  private func finalWords(through end: Int, reason: String) throws -> [LiveWord] {
    var words = try timedWords(from: 0, to: end, pad: true)
    if agreement.uncommitted(words).isEmpty, agreement.pending.isEmpty,
      let last = agreement.committed.last
    {
      let after = Int(last.end * 16_000) - windowStart
      if after > 0, end - after >= 8_000 {
        let from = quietestPoint(window, from: max(0, after - 12_000), to: after)
        words = try timedWords(from: from, to: end, pad: true)
        log("retry[\(reason)] from \(seconds(windowStart + from))s: \(words.map(\.text).joined(separator: " "))")
      }
    }
    return words
  }

  /// What a commit came from: a regular pass (or the window cap), a pause pass, or the segment's
  /// end or the stop.
  private enum CommitSource { case pass, pause, end }

  /// The text to type for `newly`. Punctuation held from a pause goes first when words follow it
  /// and `heard`, the pass that committed them, still writes it after the held word (its own
  /// marks, which heard what came next), and is dropped when that pass writes none. With no new
  /// words it waits, except at the segment's end or the stop, which type it. At a pause the last
  /// word's own trailing marks are held in turn.
  private mutating func typed(_ newly: [LiveWord], heard: [LiveWord], at kind: CommitSource)
    -> LiveCommit
  {
    var text = ""
    if let held, !newly.isEmpty || kind == .end {
      var marks = held.marks
      if !newly.isEmpty, let seen = agreement.rendering(of: held.word, in: heard) {
        marks = Self.trailingMarks(seen.text)
      }
      log(
        "held '\(held.marks)' after \(held.word.text): "
          + (marks.isEmpty ? "dropped" : "typed '\(marks)'"))
      self.held = nil
      if !marks.isEmpty {
        text += typing.text(for: [LiveWord(text: marks, start: held.word.end, end: held.word.end)])
      }
    }
    var words = newly
    if kind == .pause, let last = words.last {
      let text = last.text.trimmingCharacters(in: .whitespacesAndNewlines)
      let marks = Self.trailingMarks(text)
      if !marks.isEmpty, marks.count < text.count {
        held = (last, marks)
        words[words.count - 1] = LiveWord(
          text: String(text.dropLast(marks.count)), start: last.start, end: last.end)
      }
    }
    text += typing.text(for: words)
    return LiveCommit(words: newly, text: text)
  }

  /// Mm, Mm-hmm, Mm-mm, Hmm: letters m and h only.
  private static func isHum(_ word: String) -> Bool {
    let letters = word.lowercased().filter(\.isLetter)
    return letters.contains("m") && letters.allSatisfy { $0 == "m" || $0 == "h" }
  }

  private static func trailingMarks(_ word: String) -> String {
    let trimmed = word.trimmingCharacters(in: .whitespacesAndNewlines)
    return String(trimmed.reversed().prefix { ".,?!;:".contains($0) }.reversed())
  }

  /// Starts the window at least `leftContext` before the end of the committed words, at the
  /// quietest 100 ms of the 0.75 s before that point. Not at a gap between word times: those are
  /// off by up to ~0.3 s, and a window that starts mid-word comes back empty or invented.
  private mutating func moveWindow() {
    guard let last = agreement.committed.last else { return }
    let latest = Int((last.end - settings.leftContext) * 16_000) - windowStart
    let earliest = latest - 12_000
    guard earliest > 0, latest <= window.count else { return }
    let start = quietestPoint(window, from: earliest, to: latest)
    window.removeFirst(start)
    windowStart += start
  }

  /// Transcribes `window[from..<to]`, its words timed on the session's clock. `pad` zero-pads
  /// it to 1 s, for a last pass only: padding a regular pass makes TDT invent words.
  private func timedWords(from: Int, to: Int, pad: Bool = false) throws -> [LiveWord] {
    var samples = Array(window[from..<to])
    if pad, samples.count < 16_000 {
      samples += [Float](repeating: 0, count: 16_000 - samples.count)
    }
    let offset = Double(windowStart + from) / 16_000
    return try transcribe(samples).words.map {
      LiveWord(text: $0.text, start: $0.start + offset, end: $0.end + offset)
    }
  }

  private func seconds(_ samples: Int) -> String {
    String(format: "%.2f", Double(samples) / 16_000)
  }
}
