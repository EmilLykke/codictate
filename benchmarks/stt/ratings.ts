/**
 * The model picker's 1-10 ratings, derived from a results file and rendered as
 * `src/shared/model-ratings.ts`.
 *
 * Pure: no file reads and no writes, so the CLI (`generate-ratings.ts`) and the tests
 * run exactly the same derivation. The rendered file is a function of the results file
 * and the Speech Model catalog alone, so regenerating it on an unchanged archive is a
 * no-op and a hand-edited row shows up as a diff.
 */

import { format } from "prettier";
import { ASR_HARNESS_IDS } from "../../src/shared/asr-harness";
import {
  SPEECH_MODEL_IDS,
  getSpeechModel,
} from "../../src/shared/speech-models";
import type { ModelRatings } from "../../src/shared/model-ratings";
import { pooledWer } from "../contract";
import { accuracyLeafOf, pooledSpeedForConditions } from "./report";
import {
  BENCHMARK_HARNESS_LABELS,
  DEFAULT_HARNESS_LABEL,
  harnessBucketForModel,
  normalizeDatasetResults,
  type BenchmarkHarnessLabel,
  type DatasetResults,
} from "./results-schema";
import {
  isEnglishOnlyModel,
  modelSupportedLanguages,
  rateAccuracy,
  rateLanguages,
  rateSpeed,
} from "./rating-utils";
import type { ModelDatasetResult } from "./runner";

/** The two dataset fields of a results file, as `JSON.parse` returns them. */
export interface RatingsInput {
  librispeech?: unknown;
  fleurs?: unknown;
}

export interface RatingsOptions {
  /** The Harness to rate from. The shipping one unless named on purpose. */
  harness?: BenchmarkHarnessLabel;
  /** Every Model ID that must come out rated. The Speech Model catalog by default. */
  catalogIds?: readonly string[];
}

export type DerivedRatings =
  | {
      ok: true;
      harness: BenchmarkHarnessLabel;
      ratings: Record<string, ModelRatings>;
      /**
       * Speech Models rated from a retired Harness's archive because the rating
       * Harness never measured them, and the Harness each came from.
       */
      ratedFromRetiredHarness: Record<string, BenchmarkHarnessLabel>;
    }
  | { ok: false; harness: BenchmarkHarnessLabel; problems: string[] };

/**
 * Archived Harness labels nothing can run any more (whisper-cli).
 *
 * Their measurements are final: no new run will ever land in their buckets, so a
 * Speech Model measured only there can be rated from them or not at all. A Harness that
 * is still runnable is different. Its results exist to decide whether it should ship,
 * and they must not leak into the ratings just because the shipping Harness has not
 * caught up yet.
 */
export const RETIRED_HARNESS_LABELS: readonly BenchmarkHarnessLabel[] =
  BENCHMARK_HARNESS_LABELS.filter(
    (label) => !(ASR_HARNESS_IDS as readonly string[]).includes(label),
  );

type ConditionModels = Record<string, ModelDatasetResult>;

/**
 * Per condition, the leaves one Harness produced. The rule is `harnessBucketForModel`,
 * not a plain bucket match: Parakeet, hviske, Cohere Transcribe and ekko each have one
 * bucket whatever Harness a run selected, so their numbers belong to every Harness.
 */
function conditionsUnder(
  results: DatasetResults,
  harness: BenchmarkHarnessLabel,
): ConditionModels[] {
  return Object.values(results).map((byHarness) => {
    const models: ConditionModels = {};
    for (const [bucket, byModel] of Object.entries(byHarness)) {
      for (const [modelId, result] of Object.entries(byModel ?? {})) {
        if (harnessBucketForModel(modelId, harness) === bucket) {
          models[modelId] = result;
        }
      }
    }
    return models;
  });
}

/** Every Model ID with a leaf anywhere in the file, and the buckets holding it. */
function measuredBuckets(
  ...results: DatasetResults[]
): Map<string, Set<string>> {
  const buckets = new Map<string, Set<string>>();
  for (const datasetResults of results) {
    for (const byHarness of Object.values(datasetResults)) {
      for (const [bucket, byModel] of Object.entries(byHarness)) {
        for (const modelId of Object.keys(byModel ?? {})) {
          let set = buckets.get(modelId);
          if (!set) buckets.set(modelId, (set = new Set()));
          set.add(bucket);
        }
      }
    }
  }
  return buckets;
}

/**
 * One Speech Model's rating from one Harness's conditions.
 *
 * Speed goes through the report's own pooling (v2 sums where a leaf has them, the
 * legacy wall-clock sums otherwise), and accuracy is pooled `1 - sum(errors) /
 * sum(referenceWords)`, never a mean of per-dataset rates. An English-only Speech Model
 * is judged on the English conditions alone. A leaf with no denominator is skipped, so
 * a Speech Model with no usable leaf rates 1 for accuracy rather than borrowing a number.
 */
function rateModel(
  modelId: string,
  english: ConditionModels[],
  multilingual: ConditionModels[],
): ModelRatings {
  const all = [...english, ...multilingual];
  const speed = pooledSpeedForConditions(
    modelId,
    all.map((models, index) => ({
      key: `condition-${index}`,
      label: `condition-${index}`,
      models,
    })),
  );
  const msPerAudioSec = speed.v2MsPerAudioSec ?? speed.legacyMsPerAudioSec;

  const accuracyConditions = isEnglishOnlyModel(modelId) ? english : all;
  const pooled = pooledWer(
    accuracyConditions
      .map((condition) => condition[modelId])
      .filter((leaf): leaf is ModelDatasetResult => leaf !== undefined)
      .map(accuracyLeafOf),
  );

  return {
    speed: rateSpeed(msPerAudioSec === null ? 0 : msPerAudioSec / 1000),
    accuracy: rateAccuracy(pooled.rate === null ? 0 : 1 - pooled.rate),
    languages: rateLanguages(modelSupportedLanguages(modelId)),
  };
}

