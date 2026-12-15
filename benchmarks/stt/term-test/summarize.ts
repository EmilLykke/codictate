/**
 * Turns Term Test Samples into the numbers the Term Test report shows.
 *
 * Scores are recomputed here from each Sample's raw `hypothesis`, never read back
 * from a run, so a scorer fix re-scores every archived run on the next report.
 *
 * Three levels:
 * - a leaf is one model on one pool (`en-v1`, `da-v1`, `en-v1-own`, `da-v1-own`);
 * - a model row pools every leaf that model was measured on, and names them, because
 *   a model measured on the English half only (Cohere Transcribe) is not pooled over
 *   the same Samples as one measured on both;
 * - the training gate compares Whisper large-v3-turbo with Fluid Speech Pro on the
 *   clips both were measured on, paired;
 * - the pass bar checks each candidate GGUF (`../candidates.ts`) against the Term Test
 *   half of codictate#116's pass bar, on the clips it shares with each reference.
 *
 * Warmups and failed or timed-out Samples are left out of every score and counted.
 * Intervals are percentile cluster bootstraps: a sentence is the cluster (its TTS and
 * own-recording forms are one unit of evidence) and the language is the stratum.
 */

import {
  prf,
  punctuationCounts,
  type PunctuationCounts,
} from "./punctuation-f1";
import { scoreTerms, splitBySeen, type TermCounts } from "./term-accuracy";
import {
  clusterBootstrapCI,
  pairedBootstrapDifference,
  type BootstrapInterval,
} from "./bootstrap";
import type { TermTestDataset } from "./dataset";
import { isCandidateModelId } from "../candidates";

/** The Fluid Speech Pro Quantization the training gate measures. */
export const GATE_STUDENT_MODEL_ID = "fluid-speech-pro-q4_k";
/** The Whisper large-v3-turbo Quantization the training gate measures against. */
export const GATE_TEACHER_MODEL_ID = "large-v3-turbo-q5_0";

/** How much worse than Fluid Speech Pro's pooled WER a candidate's may be: 1 point. */
export const PASS_BAR_WER_MARGIN = 0.01;

export const DEFAULT_REPLICATES = 10_000;
export const DEFAULT_LEVEL = 0.95;

/** The fields of a recorded Term Test Sample the summary reads. */
export interface TermTestScoredSample {
  clipId: string;
  sentenceId: string;
  status: string;
  isWarmup: boolean;
  wordErrors: number;
  referenceWords: number;
  /** The raw transcript. "" when the Sample failed. */
  hypothesis: string;
}

export interface TermTestLeafInput {
  datasetKey: string;
  modelId: string;
  samples: TermTestScoredSample[];
}

export interface TermTestSummaryOptions {
  seed: number;
  /** Default 10,000. Tests pass fewer. */
  replicates?: number;
  /** Default 0.95. */
  level?: number;
}

/** A share with its counts and interval. `accuracy` and the bounds are null with no occurrences. */
export interface TermAccuracy {
  hits: number;
  occurrences: number;
  accuracy: number | null;
  low: number | null;
  high: number | null;
}

export interface TermAccuracySplit {
  all: TermAccuracy;
  seen: TermAccuracy;
  unseen: TermAccuracy;
}

export interface WerSummary {
  wordErrors: number;
  referenceWords: number;
  /** Σ wordErrors / Σ referenceWords, null with no reference words. */
  wer: number | null;
}

export interface PunctuationSummary extends PunctuationCounts {
  precision: number | null;
  recall: number | null;
  f1: number | null;
  /** Interval on F1. */
  low: number | null;
  high: number | null;
}

export interface TermTestScores {
  /** Scored Samples: not warmups, status "ok". */
  sampleCount: number;
  /** Non-warmup Samples left out because they failed or timed out. */
  failedCount: number;
  terms: TermAccuracySplit;
  wer: WerSummary;
  punctuation: PunctuationSummary;
}

export interface TermTestLeafSummary extends TermTestScores {
  datasetKey: string;
  modelId: string;
}

export interface TermTestModelSummary extends TermTestScores {
  modelId: string;
  /** The pools this row pools over, sorted. */
  datasetKeys: string[];
}

