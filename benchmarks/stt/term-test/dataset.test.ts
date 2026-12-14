/**
 * The committed Term Test data, held to the rules the spec sets for it.
 *
 * Reads `benchmarks/term-test/v1/` (committed, unlike `benchmarks/datasets/`), so a bad
 * edit to a sentence or a term fails here rather than as a quietly wrong score.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  TERM_STRATA,
  TERM_TEST_VERSION,
  isUnseenTerm,
  loadTermTestDataset,
} from "./dataset";
import { OWN_PRODUCT_NAMES } from "./seen-unseen";

const dataset = loadTermTestDataset(TERM_TEST_VERSION);
const termNames = dataset.terms.terms.map((t) => t.term);

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

type Position = "start" | "middle" | "end";

/**
 * Every term occurrence in `text`, by the scorer's rules: NFC, `’` folded to `'`,
 * longest terms first with matched spans masked, exact casing, any whitespace run inside
 * a multi-word term, a non-letter/digit (or the text edge) on both sides, and an optional
 * `s` / `'s` before the right boundary.
 */
function findOccurrences(
  text: string,
  terms: readonly string[],
): { term: string; position: Position }[] {
  const normalized = text.normalize("NFC").replace(/’/g, "'");
  let masked = normalized;
  const found: { term: string; start: number; end: number }[] = [];
  for (const term of [...terms].sort((a, b) => b.length - a.length)) {
    const body = term
      .normalize("NFC")
      .split(/\s+/)
      .map(escapeRegExp)
      .join("\\s+");
    const re = new RegExp(
      `(?<![\\p{L}\\p{N}])${body}(?=(?:'s|s)?(?![\\p{L}\\p{N}]))`,
      "gu",
    );
    for (const m of [...masked.matchAll(re)]) {
      const start = m.index;
      const end = start + m[0].length;
      found.push({ term, start, end });
      masked =
        masked.slice(0, start) +
        "\u0000".repeat(end - start) +
        masked.slice(end);
    }
  }
  return found
    .sort((a, b) => a.start - b.start)
    .map(({ term, start, end }) => {
      const before = normalized.slice(0, start);
      const after = normalized.slice(end).replace(/^(?:'s|s)/, "");
      const position: Position = !/[\p{L}\p{N}]/u.test(before)
        ? "start"
        : !/[\p{L}\p{N}]/u.test(after)
          ? "end"
          : "middle";
      return { term, position };
    });
}

describe("committed Term Test data", () => {
  test("sentence ids are unique and numbered per language", () => {
    const ids = dataset.sentences.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const s of dataset.sentences) {
      expect(s.id).toMatch(new RegExp(`^${s.language}-\\d{3}$`));
    }
  });

  test("both languages have sentences, English the larger share", () => {
    const en = dataset.sentences.filter((s) => s.language === "en").length;
    const da = dataset.sentences.filter((s) => s.language === "da").length;
    expect(da).toBeGreaterThanOrEqual(40);
    expect(en).toBeGreaterThan(da);
  });

  test("every listed term occurs in the text, as often as listed", () => {
    for (const s of dataset.sentences) {
      for (const term of s.terms) expect(termNames).toContain(term);
      const found = findOccurrences(s.text, termNames).map((o) => o.term);
      expect({ id: s.id, terms: [...s.terms].sort() }).toEqual({
        id: s.id,
        terms: found.sort(),
      });
    }
  });

  test("every sentence holds at least one term", () => {
    for (const s of dataset.sentences) {
      expect({ id: s.id, count: s.terms.length > 0 }).toEqual({
        id: s.id,
        count: true,
      });
    }
  });

  test("every term is in at least 3 sentences and at least 2 positions", () => {
    const sentencesOf = new Map<string, Set<string>>();
    const positionsOf = new Map<string, Set<Position>>();
    for (const s of dataset.sentences) {
      for (const { term, position } of findOccurrences(s.text, termNames)) {
        sentencesOf.set(term, (sentencesOf.get(term) ?? new Set()).add(s.id));
        positionsOf.set(
          term,
          (positionsOf.get(term) ?? new Set()).add(position),
        );
      }
    }
    for (const term of termNames) {
      expect({
        term,
        sentences: Math.min(sentencesOf.get(term)?.size ?? 0, 3),
      }).toEqual({ term, sentences: 3 });
      expect({
        term,
        positions: Math.min(positionsOf.get(term)?.size ?? 0, 2),
      }).toEqual({ term, positions: 2 });
    }
  });

  test("sentences are dictation length and use no em or en dashes", () => {
    for (const s of dataset.sentences) {
      const words = s.text.trim().split(/\s+/).length;
      expect({ id: s.id, ok: words >= 8 && words <= 25 }).toEqual({
        id: s.id,
        ok: true,
      });
      expect(s.text).not.toMatch(/[–—]/);
      expect(s.text).toBe(s.text.normalize("NFC"));
    }
  });

  test("own product names are in the own stratum, spelled as the glossary spells them", () => {
    const own = dataset.terms.terms
      .filter((t) => t.stratum === "own")
      .map((t) => t.term);
    expect(own.sort()).toEqual([...OWN_PRODUCT_NAMES].sort());
    expect(termNames).not.toContain("CodicStack");
    expect(termNames).toContain("hviske");
    expect(termNames).toContain("ekko");
  });

  test("every stratum is used", () => {
    for (const stratum of TERM_STRATA) {
      expect(dataset.terms.terms.some((t) => t.stratum === stratum)).toBe(true);
    }
  });

  test("own product names are never Unseen", () => {
    for (const name of OWN_PRODUCT_NAMES) {
      expect(isUnseenTerm(dataset, name)).toBe(false);
    }
  });

  test("own-recording ids exist, in the right language, 18 each", () => {
    const byId = new Map(dataset.sentences.map((s) => [s.id, s]));
    for (const language of ["en", "da"] as const) {
      const ids = dataset.ownRecordings[language];
      expect(ids.length).toBe(18);
      expect(new Set(ids).size).toBe(ids.length);
      for (const id of ids) expect(byId.get(id)?.language).toBe(language);
    }
  });

  test("the audio lock is unpublished or pinned, and lists only known sentences", () => {
    const { audioLock } = dataset;
    expect(audioLock.hfRepo).toBe("emillykkegrann/codictate-term-test");
    if (audioLock.hfRevision === null) expect(audioLock.clips).toEqual([]);
    const ids = new Set(dataset.sentences.map((s) => s.id));
    for (const clip of audioLock.clips)
      expect(ids.has(clip.sentenceId)).toBe(true);
  });
});

describe("loadTermTestDataset refusals", () => {
  const root = mkdtempSync(join(tmpdir(), "term-test-dataset-"));
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  function writeVersion(name: string, files: Record<string, unknown>): string {
    const dir = join(root, name);
    mkdirSync(join(dir, "v1"), { recursive: true });
    const base: Record<string, unknown> = {
      "terms.json": {
        version: 1,
        seed: 1,
        unseenFraction: 0.25,
        terms: [{ term: "GitHub", stratum: "inner-caps" }],
        unseen: [],
      },
      "sentences.json": [
        {
          id: "en-001",
          language: "en",
          text: "Push it to GitHub.",
          terms: ["GitHub"],
        },
      ],
      "audio-lock.json": {
        hfRepo: "x/y",
        hfRevision: null,
        engine: "e",
        clips: [],
      },
      "own-recordings.json": { en: [], da: [] },
    };
    for (const [file, content] of Object.entries({ ...base, ...files })) {
      writeFileSync(join(dir, "v1", file), JSON.stringify(content));
    }
    return dir;
  }

  test("loads a well-formed version", () => {
    const loaded = loadTermTestDataset(1, writeVersion("ok", {}));
    expect(loaded.sentences.length).toBe(1);
    expect(loaded.audioLock.hfRevision).toBeNull();
  });

  test("refuses a missing version directory", () => {
    expect(() =>
      loadTermTestDataset(2, writeVersion("v2-missing", {})),
    ).toThrow(/v2 data directory is missing/);
  });

  test("refuses an unknown stratum", () => {
    const dir = writeVersion("bad-stratum", {
      "terms.json": {
        version: 1,
        seed: 1,
        unseenFraction: 0.25,
        terms: [{ term: "GitHub", stratum: "nope" }],
        unseen: [],
      },
    });
    expect(() => loadTermTestDataset(1, dir)).toThrow(/unknown stratum/);
  });

  test("refuses an Unseen term that is not a term", () => {
    const dir = writeVersion("bad-unseen", {
      "terms.json": {
        version: 1,
        seed: 1,
        unseenFraction: 0.25,
        terms: [{ term: "GitHub", stratum: "inner-caps" }],
        unseen: ["GitLab"],
      },
    });
    expect(() => loadTermTestDataset(1, dir)).toThrow(/not in terms/);
  });

  test("refuses duplicate sentence ids", () => {
    const s = {
      id: "en-001",
      language: "en",
      text: "GitHub.",
      terms: ["GitHub"],
    };
    const dir = writeVersion("dup", { "sentences.json": [s, s] });
    expect(() => loadTermTestDataset(1, dir)).toThrow(/listed twice/);
  });
});
