/** LibriSpeech test splits the benchmark can run. Dataset keys in result files. */
export const LIBRISPEECH_SPLITS = ["test-clean", "test-other"] as const;

export type LibriSpeechSplit = (typeof LIBRISPEECH_SPLITS)[number];

export function isLibriSpeechSplit(value: string): value is LibriSpeechSplit {
  return (LIBRISPEECH_SPLITS as readonly string[]).includes(value);
}

/**
 * The corpora a Benchmark Combination can measure. `librispeech` and `fleurs` are the
 * publication corpora; `termtest` is the Term Test (benchmarks/term-test/), whose results
 * live in their own tree and never reach `benchmarks/results/` (ADR-0016).
 */
export const DATASET_CORPORA = ["librispeech", "fleurs", "termtest"] as const;

export type DatasetCorpus = (typeof DATASET_CORPORA)[number];