export interface TermTestGate {
  studentModelId: string;
  teacherModelId: string;
  /** Clips both models have a scored Sample for. */
  sharedClips: number;
  student: number | null;
  teacher: number | null;
  /** Teacher minus student term accuracy over the shared clips, with its paired interval. */
  difference: BootstrapInterval;
  /** Training may start: the whole interval lies above zero. */
  open: boolean;
  /** Why the gate could not be judged, when it could not. */
  unavailable?: string;
}

/** One pass bar comparison: a candidate and a reference model on the clips both have. */
export interface PassBarCheck {
  referenceModelId: string;
  /** Clips both models have a scored Sample for. */
  sharedClips: number;
  candidate: number | null;
  reference: number | null;
  /** `null` when it could not be judged: no shared clip, or nothing to count on them. */
  pass: boolean | null;
}

/**
 * The Term Test half of codictate#116's pass bar for one candidate. Point estimates, as the
 * bar is written ("at least equal", "at most 1 point worse"). FLEURS Danish and Swedish
 * WER, part (c), is measured outside the Term Test.
 */
export interface TermTestPassBar {
  modelId: string;
  /** (a) Term accuracy at least Whisper large-v3-turbo's. */
  terms: PassBarCheck;
  /** (a) Unseen Term accuracy at least Fluid Speech Pro's. */
  unseenTerms: PassBarCheck;
  /** (b) WER at most Fluid Speech Pro's plus {@link PASS_BAR_WER_MARGIN}. */
  wer: PassBarCheck;
  /** All three hold; `false` once one fails; `null` while one cannot be judged. */
  pass: boolean | null;
}

export interface TermTestSummary {
  seed: number;
  replicates: number;
  level: number;
  leaves: TermTestLeafSummary[];
  models: TermTestModelSummary[];
  gate: TermTestGate;
  /** One entry per candidate GGUF, sorted by Model ID. Empty with no candidate. */
  passBar: TermTestPassBar[];
}

/** One scored Sample with its scores precomputed, so a bootstrap replicate only sums. */
interface ScoredItem {
  clipId: string;
  sentenceId: string;
  language: string;
  terms: { all: TermCounts; seen: TermCounts; unseen: TermCounts };
  wordErrors: number;
  referenceWords: number;
  punctuation: PunctuationCounts;
}

type Sentence = TermTestDataset["sentences"][number];

function scoreSample(
  sample: TermTestScoredSample,
  sentence: Sentence,
  unseen: ReadonlySet<string>,
): ScoredItem {
  const split = splitBySeen(
    scoreTerms(sample.hypothesis, sentence.terms),
    (term) => unseen.has(term),
  );
  return {
    clipId: sample.clipId,
    sentenceId: sample.sentenceId,
    language: sentence.language,
    terms: split,
    wordErrors: sample.wordErrors,
    referenceWords: sample.referenceWords,
    punctuation: punctuationCounts(sentence.text, sample.hypothesis),
  };
}

type TermGroup = keyof ScoredItem["terms"];

function termAccuracyOf(items: ScoredItem[], group: TermGroup): number | null {
  let hits = 0;
  let occurrences = 0;
  for (const item of items) {
    hits += item.terms[group].hits;
    occurrences += item.terms[group].occurrences;
  }
  return occurrences === 0 ? null : hits / occurrences;
}

function sumPunctuation(items: ScoredItem[]): PunctuationCounts {
  const counts: PunctuationCounts = { tp: 0, fp: 0, fn: 0 };
  for (const item of items) {
    counts.tp += item.punctuation.tp;
    counts.fp += item.punctuation.fp;
    counts.fn += item.punctuation.fn;
  }
  return counts;
}

const clusterOf = (item: ScoredItem): string => item.sentenceId;
const stratumOf = (item: ScoredItem): string => item.language;

