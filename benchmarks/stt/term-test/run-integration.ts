/**
 * The Term Test's side of `benchmarks/run-stt.ts`: where its results live, the flags that
 * select it, the walls that keep it out of the publication tree, and `--term-test-report`.
 *
 * Kept out of the run script so the runner change there stays small, and so every rule
 * here is a pure function a test can call without starting a Benchmark Run.
 *
 * The one invariant everything else serves: **a Term Test result never lands under
 * `benchmarks/results/`.** The website ingests every run directory there, `_v2/*.run.json`
 * included, with no allow-list, so a Term Test record in that tree would be published as a
 * Benchmark Run (ADR-0016). Three walls, each enough on its own:
 *
 * 1. `--term-test` moves the results tree to `benchmarks/term-test/results/` (or an
 *    absolute `--out`), and the run refuses to start when that tree is the production one.
 * 2. Every Run Plan and run record write checks its `datasetId`: a `termtest/` one is
 *    refused under the production tree whatever the flags said.
 * 3. `--aggregate` refuses a tree holding any Term Test result, so one that got in by hand
 *    still cannot reach `stt.json` at the results root.
 */

import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import { transcriptionLanguageAllowedForModel } from "../../../src/shared/speech-models";
import { poolSamples, type RunRecordV2 } from "../../contract";
import { CODICTATE_V2_HARNESS, V2_RECORDS_DIRNAME } from "../results-schema";
import {
  completedV2Records,
  loadV2Stages,
  V2_PLAN_SUFFIX,
  V2_RECORD_SUFFIX,
} from "../coverage";
import type { ManifestEntry } from "../../scripts/build-manifests";
import {
  downloadTermTest,
  verifyTermTestAudio,
} from "../../scripts/download-term-test";
import {
  isTermTestLanguage,
  loadTermTestDataset,
  TERM_TEST_LANGUAGES,
  TERM_TEST_VERSION,
} from "./dataset";
import {
  buildTermTestManifests,
  TERM_TEST_CORPUS,
  termTestDatasetKeys,
  termTestLanguageOf,
} from "./manifest";
import {
  summarizeTermTest,
  type TermTestLeafInput,
  type TermTestScoredSample,
} from "./summarize";
import { renderTermTestReport } from "./report";

/** `benchmarks/term-test/`: the committed Term Test data and its own results tree. */
export const TERM_TEST_DIR = join(import.meta.dir, "..", "..", "term-test");

/**
 * Where Term Test runs are written and read unless an absolute `--out` says otherwise.
 * Never under `benchmarks/results/`; see the module comment.
 */
export const TERM_TEST_RESULTS_DIR = join(TERM_TEST_DIR, "results");

/** The bootstrap seed `--term-test-report` uses, so a report is reproducible. */
export const TERM_TEST_REPORT_SEED = 42;

/**
 * `--term-test en,da` or `--term-test all`, as a list of languages, or the refusal.
 *
 * `all` means every language the current version has pools for. An unknown language is
 * refused rather than dropped, so a typo cannot silently shrink the run.
 */
export function parseTermTestSelection(
  raw: string | undefined,
  known: readonly string[] = TERM_TEST_LANGUAGES,
): { languages: string[] } | { error: string } {
  const trimmed = (raw ?? "").trim();
  if (trimmed === "" || trimmed.startsWith("--")) {
    return {
      error: `--term-test needs the languages to run: a comma-separated list (${known.join(",")}) or all.`,
    };
  }
  if (trimmed === "all") return { languages: [...known] };
  const languages = [...new Set(trimmed.split(",").map((v) => v.trim()))];
  const unknown = languages.filter((language) => !known.includes(language));
  if (unknown.length > 0) {
    return {
      error: `unknown --term-test language ${unknown.join(", ")}. Known: ${known.join(", ")}, all`,
    };
  }
  return { languages };
}

