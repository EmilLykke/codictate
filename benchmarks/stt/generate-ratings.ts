#!/usr/bin/env bun
/**
 * Regenerates src/shared/model-ratings.ts, the 1-10 speed, accuracy and languages
 * ratings behind the model picker's bars, from a results file.
 *
 * Run: bun benchmarks/stt/generate-ratings.ts [path/to/stt.json] [--harness=<label>]
 *
 * If no path is given, defaults to benchmarks/results/stt.json, the aggregate
 * `bun run benchmarks/run-stt.ts --aggregate` writes. The whole file is rewritten and
 * is a function of that file and the Speech Model catalog, so running it on an
 * unchanged archive changes nothing. The rules live in `ratings.ts`.
 */

import { join } from "node:path";
import { deriveModelRatings, renderModelRatingsFile } from "./ratings";
import {
  DEFAULT_HARNESS_LABEL,
  harnessLabelsPresent,
  isBenchmarkHarnessLabel,
  normalizeDatasetResults,
} from "./results-schema";

const ROOT = join(import.meta.dir, "../..");
const args = Bun.argv.slice(2);

/**
 * Which Harness to rate from. Defaults to the shipping Harness and has to be named out
 * loud to read any other, because substituting another Harness's measurements for the
 * shipping one's is a product decision, not a fallback.
 */
const harnessArg = args
  .find((a) => a.startsWith("--harness="))
  ?.slice("--harness=".length);
if (harnessArg !== undefined && !isBenchmarkHarnessLabel(harnessArg)) {
  console.error(`Error: unknown --harness=${harnessArg}`);
  process.exit(1);
}

const positional = args.find((a) => !a.startsWith("--"));
const STT_JSON_PATH = positional
  ? join(process.cwd(), positional)
  : join(ROOT, "benchmarks/results/stt.json");
const OUTPUT_PATH = join(ROOT, "src/shared/model-ratings.ts");

const data = JSON.parse(await Bun.file(STT_JSON_PATH).text());
const derived = deriveModelRatings(data, { harness: harnessArg });

if (!derived.ok) {
  console.error(`Error: cannot derive ratings from ${STT_JSON_PATH}`);
  for (const problem of derived.problems) console.error(`  ${problem}`);
  const present = harnessLabelsPresent(
    normalizeDatasetResults(data.librispeech),
    normalizeDatasetResults(data.fleurs),
  );
  console.error(
    `  Harnesses present in this file: ${present.join(", ") || "none"}`,
  );
  process.exit(1);
}

if (derived.harness !== DEFAULT_HARNESS_LABEL) {
  console.warn(
    `Warning: rating from ASR Harness "${derived.harness}", not the shipping "${DEFAULT_HARNESS_LABEL}".`,
  );
}
const retired = Object.entries(derived.ratedFromRetiredHarness);
if (retired.length > 0) {
  console.warn(
    `Note: ${retired.length} Speech Model(s) have no ${derived.harness} measurement and are rated from a retired Harness's archive: ${retired.map(([id, label]) => `${id} (${label})`).join(", ")}`,
  );
}

await Bun.write(OUTPUT_PATH, await renderModelRatingsFile(derived));
console.log(
  `Wrote ${Object.keys(derived.ratings).length} ratings to ${OUTPUT_PATH}`,
);
