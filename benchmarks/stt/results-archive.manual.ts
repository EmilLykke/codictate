/**
 * Regression guard for the archived Benchmark Runs in `benchmarks/results/`.
 *
 * These tests read the real result files, not fixtures. That is deliberate: the
 * whisper-cli measurements in them can never be produced again now that whisper-cli is
 * retired from the build, so "can we still read them" is a property of those exact
 * files. The failure mode being guarded against is silent - validating a Harness key
 * read off disk against the *runnable* Harness set makes every whisper-cli bucket
 * vanish through a `continue`, with no error and a plausible-looking report.
 *
 * If a test here fails, the archive has stopped parsing. Do not adjust the expected
 * numbers to match; fix the read path.
 *
 * This is deliberately outside the default `bun test` run - the `.manual.ts` suffix keeps
 * it out of test discovery. The assertions are pinned to the thirty-six archived runs that exist
 * today (`coverage.runCount` is asserted to be exactly 36), so a thirty-seventh Benchmark Run turns
 * the suite red without anything having broken. Its subject is the archive on disk, not
 * the code under change, which makes it a check to run when the archive moves rather than
 * a gate on every commit.
 *
 * Run it deliberately:
 *
 *   bun run test:manual
 *   bun test ./benchmarks/stt/results-archive.manual.ts
 *
 * The leading `./` matters: without it `bun test` reads the argument as a name filter,
 * finds nothing that matches the default test globs, and exits without running anything.
 *
 * Run it after archiving a Benchmark Run or touching the results read path, and update
 * the pinned run list and counts in the same change.
 */

import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  PARAKEET_ENGINE_ID,
  getSpeechModel,
} from "../../src/shared/speech-models";
import { generateMarkdownReport, type BenchmarkResults } from "./report";
import { loadCoverage } from "./coverage";
import { deepestCursorForDataset } from "./sample-cursor";
import {
  flattenDatasetResults,
  harnessLabelsPresent,
  isBenchmarkHarnessLabel,
  normalizeDatasetResults,
  parseVariantKey,
  DEFAULT_HARNESS_LABEL,
  PRE_HARNESS_ARCHIVE_LABEL,
} from "./results-schema";

const RESULTS_DIR = join(import.meta.dir, "../results");

/** The Benchmark Run whose whisper-cli numbers justified retiring whisper-cli. */
const COMPARISON_RUN = "2026-08-17_15-15-49_crispasr-vs-whisper";

/** Runs written before ASR Harness was a dimension. All whisper-cli. */
const PRE_HARNESS_RUNS = [
  "2026-05-08_07-56-46_main-model-comparison",
  "2026-05-09_10-12-34_tiny-base-triage",
  "2026-05-09_15-40-49_full-run-except-tiny-base",
];

function readRun(run: string): BenchmarkResults {
  const parsed = JSON.parse(
    readFileSync(join(RESULTS_DIR, run, "stt.json"), "utf-8"),
  );
  return {
    ...parsed,
    librispeech: normalizeDatasetResults(parsed.librispeech),
    fleurs: normalizeDatasetResults(parsed.fleurs),
  } as BenchmarkResults;
}