/**
 * The flags `--term-test` cannot be combined with, judged on the argv tokens, or `null`.
 *
 * On the tokens rather than the parsed flags because the parser fills in defaults: once it
 * has, "--languages es_419,da_dk,hu_hu was typed" and "it defaulted to that" look alike.
 */
export function termTestFlagRefusal(argv: readonly string[]): string[] | null {
  if (!argv.includes("--term-test")) return null;
  for (const flag of ["--splits", "--languages"]) {
    if (argv.includes(flag)) {
      return [
        `Error: --term-test cannot be combined with ${flag}.`,
        "  A Term Test run measures only the Term Test pools; LibriSpeech and FLEURS runs are publication runs and write to benchmarks/results/. Run them as a separate invocation.",
      ];
    }
  }
  if (argv.includes("--resume")) {
    return [
      "Error: --term-test cannot be combined with --resume.",
      "  A resume re-reads the Run Plans its run was started with, and finds a Term Test run in benchmarks/term-test/results/ by its run id alone. Drop --term-test.",
    ];
  }
  if (argv.includes("--aggregate")) {
    return [
      "Error: --term-test cannot be combined with --aggregate.",
      "  --aggregate builds the published stt.json; Term Test results are never aggregated. Use --term-test-report for the Term Test's own report.",
    ];
  }
  if (!argv.includes("--models") && !argv.includes("--candidate")) {
    return [
      "Error: --term-test needs --models or --candidate.",
      "  The interactive picker offers publication runs only. Name the Speech Models: --term-test all --models fluid-speech-pro-q4_k,large-v3-turbo-q5_0",
    ];
  }
  return null;
}

