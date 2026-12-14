/**
 * Ordered manifests for the Term Test's pools.
 *
 * Four pools per version: the TTS audio per language (`en-v1`, `da-v1`) and the
 * maintainer's own recordings per language (`en-v1-own`, `da-v1-own`). Each is its own
 * dataset key with its own seeded order, warmups and sample cursor, exactly like a FLEURS
 * locale, so the existing cursor machinery needs nothing new.
 *
 * Identity is the clipId (the wav's path relative to `benchmarks/datasets/`), and the
 * legacy `id` the v1 manifest fingerprint is taken over is set to that same clipId. The
 * version is in the path, so a version bump changes every clipId and the fingerprint.
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  assertUniqueClipIds,
  clipIdFromRelativeAudioPath,
} from "../../contract";
import {
  hydrateDurations,
  seededShuffle,
  type ManifestEntry,
} from "../../scripts/build-manifests";
import {
  TERM_TEST_LANGUAGES,
  loadTermTestDataset,
  type TermTestDataset,
  type TermTestLanguage,
} from "./dataset";

/** The corpus name: the first segment of a TTS clipId, and of `termtest/<key>` datasetIds. */
export const TERM_TEST_CORPUS = "termtest";

/** The seed every Term Test pool is ordered with, as for FLEURS and LibriSpeech. */
const TERM_TEST_SHUFFLE_SEED = 42;

const OWN_SUFFIX = "-own";

/** Every dataset key of a version: `en-v1`, `da-v1`, `en-v1-own`, `da-v1-own`. */
export function termTestDatasetKeys(version: number): string[] {
  return [
    ...TERM_TEST_LANGUAGES.map((lang) => `${lang}-v${version}`),
    ...TERM_TEST_LANGUAGES.map((lang) => `${lang}-v${version}${OWN_SUFFIX}`),
  ];
}

const DATASET_KEY_RE = /^(en|da)-v(\d+)(-own)?$/;

function parseDatasetKey(key: string): {
  language: TermTestLanguage;
  version: number;
  own: boolean;
} {
  const match = DATASET_KEY_RE.exec(key);
  if (!match) {
    throw new Error(
      `"${key}" is not a Term Test dataset key (expected <en|da>-v<N>[-own]).`,
    );
  }
  return {
    language: match[1] as TermTestLanguage,
    version: Number(match[2]),
    own: match[3] !== undefined,
  };
}

/** The language of a Term Test dataset key. Throws on anything else. */
export function termTestLanguageOf(key: string): TermTestLanguage {
  return parseDatasetKey(key).language;
}

/** Whether a Term Test dataset key is one of the maintainer's own-recording pools. */
export function isOwnRecordingsKey(key: string): boolean {
  return parseDatasetKey(key).own;
}

/**
 * The clipId of one Term Test clip: `termtest/v1/en/en-001.wav`, or
 * `local/termtest/v1/en/en-001.wav` for an own recording.
 */
export function termTestClipId(
  version: number,
  language: TermTestLanguage,
  sentenceId: string,
  own = false,
): string {
  const prefix = own ? `local/${TERM_TEST_CORPUS}` : TERM_TEST_CORPUS;
  return clipIdFromRelativeAudioPath(
    `${prefix}/v${version}/${language}/${sentenceId}.wav`,
  );
}

export interface TermTestManifestOptions {
  version: number;
  languages: readonly TermTestLanguage[];
  /** Default true. False leaves `audioDurationSec` at 0 and reads no audio. */
  withDurations?: boolean;
  /** Default false. True checks every TTS wav's sha256 against `audio-lock.json`. */
  verifyHashes?: boolean;
}

/**
 * The complete ordered manifest of every Term Test pool present on disk, keyed by
 * dataset key.
 *
 * A pool whose files are all absent is skipped (the own recordings are private and the
 * TTS audio may not be downloaded). A pool with only some files present is refused: its
 * order and fingerprint would silently differ from the complete pool's, and every cursor
 * offset recorded against it would point into the wrong list.
 */
