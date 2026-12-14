import { describe, expect, test } from "bun:test";
import { scoreTerms, splitBySeen } from "./term-accuracy";

function hitsOf(hypothesis: string, terms: string[]): [number, number] {
  const score = scoreTerms(hypothesis, terms);
  return [score.hits, score.occurrences];
}

describe("scoreTerms", () => {
  test("an exact spelling is a hit", () => {
    expect(hitsOf("I pushed the fix to GitHub today.", ["GitHub"])).toEqual([
      1, 1,
    ]);
  });

  test("wrong casing is a miss", () => {
    expect(hitsOf("I pushed the fix to Github today.", ["GitHub"])).toEqual([
      0, 1,
    ]);
    expect(hitsOf("Ask nvidia about it.", ["NVIDIA"])).toEqual([0, 1]);
    expect(hitsOf("Update to IOS 18.", ["iOS"])).toEqual([0, 1]);
  });

  test("a split or merged term is a miss", () => {
    expect(hitsOf("I emailed Open AI yesterday.", ["OpenAI"])).toEqual([0, 1]);
    expect(hitsOf("We use WisprFlow now.", ["Wispr Flow"])).toEqual([0, 1]);
  });

  test("a missing term is a miss", () => {
    expect(hitsOf("I emailed them yesterday.", ["OpenAI"])).toEqual([0, 1]);
  });

  test("a misspelling is a miss", () => {
    expect(hitsOf("Try Whisper Flow.", ["Wispr Flow"])).toEqual([0, 1]);
  });

  test("repeated terms count each occurrence, capped at what the reference holds", () => {
    expect(hitsOf("GitHub and GitHub.", ["GitHub", "GitHub"])).toEqual([2, 2]);
    expect(hitsOf("GitHub and Github.", ["GitHub", "GitHub"])).toEqual([1, 2]);
    expect(hitsOf("GitHub, GitHub, GitHub.", ["GitHub", "GitHub"])).toEqual([
      2, 2,
    ]);
  });

  test("punctuation and a possessive after the term still count", () => {
    expect(hitsOf("That is OpenAI's model.", ["OpenAI"])).toEqual([1, 1]);
    expect(
      hitsOf("We tried Whisper, then Parakeet.", ["Whisper", "Parakeet"]),
    ).toEqual([2, 2]);
    expect(hitsOf("(GitHub)", ["GitHub"])).toEqual([1, 1]);
  });

  test("a Danish genitive s counts", () => {
    expect(hitsOf("Jeg har læst GitHubs vilkår.", ["GitHub"])).toEqual([1, 1]);
  });

  test("the typographic apostrophe folds to a straight one", () => {
    expect(hitsOf("That is OpenAI’s model.", ["OpenAI"])).toEqual([1, 1]);
    expect(hitsOf("Order at McDonald’s.", ["McDonald's"])).toEqual([1, 1]);
  });

  test("letters or digits either side are not a boundary", () => {
    expect(hitsOf("That is MyGitHub.", ["GitHub"])).toEqual([0, 1]);
    expect(hitsOf("GitHubber is not it.", ["GitHub"])).toEqual([0, 1]);
    expect(hitsOf("AWS2 is not it.", ["AWS"])).toEqual([0, 1]);
    expect(hitsOf("Codiclensen", ["Codiclens"])).toEqual([0, 1]);
  });

  test("longer terms are matched first and mask the shorter ones inside them", () => {
    const score = scoreTerms("Wispr Flow is by Wispr.", [
      "Wispr Flow",
      "Wispr",
    ]);
    expect(score.perTerm).toEqual([
      { term: "Wispr Flow", expected: 1, found: 1, hits: 1 },
      { term: "Wispr", expected: 1, found: 1, hits: 1 },
    ]);
    // Without the masking, the "Wispr" inside "Wispr Flow" would cover a missing standalone Wispr.
    expect(hitsOf("Wispr Flow is by them.", ["Wispr Flow", "Wispr"])).toEqual([
      1, 2,
    ]);
  });

  test("text normalised differently still matches (NFC)", () => {
    const decomposed = "Jeg bruger Rejsekort og Möbler.";
    expect(hitsOf(decomposed, ["Möbler"])).toEqual([1, 1]);
    expect(hitsOf("Jeg bruger Möbler.", ["Möbler"])).toEqual([1, 1]);
  });

  test("any whitespace run inside a multi-word term counts as one space", () => {
    expect(
      hitsOf("Open Visual  Studio\tCode now.", ["Visual Studio Code"]),
    ).toEqual([1, 1]);
    expect(
      hitsOf("Open Visual Studio Code now.", ["Visual  Studio Code"]),
    ).toEqual([1, 1]);
  });

  test("an empty transcript scores zero hits", () => {
    expect(scoreTerms("", ["OpenAI", "GitHub"])).toEqual({
      occurrences: 2,
      hits: 0,
      perTerm: [
        { term: "OpenAI", expected: 1, found: 0, hits: 0 },
        { term: "GitHub", expected: 1, found: 0, hits: 0 },
      ],
    });
  });

  test("terms the reference does not hold are not penalised", () => {
    expect(hitsOf("GitHub and OpenAI and NVIDIA.", ["GitHub"])).toEqual([1, 1]);
  });

  test("a term with regex characters matches literally", () => {
    expect(hitsOf("Ask about e-Boks.", ["e-Boks"])).toEqual([1, 1]);
    expect(hitsOf("Write C++ code.", ["C++"])).toEqual([1, 1]);
    expect(hitsOf("Write Cxx code.", ["C++"])).toEqual([0, 1]);
  });

  test("no terms scores nothing", () => {
    expect(scoreTerms("anything", [])).toEqual({
      occurrences: 0,
      hits: 0,
      perTerm: [],
    });
  });
});

describe("splitBySeen", () => {
  test("sums hits and occurrences into all, Seen and Unseen", () => {
    const score = scoreTerms("GitHub and Open AI and NVIDIA and NVIDIA.", [
      "GitHub",
      "OpenAI",
      "NVIDIA",
      "NVIDIA",
    ]);
    const split = splitBySeen(
      score,
      (term) => term === "NVIDIA" || term === "OpenAI",
    );
    expect(split).toEqual({
      all: { occurrences: 4, hits: 3 },
      seen: { occurrences: 1, hits: 1 },
      unseen: { occurrences: 3, hits: 2 },
    });
  });
});
