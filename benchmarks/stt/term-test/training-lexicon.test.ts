import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  DEFAULT_TERM_TEST_DIR,
  TERM_TEST_VERSION,
  loadTermTestDataset,
} from "./dataset";

// Codictator's synthetic training scripts draw terms from the Training Lexicon.
// These tests keep it from leaking a Term Test Unseen Term into training.

interface LexiconTerm {
  term: string;
  stratum: string;
}

const STRATA = new Set([
  "inner-caps",
  "lowercase-first",
  "all-caps",
  "misspelling",
  "multi-word",
  "capitalized",
  "punctuated",
  "danish-brand",
  "own",
]);

const lexicon = JSON.parse(
  readFileSync(
    join(DEFAULT_TERM_TEST_DIR, "training-lexicon", "v1.json"),
    "utf8",
  ),
) as { version: number; terms: LexiconTerm[] };
const { terms: termTest } = loadTermTestDataset(TERM_TEST_VERSION);

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function containsWord(haystack: string, needle: string): boolean {
  return new RegExp(`(?<!\\w)${escape(needle)}(?!\\w)`, "iu").test(haystack);
}

function overlaps(a: string, b: string): boolean {
  return (
    a.includes(b) || b.includes(a) || containsWord(a, b) || containsWord(b, a)
  );
}

describe("Training Lexicon v1", () => {
  test("is version 1 with known strata and no duplicates", () => {
    expect(lexicon.version).toBe(1);
    const names = lexicon.terms.map((t) => t.term);
    expect(new Set(names).size).toBe(names.length);
    for (const { term, stratum } of lexicon.terms) {
      expect(term.trim()).toBe(term);
      expect(term.normalize("NFC")).toBe(term);
      expect(STRATA.has(stratum)).toBe(true);
    }
  });

  test("never overlaps a Term Test Unseen Term", () => {
    const leaks = lexicon.terms.flatMap(({ term }) =>
      termTest.unseen
        .filter((unseen) => overlaps(term, unseen))
        .map((unseen) => `${term} ~ ${unseen}`),
    );
    expect(leaks).toEqual([]);
  });

  test("contains every Term Test Seen Term", () => {
    const names = new Set(lexicon.terms.map((t) => t.term));
    const unseen = new Set(termTest.unseen);
    const missing = termTest.terms
      .map((t) => t.term)
      .filter((term) => !unseen.has(term) && !names.has(term));
    expect(missing).toEqual([]);
  });

  test("overlap check catches substrings and whole words in either direction", () => {
    expect(overlaps("MySQL", "SQL")).toBe(true);
    expect(overlaps("Claude", "Claude Code")).toBe(true);
    expect(overlaps("aws lambda", "AWS")).toBe(true);
    expect(overlaps("Axios", "iOS")).toBe(false);
    expect(overlaps("GraphQL", "SQL")).toBe(false);
  });
});
