import { describe, expect, test } from "bun:test";
import {
  clusterBootstrapCI,
  mulberry32,
  pairedBootstrapDifference,
} from "./bootstrap";

interface Clip {
  sentenceId: string;
  language: string;
  hits: number;
  occurrences: number;
}

function accuracy(clips: Clip[]): number | null {
  let hits = 0;
  let occurrences = 0;
  for (const c of clips) {
    hits += c.hits;
    occurrences += c.occurrences;
  }
  return occurrences === 0 ? null : hits / occurrences;
}

function clips(): Clip[] {
  const out: Clip[] = [];
  for (let i = 0; i < 30; i++) {
    const language = i < 20 ? "en" : "da";
    const sentenceId = `${language}-${String(i).padStart(3, "0")}`;
    out.push({
      sentenceId,
      language,
      hits: i % 3 === 0 ? 0 : 2,
      occurrences: 2,
    });
    out.push({
      sentenceId,
      language,
      hits: i % 4 === 0 ? 1 : 2,
      occurrences: 2,
    });
  }
  return out;
}

const bySentence = (c: Clip) => c.sentenceId;
const byLanguage = (c: Clip) => c.language;

describe("mulberry32", () => {
  test("is deterministic per seed and stays in [0, 1)", () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    const c = mulberry32(43);
    const xs = Array.from({ length: 1000 }, () => a());
    expect(Array.from({ length: 1000 }, () => b())).toEqual(xs);
    expect(Array.from({ length: 1000 }, () => c())).not.toEqual(xs);
    for (const x of xs) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });
});

describe("clusterBootstrapCI", () => {
  test("is deterministic for a seed, and independent of item order", () => {
    const items = clips();
    const first = clusterBootstrapCI(items, bySentence, byLanguage, accuracy, {
      seed: 7,
      replicates: 2000,
    });
    const again = clusterBootstrapCI(
      [...items].reverse(),
      bySentence,
      byLanguage,
      accuracy,
      {
        seed: 7,
        replicates: 2000,
      },
    );
    expect(again).toEqual(first);
    const otherSeed = clusterBootstrapCI(
      items,
      bySentence,
      byLanguage,
      accuracy,
      {
        seed: 8,
        replicates: 2000,
      },
    );
    expect(otherSeed.estimate).toBe(first.estimate);
    expect(otherSeed.low === first.low && otherSeed.high === first.high).toBe(
      false,
    );
  });

  test("the interval contains the estimate and is a real interval", () => {
    const ci = clusterBootstrapCI(clips(), bySentence, byLanguage, accuracy, {
      seed: 1,
    });
    expect(ci.estimate).toBeCloseTo(accuracy(clips())!, 12);
    expect(ci.low!).toBeLessThan(ci.estimate!);
    expect(ci.high!).toBeGreaterThan(ci.estimate!);
    expect(ci.low!).toBeGreaterThanOrEqual(0);
    expect(ci.high!).toBeLessThanOrEqual(1);
  });

  test("a single cluster gives a zero-width interval at the estimate", () => {
    const items = clips().filter((c) => c.sentenceId === "en-001");
    const ci = clusterBootstrapCI(items, bySentence, byLanguage, accuracy, {
      seed: 3,
    });
    expect(ci).toEqual({ estimate: 1, low: 1, high: 1 });
  });

  test("resampling keeps each stratum's cluster count", () => {
    const sizes = new Set<string>();
    clusterBootstrapCI(
      clips(),
      bySentence,
      byLanguage,
      (sample) => {
        const en = sample.filter((c) => c.language === "en").length;
        const da = sample.filter((c) => c.language === "da").length;
        sizes.add(`${en}/${da}`);
        return 0;
      },
      { seed: 5, replicates: 200 },
    );
    // Every cluster holds two clips: 20 en clusters and 10 da clusters drawn each time.
    expect([...sizes]).toEqual(["40/20"]);
  });

  test("an undefined statistic gives nulls", () => {
    const ci = clusterBootstrapCI(
      [] as Clip[],
      bySentence,
      byLanguage,
      accuracy,
      {
        seed: 1,
        replicates: 10,
      },
    );
    expect(ci).toEqual({ estimate: null, low: null, high: null });
  });

  test("a narrower level gives a narrower interval", () => {
    const wide = clusterBootstrapCI(clips(), bySentence, byLanguage, accuracy, {
      seed: 2,
      replicates: 2000,
    });
    const narrow = clusterBootstrapCI(
      clips(),
      bySentence,
      byLanguage,
      accuracy,
      {
        seed: 2,
        replicates: 2000,
        level: 0.5,
      },
    );
    expect(narrow.low!).toBeGreaterThanOrEqual(wide.low!);
    expect(narrow.high!).toBeLessThanOrEqual(wide.high!);
  });
});

describe("pairedBootstrapDifference", () => {
  test("identical sides give zero with a zero-width interval", () => {
    const pairs = clips().map((c) => ({
      a: c,
      b: c,
      cluster: c.sentenceId,
      stratum: c.language,
    }));
    expect(
      pairedBootstrapDifference(pairs, accuracy, { seed: 9, replicates: 500 }),
    ).toEqual({
      estimate: 0,
      low: 0,
      high: 0,
    });
  });

  test("a side that is better on every clip has an interval above zero", () => {
    const pairs = clips().map((c) => ({
      a: { ...c, hits: c.occurrences },
      b: { ...c, hits: Math.min(c.hits, c.occurrences - 1) },
      cluster: c.sentenceId,
      stratum: c.language,
    }));
    const diff = pairedBootstrapDifference(pairs, accuracy, {
      seed: 9,
      replicates: 2000,
    });
    const expected =
      accuracy(pairs.map((p) => p.a))! - accuracy(pairs.map((p) => p.b))!;
    expect(diff.estimate).toBeCloseTo(expected, 12);
    expect(diff.low!).toBeGreaterThan(0);
    expect(diff.high!).toBeGreaterThanOrEqual(diff.estimate!);
  });

  test("the difference is a minus b", () => {
    const pairs = [
      {
        a: { sentenceId: "s", language: "en", hits: 0, occurrences: 2 },
        b: { sentenceId: "s", language: "en", hits: 2, occurrences: 2 },
        cluster: "s",
        stratum: "en",
      },
    ];
    expect(
      pairedBootstrapDifference(pairs, accuracy, { seed: 1, replicates: 10 }),
    ).toEqual({
      estimate: -1,
      low: -1,
      high: -1,
    });
  });
});
