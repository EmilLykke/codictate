/**
 * Measurements that must never reach the publication tree, `benchmarks/results/`.
 *
 * The site ingests every run directory there and `--aggregate` builds the app's ratings
 * from it (ADR-0016), so two kinds of measurement are kept out:
 *
 * - **Candidate GGUFs** (`candidates.ts`): weights that are not a catalog Speech Model.
 *   Allowed only on a Term Test run (its tree is already isolated) or into an absolute
 *   `--out` outside `benchmarks/results/`.
 * - **Unpublished FLEURS languages** (`sv_se`, `fi_fi`): added for Codictator's Nordic pass
 *   bar (codictate#116). Measured only into an `--out` outside `benchmarks/results/`, so the
 *   app's ratings and the site do not shift until the whole catalog is measured on them.
 *
 * The same three walls as the Term Test's: the run refuses to start, every plan and record
 * write is checked, and `--aggregate` on the production tree refuses while one is there.
 */

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { UNPUBLISHED_FLEURS_LANGUAGES } from "../scripts/download-fleurs";
import { V2_PLAN_SUFFIX, V2_RECORD_SUFFIX } from "./coverage";
import { V2_RECORDS_DIRNAME } from "./results-schema";
import { isSameOrInside } from "./term-test/run-integration";
import { isCandidateModelId } from "./candidates";

export { UNPUBLISHED_FLEURS_LANGUAGES };

export function isUnpublishedFleursLanguage(language: string): boolean {
  return (UNPUBLISHED_FLEURS_LANGUAGES as readonly string[]).includes(language);
}

/** Whether a plan or record with this model and dataset must stay out of the production tree. */
export function isUnpublishedMeasurement(measurement: {
  model: string;
  datasetId: string;
}): boolean {
  if (isCandidateModelId(measurement.model)) return true;
  return (
    measurement.datasetId.startsWith("fleurs/") &&
    isUnpublishedFleursLanguage(measurement.datasetId.slice("fleurs/".length))
  );
}

/**
 * The first wall: why this invocation may not start, or `null`.
 *
 * `out` is the `--out` flag as typed (absent: the run writes to the production tree, or
 * to the Term Test tree on a Term Test run).
 */
export function unpublishedRunRefusal(input: {
  candidateIds: readonly string[];
  fleursLanguages: readonly string[];
  termTest: boolean;
  out: string | undefined;
  productionResultsDir: string;
}): string[] | null {
  const outsideProduction =
    input.out !== undefined &&
    !isSameOrInside(input.out, input.productionResultsDir);

  if (input.candidateIds.length > 0 && !input.termTest && !outsideProduction) {
    return [
      `Error: --candidate ${input.candidateIds.join(", ")} needs --term-test or an absolute --out outside ${input.productionResultsDir}.`,
      "  A candidate GGUF is not a catalog Speech Model, and the site publishes every run directory in benchmarks/results/.",
      "  Score it on the Term Test (--term-test all), or measure FLEURS/LibriSpeech into its own tree: --out /Users/me/bench/codictator-r1",
    ];
  }

  const unpublished = input.fleursLanguages.filter(isUnpublishedFleursLanguage);
  if (unpublished.length > 0 && !outsideProduction) {
    return [
      `Error: --languages ${unpublished.join(",")} needs an absolute --out outside ${input.productionResultsDir}.`,
      `  FLEURS ${UNPUBLISHED_FLEURS_LANGUAGES.join(" and ")} are measured apart until the whole catalog has been, so the app's ratings and the site do not shift (codictate#116).`,
      "  Pass --out /Users/me/bench/nordic, for example.",
    ];
  }
  return null;
}

/** The second wall: a write of an unpublished plan or record into the production tree throws. */
export function assertUnpublishedWriteAllowed(
  runDir: string,
  measurement: { model: string; datasetId: string },
  productionResultsDir: string,
): void {
  if (!isUnpublishedMeasurement(measurement)) return;
  if (!isSameOrInside(runDir, productionResultsDir)) return;
  throw new Error(
    `${measurement.model} on ${measurement.datasetId} cannot be written to ${runDir}: ` +
      `it is inside the production results tree ${productionResultsDir}, which the website ` +
      `publishes. Candidate GGUFs and FLEURS ${UNPUBLISHED_FLEURS_LANGUAGES.join("/")} are ` +
      `measured only into an --out outside it (or, for a candidate, on the Term Test).`,
  );
}

/**
 * The third wall: every `_v2` plan or record in a results tree that must stay unpublished,
 * as file paths. `--aggregate` on the production tree refuses while this is non-empty.
 */
export function unpublishedContamination(resultsBaseDir: string): string[] {
  if (!existsSync(resultsBaseDir)) return [];
  const found: string[] = [];
  for (const runName of readdirSync(resultsBaseDir).sort()) {
    if (!/^\d{4}-\d{2}-\d{2}/.test(runName)) continue;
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
      let parsed: { model?: unknown; datasetId?: unknown } | null;
      try {
        parsed = JSON.parse(readFileSync(path, "utf-8"));
      } catch {
        continue;
      }
      if (
        typeof parsed?.model === "string" &&
        typeof parsed.datasetId === "string" &&
        isUnpublishedMeasurement({
          model: parsed.model,
          datasetId: parsed.datasetId,
        })
      ) {
        found.push(path);
      }
    }
  }
  return found;
}
