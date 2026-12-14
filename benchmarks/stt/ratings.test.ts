/**
 * The model picker's ratings: which Harness each Speech Model is rated from, when the
 * generator refuses, and that the committed file is exactly what it writes.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  RETIRED_HARNESS_LABELS,
  deriveModelRatings,
  renderModelRatingsFile,
} from "./ratings";
import type { ModelDatasetResult } from "./runner";

const ROOT = join(import.meta.dir, "../..");

/** An archived-shape leaf: a rate, a denominator and the legacy speed sums. */
function leaf(wer: number, wallSec: number): ModelDatasetResult {
  return {
    wer,
    referenceWords: 1000,
    meanRTF: wallSec / 100,
    peakRSS_MB: null,
    utteranceCount: 50,
    failures: 0,
    totalAudioSec: 100,
    totalWallSec: wallSec,
  };
}

describe("deriveModelRatings", () => {
  test("a Speech Model measured only under a retired Harness is rated from its archive", () => {
    expect(RETIRED_HARNESS_LABELS).toEqual(["whisper-cli"]);
    const derived = deriveModelRatings(
      {
        librispeech: {
          "test-clean": {
            crispasr: { "large-v3": leaf(0.02, 10) },
            "whisper-cli": { "large-v3": leaf(0.3, 30), tiny: leaf(0.1, 5) },
          },
        },
      },
      { catalogIds: ["large-v3", "tiny"] },
    );
    if (!derived.ok) throw new Error(derived.problems.join("; "));

    // tiny has no crispasr leaf, so it comes from whisper-cli and says so.
    expect(derived.ratedFromRetiredHarness).toEqual({ tiny: "whisper-cli" });
    // large-v3 has both and is rated from crispasr alone: 100 ms/s and 98% accurate,
    // not a blend with the slower, worse whisper-cli leaf beside it.
    expect(derived.ratings["large-v3"]).toEqual({
      speed: 7,
      accuracy: 10,
      languages: 10,
    });
    expect(derived.ratings.tiny).toEqual({
      speed: 9,
      accuracy: 9,
      languages: 10,
    });
  });

  test("a catalog Speech Model measured nowhere is refused, not dropped", () => {
    const derived = deriveModelRatings(
      {
        librispeech: {
          "test-clean": { crispasr: { "large-v3": leaf(0.02, 10) } },
        },
      },
      { catalogIds: ["large-v3", "medium"] },
    );
    expect(derived.ok).toBe(false);
    if (derived.ok) return;
    expect(derived.problems.join("\n")).toContain(
      "measured under no Harness: medium",
    );
  });

  test("a runnable candidate Harness never leaks into the ratings", () => {
    const derived = deriveModelRatings(
      {
        librispeech: {
          "test-clean": {
            crispasr: { "large-v3": leaf(0.02, 10) },
            "parakeet-cli": { medium: leaf(0.05, 10) },
          },
        },
      },
      { catalogIds: ["large-v3", "medium"] },
    );
    expect(derived.ok).toBe(false);
    if (derived.ok) return;
    expect(derived.problems.join("\n")).toContain("medium (parakeet-cli)");
  });

  test("a termTest block is ignored: the Term Test never moves a rating", () => {
    // Only LibriSpeech and FLEURS describe what users get. A Term Test leaf, even one that
    // reached a result file by mistake, must change nothing in the model picker.
    const base = {
      librispeech: {
        "test-clean": { crispasr: { "large-v3": leaf(0.02, 10) } },
      },
    };
    const withTermTest = {
      ...base,
      termTest: {
        "en-v1": { crispasr: { "large-v3": leaf(0.9, 1000) } },
      },
    };
    const plain = deriveModelRatings(base, { catalogIds: ["large-v3"] });
    const derived = deriveModelRatings(withTermTest, {
      catalogIds: ["large-v3"],
    });
    if (!plain.ok || !derived.ok) throw new Error("ratings refused");
    expect(derived.ratings).toEqual(plain.ratings);
  });

  test("a key that is not a Model ID is refused", () => {
    const derived = deriveModelRatings(
      {
        librispeech: {
          "test-clean": { crispasr: { "not-a-model": leaf(0.1, 10) } },
        },
      },
      { catalogIds: [] },
    );
    expect(derived.ok).toBe(false);
  });
});

describe("the committed ratings file", () => {
  test("is exactly what the generator writes from the committed aggregate", async () => {
    // The generator rewrites the whole file, so a row pasted or edited by hand shows up
    // here as a failure rather than being overwritten silently at the next publish.
    // After a new `--aggregate`, run `bun benchmarks/stt/generate-ratings.ts` and commit
    // both files together.
    const data = JSON.parse(
      readFileSync(join(ROOT, "benchmarks/results/stt.json"), "utf8"),
    );
    const derived = deriveModelRatings(data);
    if (!derived.ok) throw new Error(derived.problems.join("; "));
    expect(
      readFileSync(join(ROOT, "src/shared/model-ratings.ts"), "utf8"),
    ).toBe(await renderModelRatingsFile(derived));
  });
});
