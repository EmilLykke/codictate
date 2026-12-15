/**
 * Candidate GGUFs: a local Parakeet GGUF that is not in the Speech Model catalog, measured
 * by the speech benchmark under its own candidate Model ID (codictate#116, "Scoring").
 *
 * A candidate runs exactly like {@link CANDIDATE_BASE_MODEL_ID} does: the same Parakeet
 * Native Helper session, the same decoding, the same automatic language and the same ITN.
 * The only difference is the weights file the helper loads. That is what makes a
 * candidate's numbers comparable with Fluid Speech Pro's.
 *
 * Candidate results never reach the publication tree (`unpublished.ts` holds that rule).
 * Kept out of the run script so every rule here is a pure function a test can call
 * without starting a Benchmark Run.
 */

import { closeSync, openSync, readSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { isAbsolute } from "node:path";
import {
  getSpeechModel,
  PARAKEET_ENGINE_ID,
} from "../../src/shared/speech-models";

/**
 * Every candidate Model ID starts with this, so a candidate can never be mistaken for a
 * catalog Speech Model in a record, a report or a cursor, and a later catalog entry for
 * the shipped model (say `codictator-q4_k`) can never collide with one.
 */
export const CANDIDATE_MODEL_ID_PREFIX = "candidate-";

/** The catalog Speech Model a candidate runs exactly like: Codictator's student. */
export const CANDIDATE_BASE_MODEL_ID = "fluid-speech-pro-q4_k";

/** A candidate as recorded on its Run Plans and run records. */
export interface CandidateGguf {
  /** The candidate Model ID the results are recorded under. */
  modelId: string;
  /** The catalog Speech Model it runs like, for engine, language and Harness decisions. */
  baseModelId: string;
  /** Absolute path of the GGUF the Parakeet helper loads. */
  ggufPath: string;
  /** Lowercase hex sha256 of that file when the run was planned. */
  sha256: string;
}

export function isCandidateModelId(modelId: string): boolean {
  return modelId.startsWith(CANDIDATE_MODEL_ID_PREFIX);
}

/**
 * Lowercase letters, digits, `.`, `_` and `-` after the prefix. Never `__`: it is the
 * stage id separator (`stageIdFor` in `run-stt.ts`), so a Model ID holding one would split
 * into the wrong three parts on a resume.
 */
const CANDIDATE_ID_PATTERN = /^candidate-[a-z0-9][a-z0-9._-]*$/;

/**
 * `--candidate <id>=<absolute path>`, split, or the refusal. Only the shape is judged here;
 * {@link candidateSpecError} judges the id and the file.
 */
export function parseCandidateFlag(
  raw: string | undefined,
): { modelId: string; ggufPath: string } | { error: string } {
  const value = (raw ?? "").trim();
  const equals = value.indexOf("=");
  if (value === "" || value.startsWith("--") || equals <= 0) {
    return {
      error: `--candidate needs <id>=<absolute path to a .gguf>, e.g. --candidate ${CANDIDATE_MODEL_ID_PREFIX}codictator-r1=/Users/me/codictator/codictator-r1-q4_k.gguf`,
    };
  }
  return {
    modelId: value.slice(0, equals),
    ggufPath: value.slice(equals + 1),
  };
}

/** What a candidate's file looks like on disk, injected so the rule is testable. */
export type CandidateFileKind = "file" | "missing" | "not-a-file";

export function candidateFileKind(path: string): CandidateFileKind {
  try {
    return statSync(path).isFile() ? "file" : "not-a-file";
  } catch {
    return "missing";
  }
}

/**
 * Why a candidate cannot be measured, or `null` when it can.
 *
 * `takenIds` is every other Model ID this run measures (`--models` and the candidates
 * before this one), so one id can never name two sets of weights.
 */
export function candidateSpecError(
  spec: { modelId: string; ggufPath: string },
  context: {
    takenIds: readonly string[];
    platform: NodeJS.Platform;
    fileKind: (path: string) => CandidateFileKind;
  },
): string | null {
  const { modelId, ggufPath } = spec;
  if (context.platform !== "darwin") {
    return `--candidate runs a Parakeet GGUF through parakeet.cpp, which Codictate's Parakeet helper uses on macOS only. This host is ${context.platform}.`;
  }
  if (!isCandidateModelId(modelId)) {
    return `candidate id "${modelId}" must start with "${CANDIDATE_MODEL_ID_PREFIX}", so it can never be read as a catalog Speech Model (e.g. ${CANDIDATE_MODEL_ID_PREFIX}codictator-r1).`;
  }
  if (!CANDIDATE_ID_PATTERN.test(modelId) || modelId.includes("__")) {
    return `candidate id "${modelId}" may hold only lowercase letters, digits, ".", "_" and "-" after the prefix, and never "__".`;
  }
  if (getSpeechModel(modelId)) {
    return `candidate id "${modelId}" is a catalog Model ID. Pick another id.`;
  }
  if (context.takenIds.includes(modelId)) {
    return `candidate id "${modelId}" is given twice. Each candidate needs its own id.`;
  }
  if (!isAbsolute(ggufPath)) {
    return `candidate ${modelId}: ${ggufPath} must be an absolute path.`;
  }
  if (!ggufPath.toLowerCase().endsWith(".gguf")) {
    return `candidate ${modelId}: ${ggufPath} is not a .gguf file. The Parakeet helper on macOS loads one GGUF.`;
  }
  const kind = context.fileKind(ggufPath);
  if (kind === "missing")
    return `candidate ${modelId}: ${ggufPath} does not exist.`;
  if (kind === "not-a-file")
    return `candidate ${modelId}: ${ggufPath} is not a file.`;
  return null;
}

/** Lowercase hex sha256 of a file, read in chunks so a GGUF never sits in memory whole. */
export function sha256OfFileSync(path: string): string {
  const hash = createHash("sha256");
  const buffer = Buffer.allocUnsafe(8 * 1024 * 1024);
  const fd = openSync(path, "r");
  try {
    for (;;) {
      const read = readSync(fd, buffer, 0, buffer.length, null);
      if (read === 0) break;
      hash.update(buffer.subarray(0, read));
    }
  } finally {
    closeSync(fd);
  }
  return hash.digest("hex");
}

/** A validated spec as the candidate a run records. */
export function candidateGguf(
  spec: { modelId: string; ggufPath: string },
  sha256: string,
): CandidateGguf {
  return {
    modelId: spec.modelId,
    baseModelId: CANDIDATE_BASE_MODEL_ID,
    ggufPath: spec.ggufPath,
    sha256,
  };
}

/** The catalog Model ID to ask engine, language and Harness questions with. */
export function catalogModelIdFor(
  modelId: string,
  candidates: ReadonlyMap<string, CandidateGguf>,
): string {
  return candidates.get(modelId)?.baseModelId ?? modelId;
}

/**
 * The candidate a Run Plan or run record carries, or `null` when it carries none or one
 * that is malformed. The `candidate` field is an addition beside the contract's own
 * fields (the guards accept extra fields), like a Term Test Sample's `hypothesis`.
 */
export function candidateOf(value: unknown): CandidateGguf | null {
  const candidate = (value as { candidate?: unknown } | null)?.candidate;
  if (!candidate || typeof candidate !== "object") return null;
  const c = candidate as Partial<CandidateGguf>;
  if (
    typeof c.modelId !== "string" ||
    typeof c.baseModelId !== "string" ||
    typeof c.ggufPath !== "string" ||
    typeof c.sha256 !== "string"
  ) {
    return null;
  }
  return {
    modelId: c.modelId,
    baseModelId: c.baseModelId,
    ggufPath: c.ggufPath,
    sha256: c.sha256,
  };
}

/**
 * Why a resumed candidate stage cannot run, or `null`: its GGUF must still be the file
 * the plan was made with, or the resumed Samples would measure other weights under the
 * same Model ID.
 */
export function candidateResumeError(
  candidate: CandidateGguf,
  current: { kind: CandidateFileKind; sha256: () => string },
): string | null {
  if (current.kind !== "file") {
    return `candidate ${candidate.modelId}: ${candidate.ggufPath} is no longer on disk. Restore it, or delete the run directory.`;
  }
  const sha256 = current.sha256();
  if (sha256 !== candidate.sha256) {
    return `candidate ${candidate.modelId}: ${candidate.ggufPath} has changed since the run was planned (sha256 ${sha256}, planned ${candidate.sha256}). Resuming would record other weights under the same Model ID. Start a new run under a new candidate id.`;
  }
  if (getSpeechModel(candidate.baseModelId)?.engine !== PARAKEET_ENGINE_ID) {
    return `candidate ${candidate.modelId}: base Speech Model ${candidate.baseModelId} is not a Parakeet Speech Model.`;
  }
  return null;
}