/**
 * Rate every catalog Speech Model, or say why that cannot be done.
 *
 * Each Speech Model is rated from the rating Harness when it measured it, and otherwise
 * from a retired Harness's archive (`RETIRED_HARNESS_LABELS`), never a mix of the two.
 * That fallback is what lets the whole file be regenerated while some Whisper Speech
 * Models still have only their whisper-cli measurements: refusing instead made every
 * publish paste rows by hand.
 *
 * Refused, because each would write ratings the archive cannot support:
 * - a key that is not a Model ID (the Harness level was misread);
 * - a catalog Speech Model measured under no Harness at all;
 * - a Speech Model measured only under a Harness that is still runnable but not the
 *   rating one (a candidate Harness must not leak into what users are shown).
 */
export function deriveModelRatings(
  input: RatingsInput,
  options: RatingsOptions = {},
): DerivedRatings {
  const harness = options.harness ?? DEFAULT_HARNESS_LABEL;
  const catalogIds = [...(options.catalogIds ?? SPEECH_MODEL_IDS)].sort();

  const librispeech = normalizeDatasetResults(input.librispeech);
  const fleurs = normalizeDatasetResults(input.fleurs);
  const measured = measuredBuckets(librispeech, fleurs);

  const problems: string[] = [];
  const unknown = [...measured.keys()].filter((id) => !getSpeechModel(id));
  if (unknown.length > 0) {
    problems.push(
      `keys that are not Speech Model IDs: ${unknown.sort().join(", ")}`,
    );
  }

  const fallbacks = RETIRED_HARNESS_LABELS.filter((label) => label !== harness);
  const sources = [harness, ...fallbacks].map((label) => ({
    label,
    english: conditionsUnder(librispeech, label),
    multilingual: conditionsUnder(fleurs, label),
  }));

  const ratings: Record<string, ModelRatings> = {};
  const ratedFromRetiredHarness: Record<string, BenchmarkHarnessLabel> = {};
  const unmeasured: string[] = [];
  const candidateOnly: string[] = [];

  for (const modelId of catalogIds) {
    const source = sources.find(({ english, multilingual }) =>
      [...english, ...multilingual].some((models) => modelId in models),
    );
    if (source) {
      ratings[modelId] = rateModel(
        modelId,
        source.english,
        source.multilingual,
      );
      if (source.label !== harness) {
        ratedFromRetiredHarness[modelId] = source.label;
      }
      continue;
    }
    const buckets = measured.get(modelId);
    if (!buckets) unmeasured.push(modelId);
    else candidateOnly.push(`${modelId} (${[...buckets].sort().join(", ")})`);
  }

  if (unmeasured.length > 0) {
    problems.push(
      `${unmeasured.length} catalog Speech Model(s) measured under no Harness: ${unmeasured.join(", ")}`,
    );
  }
  if (candidateOnly.length > 0) {
    problems.push(
      `${candidateOnly.length} Speech Model(s) measured only under a runnable Harness other than "${harness}": ${candidateOnly.join(", ")}`,
    );
  }

  if (problems.length > 0) return { ok: false, harness, problems };
  return { ok: true, harness, ratings, ratedFromRetiredHarness };
}

/**
 * The same options `eslint.config.mjs` gives Prettier for `src/**`, so the generated
 * file passes `bun run lint` exactly as written and a lint fix never rewrites it.
 */
const SRC_PRETTIER_OPTIONS = {
  parser: "typescript",
  printWidth: 80,
  bracketSpacing: true,
  singleQuote: true,
  semi: false,
  trailingComma: "es5",
} as const;

/** Word-wrap a sentence into ` * ` comment lines under 80 columns. */
function commentLines(text: string): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    if (line && ` * ${line} ${word}`.length > 80) {
      lines.push(` * ${line}`);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(` * ${line}`);
  return lines;
}

/** The text of `src/shared/model-ratings.ts` for one successful derivation. */
export async function renderModelRatingsFile(
  derived: Extract<DerivedRatings, { ok: true }>,
): Promise<string> {
  const header = [
    "/**",
    " * Model ratings (1-10) computed from benchmark data. Generated: do not edit.",
    " * Regenerate by running: bun benchmarks/stt/generate-ratings.ts",
    " *",
    ...commentLines(
      `Rated from the ${derived.harness} ASR Harness's measurements in the benchmark aggregate (benchmarks/results/stt.json).`,
    ),
  ];
  const byRetired = new Map<string, string[]>();
  for (const [id, label] of Object.entries(derived.ratedFromRetiredHarness)) {
    byRetired.set(label, [...(byRetired.get(label) ?? []), id]);
  }
  for (const [label, ids] of byRetired) {
    header.push(
      " *",
      ...commentLines(
        `${ids.length} Speech Models were never measured under ${derived.harness} and are rated from the retired ${label} Harness's archive instead: ${ids.join(", ")}.`,
      ),
    );
  }
  header.push(" */");

  const entries = Object.entries(derived.ratings)
    .map(
      ([id, r]) =>
        `  ${JSON.stringify(id)}: { speed: ${r.speed}, accuracy: ${r.accuracy}, languages: ${r.languages} },`,
    )
    .join("\n");

  const source = `${header.join("\n")}

export interface ModelRatings {
  speed: number;
  accuracy: number;
  languages: number;
}

export const MODEL_RATINGS: Record<string, ModelRatings> = {
${entries}
};
`;
  return format(source, SRC_PRETTIER_OPTIONS);
}
