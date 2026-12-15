import { describe, expect, test } from "bun:test";
import {
  GATE_STUDENT_MODEL_ID,
  GATE_TEACHER_MODEL_ID,
  summarizeTermTest,
  type TermTestLeafInput,
  type TermTestScoredSample,
} from "./summarize";

type Dataset = Parameters<typeof summarizeTermTest>[1];

const dataset: Dataset = {
  unseen: ["Tumblr"],
  sentences: [
    {
      id: "en-001",
      language: "en",
      text: "I opened GitHub and asked ChatGPT.",
      terms: ["GitHub", "ChatGPT"],
    },
    {
      id: "en-002",
      language: "en",
      text: "Tumblr is back, and GitHub is down.",
      terms: ["Tumblr", "GitHub"],
    },
    {
      id: "da-001",
      language: "da",
      text: "Jeg betalte med MobilePay i går.",
      terms: ["MobilePay"],
    },
  ] as Dataset["sentences"],
};

const OPTS = { seed: 7, replicates: 200 };

function sample(
  sentenceId: string,
  hypothesis: string,
  overrides: Partial<TermTestScoredSample> = {},
): TermTestScoredSample {
  const language = sentenceId.slice(0, 2);
  return {
    clipId: `termtest/v1/${language}/${sentenceId}.wav`,
    sentenceId,
    status: "ok",
    isWarmup: false,
    wordErrors: 0,
    referenceWords: 6,
    hypothesis,
    ...overrides,
  };
}

const PERFECT_EN = [
  sample("en-001", "I opened GitHub and asked ChatGPT."),
  sample("en-002", "Tumblr is back, and GitHub is down."),
];

describe("summarizeTermTest leaves", () => {
  test("a perfect transcript scores every term and every mark", () => {
    const summary = summarizeTermTest(
      [{ datasetKey: "en-v1", modelId: "m", samples: PERFECT_EN }],
      dataset,
      OPTS,
    );
    const leaf = summary.leaves[0];
    expect(leaf.sampleCount).toBe(2);
    expect(leaf.terms.all).toMatchObject({
      hits: 4,
      occurrences: 4,
      accuracy: 1,
    });
    expect(leaf.terms.seen).toMatchObject({
      hits: 3,
      occurrences: 3,
      accuracy: 1,
    });
    expect(leaf.terms.unseen).toMatchObject({
      hits: 1,
      occurrences: 1,
      accuracy: 1,
    });
    expect(leaf.punctuation).toMatchObject({ tp: 3, fp: 0, fn: 0, f1: 1 });
    expect(leaf.wer).toEqual({ wordErrors: 0, referenceWords: 12, wer: 0 });
  });

  test("terms are scored from the hypothesis, split into Seen and Unseen", () => {
    const summary = summarizeTermTest(
      [
        {
          datasetKey: "en-v1",
          modelId: "m",
          samples: [
            sample("en-001", "I opened Github and asked ChatGPT.", {
              wordErrors: 1,
            }),
            sample("en-002", "Tumbler is back, and GitHub is down.", {
              wordErrors: 1,
            }),
          ],
        },
      ],
      dataset,
      OPTS,
    );
    const leaf = summary.leaves[0];
    expect(leaf.terms.all).toMatchObject({
      hits: 2,
      occurrences: 4,
      accuracy: 0.5,
    });
    expect(leaf.terms.seen).toMatchObject({ hits: 2, occurrences: 3 });
    expect(leaf.terms.unseen).toMatchObject({
      hits: 0,
      occurrences: 1,
      accuracy: 0,
    });
    expect(leaf.wer.wer).toBeCloseTo(2 / 12);
  });

  test("warmups and failed Samples are left out, and failures are counted", () => {
    const summary = summarizeTermTest(
      [
        {
          datasetKey: "en-v1",
          modelId: "m",
          samples: [
            sample("en-001", "wrong", { isWarmup: true }),
            sample("en-002", "", { status: "failed", wordErrors: 6 }),
            sample("en-001", "", { status: "timeout", isWarmup: true }),
            sample("en-001", "I opened GitHub and asked ChatGPT."),
          ],
        },
      ],
      dataset,
      OPTS,
    );
    const leaf = summary.leaves[0];
    expect(leaf.sampleCount).toBe(1);
    expect(leaf.failedCount).toBe(1);
    expect(leaf.terms.all).toMatchObject({ hits: 2, occurrences: 2 });
    expect(leaf.wer.wordErrors).toBe(0);
  });

  test("a leaf with nothing scored has null scores, not zeros", () => {
    const summary = summarizeTermTest(
      [{ datasetKey: "en-v1", modelId: "m", samples: [] }],
      dataset,
      OPTS,
    );
    const leaf = summary.leaves[0];
    expect(leaf.terms.all).toEqual({
      hits: 0,
      occurrences: 0,
      accuracy: null,
      low: null,
      high: null,
    });
    expect(leaf.wer.wer).toBeNull();
    expect(leaf.punctuation.f1).toBeNull();
  });

  test("a sentence the dataset does not hold is refused", () => {
    expect(() =>
      summarizeTermTest(
        [
          {
            datasetKey: "en-v1",
            modelId: "m",
            samples: [sample("en-999", "x")],
          },
        ],
        dataset,
        OPTS,
      ),
    ).toThrow(/en-999/);
  });

  test("the interval brackets the estimate", () => {
    const summary = summarizeTermTest(
      [
        {
          datasetKey: "en-v1",
          modelId: "m",
          samples: [
            sample("en-001", "I opened GitHub and asked ChatGPT."),
            sample("en-002", "Tumbler is back and Github is down"),
          ],
        },
      ],
      dataset,
      OPTS,
    );
    const all = summary.leaves[0].terms.all;
    expect(all.low!).toBeLessThanOrEqual(all.accuracy!);
    expect(all.high!).toBeGreaterThanOrEqual(all.accuracy!);
    expect(all.low!).toBeLessThan(all.high!);
  });
});

