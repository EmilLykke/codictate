import { describe, expect, test } from "bun:test";
import { alignWords, prf, punctuationCounts } from "./punctuation-f1";

describe("alignWords", () => {
  test("identical sequences pair index for index", () => {
    expect(alignWords(["a", "b"], ["a", "b"])).toEqual([
      { ref: 0, hyp: 0 },
      { ref: 1, hyp: 1 },
    ]);
  });

  test("insertions and deletions leave the other side null", () => {
    expect(alignWords(["a", "b", "c"], ["x", "a", "b"])).toEqual([
      { ref: null, hyp: 0 },
      { ref: 0, hyp: 1 },
      { ref: 1, hyp: 2 },
      { ref: 2, hyp: null },
    ]);
  });

  test("two substitutions win a tie with an insertion plus a deletion", () => {
    expect(alignWords(["a", "b", "c"], ["a", "x", "b"])).toEqual([
      { ref: 0, hyp: 0 },
      { ref: 1, hyp: 1 },
      { ref: 2, hyp: 2 },
    ]);
  });

  test("a tie prefers substitution over deletion and insertion", () => {
    expect(alignWords(["a"], ["b"])).toEqual([{ ref: 0, hyp: 0 }]);
  });

  test("empty sides", () => {
    expect(alignWords([], [])).toEqual([]);
    expect(alignWords(["a"], [])).toEqual([{ ref: 0, hyp: null }]);
    expect(alignWords([], ["a"])).toEqual([{ ref: null, hyp: 0 }]);
  });
});

describe("punctuationCounts", () => {
  test("perfect punctuation is all true positives", () => {
    expect(
      punctuationCounts(
        "Hi Anna, are you free? Great.",
        "hi anna, are you free? great.",
      ),
    ).toEqual({ tp: 3, fp: 0, fn: 0 });
  });

  test("a missing comma is a false negative", () => {
    expect(punctuationCounts("Hi Anna, see you.", "Hi Anna see you.")).toEqual({
      tp: 1,
      fp: 0,
      fn: 1,
    });
  });

  test("an extra period is a false positive", () => {
    expect(punctuationCounts("Send it today.", "Send it. today.")).toEqual({
      tp: 1,
      fp: 1,
      fn: 0,
    });
  });

  test("a different mark is both a false positive and a false negative", () => {
    expect(punctuationCounts("Is it done?", "Is it done.")).toEqual({
      tp: 0,
      fp: 1,
      fn: 1,
    });
  });

  test("a punctuation-only token belongs to the word before it", () => {
    expect(
      punctuationCounts("Hi Anna, see you.", "Hi Anna , see you ."),
    ).toEqual({
      tp: 2,
      fp: 0,
      fn: 0,
    });
  });

  test("other marks are ignored and the last sentence mark wins", () => {
    expect(punctuationCounts('She said "done."', "She said done.")).toEqual({
      tp: 1,
      fp: 0,
      fn: 0,
    });
    expect(punctuationCounts("Note: call me.", "Note call me.")).toEqual({
      tp: 1,
      fp: 0,
      fn: 0,
    });
  });

  test("alignment carries across inserted and deleted words", () => {
    // "really" inserted and "today" deleted; the marks on "Anna" and "please" still line up.
    expect(
      punctuationCounts(
        "Hi Anna, send it today please.",
        "Hi Anna, really send it please.",
      ),
    ).toEqual({ tp: 2, fp: 0, fn: 0 });
  });

  test("a substituted word's mark is not counted", () => {
    expect(punctuationCounts("Hi Anna, bye.", "Hi Hannah bye.")).toEqual({
      tp: 1,
      fp: 0,
      fn: 0,
    });
  });

  test("marks on deleted or inserted words are not counted", () => {
    expect(punctuationCounts("Yes, fine.", "fine.")).toEqual({
      tp: 1,
      fp: 0,
      fn: 0,
    });
    expect(punctuationCounts("fine.", "Yes, fine.")).toEqual({
      tp: 1,
      fp: 0,
      fn: 0,
    });
  });

  test("empty texts count nothing", () => {
    expect(punctuationCounts("", "")).toEqual({ tp: 0, fp: 0, fn: 0 });
    expect(punctuationCounts("Hello there.", "")).toEqual({
      tp: 0,
      fp: 0,
      fn: 0,
    });
  });
});

describe("prf", () => {
  test("micro precision, recall and F1", () => {
    expect(prf({ tp: 3, fp: 1, fn: 2 })).toEqual({
      precision: 0.75,
      recall: 0.6,
      f1: 6 / 9,
    });
  });

  test("a reference without punctuation leaves recall undefined", () => {
    const counts = punctuationCounts("send it today", "send it today.");
    expect(counts).toEqual({ tp: 0, fp: 1, fn: 0 });
    expect(prf(counts)).toEqual({ precision: 0, recall: null, f1: 0 });
  });

  test("a transcript without punctuation leaves precision undefined", () => {
    const counts = punctuationCounts("Send it today.", "send it today");
    expect(counts).toEqual({ tp: 0, fp: 0, fn: 1 });
    expect(prf(counts)).toEqual({ precision: null, recall: 0, f1: 0 });
  });

  test("no marks on either side leaves everything undefined", () => {
    expect(prf(punctuationCounts("send it today", "send it today"))).toEqual({
      precision: null,
      recall: null,
      f1: null,
    });
  });
});