function scoresOf(
  items: ScoredItem[],
  failedCount: number,
  opts: Required<TermTestSummaryOptions>,
): TermTestScores {
  const accuracy = (group: TermGroup): TermAccuracy => {
    let hits = 0;
    let occurrences = 0;
    for (const item of items) {
      hits += item.terms[group].hits;
      occurrences += item.terms[group].occurrences;
    }
    const ci = clusterBootstrapCI(
      items,
      clusterOf,
      stratumOf,
      (sample) => termAccuracyOf(sample, group),
      opts,
    );
    return {
      hits,
      occurrences,
      accuracy: ci.estimate,
      low: ci.low,
      high: ci.high,
    };
  };

  let wordErrors = 0;
  let referenceWords = 0;
  for (const item of items) {
    wordErrors += item.wordErrors;
    referenceWords += item.referenceWords;
  }

  const counts = sumPunctuation(items);
  const f1Ci = clusterBootstrapCI(
    items,
    clusterOf,
    stratumOf,
    (sample) => prf(sumPunctuation(sample)).f1,
    opts,
  );

  return {
    sampleCount: items.length,
    failedCount,
    terms: {
      all: accuracy("all"),
      seen: accuracy("seen"),
      unseen: accuracy("unseen"),
    },
    wer: {
      wordErrors,
      referenceWords,
      wer: referenceWords === 0 ? null : wordErrors / referenceWords,
    },
    punctuation: { ...counts, ...prf(counts), low: f1Ci.low, high: f1Ci.high },
  };
}