describe("summarizeTermTest models", () => {
  test("a model pools every pool it was measured on and names them", () => {
    const inputs: TermTestLeafInput[] = [
      { datasetKey: "en-v1", modelId: "m", samples: PERFECT_EN },
      {
        datasetKey: "da-v1",
        modelId: "m",
        samples: [sample("da-001", "Jeg betalte med Mobile Pay i går.")],
      },
      { datasetKey: "en-v1", modelId: "cohere", samples: PERFECT_EN },
    ];
    const summary = summarizeTermTest(inputs, dataset, OPTS);
    expect(summary.models.map((m) => [m.modelId, m.datasetKeys])).toEqual([
      ["cohere", ["en-v1"]],
      ["m", ["da-v1", "en-v1"]],
    ]);
    const m = summary.models.find((x) => x.modelId === "m")!;
    expect(m.sampleCount).toBe(3);
    expect(m.terms.all).toMatchObject({ hits: 4, occurrences: 5 });
  });

  test("leaves come out sorted, whatever order runs were loaded in", () => {
    const a = { datasetKey: "en-v1", modelId: "b", samples: PERFECT_EN };
    const b = { datasetKey: "da-v1", modelId: "a", samples: [] };
    const c = { datasetKey: "en-v1", modelId: "a", samples: PERFECT_EN };
    const one = summarizeTermTest([a, b, c], dataset, OPTS);
    const two = summarizeTermTest([c, a, b], dataset, OPTS);
    expect(one).toEqual(two);
    expect(one.leaves.map((l) => `${l.modelId}/${l.datasetKey}`)).toEqual([
      "a/da-v1",
      "a/en-v1",
      "b/en-v1",
    ]);
  });

  test("the same inputs and seed give the same summary", () => {
    const inputs = [{ datasetKey: "en-v1", modelId: "m", samples: PERFECT_EN }];
    expect(summarizeTermTest(inputs, dataset, OPTS)).toEqual(
      summarizeTermTest(inputs, dataset, OPTS),
    );
  });
});

describe("summarizeTermTest gate", () => {
  const manySentences: Dataset = {
    unseen: [],
    sentences: Array.from({ length: 30 }, (_, i) => ({
      id: `en-${String(i + 1).padStart(3, "0")}`,
      language: "en",
      text: `Ask OpenAI about item ${i + 1}.`,
      terms: ["OpenAI"],
    })) as Dataset["sentences"],
  };

  function leaf(
    modelId: string,
    spelling: (i: number) => string,
  ): TermTestLeafInput {
    return {
      datasetKey: "en-v1",
      modelId,
      samples: manySentences.sentences.map((s, i) =>
        sample(s.id, `Ask ${spelling(i)} about item ${i + 1}.`),
      ),
    };
  }

  test("opens when Whisper turbo is clearly ahead of Fluid Speech Pro", () => {
    const summary = summarizeTermTest(
      [
        leaf(GATE_TEACHER_MODEL_ID, () => "OpenAI"),
        leaf(GATE_STUDENT_MODEL_ID, (i) =>
          i % 2 === 0 ? "Open AI" : "OpenAI",
        ),
      ],
      manySentences,
      OPTS,
    );
    expect(summary.gate.sharedClips).toBe(30);
    expect(summary.gate.teacher).toBe(1);
    expect(summary.gate.student).toBe(0.5);
    expect(summary.gate.difference.estimate).toBe(0.5);
    expect(summary.gate.difference.low!).toBeGreaterThan(0);
    expect(summary.gate.open).toBe(true);
    expect(summary.gate.unavailable).toBeUndefined();
  });

  test("stays shut when the two are level", () => {
    const summary = summarizeTermTest(
      [
        leaf(GATE_TEACHER_MODEL_ID, () => "OpenAI"),
        leaf(GATE_STUDENT_MODEL_ID, () => "OpenAI"),
      ],
      manySentences,
      OPTS,
    );
    expect(summary.gate.difference).toEqual({ estimate: 0, low: 0, high: 0 });
    expect(summary.gate.open).toBe(false);
  });

  test("pairs only the clips both models were scored on", () => {
    const teacher = leaf(GATE_TEACHER_MODEL_ID, () => "OpenAI");
    const student = leaf(GATE_STUDENT_MODEL_ID, () => "OpenAI");
    student.samples = student.samples.slice(0, 10);
    teacher.samples[0] = {
      ...teacher.samples[0],
      status: "failed",
      hypothesis: "",
    };
    const summary = summarizeTermTest([teacher, student], manySentences, OPTS);
    expect(summary.gate.sharedClips).toBe(9);
  });

  test("says why when a gate model was not measured", () => {
    const summary = summarizeTermTest(
      [leaf(GATE_STUDENT_MODEL_ID, () => "OpenAI")],
      manySentences,
      OPTS,
    );
    expect(summary.gate.open).toBe(false);
    expect(summary.gate.unavailable).toContain(GATE_TEACHER_MODEL_ID);
  });
});

