import { describe, expect, test } from "bun:test";
import {
  findRunProcesses,
  formatRunStatus,
  pickLatestRun,
  type PlannedStage,
  type RunStatusInput,
} from "./status";

const RUN = "2026-12-09_08-00-00_fixture-run";

/** A checkpoint two leaves in, the third mid-way, the fourth not started. */
const CHECKPOINT = {
  harnesses: ["crispasr"],
  description: "Fixture run",
  demand: { mode: "target", depth: 400 },
  librispeech: {
    "test-clean": {
      crispasr: {
        "small-q5_1": {
          wer: 0.0412,
          wordErrors: 412,
          referenceWords: 10000,
          peakRSS_MB: { min: 300, avg: 310, max: 320.4 },
          failures: 0,
          speedV2: { responseMsPerAudioSec: 55.54 },
        },
        // An archived-shape leaf: no counts, a bare RSS number.
        "base-q5_1": { wer: 0.08, peakRSS_MB: 150 },
      },
    },
  },
  fleurs: {},
  inProgress: {
    harness: "crispasr",
    modelId: "small-q5_1",
    datasetKey: "da_dk",
    datasetType: "fleurs",
    partial: {
      utterancesDone: 120,
      totalWer: 300,
      totalRefWords: 2000,
      failures: 1,
      totalAudioSec: 1000,
      totalWallSec: 50,
    },
    range: { startIndex: 0, endIndex: 400 },
  },
};

const PLANNED: PlannedStage[] = [
  {
    datasetKey: "test-clean",
    bucket: "crispasr",
    modelId: "small-q5_1",
    clipCount: 400,
  },
  {
    datasetKey: "da_dk",
    bucket: "crispasr",
    modelId: "small-q5_1",
    clipCount: 400,
  },
  {
    datasetKey: "test-clean",
    bucket: "crispasr",
    modelId: "base-q5_1",
    clipCount: 400,
  },
  {
    datasetKey: "da_dk",
    bucket: "crispasr",
    modelId: "base-q5_1",
    clipCount: 400,
  },
  {
    datasetKey: "test-other",
    bucket: "crispasr",
    modelId: "base-q5_1",
    clipCount: null,
  },
];

function input(overrides: Partial<RunStatusInput> = {}): RunStatusInput {
  return {
    runName: RUN,
    source: "checkpoint",
    data: CHECKPOINT,
    planned: PLANNED,
    processes: { matching: [4242], other: [] },
    checkpointAgeSec: 12,
    ...overrides,
  };
}

describe("formatRunStatus", () => {
  test("one line per leaf, the in-progress leaf with its clip count, pending grouped by model", () => {
    expect(formatRunStatus(input())).toBe(
      [
        `${RUN}: RUNNING (run-stt pid 4242 names this run)`,
        "source checkpoint; checkpoint written 12s ago; --to 400; 2 done, 1 in progress, 2 pending of 5 planned",
        "description: Fixture run",
        "model       dataset     WER     errors/words  ms/s  RSS MB  fail",
        "base-q5_1   test-clean  8.00%   ?/?           -     150     ?",
        "small-q5_1  test-clean  4.12%   412/10000     55.5  320     0",
        "small-q5_1  da_dk       15.00%  300/2000      50.0  -       1     in progress 120/400 clips",
        "pending base-q5_1: da_dk (400), test-other",
      ].join("\n"),
    );
  });

  test("a stopped run says so and prints the resume command", () => {
    const text = formatRunStatus(
      input({
        processes: { matching: [], other: [99] },
        checkpointAgeSec: 7200,
      }),
    );
    expect(text.split("\n")[0]).toBe(
      `${RUN}: NOT RUNNING (no run-stt process names this run; other run-stt pid 99 alive, argv does not name this run); resume: bun run bench:stt -- --resume ${RUN}`,
    );
    expect(text).toContain("checkpoint written 2h ago");
  });

  test("a finished stt.json run ignores inProgress and calls unfilled plans missing", () => {
    const text = formatRunStatus(
      input({
        source: "stt.json",
        processes: { matching: [], other: [] },
        checkpointAgeSec: null,
      }),
    );
    expect(text.split("\n")[0]).toBe(`${RUN}: finished`);
    expect(text).toContain("2 done, 3 missing of 5 planned");
    expect(text).not.toContain("in progress");
    expect(text).toContain("missing small-q5_1: da_dk (400)");
  });

  test("a run without _v2 plans says pending is unknown", () => {
    expect(formatRunStatus(input({ planned: null }))).toContain(
      "no _v2 plans, pending unknown",
    );
  });
});

describe("findRunProcesses", () => {
  const ps = [
    `  101 bun run benchmarks/run-stt.ts --resume ${RUN}`,
    "  102 bun run benchmarks/run-stt.ts --name fixture-run --models small-q5_1",
    "  103 bun run benchmarks/run-stt.ts --name another-run",
    `  104 bun run benchmarks/run-stt.ts --status ${RUN}`,
    "  105 /bin/zsh -c 'bun run benchmarks/run-stt.ts --status'",
    "  106 bun run benchmarks/run-stt.ts --plan-only --models small-q5_1",
    "  107 vim benchmarks/stt/status.ts",
    `  108 bun run benchmarks/run-stt.ts --resume ${RUN}`,
  ].join("\n");

  test("names by --resume or by --name slug; read-only invocations and itself are skipped", () => {
    expect(findRunProcesses(ps, RUN, 108)).toEqual({
      matching: [101, 102],
      other: [103],
    });
  });

  test("a run without a --name slug can only be named by its directory", () => {
    expect(findRunProcesses(ps, "2026-12-09_08-00-00", 0)).toEqual({
      matching: [],
      other: [101, 102, 103, 108],
    });
  });
});

describe("pickLatestRun", () => {
  test("newest timestamped directory that has a run file", () => {
    const names = [
      "2026-12-08_10-00-00_a",
      "2026-12-09_10-00-00_empty",
      "2026-12-09_09-00-00_b",
      "report.md",
    ];
    expect(pickLatestRun(names, (name) => !name.includes("empty"))).toBe(
      "2026-12-09_09-00-00_b",
    );
    expect(pickLatestRun(names, () => false)).toBeNull();
  });
});
