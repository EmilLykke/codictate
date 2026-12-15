/**
 * Candidate GGUFs and FLEURS sv_se/fi_fi never reach `benchmarks/results/`: which runs may
 * start, which writes are refused, and what `--aggregate` finds.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  assertUnpublishedWriteAllowed,
  isUnpublishedMeasurement,
  UNPUBLISHED_FLEURS_LANGUAGES,
  unpublishedContamination,
  unpublishedRunRefusal,
} from "./unpublished";
import { DEFAULT_FLEURS_LANGUAGES } from "../scripts/download-fleurs";
import { V2_RECORDS_DIRNAME } from "./results-schema";

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});
function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "codictate-unpublished-"));
  roots.push(root);
  return root;
}

const PRODUCTION = "/repo/benchmarks/results";
const refusal = (
  overrides: Partial<Parameters<typeof unpublishedRunRefusal>[0]>,
) =>
  unpublishedRunRefusal({
    candidateIds: [],
    fleursLanguages: [],
    termTest: false,
    out: undefined,
    productionResultsDir: PRODUCTION,
    ...overrides,
  });

describe("the languages", () => {
  test("sv_se and fi_fi are unpublished, and not in the default publication set", () => {
    expect([...UNPUBLISHED_FLEURS_LANGUAGES]).toEqual(["sv_se", "fi_fi"]);
    for (const language of UNPUBLISHED_FLEURS_LANGUAGES) {
      expect(DEFAULT_FLEURS_LANGUAGES).not.toContain(language);
    }
  });

  test("a measurement is unpublished by its model or its FLEURS language", () => {
    const m = (model: string, datasetId: string) =>
      isUnpublishedMeasurement({ model, datasetId });
    expect(m("candidate-r1", "fleurs/da_dk")).toBe(true);
    expect(m("candidate-r1", "termtest/en-v1")).toBe(true);
    expect(m("large-v3-turbo-q5_0", "fleurs/sv_se")).toBe(true);
    expect(m("large-v3-turbo-q5_0", "fleurs/fi_fi")).toBe(true);
    expect(m("large-v3-turbo-q5_0", "fleurs/da_dk")).toBe(false);
    expect(m("large-v3-turbo-q5_0", "librispeech/test-clean")).toBe(false);
  });
});

describe("unpublishedRunRefusal: the first wall", () => {
  test("an ordinary publication run passes", () => {
    expect(refusal({ fleursLanguages: ["da_dk", "hu_hu"] })).toBeNull();
  });

  test("a candidate needs --term-test or an --out outside production", () => {
    const candidateIds = ["candidate-r1"];
    expect(refusal({ candidateIds })?.[0]).toContain(
      "--candidate candidate-r1",
    );
    expect(
      refusal({ candidateIds, out: join(PRODUCTION, "smoke") })?.[0],
    ).toContain("--term-test or an absolute --out");
    expect(refusal({ candidateIds, termTest: true })).toBeNull();
    expect(refusal({ candidateIds, out: "/Users/me/bench/r1" })).toBeNull();
  });

  test("sv_se and fi_fi need an --out outside production", () => {
    expect(refusal({ fleursLanguages: ["da_dk", "sv_se"] })?.[0]).toContain(
      "--languages sv_se",
    );
    expect(
      refusal({ fleursLanguages: ["fi_fi"], out: PRODUCTION })?.[0],
    ).toContain("--languages fi_fi");
    expect(
      refusal({
        fleursLanguages: ["da_dk", "sv_se", "fi_fi"],
        out: "/Users/me/bench/nordic",
      }),
    ).toBeNull();
  });
});

describe("assertUnpublishedWriteAllowed: the second wall", () => {
  const candidate = { model: "candidate-r1", datasetId: "fleurs/da_dk" };
  const swedish = { model: "large-v3-turbo-q5_0", datasetId: "fleurs/sv_se" };
  const danish = { model: "large-v3-turbo-q5_0", datasetId: "fleurs/da_dk" };

  test("refused inside production, allowed anywhere else", () => {
    const runDir = join(PRODUCTION, "2026-12-15_08-00-00_x");
    for (const measurement of [candidate, swedish]) {
      expect(() =>
        assertUnpublishedWriteAllowed(runDir, measurement, PRODUCTION),
      ).toThrow(/production/);
      expect(() =>
        assertUnpublishedWriteAllowed(
          "/Users/me/bench/x/2026-12-15_08-00-00_x",
          measurement,
          PRODUCTION,
        ),
      ).not.toThrow();
    }
    expect(() =>
      assertUnpublishedWriteAllowed(runDir, danish, PRODUCTION),
    ).not.toThrow();
  });
});

describe("unpublishedContamination: the third wall", () => {
  function writeV2(
    root: string,
    run: string,
    file: string,
    body: unknown,
  ): string {
    const dir = join(root, run, V2_RECORDS_DIRNAME);
    mkdirSync(dir, { recursive: true });
    const path = join(dir, file);
    writeFileSync(path, typeof body === "string" ? body : JSON.stringify(body));
    return path;
  }

  test("finds candidate and sv_se plans and records, and nothing else", () => {
    const root = tempRoot();
    const candidatePlan = writeV2(
      root,
      "2026-12-15_08-00-00_a",
      "da_dk__crispasr__candidate-r1.plan.json",
      { model: "candidate-r1", datasetId: "fleurs/da_dk" },
    );
    const swedishRecord = writeV2(
      root,
      "2026-12-15_08-00-00_b",
      "sv_se__crispasr__large-v3-turbo-q5_0.run.json",
      { model: "large-v3-turbo-q5_0", datasetId: "fleurs/sv_se" },
    );
    writeV2(
      root,
      "2026-12-15_08-00-00_b",
      "da_dk__crispasr__large-v3-turbo-q5_0.run.json",
      { model: "large-v3-turbo-q5_0", datasetId: "fleurs/da_dk" },
    );
    writeV2(root, "2026-12-15_08-00-00_c", "broken.run.json", "{not json");
    writeV2(root, "not-a-run", "x.run.json", {
      model: "candidate-r1",
      datasetId: "fleurs/da_dk",
    });
    expect(unpublishedContamination(root)).toEqual([
      candidatePlan,
      swedishRecord,
    ]);
  });

  test("a missing tree holds nothing", () => {
    expect(unpublishedContamination(join(tempRoot(), "absent"))).toEqual([]);
  });
});
