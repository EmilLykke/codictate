/**
 * The Term Test's walls and flags: which flags it refuses, which trees it may write to,
 * what `--aggregate` refuses, and how completed records become the summarizer's inputs.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  assertTermTestIsolatedFrom,
  assertTermTestWriteAllowed,
  expectedTermTestKeys,
  isSameOrInside,
  modelTranscribesTermTestLanguage,
  parseTermTestSelection,
  termTestContamination,
  termTestFlagRefusal,
  termTestKeyOf,
  termTestReportInputs,
  TERM_TEST_RESULTS_DIR,
  writeTermTestReport,
} from "./run-integration";
import { CODICTATE_V2_HARNESS, V2_RECORDS_DIRNAME } from "../results-schema";
import { CODICTATE_TIMING_REGIME } from "../runner";
import {
  buildRunPlan,
  runPlanRef,
  SCHEMA_VERSION,
  type RunPlan,
  type RunRecordV2,
  type SampleMeasurementV2,
} from "../../contract";

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});
function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "codictate-term-test-"));
  roots.push(root);
  return root;
}

function clipIds(language: string, count: number): string[] {
  return Array.from(
    { length: count },
    (_, i) =>
      `termtest/v1/${language}/${language}-${String(i + 1).padStart(3, "0")}.wav`,
  );
}

function termPlan(
  datasetKey: string,
  model: string,
  runId: string,
  clips: readonly string[],
): RunPlan {
  return buildRunPlan({
    runId,
    datasetId: `termtest/${datasetKey}`,
    harness: CODICTATE_V2_HARNESS,
    model,
    consumableClipIds: clips.slice(3),
    warmupClipIds: clips.slice(0, 3),
    fromIndex: 0,
    toIndex: clips.length - 3,
    createdAt: "2026-12-14T08:00:00.000Z",
  });
}

function sample(
  clipId: string,
  overrides: Partial<SampleMeasurementV2> & { hypothesis?: string } = {},
): SampleMeasurementV2 {
  return {
    clipId,
    audioDurationSec: 3,
    responseMs: 300,
    status: "ok",
    wordErrors: 0,
    referenceWords: 10,
    charErrors: 0,
    referenceChars: 0,
    isWarmup: false,
    overhead: { timingRegime: CODICTATE_TIMING_REGIME, inferenceMs: null },
    ...overrides,
  };
}

function recordFor(
  plan: RunPlan,
  samples: SampleMeasurementV2[],
  completedAt = "2026-12-14T09:00:00.000Z",
): RunRecordV2 {
  return {
    schemaVersion: SCHEMA_VERSION,
    runId: plan.runId,
    status: "completed",
    startedAt: "2026-12-14T08:00:00.000Z",
    completedAt,
    harness: CODICTATE_V2_HARNESS,
    model: plan.model,
    datasetId: plan.datasetId,
    plan: runPlanRef(plan),
    fingerprintV2: plan.fingerprintV2,
    samples,
  };
}

describe("--term-test selection", () => {
  test("all is every language, a list is exactly that list", () => {
    expect(parseTermTestSelection("all")).toEqual({ languages: ["en", "da"] });
    expect(parseTermTestSelection("da")).toEqual({ languages: ["da"] });
    expect(parseTermTestSelection("en,da,en")).toEqual({
      languages: ["en", "da"],
    });
  });

  test("an unknown language or a missing value is refused, not dropped", () => {
    expect(parseTermTestSelection("en,sv")).toHaveProperty("error");
    expect(parseTermTestSelection(undefined)).toHaveProperty("error");
    expect(parseTermTestSelection("--models")).toHaveProperty("error");
  });

  test("the expected pools for a selection are the TTS and own pools of each language", () => {
    expect(expectedTermTestKeys(["da"])).toEqual(["da-v1", "da-v1-own"]);
  });
});

describe("the flags --term-test refuses", () => {
  const base = ["--term-test", "all", "--models", "fluid-speech-pro-q4_k"];

  test("a publication run is not judged at all", () => {
    expect(termTestFlagRefusal(["--languages", "da_dk"])).toBeNull();
    expect(termTestFlagRefusal(["--term-test-report"])).toBeNull();
  });

  test("a Term Test run with --models and nothing else is accepted", () => {
    expect(termTestFlagRefusal(base)).toBeNull();
  });

  for (const flag of ["--splits", "--languages", "--resume", "--aggregate"]) {
    test(`${flag} is refused by name`, () => {
      const refusal = termTestFlagRefusal([...base, flag, "x"]);
      expect(refusal?.[0]).toContain(flag);
    });
  }

  test("--models is required: the picker offers publication runs only", () => {
    expect(termTestFlagRefusal(["--term-test", "en"])?.[0]).toContain(
      "--models",
    );
  });

  test("--candidate stands in for --models: the candidates are the run", () => {
    expect(
      termTestFlagRefusal([
        "--term-test",
        "all",
        "--candidate",
        "candidate-codictator-r1=/tmp/r1.gguf",
      ]),
    ).toBeNull();
  });
});

describe("isolation from the production results tree", () => {
  const production = "/repo/benchmarks/results";

  test("the production tree and anything inside it are refused", () => {
    expect(() => assertTermTestIsolatedFrom(production, production)).toThrow(
      /production/,
    );
    expect(() =>
      assertTermTestIsolatedFrom(`${production}/2026-12-14_x`, production),
    ).toThrow();
    expect(() =>
      assertTermTestIsolatedFrom(`${production}/../results/sub`, production),
    ).toThrow();
  });

  test("a sibling that merely shares the prefix is not inside it", () => {
    expect(isSameOrInside("/repo/benchmarks/results-smoke", production)).toBe(
      false,
    );
    expect(() =>
      assertTermTestIsolatedFrom(
        "/repo/benchmarks/term-test/results",
        production,
      ),
    ).not.toThrow();
  });

  test("the default Term Test tree is outside benchmarks/results/", () => {
    expect(TERM_TEST_RESULTS_DIR.endsWith("benchmarks/term-test/results")).toBe(
      true,
    );
    expect(() =>
      assertTermTestIsolatedFrom(
        TERM_TEST_RESULTS_DIR,
        join(TERM_TEST_RESULTS_DIR, "..", "..", "results"),
      ),
    ).not.toThrow();
  });

  test("a write guard refuses only Term Test datasets, and only under production", () => {
    const runDir = `${production}/2026-12-14_x`;
    expect(() =>
      assertTermTestWriteAllowed(runDir, "termtest/en-v1", production),
    ).toThrow();
    expect(() =>
      assertTermTestWriteAllowed(runDir, "fleurs/da_dk", production),
    ).not.toThrow();
    expect(() =>
      assertTermTestWriteAllowed(
        "/repo/benchmarks/term-test/results/2026-12-14_x",
        "termtest/en-v1",
        production,
      ),
    ).not.toThrow();
  });

  test("writeTermTestReport refuses to write into the production tree", () => {
    const production = tempRoot();
    expect(() => writeTermTestReport(production, production)).toThrow(
      /production/,
    );
  });
});

describe("termTestContamination, the --aggregate tripwire", () => {
  test("a publication tree is clean, a Term Test stt.json or v2 file is listed", () => {
    const root = tempRoot();
    const fleursRun = join(root, "2026-09-04_08-00-00_fleurs");
    mkdirSync(fleursRun, { recursive: true });
    writeFileSync(
      join(fleursRun, "stt.json"),
      JSON.stringify({ librispeech: {}, fleurs: { da_dk: {} } }),
    );
    // An empty termTest block names no measurement.
    const emptyRun = join(root, "2026-09-05_08-00-00_empty");
    mkdirSync(emptyRun, { recursive: true });
    writeFileSync(
      join(emptyRun, "stt.json"),
      JSON.stringify({ librispeech: {}, fleurs: {}, termTest: {} }),
    );
    expect(termTestContamination(root)).toEqual([]);

    const termRun = join(root, "2026-12-14_10-00-00_terms");
    mkdirSync(join(termRun, V2_RECORDS_DIRNAME), { recursive: true });
    writeFileSync(
      join(termRun, "stt.json"),
      JSON.stringify({ termTest: { "en-v1": {} } }),
    );
    const plan = termPlan(
      "en-v1",
      "fluid-speech-pro-q4_k",
      "2026-12-14_10-00-00_terms/en-v1__crispasr__fluid-speech-pro-q4_k",
      clipIds("en", 6),
    );
    const planPath = join(
      termRun,
      V2_RECORDS_DIRNAME,
      "en-v1__crispasr__fluid-speech-pro-q4_k.plan.json",
    );
    writeFileSync(planPath, JSON.stringify(plan));
    expect(termTestContamination(root)).toEqual([
      join(termRun, "stt.json"),
      planPath,
    ]);
  });

  test("a tree that does not exist is clean", () => {
    expect(termTestContamination(join(tempRoot(), "absent"))).toEqual([]);
  });
});

describe("the language filter", () => {
  test("Cohere Transcribe skips Danish, Edda skips English, Whisper and Parakeet run both", () => {
    expect(
      modelTranscribesTermTestLanguage("cohere-transcribe-2-q8_0", "da"),
    ).toBe(false);
    expect(
      modelTranscribesTermTestLanguage("cohere-transcribe-2-q8_0", "en"),
    ).toBe(true);
    expect(modelTranscribesTermTestLanguage("edda-v0.2-f16", "en")).toBe(false);
    expect(modelTranscribesTermTestLanguage("edda-v0.2-f16", "da")).toBe(true);
    for (const model of ["large-v3-turbo-q5_0", "fluid-speech-pro-q4_k"]) {
      expect(modelTranscribesTermTestLanguage(model, "en")).toBe(true);
      expect(modelTranscribesTermTestLanguage(model, "da")).toBe(true);
    }
  });
});

describe("termTestReportInputs", () => {
  test("pools per clip, keeps the hypothesis, and ignores publication records", () => {
    const clips = clipIds("en", 6);
    const model = "fluid-speech-pro-q4_k";
    const first = termPlan("en-v1", model, "run-a/en-v1__crispasr__m", clips);
    const rerun = termPlan("en-v1", model, "run-b/en-v1__crispasr__m", clips);
    const records = [
      recordFor(
        first,
        first.orderedClipIds.map((clipId) =>
          sample(clipId, { hypothesis: "old" }),
        ),
      ),
      // A later run re-measured the same clips: its transcripts replace the earlier ones.
      recordFor(
        rerun,
        rerun.orderedClipIds.map((clipId) =>
          sample(clipId, { hypothesis: `new ${clipId}`, sentenceId: "en-x" }),
        ),
        "2026-12-15T09:00:00.000Z",
      ),
      {
        ...recordFor(first, []),
        datasetId: "fleurs/da_dk",
      },
    ];
    const inputs = termTestReportInputs(records);
    expect(inputs).toHaveLength(1);
    expect(inputs[0].datasetKey).toBe("en-v1");
    expect(inputs[0].modelId).toBe(model);
    expect(inputs[0].samples.map((s) => s.hypothesis)).toEqual(
      clips.slice(3).map((clipId) => `new ${clipId}`),
    );
    expect(inputs[0].samples.every((s) => s.sentenceId === "en-x")).toBe(true);
  });

  test("a sentence id falls back to the clip's file name", () => {
    const clips = clipIds("da", 5);
    const plan = termPlan("da-v1", "large-v3-turbo-q5_0", "run-a/da", clips);
    const inputs = termTestReportInputs([
      recordFor(
        plan,
        plan.orderedClipIds.map((clipId) => sample(clipId, { hypothesis: "" })),
      ),
    ]);
    expect(inputs[0].samples.map((s) => s.sentenceId)).toEqual([
      "da-004",
      "da-005",
    ]);
  });

  test("a Term Test Sample without a hypothesis is refused, not scored as silence", () => {
    const clips = clipIds("en", 4);
    const plan = termPlan("en-v1", "large-v3-turbo-q5_0", "run-a/en", clips);
    expect(() =>
      termTestReportInputs([recordFor(plan, [sample(clips[3])])]),
    ).toThrow(/hypothesis/);
  });

  test("the dataset key is read off the datasetId", () => {
    expect(termTestKeyOf("termtest/da-v1-own")).toBe("da-v1-own");
    expect(termTestKeyOf("fleurs/da_dk")).toBeNull();
  });
});
