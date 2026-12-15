/**
 * Renders a Term Test summary as the Markdown `--term-test-report` writes to
 * `benchmarks/term-test/results/report.md`.
 *
 * Pure: the summary and the metadata in, the document out. Models are named by
 * Model ID, which also covers a candidate GGUF that is not in the catalog yet.
 */

import {
  PASS_BAR_WER_MARGIN,
  type PassBarCheck,
  type TermAccuracy,
  type TermTestGate,
  type TermTestPassBar,
  type TermTestScores,
  type TermTestSummary,
} from "./summarize";

export interface TermTestReportMeta {
  /** ISO 8601. */
  generatedAt: string;
  termTestVersion: number;
}

const NOT_AVAILABLE = "n/a";

function percent(value: number | null): string {
  return value === null ? NOT_AVAILABLE : `${(value * 100).toFixed(1)}%`;
}

function interval(low: number | null, high: number | null): string {
  if (low === null || high === null) return "";
  return ` [${(low * 100).toFixed(1)}, ${(high * 100).toFixed(1)}]`;
}

function termCell(t: TermAccuracy): string {
  if (t.occurrences === 0) return NOT_AVAILABLE;
  return `${percent(t.accuracy)} (${t.hits}/${t.occurrences})${interval(t.low, t.high)}`;
}

function scoreCells(s: TermTestScores): string[] {
  return [
    String(s.sampleCount),
    String(s.failedCount),
    termCell(s.terms.all),
    termCell(s.terms.seen),
    termCell(s.terms.unseen),
    percent(s.wer.wer),
    `${percent(s.punctuation.f1)}${interval(s.punctuation.low, s.punctuation.high)}`,
  ];
}

function row(cells: string[]): string {
  return `| ${cells.join(" | ")} |`;
}

const SCORE_HEADERS = [
  "Samples",
  "Failed",
  "Terms",
  "Seen Terms",
  "Unseen Terms",
  "WER",
  "Punctuation F1",
];

function table(headers: string[], rows: string[][]): string[] {
  return [row(headers), row(headers.map(() => "---")), ...rows.map(row)];
}

function signedPoints(value: number): string {
  const points = (value * 100).toFixed(1);
  return value > 0 ? `+${points}` : points;
}

function gateSection(gate: TermTestGate, level: number): string[] {
  const names = `Whisper large-v3-turbo (\`${gate.teacherModelId}\`) and Fluid Speech Pro (\`${gate.studentModelId}\`)`;
  const lines = ["## Training gate", ""];
  if (gate.unavailable) {
    lines.push(
      `**Not judged:** ${gate.unavailable}. The gate compares ${names} on the clips both were measured on.`,
    );
    return lines;
  }
  const d = gate.difference;
  const verdict = gate.open ? "Open" : "Shut";
  lines.push(
    `**${verdict}.** On ${gate.sharedClips} clips both were measured on, Whisper large-v3-turbo got ${percent(gate.teacher)} of terms right and Fluid Speech Pro ${percent(gate.student)}.`,
    "",
    `Difference: ${signedPoints(d.estimate!)} points, ${Math.round(level * 100)}% interval [${signedPoints(d.low!)}, ${signedPoints(d.high!)}].`,
    "",
    gate.open
      ? "The whole interval is above zero, so Fluid Speech Pro is clearly behind on terms and training may start."
      : "Training starts only when the whole interval is above zero. It is not, so there is no clear gap to train for.",
  );
  return lines;
}

function verdict(pass: boolean | null): string {
  return pass === null ? "Not judged" : pass ? "Pass" : "Fail";
}

function checkRow(
  bar: string,
  check: PassBarCheck,
  referenceLabel: string,
): string[] {
  return [
    bar,
    `${referenceLabel} (\`${check.referenceModelId}\`)`,
    String(check.sharedClips),
    percent(check.candidate),
    percent(check.reference),
    verdict(check.pass),
  ];
}

function passBarSection(passBar: TermTestPassBar[]): string[] {
  if (passBar.length === 0) return [];
  const margin = (PASS_BAR_WER_MARGIN * 100).toFixed(0);
  const lines = [
    "## Pass bar",
    "",
    `The Term Test half of codictate#116's pass bar, for each candidate GGUF. Each line compares the candidate with one reference model on the clips both were measured on, as point estimates. Part (c), FLEURS Danish and Swedish WER, is measured outside the Term Test.`,
  ];
  for (const candidate of passBar) {
    lines.push(
      "",
      `### \`${candidate.modelId}\`: ${verdict(candidate.pass)}`,
      "",
      ...table(
        ["Bar", "Against", "Shared clips", "Candidate", "Reference", "Verdict"],
        [
          checkRow(
            "(a) Terms, at least",
            candidate.terms,
            "Whisper large-v3-turbo",
          ),
          checkRow(
            "(a) Unseen Terms, at least",
            candidate.unseenTerms,
            "Fluid Speech Pro",
          ),
          checkRow(
            `(b) WER, at most ${margin} point worse`,
            candidate.wer,
            "Fluid Speech Pro",
          ),
        ],
      ),
    );
  }
  return lines;
}

/** The Term Test report as Markdown. */
export function renderTermTestReport(
  summary: TermTestSummary,
  meta: TermTestReportMeta,
): string {
  const lines: string[] = [
    "# Term Test report",
    "",
    `Term Test v${meta.termTestVersion}. Generated ${meta.generatedAt}.`,
    "",
    `Intervals are ${Math.round(summary.level * 100)}% percentile bootstraps over sentences, stratified by language (${summary.replicates.toLocaleString("en-US")} replicates, seed ${summary.seed}).`,
    "",
    ...gateSection(summary.gate, summary.level),
    "",
    ...(summary.passBar.length === 0
      ? []
      : [...passBarSection(summary.passBar), ""]),
    "## Models",
    "",
    "Each row pools every pool the model was measured on. Rows with different pools are not measured on the same Samples. A Model ID starting with `candidate-` is a candidate GGUF, not a catalog Speech Model.",
    "",
  ];

  if (summary.models.length === 0) {
    lines.push("No Term Test Samples yet.");
  } else {
    lines.push(
      ...table(
        ["Model", "Pools", ...SCORE_HEADERS],
        summary.models.map((m) => [
          `\`${m.modelId}\``,
          m.datasetKeys.join(", "),
          ...scoreCells(m),
        ]),
      ),
    );
  }

  const pools = [...new Set(summary.leaves.map((l) => l.datasetKey))].sort();
  for (const pool of pools) {
    lines.push(
      "",
      `## Pool \`${pool}\``,
      "",
      ...table(
        ["Model", ...SCORE_HEADERS],
        summary.leaves
          .filter((l) => l.datasetKey === pool)
          .map((l) => [`\`${l.modelId}\``, ...scoreCells(l)]),
      ),
    );
  }

  lines.push(
    "",
    "## How to read this",
    "",
    "- Terms: the share of term occurrences the transcript spells and cases exactly. Cells show the share, hits over occurrences, and the interval.",
    "- Seen Terms may appear in training data for a model trained to spell terms. Unseen Terms never do, so they show whether a model learned to spell terms in general.",
    "- WER is measured on normalised text (lowercase, no punctuation), as in every other benchmark.",
    "- Punctuation F1 counts commas, periods, question marks and exclamation marks on words both texts share.",
    "- Warmups are never scored. Failed and timed-out Samples are counted under Failed and left out of every score.",
    "",
  );
  return lines.join("\n");
}