function byString(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function gateOf(
  scoredByModel: Map<string, ScoredItem[]>,
  opts: Required<TermTestSummaryOptions>,
): TermTestGate {
  const base = {
    studentModelId: GATE_STUDENT_MODEL_ID,
    teacherModelId: GATE_TEACHER_MODEL_ID,
  };
  const unavailable = (reason: string, sharedClips = 0): TermTestGate => ({
    ...base,
    sharedClips,
    student: null,
    teacher: null,
    difference: { estimate: null, low: null, high: null },
    open: false,
    unavailable: reason,
  });

  const student = scoredByModel.get(GATE_STUDENT_MODEL_ID);
  const teacher = scoredByModel.get(GATE_TEACHER_MODEL_ID);
  const missing = [
    student ? null : GATE_STUDENT_MODEL_ID,
    teacher ? null : GATE_TEACHER_MODEL_ID,
  ].filter((id): id is string => id !== null);
  if (missing.length > 0) {
    return unavailable(`no scored Samples for ${missing.join(" or ")}`);
  }

  const teacherByClip = new Map(teacher!.map((item) => [item.clipId, item]));
  const pairs = student!
    .filter((item) => teacherByClip.has(item.clipId))
    .sort((a, b) => byString(a.clipId, b.clipId))
    .map((item) => ({
      a: teacherByClip.get(item.clipId)!,
      b: item,
      cluster: item.sentenceId,
      stratum: item.language,
    }));
  if (pairs.length === 0) {
    return unavailable("the two models share no scored clip");
  }

  const allTerms = (xs: ScoredItem[]): number | null =>
    termAccuracyOf(xs, "all");
  const difference = pairedBootstrapDifference(pairs, allTerms, opts);
  const teacherAccuracy = allTerms(pairs.map((p) => p.a));
  const studentAccuracy = allTerms(pairs.map((p) => p.b));
  if (difference.estimate === null) {
    return unavailable(
      "the shared clips hold no term occurrences",
      pairs.length,
    );
  }
  return {
    ...base,
    sharedClips: pairs.length,
    student: studentAccuracy,
    teacher: teacherAccuracy,
    difference,
    open: difference.low !== null && difference.low > 0,
  };
}

function werOf(items: ScoredItem[]): number | null {
  let wordErrors = 0;
  let referenceWords = 0;
  for (const item of items) {
    wordErrors += item.wordErrors;
    referenceWords += item.referenceWords;
  }
  return referenceWords === 0 ? null : wordErrors / referenceWords;
}

/** Floating-point slack, so "at least equal" holds for equal shares computed two ways. */
const PASS_BAR_EPSILON = 1e-9;

function passBarCheck(
  candidate: ScoredItem[],
  referenceModelId: string,
  reference: ScoredItem[] | undefined,
  stat: (items: ScoredItem[]) => number | null,
  passes: (candidate: number, reference: number) => boolean,
): PassBarCheck {
  const referenceByClip = new Map(
    (reference ?? []).map((item) => [item.clipId, item]),
  );
  const shared = candidate.filter((item) => referenceByClip.has(item.clipId));
  const candidateValue = stat(shared);
  const referenceValue = stat(
    shared.map((item) => referenceByClip.get(item.clipId)!),
  );
  return {
    referenceModelId,
    sharedClips: shared.length,
    candidate: candidateValue,
    reference: referenceValue,
    pass:
      candidateValue === null || referenceValue === null
        ? null
        : passes(candidateValue, referenceValue),
  };
}

function passBarOf(
  modelId: string,
  scoredByModel: Map<string, ScoredItem[]>,
): TermTestPassBar {
  const items = scoredByModel.get(modelId) ?? [];
  const teacher = scoredByModel.get(GATE_TEACHER_MODEL_ID);
  const student = scoredByModel.get(GATE_STUDENT_MODEL_ID);
  const atLeast = (c: number, r: number) => c >= r - PASS_BAR_EPSILON;
  const terms = passBarCheck(
    items,
    GATE_TEACHER_MODEL_ID,
    teacher,
    (xs) => termAccuracyOf(xs, "all"),
    atLeast,
  );
  const unseenTerms = passBarCheck(
    items,
    GATE_STUDENT_MODEL_ID,
    student,
    (xs) => termAccuracyOf(xs, "unseen"),
    atLeast,
  );
  const wer = passBarCheck(
    items,
    GATE_STUDENT_MODEL_ID,
    student,
    werOf,
    (c, r) => c <= r + PASS_BAR_WER_MARGIN + PASS_BAR_EPSILON,
  );
  const checks = [terms, unseenTerms, wer];
  return {
    modelId,
    terms,
    unseenTerms,
    wer,
    pass: checks.some((check) => check.pass === false)
      ? false
      : checks.some((check) => check.pass === null)
        ? null
        : true,
  };
}

/**
 * Scores every leaf, pools each model over the leaves it was measured on, and judges
 * the training gate and each candidate's pass bar. Leaves and models come out sorted by model then pool, so the
 * report does not depend on the order runs were loaded in.
 *
 * Throws on a Sample whose sentence the dataset does not hold: that is a run scored
 * against the wrong Term Test version, and a silent skip would shrink the denominator.
 */
export function summarizeTermTest(
  inputs: TermTestLeafInput[],
  dataset: Pick<TermTestDataset, "sentences" | "unseen">,
  options: TermTestSummaryOptions,
): TermTestSummary {
  const opts: Required<TermTestSummaryOptions> = {
    seed: options.seed,
    replicates: options.replicates ?? DEFAULT_REPLICATES,
    level: options.level ?? DEFAULT_LEVEL,
  };
  const sentences = new Map(dataset.sentences.map((s) => [s.id, s]));
  const unseen = new Set(dataset.unseen);

  const sorted = [...inputs].sort(
    (a, b) =>
      byString(a.modelId, b.modelId) || byString(a.datasetKey, b.datasetKey),
  );

  const leaves: TermTestLeafSummary[] = [];
  const pooled = new Map<
    string,
    { items: ScoredItem[]; failed: number; datasetKeys: Set<string> }
  >();

  for (const input of sorted) {
    const items: ScoredItem[] = [];
    let failed = 0;
    for (const sample of input.samples) {
      if (sample.isWarmup) continue;
      if (sample.status !== "ok") {
        failed++;
        continue;
      }
      const sentence = sentences.get(sample.sentenceId);
      if (!sentence) {
        throw new Error(
          `Term Test sentence "${sample.sentenceId}" (clip ${sample.clipId}, ${input.modelId} on ${input.datasetKey}) is not in the dataset`,
        );
      }
      items.push(scoreSample(sample, sentence, unseen));
    }
    leaves.push({
      datasetKey: input.datasetKey,
      modelId: input.modelId,
      ...scoresOf(items, failed, opts),
    });

    let model = pooled.get(input.modelId);
    if (!model) {
      model = { items: [], failed: 0, datasetKeys: new Set() };
      pooled.set(input.modelId, model);
    }
    model.items.push(...items);
    model.failed += failed;
    model.datasetKeys.add(input.datasetKey);
  }

  const models: TermTestModelSummary[] = [...pooled.entries()].map(
    ([modelId, model]) => ({
      modelId,
      datasetKeys: [...model.datasetKeys].sort(byString),
      ...scoresOf(model.items, model.failed, opts),
    }),
  );

  const scoredByModel = new Map(
    [...pooled.entries()].map(([modelId, model]) => [modelId, model.items]),
  );

  return {
    seed: opts.seed,
    replicates: opts.replicates,
    level: opts.level,
    leaves,
    models,
    gate: gateOf(scoredByModel, opts),
    passBar: [...scoredByModel.keys()]
      .filter(isCandidateModelId)
      .sort(byString)
      .map((modelId) => passBarOf(modelId, scoredByModel)),
  };
}
