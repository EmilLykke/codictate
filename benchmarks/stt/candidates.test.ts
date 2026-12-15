/**
 * Candidate GGUFs: the `--candidate` flag's shape, which ids and files are accepted, the
 * sha256 recorded beside every Sample, and the resume check that the weights did not change.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  CANDIDATE_BASE_MODEL_ID,
  candidateFileKind,
  candidateGguf,
  candidateOf,
  candidateResumeError,
  candidateSpecError,
  catalogModelIdFor,
  isCandidateModelId,
  parseCandidateFlag,
  sha256OfFileSync,
  type CandidateFileKind,
} from "./candidates";

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});
function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "codictate-candidates-"));
  roots.push(root);
  return root;
}

const GGUF = "/Users/me/codictator/codictator-r1-q4_k.gguf";
const context = (
  overrides: Partial<Parameters<typeof candidateSpecError>[1]> = {},
) => ({
  takenIds: [] as string[],
  platform: "darwin" as NodeJS.Platform,
  fileKind: (): CandidateFileKind => "file",
  ...overrides,
});

describe("parseCandidateFlag", () => {
  test("splits <id>=<path> at the first =", () => {
    expect(parseCandidateFlag(`candidate-codictator-r1=${GGUF}`)).toEqual({
      modelId: "candidate-codictator-r1",
      ggufPath: GGUF,
    });
    expect(parseCandidateFlag("candidate-x=/a=b.gguf")).toEqual({
      modelId: "candidate-x",
      ggufPath: "/a=b.gguf",
    });
  });

  for (const raw of [undefined, "", "--term-test", "candidate-x", `=${GGUF}`]) {
    test(`refuses ${JSON.stringify(raw)}`, () => {
      expect(parseCandidateFlag(raw)).toHaveProperty("error");
    });
  }
});

describe("candidateSpecError", () => {
  const spec = { modelId: "candidate-codictator-r1", ggufPath: GGUF };

  test("accepts a prefixed id and an absolute .gguf that exists", () => {
    expect(candidateSpecError(spec, context())).toBeNull();
    expect(
      candidateSpecError(
        { modelId: "candidate-codictator-r1.2-q4_k", ggufPath: GGUF },
        context(),
      ),
    ).toBeNull();
  });

  test("the id must carry the candidate prefix", () => {
    expect(
      candidateSpecError({ ...spec, modelId: "codictator-r1" }, context()),
    ).toContain('must start with "candidate-"');
  });

  test("the id may not hold uppercase or the stage id separator", () => {
    for (const modelId of ["candidate-R1", "candidate-a__b", "candidate-"]) {
      expect(candidateSpecError({ ...spec, modelId }, context())).toContain(
        "lowercase",
      );
    }
  });

  test("one id cannot name two sets of weights", () => {
    expect(
      candidateSpecError(
        spec,
        context({ takenIds: ["candidate-codictator-r1"] }),
      ),
    ).toContain("given twice");
  });

  test("the path must be absolute, a .gguf, and a file", () => {
    expect(
      candidateSpecError({ ...spec, ggufPath: "r1.gguf" }, context()),
    ).toContain("absolute");
    expect(
      candidateSpecError({ ...spec, ggufPath: "/m/r1.bin" }, context()),
    ).toContain(".gguf");
    expect(
      candidateSpecError(spec, context({ fileKind: () => "missing" })),
    ).toContain("does not exist");
    expect(
      candidateSpecError(spec, context({ fileKind: () => "not-a-file" })),
    ).toContain("not a file");
  });

  test("macOS only: the GGUF runs on parakeet.cpp", () => {
    expect(candidateSpecError(spec, context({ platform: "win32" }))).toContain(
      "macOS",
    );
  });
});

describe("ids", () => {
  test("a candidate id is never a catalog id, and runs as Fluid Speech Pro", () => {
    expect(isCandidateModelId("candidate-codictator-r1")).toBe(true);
    expect(isCandidateModelId(CANDIDATE_BASE_MODEL_ID)).toBe(false);
    const candidate = candidateGguf(
      { modelId: "candidate-codictator-r1", ggufPath: GGUF },
      "a".repeat(64),
    );
    expect(candidate.baseModelId).toBe("fluid-speech-pro-q4_k");
    const byId = new Map([[candidate.modelId, candidate]]);
    expect(catalogModelIdFor("candidate-codictator-r1", byId)).toBe(
      "fluid-speech-pro-q4_k",
    );
    expect(catalogModelIdFor("large-v3-turbo-q5_0", byId)).toBe(
      "large-v3-turbo-q5_0",
    );
  });
});

describe("files", () => {
  test("sha256 matches the file's bytes, read in chunks", () => {
    const path = join(tempRoot(), "r1.gguf");
    const bytes = Buffer.alloc(9 * 1024 * 1024 + 17, 7);
    writeFileSync(path, bytes);
    expect(sha256OfFileSync(path)).toBe(
      createHash("sha256").update(bytes).digest("hex"),
    );
  });

  test("candidateFileKind tells a file from a directory from nothing", () => {
    const root = tempRoot();
    const path = join(root, "r1.gguf");
    writeFileSync(path, "x");
    expect(candidateFileKind(path)).toBe("file");
    expect(candidateFileKind(root)).toBe("not-a-file");
    expect(candidateFileKind(join(root, "missing.gguf"))).toBe("missing");
  });
});

describe("plans and resume", () => {
  const candidate = candidateGguf(
    { modelId: "candidate-codictator-r1", ggufPath: GGUF },
    "a".repeat(64),
  );

  test("candidateOf reads the plan's candidate, and nothing from a catalog plan", () => {
    expect(candidateOf({ model: "x", candidate })).toEqual(candidate);
    expect(candidateOf({ model: "x" })).toBeNull();
    expect(candidateOf({ candidate: { modelId: "x" } })).toBeNull();
    expect(candidateOf(null)).toBeNull();
  });

  test("a resume runs only on the same weights", () => {
    expect(
      candidateResumeError(candidate, {
        kind: "file",
        sha256: () => "a".repeat(64),
      }),
    ).toBeNull();
    expect(
      candidateResumeError(candidate, {
        kind: "file",
        sha256: () => "b".repeat(64),
      }),
    ).toContain("has changed");
    expect(
      candidateResumeError(candidate, {
        kind: "missing",
        sha256: () => {
          throw new Error("never hashed");
        },
      }),
    ).toContain("no longer on disk");
  });
});