describe("summarizeTermTest pass bar", () => {
  const CANDIDATE = "candidate-codictator-r1";
  // en-001: GitHub, ChatGPT (Seen). en-002: Tumblr (Unseen), GitHub (Seen).
  const leaf = (
    modelId: string,
    samples: TermTestScoredSample[],
  ): TermTestLeafInput => ({ datasetKey: "en-v1", modelId, samples });
  const teacher = leaf(GATE_TEACHER_MODEL_ID, [
    sample("en-001", "I opened GitHub and asked ChatGPT."),
    sample("en-002", "Tumbler is back, and GitHub is down.", { wordErrors: 1 }),
  ]);
  const student = leaf(GATE_STUDENT_MODEL_ID, [
    sample("en-001", "I opened Github and asked ChatGPT.", { wordErrors: 1 }),
    sample("en-002", "Tumblr is back, and Github is down.", { wordErrors: 1 }),
  ]);

  test("is empty without a candidate", () => {
    const summary = summarizeTermTest([teacher, student], dataset, OPTS);
    expect(summary.passBar).toEqual([]);
  });

  test("a candidate at least as good on terms, and within 1 point of WER, passes", () => {
    const summary = summarizeTermTest(
      [
        teacher,
        student,
        leaf(CANDIDATE, [
          sample("en-001", "I opened GitHub and asked ChatGPT."),
          sample("en-002", "Tumblr is back, and GitHub is down.", {
            wordErrors: 2,
          }),
        ]),
      ],
      dataset,
      OPTS,
    );
    expect(summary.passBar).toHaveLength(1);
    const bar = summary.passBar[0];
    expect(bar.modelId).toBe(CANDIDATE);
    expect(bar.terms).toMatchObject({
      referenceModelId: GATE_TEACHER_MODEL_ID,
      sharedClips: 2,
      candidate: 1,
      reference: 0.75,
      pass: true,
    });
    expect(bar.unseenTerms).toMatchObject({
      referenceModelId: GATE_STUDENT_MODEL_ID,
      candidate: 1,
      reference: 1,
      pass: true,
    });
    // 2/12 against 2/12: equal is within the margin.
    expect(bar.wer.pass).toBe(true);
    expect(bar.pass).toBe(true);
    // The candidate also gets an ordinary model row.
    expect(summary.models.map((m) => m.modelId)).toContain(CANDIDATE);
  });

  test("more than 1 point worse WER, or fewer Unseen Terms, fails", () => {
    const summary = summarizeTermTest(
      [
        teacher,
        student,
        leaf(CANDIDATE, [
          sample("en-001", "I opened GitHub and asked ChatGPT.", {
            wordErrors: 2,
          }),
          sample("en-002", "Tumbler is back, and GitHub is down.", {
            wordErrors: 2,
          }),
        ]),
      ],
      dataset,
      OPTS,
    );
    const bar = summary.passBar[0];
    expect(bar.terms.pass).toBe(true);
    expect(bar.unseenTerms).toMatchObject({ candidate: 0, pass: false });
    expect(bar.wer.candidate).toBeCloseTo(4 / 12);
    expect(bar.wer.pass).toBe(false);
    expect(bar.pass).toBe(false);
  });

  test("compares only shared clips, and is not judged without a reference", () => {
    const summary = summarizeTermTest(
      [
        student,
        leaf(CANDIDATE, [
          sample("en-001", "I opened GitHub and asked ChatGPT."),
        ]),
      ],
      dataset,
      OPTS,
    );
    const bar = summary.passBar[0];
    expect(bar.terms).toMatchObject({ sharedClips: 0, pass: null });
    expect(bar.wer).toMatchObject({ sharedClips: 1, pass: true });
    // en-001 holds no Unseen Term, so there is nothing to compare.
    expect(bar.unseenTerms).toMatchObject({ sharedClips: 1, pass: null });
    expect(bar.pass).toBeNull();
  });
});
