import { describe, expect, test } from "bun:test";
import {
  TERM_TEST_VERSION,
  loadTermTestDataset,
  type TermTestTerm,
} from "./dataset";
import { OWN_PRODUCT_NAMES, drawUnseenTerms } from "./seen-unseen";

function stratum(
  name: TermTestTerm["stratum"],
  terms: string[],
): TermTestTerm[] {
  return terms.map((term) => ({ term, stratum: name }));
}

describe("drawUnseenTerms", () => {
  test("the committed Unseen list is the seeded draw", () => {
    const { terms } = loadTermTestDataset(TERM_TEST_VERSION);
    expect(terms.unseen).toEqual(
      drawUnseenTerms(terms.terms, terms.seed, terms.unseenFraction),
    );
  });

  test("is deterministic and independent of input order", () => {
    const terms = [
      ...stratum("inner-caps", [
        "A1",
        "A2",
        "A3",
        "A4",
        "A5",
        "A6",
        "A7",
        "A8",
      ]),
      ...stratum("all-caps", ["B1", "B2", "B3", "B4"]),
    ];
    const first = drawUnseenTerms(terms, 7, 0.25);
    expect(drawUnseenTerms(terms, 7, 0.25)).toEqual(first);
    expect(drawUnseenTerms([...terms].reverse(), 7, 0.25)).toEqual(first);
  });

  test("takes round(n * fraction) per stratum", () => {
    const terms = [
      ...stratum("inner-caps", [
        "A1",
        "A2",
        "A3",
        "A4",
        "A5",
        "A6",
        "A7",
        "A8",
      ]),
      ...stratum("all-caps", ["B1", "B2", "B3", "B4", "B5", "B6"]),
    ];
    const unseen = drawUnseenTerms(terms, 3, 0.25);
    expect(unseen.filter((t) => t.startsWith("A")).length).toBe(2);
    expect(unseen.filter((t) => t.startsWith("B")).length).toBe(2); // round(1.5)
  });

  test("draws at least one from a stratum of two or more, none from a stratum of one", () => {
    const terms = [
      ...stratum("misspelling", ["M1", "M2"]),
      ...stratum("capitalized", ["C1"]),
    ];
    const unseen = drawUnseenTerms(terms, 1, 0.1);
    expect(unseen.filter((t) => t.startsWith("M")).length).toBe(1);
    expect(unseen.filter((t) => t.startsWith("C")).length).toBe(0);
  });

  test("never draws forcedSeen terms, own names or the own stratum", () => {
    const terms: TermTestTerm[] = [
      { term: "Kept", stratum: "multi-word", forcedSeen: true },
      { term: "Other", stratum: "multi-word" },
      { term: "Codictate", stratum: "capitalized" },
      { term: "Plain", stratum: "capitalized" },
      ...stratum("own", ["Own1", "Own2", "Own3", "Own4"]),
    ];
    const unseen = drawUnseenTerms(terms, 5, 1);
    expect(unseen.sort()).toEqual(["Other", "Plain"]);
    for (const name of OWN_PRODUCT_NAMES) expect(unseen).not.toContain(name);
  });

  test("a different seed can draw a different list", () => {
    const terms = stratum(
      "inner-caps",
      Array.from({ length: 20 }, (_, i) => `T${i}`),
    );
    const draws = new Set(
      [1, 2, 3, 4, 5].map((seed) => drawUnseenTerms(terms, seed, 0.25).join()),
    );
    expect(draws.size).toBeGreaterThan(1);
  });

  test("refuses a fraction outside [0, 1]", () => {
    expect(() => drawUnseenTerms([], 1, 1.5)).toThrow(/within \[0, 1\]/);
  });
});