describe(`archived comparison run: ${COMPARISON_RUN}`, () => {
  const results = readRun(COMPARISON_RUN);

  test("both Harness buckets survive parsing", () => {
    expect(harnessLabelsPresent(results.librispeech, results.fleurs)).toEqual([
      "crispasr",
      "whisper-cli",
    ]);
  });

  test("each bucket keeps its three real Speech Models", () => {
    for (const byHarness of Object.values(results.librispeech)) {
      for (const label of ["crispasr", "whisper-cli"] as const) {
        const byModel = byHarness[label];
        expect(Object.keys(byModel ?? {}).sort()).toEqual([
          "large-v3-q5_0",
          "large-v3-turbo-q5_0",
          "medium.en-q5_0",
        ]);
      }
    }
  });

  test("a Harness name is never mistaken for a Speech Model", () => {
    // The harness-keyed file read as the pre-harness shape produced exactly this:
    // `crispasr` and `whisper-cli` as row keys, every measurement lost.
    for (const key of Object.keys(
      flattenDatasetResults(results.librispeech)["test-clean"],
    )) {
      expect(isBenchmarkHarnessLabel(parseVariantKey(key).modelId)).toBe(false);
      expect(getSpeechModel(parseVariantKey(key).modelId)).toBeDefined();
    }
  });

  test("report labels the archived whisper-cli rows and keeps their numbers", () => {
    const report = generateMarkdownReport(results);
    // Both Harnesses stay distinguishable: retired rows are tagged, shipping rows are not.
    expect(report).toContain("| Large V3 q5_0 [whisper-cli] |");
    expect(report).toContain("| Large V3 q5_0 |");
    expect(report).toContain("**ASR Harnesses:**");
    // Peak RSS is the measurement that decided the switch: 2.0 GB under whisper-cli
    // against 1.5 GB under crispasr, on large-v3-q5_0.
    expect(report).toMatch(
      /\| Large V3 q5_0 \[whisper-cli\] \| 1\.1 GB \| 2\.0 GB/,
    );
    expect(report).toMatch(/\| Large V3 q5_0 \| 1\.1 GB \| 1\.5 GB/);
  });
});

describe("pre-harness archived runs", () => {
  for (const run of PRE_HARNESS_RUNS) {
    test(`${run} migrates under whisper-cli`, () => {
      const results = readRun(run);
      const datasets = Object.values(results.librispeech);
      expect(datasets.length).toBeGreaterThan(0);

      for (const byHarness of datasets) {
        const whisperCli = byHarness["whisper-cli"] ?? {};
        expect(Object.keys(whisperCli).length).toBeGreaterThan(0);
        for (const modelId of Object.keys(whisperCli)) {
          // Parakeet never ran under a Harness, so it must not land in this bucket.
          expect(getSpeechModel(modelId)?.engine).not.toBe(PARAKEET_ENGINE_ID);
        }
      }
    });
  }

  test("Parakeet stays in the default bucket, untagged in the report", () => {
    const results = readRun("2026-05-08_07-56-46_main-model-comparison");
    const flat = flattenDatasetResults(results.librispeech)["test-clean"];
    expect(flat["parakeet-tdt-0.6b-v3"]).toBeDefined();
    expect(flat["parakeet-tdt-0.6b-v3@whisper-cli"]).toBeUndefined();
  });
});

describe("coverage across every archived run", () => {
  const coverage = loadCoverage(RESULTS_DIR);

  test("all thirty-six run directories are counted", () => {
    const runDirs = readdirSync(RESULTS_DIR).filter(
      (d) =>
        /^\d{4}-\d{2}-\d{2}/.test(d) &&
        existsSync(join(RESULTS_DIR, d, "stt.json")),
    );
    expect(coverage.runCount).toBe(runDirs.length);
    expect(coverage.runCount).toBe(36);
  });

  test("archived whisper-cli Combinations count as measured", () => {
    const whisperCli = coverage.index["whisper-cli"] ?? {};
    // The three pre-harness runs plus the comparison run cover 33 whisper Speech Models.
    expect(Object.keys(whisperCli).length).toBeGreaterThanOrEqual(33);
    expect(whisperCli["large-v3-turbo-q5_0"]?.["test-clean"]).toBeGreaterThan(
      0,
    );
  });

  test("no phantom Harness bucket appears in coverage", () => {
    for (const label of Object.keys(coverage.index)) {
      expect(isBenchmarkHarnessLabel(label)).toBe(true);
    }
  });
});

/**
 * The sample cursor over the real archive, after `scripts/backfill-sample-ranges.ts`.
 *
 * Pinned here rather than in the default suite for the same reason as everything else in
 * this file: the subject is these exact files. What it guards is the migration's one
 * deliberate hole - the three pre-d8b91ee runs' LibriSpeech leaves carry no range, so those
 * Combinations must read as cursor 0 and be re-measured, and nothing may later "helpfully"
 * infer a depth from their `utteranceCount`.
 */