export function buildTermTestManifests(
  datasetsDir: string,
  termTestDir: string,
  options: TermTestManifestOptions,
): Record<string, ManifestEntry[]> {
  const { version, languages } = options;
  const dataset = loadTermTestDataset(version, termTestDir);
  const result: Record<string, ManifestEntry[]> = {};

  for (const language of languages) {
    const ttsIds = dataset.sentences
      .filter((s) => s.language === language)
      .map((s) => s.id);
    const tts = buildPool(
      dataset,
      datasetsDir,
      language,
      ttsIds,
      false,
      options,
    );
    if (tts) result[`${language}-v${version}`] = tts;

    const own = buildPool(
      dataset,
      datasetsDir,
      language,
      dataset.ownRecordings[language],
      true,
      options,
    );
    if (own) result[`${language}-v${version}${OWN_SUFFIX}`] = own;
  }
  return result;
}

function buildPool(
  dataset: TermTestDataset,
  datasetsDir: string,
  language: TermTestLanguage,
  sentenceIds: readonly string[],
  own: boolean,
  options: TermTestManifestOptions,
): ManifestEntry[] | null {
  const { version } = dataset;
  const key = `${language}-v${version}${own ? OWN_SUFFIX : ""}`;
  if (sentenceIds.length === 0) return null;

  const byId = new Map(dataset.sentences.map((s) => [s.id, s]));
  const entries: ManifestEntry[] = [];
  const missing: string[] = [];
  for (const sentenceId of [...sentenceIds].sort()) {
    const sentence = byId.get(sentenceId);
    if (!sentence || sentence.language !== language) {
      throw new Error(
        `Term Test ${key}: "${sentenceId}" is not a ${language} sentence of v${version}.`,
      );
    }
    const clipId = termTestClipId(version, language, sentenceId, own);
    const audioPath = join(datasetsDir, clipId);
    if (!existsSync(audioPath)) {
      missing.push(audioPath);
      continue;
    }
    entries.push({
      // The v1 fingerprint is taken over `id`; for the Term Test it is the clipId.
      id: clipId,
      clipId,
      sentenceId,
      audioPath,
      transcript: sentence.text,
      rawTranscript: sentence.text,
      language,
      audioDurationSec: 0,
    });
  }

  if (entries.length === 0) {
    if (!own)
      console.log(`[manifest] Term Test ${key}: audio not found, skipped`);
    return null;
  }
  if (missing.length > 0) {
    throw new Error(
      `Term Test ${key} is incomplete: ${entries.length} of ${sentenceIds.length} clips ` +
        `are on disk. A partial pool orders and fingerprints differently from the full ` +
        `one, so it is refused. Missing:\n  ${missing.join("\n  ")}`,
    );
  }

  if (options.verifyHashes && !own) verifyAgainstLock(dataset, key, entries);

  const ordered = seededShuffle(entries, TERM_TEST_SHUFFLE_SEED);
  assertUniqueClipIds(
    ordered.map((entry) => entry.clipId),
    `Term Test ${key} manifest`,
  );
  console.log(`[manifest] Term Test ${key}: ${ordered.length} clips`);
  return (options.withDurations ?? true) ? hydrateDurations(ordered) : ordered;
}

function verifyAgainstLock(
  dataset: TermTestDataset,
  key: string,
  entries: readonly ManifestEntry[],
): void {
  const lock = new Map(
    dataset.audioLock.clips.map((c) => [`${c.language}/${c.sentenceId}`, c]),
  );
  for (const entry of entries) {
    const clip = lock.get(`${entry.language}/${entry.sentenceId}`);
    if (!clip) {
      throw new Error(
        `Term Test ${key}: ${entry.clipId} has no entry in audio-lock.json, so its ` +
          `audio cannot be verified.`,
      );
    }
    const actual = sha256File(entry.audioPath);
    if (actual !== clip.sha256) {
      throw new Error(
        `Term Test ${key}: ${entry.clipId} does not match audio-lock.json ` +
          `(sha256 ${actual}, locked ${clip.sha256}). Re-download it with ` +
          `bun benchmarks/scripts/download-term-test.ts.`,
      );
    }
  }
}

export function sha256File(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}
