/**
 * The Term Test's committed data: terms, sentences, the TTS audio lock and the reading
 * list for the maintainer's own recordings.
 *
 * Lives in `benchmarks/term-test/v<version>/` rather than under `benchmarks/datasets/`,
 * which is git-ignored. Only the audio is downloaded; everything a score depends on is
 * committed, so a result can always be recomputed from its hypotheses.
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** The dataset version a run uses unless told otherwise. Bump it on any content change. */
export const TERM_TEST_VERSION = 1;

/** Where the versioned data directories live: `benchmarks/term-test/`. */
export const DEFAULT_TERM_TEST_DIR = join(import.meta.dir, "../../term-test");

export const TERM_TEST_LANGUAGES = ["en", "da"] as const;
export type TermTestLanguage = (typeof TERM_TEST_LANGUAGES)[number];

export function isTermTestLanguage(value: string): value is TermTestLanguage {
  return (TERM_TEST_LANGUAGES as readonly string[]).includes(value);
}

/**
 * The term strata, in the fixed order the Unseen draw walks them. The order is part of
 * the draw (each stratum's shuffle seed is `seed + index`), so append, never reorder.
 */
export const TERM_STRATA = [
  "inner-caps",
  "lowercase-first",
  "all-caps",
  "misspelling",
  "multi-word",
  "capitalized",
  "danish-brand",
  "own",
] as const;
export type TermStratum = (typeof TERM_STRATA)[number];

export interface TermTestTerm {
  /** Exact official spelling and casing: what a hit must reproduce. */
  term: string;
  stratum: TermStratum;
  /** Never drawn as Unseen, e.g. a term contained in another term of the list. */
  forcedSeen?: boolean;
}

export interface TermTestTerms {
  version: number;
  /** Seed of the committed Unseen draw. */
  seed: number;
  unseenFraction: number;
  terms: TermTestTerm[];
  /** The committed draw: `drawUnseenTerms(terms, seed, unseenFraction)`. */
  unseen: string[];
}

export interface TermTestSentence {
  /** `<language>-<NNN>`, e.g. `en-001`. Also the audio file's stem. */
  id: string;
  language: TermTestLanguage;
  /** The reference transcript, with casing and punctuation. */
  text: string;
  /** One entry per term occurrence in `text`, exact spelling, in text order. */
  terms: string[];
}

export interface TermTestAudioClip {
  sentenceId: string;
  language: TermTestLanguage;
  /** Path relative to `benchmarks/datasets/`, e.g. `termtest/v1/en/en-001.wav`. */
  path: string;
  sha256: string;
  voice: string;
  seed: number;
}

export interface TermTestAudioLock {
  /** Hugging Face dataset repo, e.g. `emillykkegrann/codictate-term-test`. */
  hfRepo: string;
  /** Pinned commit of `hfRepo`; null until the audio is published. */
  hfRevision: string | null;
  engine: string;
  clips: TermTestAudioClip[];
}

/** Sentence ids the maintainer records himself, per language. Either list may be empty. */
export interface TermTestOwnRecordings {
  en: string[];
  da: string[];
}

export interface TermTestDataset {
  version: number;
  /** The `v<version>` directory the data was read from. */
  dir: string;
  terms: TermTestTerms;
  /** The Unseen Terms: the same list as `terms.unseen`, lifted for scorers. */
  unseen: string[];
  sentences: TermTestSentence[];
  audioLock: TermTestAudioLock;
  ownRecordings: TermTestOwnRecordings;
}

/** The `v<version>` data directory under `termTestDir`. */
export function termTestVersionDir(
  version: number,
  termTestDir: string = DEFAULT_TERM_TEST_DIR,
): string {
  return join(termTestDir, `v${version}`);
}

function readJson(path: string): unknown {
  if (!existsSync(path)) {
    throw new Error(`Term Test data file is missing: ${path}`);
  }
  try {
    return JSON.parse(readFileSync(path, "utf-8"));
  } catch (error) {
    throw new Error(`Term Test data file is not valid JSON: ${path}`, {
      cause: error,
    });
  }
}

