/**
 * The committed Term Test data against the code that scores it, end to end.
 *
 * Every reference sentence must score 100% on its own terms: a reference that does not is
 * a scorer bug or a data bug, and either one would read as a model missing a term it
 * actually got right. Then the same references go through the runner's record shape, the
 * report's input builder and the summarizer, as a perfect transcript must.
 *
 * Skipped, not failed, while the data is empty (the dataset is written before its audio).
 */

import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  loadTermTestDataset,
  termTestVersionDir,
  TERM_TEST_VERSION,
  type TermTestDataset,
} from "./dataset";
import { termTestClipId } from "./manifest";
import { scoreTerms } from "./term-accuracy";
import { summarizeTermTest } from "./summarize";
import { termTestReportInputs } from "./run-integration";
import { computeWer } from "../wer";
import { CODICTATE_V2_HARNESS } from "../results-schema";
import { CODICTATE_TIMING_REGIME } from "../runner";
import {
  buildRunPlan,
  runPlanRef,
  SCHEMA_VERSION,
  type RunRecordV2,
} from "../../contract";

function committedDataset(): TermTestDataset | null {
  if (
    !existsSync(join(termTestVersionDir(TERM_TEST_VERSION), "sentences.json"))
  ) {
    return null;
  }
  const dataset = loadTermTestDataset(TERM_TEST_VERSION);
  return dataset.sentences.length > 0 ? dataset : null;
}

const dataset = committedDataset();

describe("the committed Term Test references", () => {
  test.skipIf(dataset === null)(
    "every reference scores 100% on its own terms",
    () => {
      const misses: string[] = [];
      for (const sentence of dataset!.sentences) {
        const score = scoreTerms(sentence.text, sentence.terms);
        expect(score.occurrences).toBe(sentence.terms.length);
        if (score.hits !== score.occurrences) {
          const missed = score.perTerm
            .filter((term) => term.hits < term.expected)
            .map((term) => `${term.term} (${term.hits}/${term.expected})`);
          misses.push(`${sentence.id}: ${missed.join(", ")}`);
        }
      }
      expect(misses).toEqual([]);
    },
  );

  test.skipIf(dataset === null)(
    "a perfect transcript of every pool reaches the summary at 100% term accuracy and 0% WER",
    () => {
      const records: RunRecordV2[] = [];
      for (const language of ["en", "da"] as const) {
        const sentences = dataset!.sentences.filter(
          (sentence) => sentence.language === language,
        );
        if (sentences.length <= 3) continue;
        const clipIds = sentences.map((sentence) =>
          termTestClipId(TERM_TEST_VERSION, language, sentence.id),
        );
        const plan = buildRunPlan({
          runId: `2026-12-14_08-00-00_perfect/${language}-v${TERM_TEST_VERSION}__crispasr__large-v3-turbo-q5_0`,
          datasetId: `termtest/${language}-v${TERM_TEST_VERSION}`,
          harness: CODICTATE_V2_HARNESS,
          model: "large-v3-turbo-q5_0",
          consumableClipIds: clipIds.slice(3),
          warmupClipIds: clipIds.slice(0, 3),
          fromIndex: 0,
          toIndex: clipIds.length - 3,
          createdAt: "2026-12-14T08:00:00.000Z",
        });
        records.push({
          schemaVersion: SCHEMA_VERSION,
          runId: plan.runId,
          status: "completed",
          startedAt: "2026-12-14T08:00:00.000Z",
          completedAt: "2026-12-14T09:00:00.000Z",
          harness: CODICTATE_V2_HARNESS,
          model: plan.model,
          datasetId: plan.datasetId,
          plan: runPlanRef(plan),
          fingerprintV2: plan.fingerprintV2,
          samples: sentences.slice(3).map((sentence, index) => {
            const wer = computeWer(sentence.text, sentence.text);
            return {
              clipId: plan.orderedClipIds[index],
              sentenceId: sentence.id,
              audioDurationSec: 4,
              responseMs: 400,
              status: "ok" as const,
              wordErrors: wer.substitutions + wer.insertions + wer.deletions,
              referenceWords: wer.refWords,
              charErrors: 0,
              referenceChars: 0,
              isWarmup: false,
              overhead: {
                timingRegime: CODICTATE_TIMING_REGIME,
                inferenceMs: null,
              },
              hypothesis: sentence.text,
            };
          }),
        });
      }

      const inputs = termTestReportInputs(records);
      expect(inputs.length).toBe(records.length);
      const summary = summarizeTermTest(inputs, dataset!, {
        seed: 42,
        replicates: 50,
      });
      for (const leaf of summary.leaves) {
        expect(leaf.terms.all.accuracy).toBe(1);
        expect(leaf.wer.wer).toBe(0);
        expect(leaf.failedCount).toBe(0);
      }
    },
  );
});