describe("sample cursors across the archive", () => {
  const coverage = loadCoverage(RESULTS_DIR, { cache: false });

  test("the pre-d8b91ee runs contribute no LibriSpeech cursor", () => {
    // Speech Models that appear only in the three May runs, so their whisper-cli
    // LibriSpeech numbers can only have come from the traversal ordering.
    for (const split of ["test-clean", "test-other"]) {
      for (const modelId of ["tiny", "medium", "large-v2", "small-q5_1"]) {
        expect(
          deepestCursorForDataset(
            coverage.cursors,
            PRE_HARNESS_ARCHIVE_LABEL,
            modelId,
            split,
          ),
        ).toBe(0);
        // They were measured, though - dozens of utterances of a list nobody can index.
        expect(
          coverage.index[PRE_HARNESS_ARCHIVE_LABEL]?.[modelId]?.[split],
        ).toBeGreaterThan(0);
      }
    }
  });

  test("a post-d8b91ee whisper-cli run does set a LibriSpeech cursor", () => {
    // The refusal is per run, not per Harness. `2026-08-17_15-15-49_crispasr-vs-whisper`
    // ran whisper-cli after the seeded shuffle landed, so its 17 clips are locatable, while
    // the same Speech Model's 197 May clips on the same split are not - and the cursor is
    // the August number rather than the deeper May one.
    for (const split of ["test-clean", "test-other"]) {
      expect(
        deepestCursorForDataset(
          coverage.cursors,
          PRE_HARNESS_ARCHIVE_LABEL,
          "large-v3-turbo-q5_0",
          split,
        ),
      ).toBe(17);
      expect(
        coverage.index[PRE_HARNESS_ARCHIVE_LABEL]?.["large-v3-turbo-q5_0"]?.[
          split
        ],
      ).toBe(197);
    }
  });

  test("FLEURS in those same runs does carry a cursor", () => {
    // Same runs, same models, seeded from the start: the reason the refusal above is about
    // the LibriSpeech ordering and not about the age of the run.
    expect(
      deepestCursorForDataset(
        coverage.cursors,
        PRE_HARNESS_ARCHIVE_LABEL,
        "large-v3-turbo-q5_0",
        "hu_hu",
      ),
    ).toBe(197);
    expect(
      deepestCursorForDataset(
        coverage.cursors,
        PRE_HARNESS_ARCHIVE_LABEL,
        "tiny",
        "hu_hu",
      ),
    ).toBe(47);
  });

  test("the crispasr runs set a cursor on both dataset families", () => {
    // The 400-clip run of 2026-09-04 first set these at 397; the full-corpus runs since
    // took every one of them to the end of its consumable range.
    const expected: Record<string, number> = {
      "test-clean": 2617,
      "test-other": 2936,
      es_419: 905,
      hu_hu: 902,
      da_dk: 927,
    };
    for (const [datasetKey, depth] of Object.entries(expected)) {
      expect(
        deepestCursorForDataset(
          coverage.cursors,
          DEFAULT_HARNESS_LABEL,
          "large-v3-q5_0",
          datasetKey,
        ),
      ).toBe(depth);
    }
  });

  test("ekko's cursor is under parakeet-cli, the Harness that ran it", () => {
    // `2026-10-29_21-54-05_ekko-v1-tiny-danish`, all 927 consumable da_dk clips, re-measured
    // with `--from 0` by `2026-10-30_06-58-37_ekko-v1-tiny-danish` after ekko's slicing
    // changed (#108): the same depth either way. Under
    // the selected crispasr it would read as a Combination nobody has measured.
    expect(
      deepestCursorForDataset(
        coverage.cursors,
        "parakeet-cli",
        "ekko-v1-tiny-q5_0",
        "da_dk",
      ),
    ).toBe(927);
    expect(
      deepestCursorForDataset(
        coverage.cursors,
        DEFAULT_HARNESS_LABEL,
        "ekko-v1-tiny-q5_0",
        "da_dk",
      ),
    ).toBe(0);
  });

  test("the 2026-12 runs take every Parakeet, Fluid Speech Pro and Cohere Transcribe Quantization to full depth", () => {
    // `2026-12-08_14-37-53_2026-12-parakeet-cpp-fluid` re-measured Parakeet V3 with `--from 0`
    // on parakeet.cpp, after the FluidAudio runs had already set its cursors to the end of every
    // pool, so the cursor stays where it was; Fluid Speech Pro started from 0.
    // `2026-12-08_15-00-50_2026-12-cohere-transcribe-2` measured the curated Cohere builds and
    // Nano q4_k on the three datasets Cohere Transcribe speaks; it has no Danish or Hungarian.
    // `2026-12-08_18-05-03_2026-12-cohere-transcribe-2-nano-quants`,
    // `2026-12-08_19-47-25_2026-12-parakeet-cpp-quants` and
    // `2026-12-08_20-54-53_2026-12-cohere-transcribe-2-quants` took every other Parakeet,
    // Fluid Speech Pro and Cohere Transcribe 2 Quantization to the same depth.
    const full: Record<string, number> = {
      "test-clean": 2617,
      "test-other": 2936,
      es_419: 905,
      da_dk: 927,
      hu_hu: 902,
    };
    for (const modelId of [
      "parakeet-tdt-0.6b-v3",
      "parakeet-tdt-0.6b-v3-q5_k",
      "parakeet-tdt-0.6b-v3-q6_k",
      "parakeet-tdt-0.6b-v3-q8_0",
      "parakeet-tdt-0.6b-v3-f16",
      "fluid-speech-pro-q4_k",
      "fluid-speech-pro-q8_0",
      "fluid-speech-pro-f32",
    ]) {
      for (const [datasetKey, depth] of Object.entries(full)) {
        expect(
          deepestCursorForDataset(
            coverage.cursors,
            DEFAULT_HARNESS_LABEL,
            modelId,
            datasetKey,
          ),
        ).toBe(depth);
      }
    }
    for (const modelId of [
      "cohere-transcribe-2-q4_k",
      "cohere-transcribe-2-q4_k-down-q5_k",
      "cohere-transcribe-2-q5_0",
      "cohere-transcribe-2-q5_k",
      "cohere-transcribe-2-q6_k",
      "cohere-transcribe-2-q8_0",
      "cohere-transcribe-2-f16",
      "cohere-transcribe-2-nano-q4_k",
      "cohere-transcribe-2-nano-q5_0",
      "cohere-transcribe-2-nano-q5_k",
      "cohere-transcribe-2-nano-q6_k",
      "cohere-transcribe-2-nano-q8_0",
      "cohere-transcribe-2-nano-f16",
    ]) {
      for (const [datasetKey, depth] of Object.entries(full)) {
        const spoken = ["test-clean", "test-other", "es_419"].includes(
          datasetKey,
        );
        expect(
          deepestCursorForDataset(
            coverage.cursors,
            DEFAULT_HARNESS_LABEL,
            modelId,
            datasetKey,
          ),
        ).toBe(spoken ? depth : 0);
      }
    }
  });

  test("every recorded range agrees with its own utteranceCount", () => {
    expect(coverage.cursors.inconsistencies).toEqual([]);
  });

  test("each dataset has exactly one recorded ordering", () => {
    // More than one would mean a stored offset points into a list that is not on disk, and
    // `run-stt.ts` refuses to run at all until it is resolved.
    for (const [datasetKey, byFingerprint] of Object.entries(
      coverage.cursors.fingerprints,
    )) {
      expect(Object.keys(byFingerprint).length).toBe(1);
      expect(Object.keys(byFingerprint)[0]).toMatch(
        new RegExp(`^\\d+:[0-9a-f]{16}$`),
      );
      expect(datasetKey).toBeTypeOf("string");
    }
  });
});