/** Whether `child` is `parent` or anywhere inside it, after resolving both. */
export function isSameOrInside(child: string, parent: string): boolean {
  const rel = relative(resolve(parent), resolve(child));
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

/**
 * Throws when a Term Test results tree is, or sits inside, the production results tree.
 *
 * The production tree is passed in so the rule is testable against a temporary one;
 * `run-stt.ts` wraps it as `assertTermTestIsolated` with the real path.
 */
export function assertTermTestIsolatedFrom(
  resultsDir: string,
  productionResultsDir: string,
): void {
  if (isSameOrInside(resultsDir, productionResultsDir)) {
    throw new Error(
      `Term Test results cannot be written to ${resultsDir}: it is inside the production ` +
        `results tree ${productionResultsDir}, which the website publishes every run ` +
        `directory of. Drop --out to use ${TERM_TEST_RESULTS_DIR}, or pass an absolute ` +
        `--out outside benchmarks/results/ (ADR-0016).`,
    );
  }
}

export function isTermTestDatasetId(datasetId: string): boolean {
  return datasetId.startsWith(`${TERM_TEST_CORPUS}/`);
}

/** `termtest/en-v1` -> `en-v1`, or `null` for any other corpus. */
export function termTestKeyOf(datasetId: string): string | null {
  return isTermTestDatasetId(datasetId)
    ? datasetId.slice(TERM_TEST_CORPUS.length + 1)
    : null;
}

/**
 * The second wall: a write of a Term Test plan or record into the production tree throws,
 * whatever the flags said. Every other write passes untouched.
 */
export function assertTermTestWriteAllowed(
  runDir: string,
  datasetId: string,
  productionResultsDir: string,
): void {
  if (!isTermTestDatasetId(datasetId)) return;
  assertTermTestIsolatedFrom(runDir, productionResultsDir);
}

/**
 * Whether a Speech Model can transcribe a Term Test pool's language. A model × pool pair
 * that cannot (Cohere Transcribe on Danish, Edda on English) is skipped in the plan rather
 * than measured as a failure.
 */
export function modelTranscribesTermTestLanguage(
  modelId: string,
  language: string,
): boolean {
  return transcriptionLanguageAllowedForModel(modelId, language);
}

/**
 * Every Term Test result in a results tree, as file paths: run `stt.json` files with a
 * non-empty `termTest` block, and `_v2` plans or records with a `termtest/` datasetId.
 *
 * The third wall. `--aggregate` refuses to run while this is non-empty, because the merge
 * it writes is what the website and the model picker's ratings are built from.
 */
export function termTestContamination(resultsBaseDir: string): string[] {
  if (!existsSync(resultsBaseDir)) return [];
  const found: string[] = [];
  const readJson = (path: string): unknown => {
    try {
      return JSON.parse(readFileSync(path, "utf-8"));
    } catch {
      return null;
    }
  };
  for (const runName of readdirSync(resultsBaseDir).sort()) {
    if (!/^\d{4}-\d{2}-\d{2}/.test(runName)) continue;
    const sttPath = join(resultsBaseDir, runName, "stt.json");
    if (existsSync(sttPath)) {
      const termTest = (readJson(sttPath) as { termTest?: unknown } | null)
        ?.termTest;
      if (
        termTest &&
        typeof termTest === "object" &&
        Object.keys(termTest).length > 0
      ) {
        found.push(sttPath);
      }
    }
    const v2Dir = join(resultsBaseDir, runName, V2_RECORDS_DIRNAME);
    if (!existsSync(v2Dir)) continue;
    for (const fileName of readdirSync(v2Dir).sort()) {
      if (
        !fileName.endsWith(V2_RECORD_SUFFIX) &&
        !fileName.endsWith(V2_PLAN_SUFFIX)
      ) {
        continue;
      }
      const path = join(v2Dir, fileName);
      const datasetId = (readJson(path) as { datasetId?: unknown } | null)
        ?.datasetId;
      if (typeof datasetId === "string" && isTermTestDatasetId(datasetId)) {
        found.push(path);
      }
    }
  }
  return found;
}

/** One Term Test pool on disk, before the run script splits off its warmups. */
export interface TermTestPoolInput {
  datasetKey: string;
  language: string;
  entries: ManifestEntry[];
}

/**
 * The Term Test pools on disk for these languages. A missing pool (audio not downloaded,
 * no own recordings) is absent from the result; a partial one is refused by the manifest
 * builder, loudly.
 */
export function termTestPoolInputs(
  datasetsDir: string,
  languages: readonly string[],
  termTestDir: string = TERM_TEST_DIR,
): TermTestPoolInput[] {
  if (languages.length === 0) return [];
  const unknown = languages.filter((language) => !isTermTestLanguage(language));
  if (unknown.length > 0) {
    throw new Error(`Not a Term Test language: ${unknown.join(", ")}.`);
  }
  const manifests = buildTermTestManifests(datasetsDir, termTestDir, {
    version: TERM_TEST_VERSION,
    languages: languages.filter(isTermTestLanguage),
    // Durations are read only for the clips a stage measures (`hydrateDurations`).
    withDurations: false,
  });
  return Object.entries(manifests).map(([datasetKey, entries]) => ({
    datasetKey,
    language: termTestLanguageOf(datasetKey),
    entries,
  }));
}

/**
 * The download step of a Term Test run: fetch the TTS audio when it is published and not
 * already on disk and verified. While `hfRevision` is null (audio not yet published) the
 * TTS pools are left to the manifest, which skips them when absent; the own-recording
 * pools never download, they are local by definition.
 */
export async function ensureTermTestAudio(datasetsDir: string): Promise<void> {
  const { audioLock } = loadTermTestDataset(TERM_TEST_VERSION);
  if (audioLock.hfRevision === null) {
    console.log(
      `[term-test] v${TERM_TEST_VERSION} audio is not published yet (hfRevision is null in audio-lock.json); TTS pools run only if already on disk`,
    );
    return;
  }
  const problems = verifyTermTestAudio(
    audioLock,
    TERM_TEST_VERSION,
    datasetsDir,
  );
  if (audioLock.clips.length > 0 && problems.length === 0) {
    console.log(
      `[term-test] v${TERM_TEST_VERSION}: ${audioLock.clips.length} clips already on disk and verified`,
    );
    return;
  }
  await downloadTermTest(TERM_TEST_VERSION);
}

/** The Term Test pools a version would have, for the plan's "skipped, not on disk" lines. */
export function expectedTermTestKeys(
  languages: readonly string[],
  version = TERM_TEST_VERSION,
): string[] {
  return termTestDatasetKeys(version).filter((key) =>
    languages.includes(termTestLanguageOf(key)),
  );
}

/** A Term Test Sample's sentence id: recorded on the Sample, else the clip's file name. */
function sentenceIdOf(sample: { clipId: string; sentenceId?: string }): string {
  return sample.sentenceId ?? basename(sample.clipId).replace(/\.wav$/i, "");
}

/**
 * The summarizer's inputs from completed run records: Codictate's own Term Test buckets,
 * pooled per clip exactly like publication runs (a later rerun of a clip replaces the
 * earlier measurement), one input per (dataset key, Speech Model).
 *
 * A Term Test Sample without `hypothesis` is refused: scoring it as `""` would report the
 * model as missing every term on a clip whose transcript was simply never recorded.
 */
export function termTestReportInputs(
  records: readonly RunRecordV2[],
): TermTestLeafInput[] {
  const termRecords = records.filter(
    (record) =>
      record.harness === CODICTATE_V2_HARNESS &&
      isTermTestDatasetId(record.datasetId),
  );
  const inputs: TermTestLeafInput[] = [];
  for (const bucket of poolSamples(termRecords).buckets) {
    const datasetKey = termTestKeyOf(bucket.datasetId);
    if (datasetKey === null) continue;
    const samples: TermTestScoredSample[] = bucket.samples.map((sample) => {
      const hypothesis = (sample as { hypothesis?: unknown }).hypothesis;
      if (typeof hypothesis !== "string") {
        throw new Error(
          `Term Test Sample ${sample.clipId} in ${sample.runId} has no hypothesis. ` +
            `Term scores are recomputed from the raw transcript, so a Sample without one ` +
            `cannot be scored.`,
        );
      }
      return {
        clipId: sample.clipId,
        sentenceId: sentenceIdOf(sample),
        status: sample.status,
        isWarmup: sample.isWarmup,
        wordErrors: sample.wordErrors,
        referenceWords: sample.referenceWords,
        hypothesis,
      };
    });
    inputs.push({ datasetKey, modelId: bucket.model, samples });
  }
  return inputs;
}

/**
 * `--term-test-report`: score every completed Term Test record in `resultsDir` and write
 * `report.md` and `summary.json` at its root. Reads and writes nothing else.
 */
export function writeTermTestReport(
  resultsDir: string,
  productionResultsDir: string,
  now: () => Date = () => new Date(),
): { reportPath: string; summaryPath: string; inputCount: number } {
  assertTermTestIsolatedFrom(resultsDir, productionResultsDir);
  const records = completedV2Records(loadV2Stages(resultsDir));
  const inputs = termTestReportInputs(records);
  const dataset = loadTermTestDataset(TERM_TEST_VERSION);
  const summary = summarizeTermTest(inputs, dataset, {
    seed: TERM_TEST_REPORT_SEED,
  });
  const markdown = renderTermTestReport(summary, {
    generatedAt: now().toISOString(),
    termTestVersion: TERM_TEST_VERSION,
  });
  mkdirSync(resultsDir, { recursive: true });
  const reportPath = join(resultsDir, "report.md");
  const summaryPath = join(resultsDir, "summary.json");
  writeFileSync(reportPath, markdown);
  writeFileSync(summaryPath, `${JSON.stringify(summary, null, 2)}\n`);
  return { reportPath, summaryPath, inputCount: inputs.length };
}