function fail(file: string, message: string): never {
  throw new Error(`Term Test ${file}: ${message}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === "string");
}

function parseTerms(raw: unknown, version: number): TermTestTerms {
  const file = "terms.json";
  if (!isRecord(raw)) fail(file, "expected an object");
  if (raw.version !== version) {
    fail(file, `version is ${String(raw.version)}, expected ${version}`);
  }
  if (typeof raw.seed !== "number") fail(file, "seed must be a number");
  if (typeof raw.unseenFraction !== "number") {
    fail(file, "unseenFraction must be a number");
  }
  if (!Array.isArray(raw.terms)) fail(file, "terms must be an array");
  if (!isStringArray(raw.unseen)) fail(file, "unseen must be a string array");
  const terms = raw.terms.map((t, i): TermTestTerm => {
    if (!isRecord(t) || typeof t.term !== "string" || t.term.trim() === "") {
      fail(file, `terms[${i}] needs a non-empty term`);
    }
    if (!(TERM_STRATA as readonly unknown[]).includes(t.stratum)) {
      fail(
        file,
        `terms[${i}] (${t.term}) has unknown stratum ${String(t.stratum)}`,
      );
    }
    if (t.forcedSeen !== undefined && typeof t.forcedSeen !== "boolean") {
      fail(file, `terms[${i}] (${t.term}) forcedSeen must be a boolean`);
    }
    return {
      term: t.term,
      stratum: t.stratum as TermStratum,
      ...(t.forcedSeen === undefined ? {} : { forcedSeen: t.forcedSeen }),
    };
  });
  const names = new Set<string>();
  for (const { term } of terms) {
    if (names.has(term)) fail(file, `term "${term}" is listed twice`);
    names.add(term);
  }
  for (const term of raw.unseen) {
    if (!names.has(term)) fail(file, `unseen term "${term}" is not in terms`);
  }
  return {
    version,
    seed: raw.seed,
    unseenFraction: raw.unseenFraction,
    terms,
    unseen: raw.unseen,
  };
}

function parseSentences(raw: unknown): TermTestSentence[] {
  const file = "sentences.json";
  if (!Array.isArray(raw)) fail(file, "expected an array");
  const ids = new Set<string>();
  return raw.map((s, i): TermTestSentence => {
    if (
      !isRecord(s) ||
      typeof s.id !== "string" ||
      typeof s.text !== "string"
    ) {
      fail(file, `entry ${i} needs a string id and text`);
    }
    if (typeof s.language !== "string" || !isTermTestLanguage(s.language)) {
      fail(file, `${s.id} has unknown language ${String(s.language)}`);
    }
    if (!s.id.startsWith(`${s.language}-`)) {
      fail(file, `${s.id} does not start with its language "${s.language}-"`);
    }
    if (!isStringArray(s.terms))
      fail(file, `${s.id} terms must be a string array`);
    if (ids.has(s.id)) fail(file, `sentence id ${s.id} is listed twice`);
    ids.add(s.id);
    return { id: s.id, language: s.language, text: s.text, terms: s.terms };
  });
}

function parseAudioLock(raw: unknown): TermTestAudioLock {
  const file = "audio-lock.json";
  if (!isRecord(raw)) fail(file, "expected an object");
  if (typeof raw.hfRepo !== "string") fail(file, "hfRepo must be a string");
  if (raw.hfRevision !== null && typeof raw.hfRevision !== "string") {
    fail(file, "hfRevision must be a string or null");
  }
  if (typeof raw.engine !== "string") fail(file, "engine must be a string");
  if (!Array.isArray(raw.clips)) fail(file, "clips must be an array");
  const clips = raw.clips.map((c, i): TermTestAudioClip => {
    if (
      !isRecord(c) ||
      typeof c.sentenceId !== "string" ||
      typeof c.language !== "string" ||
      !isTermTestLanguage(c.language) ||
      typeof c.path !== "string" ||
      typeof c.sha256 !== "string" ||
      typeof c.voice !== "string" ||
      typeof c.seed !== "number"
    ) {
      fail(
        file,
        `clips[${i}] needs sentenceId, language (en|da), path, sha256, voice and a numeric seed`,
      );
    }
    return {
      sentenceId: c.sentenceId,
      language: c.language,
      path: c.path,
      sha256: c.sha256,
      voice: c.voice,
      seed: c.seed,
    };
  });
  return {
    hfRepo: raw.hfRepo,
    hfRevision: raw.hfRevision,
    engine: raw.engine,
    clips,
  };
}

function parseOwnRecordings(raw: unknown): TermTestOwnRecordings {
  const file = "own-recordings.json";
  if (!isRecord(raw) || !isStringArray(raw.en) || !isStringArray(raw.da)) {
    fail(file, "expected {en: string[], da: string[]}");
  }
  return { en: raw.en, da: raw.da };
}

/**
 * Read and shape-check one version of the Term Test data.
 *
 * Throws, naming the file, on anything malformed: a run must not start on data it would
 * score wrongly. Content rules (every term in three sentences, the committed Unseen draw
 * matching a redraw) are asserted by the tests, not here.
 */
export function loadTermTestDataset(
  version: number = TERM_TEST_VERSION,
  termTestDir: string = DEFAULT_TERM_TEST_DIR,
): TermTestDataset {
  const dir = termTestVersionDir(version, termTestDir);
  if (!existsSync(dir)) {
    throw new Error(`Term Test v${version} data directory is missing: ${dir}`);
  }
  const terms = parseTerms(readJson(join(dir, "terms.json")), version);
  return {
    version,
    dir,
    terms,
    unseen: [...terms.unseen],
    sentences: parseSentences(readJson(join(dir, "sentences.json"))),
    audioLock: parseAudioLock(readJson(join(dir, "audio-lock.json"))),
    ownRecordings: parseOwnRecordings(
      readJson(join(dir, "own-recordings.json")),
    ),
  };
}

/** Whether `term` is an Unseen Term in this dataset. */
export function isUnseenTerm(dataset: TermTestDataset, term: string): boolean {
  return dataset.unseen.includes(term);
}
