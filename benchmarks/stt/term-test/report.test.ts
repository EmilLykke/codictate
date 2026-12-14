import { describe, expect, test } from "bun:test";
import { renderTermTestReport } from "./report";
import type {
  TermTestGate,
  TermTestScores,
  TermTestSummary,
} from "./summarize";

const META = { generatedAt: "2026-12-14T12:00:00.000Z", termTestVersion: 1 };

function scores(overrides: Partial<TermTestScores> = {}): TermTestScores {
  return {
    sampleCount: 40,
    failedCount: 1,
    terms: {
      all: { hits: 35, occurrences: 40, accuracy: 0.875, low: 0.8, high: 0.95 },
      seen: { hits: 30, occurrences: 32, accuracy: 0.9375, low: 0.86, high: 1 },
      unseen: { hits: 5, occurrences: 8, accuracy: 0.625, low: 0.3, high: 0.9 },
    },
    wer: { wordErrors: 30, referenceWords: 600, wer: 0.05 },
    punctuation: {
      tp: 80,
      fp: 10,
      fn: 10,
      precision: 0.889,
      recall: 0.889,
      f1: 0.889,
      low: 0.84,
      high: 0.93,
    },
    ...overrides,
  };
}

const OPEN_GATE: TermTestGate = {
  studentModelId: "fluid-speech-pro-q4_k",
  teacherModelId: "large-v3-turbo-q5_0",
  sharedClips: 120,
  student: 0.7,
  teacher: 0.85,
  difference: { estimate: 0.15, low: 0.08, high: 0.22 },
  open: true,
};

function summary(overrides: Partial<TermTestSummary> = {}): TermTestSummary {
  return {
    seed: 42,
    replicates: 10_000,
    level: 0.95,
    leaves: [
      { datasetKey: "en-v1", modelId: "large-v3-turbo-q5_0", ...scores() },
      { datasetKey: "da-v1", modelId: "large-v3-turbo-q5_0", ...scores() },
      {
        datasetKey: "en-v1",
        modelId: "cohere-transcribe-2-q4_k",
        ...scores({ failedCount: 0 }),
      },
    ],
    models: [
      {
        modelId: "large-v3-turbo-q5_0",
        datasetKeys: ["da-v1", "en-v1"],
        ...scores(),
      },
      {
        modelId: "cohere-transcribe-2-q4_k",
        datasetKeys: ["en-v1"],
        ...scores(),
      },
    ],
    gate: OPEN_GATE,
    ...overrides,
  };
}

describe("renderTermTestReport", () => {
  test("states version, time and bootstrap settings", () => {
    const md = renderTermTestReport(summary(), META);
    expect(md).toStartWith("# Term Test report\n");
    expect(md).toContain("Term Test v1. Generated 2026-12-14T12:00:00.000Z.");
    expect(md).toContain("95% percentile bootstraps");
    expect(md).toContain("10,000 replicates, seed 42");
  });

  test("an open gate names both models, the difference and its interval", () => {
    const md = renderTermTestReport(summary(), META);
    expect(md).toContain("**Open.** On 120 clips");
    expect(md).toContain("Whisper large-v3-turbo got 85.0%");
    expect(md).toContain("Fluid Speech Pro 70.0%");
    expect(md).toContain(
      "Difference: +15.0 points, 95% interval [+8.0, +22.0].",
    );
    expect(md).toContain("training may start");
  });

  test("a shut gate says there is no clear gap", () => {
    const md = renderTermTestReport(
      summary({
        gate: {
          ...OPEN_GATE,
          difference: { estimate: 0.02, low: -0.03, high: 0.07 },
          open: false,
        },
      }),
      META,
    );
    expect(md).toContain("**Shut.**");
    expect(md).toContain("[-3.0, +7.0]");
    expect(md).toContain("no clear gap");
  });

  test("an unjudged gate says why", () => {
    const md = renderTermTestReport(
      summary({
        gate: {
          ...OPEN_GATE,
          sharedClips: 0,
          student: null,
          teacher: null,
          difference: { estimate: null, low: null, high: null },
          open: false,
          unavailable: "no scored Samples for large-v3-turbo-q5_0",
        },
      }),
      META,
    );
    expect(md).toContain(
      "**Not judged:** no scored Samples for large-v3-turbo-q5_0.",
    );
  });

  test("model rows name the pools they pool over", () => {
    const md = renderTermTestReport(summary(), META);
    expect(md).toContain(
      "| `large-v3-turbo-q5_0` | da-v1, en-v1 | 40 | 1 | 87.5% (35/40) [80.0, 95.0] | 93.8% (30/32) [86.0, 100.0] | 62.5% (5/8) [30.0, 90.0] | 5.0% | 88.9% [84.0, 93.0] |",
    );
    expect(md).toContain("| `cohere-transcribe-2-q4_k` | en-v1 |");
  });

  test("one section per pool, each listing only its own leaves", () => {
    const md = renderTermTestReport(summary(), META);
    const da = md.slice(
      md.indexOf("## Pool `da-v1`"),
      md.indexOf("## Pool `en-v1`"),
    );
    expect(da).toContain("`large-v3-turbo-q5_0`");
    expect(da).not.toContain("cohere");
    expect(md.indexOf("## Pool `da-v1`")).toBeLessThan(
      md.indexOf("## Pool `en-v1`"),
    );
  });

  test("missing values read n/a, never 0%", () => {
    const empty = scores({
      sampleCount: 0,
      failedCount: 0,
      terms: {
        all: { hits: 0, occurrences: 0, accuracy: null, low: null, high: null },
        seen: {
          hits: 0,
          occurrences: 0,
          accuracy: null,
          low: null,
          high: null,
        },
        unseen: {
          hits: 0,
          occurrences: 0,
          accuracy: null,
          low: null,
          high: null,
        },
      },
      wer: { wordErrors: 0, referenceWords: 0, wer: null },
      punctuation: {
        tp: 0,
        fp: 0,
        fn: 0,
        precision: null,
        recall: null,
        f1: null,
        low: null,
        high: null,
      },
    });
    const md = renderTermTestReport(
      summary({
        leaves: [{ datasetKey: "en-v1", modelId: "m", ...empty }],
        models: [{ modelId: "m", datasetKeys: ["en-v1"], ...empty }],
      }),
      META,
    );
    expect(md).toContain(
      "| `m` | en-v1 | 0 | 0 | n/a | n/a | n/a | n/a | n/a |",
    );
  });

  test("an empty summary still renders", () => {
    const md = renderTermTestReport(summary({ leaves: [], models: [] }), META);
    expect(md).toContain("No Term Test Samples yet.");
  });

  test("uses no em dashes", () => {
    expect(renderTermTestReport(summary(), META)).not.toContain("—");
  });
});
