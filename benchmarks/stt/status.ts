/**
 * `run-stt.ts --status`: how a running or finished Benchmark Run is going, one line per
 * leaf, cheap enough to print into an agent's context.
 *
 * Pure formatting. The CLI reads `checkpoint.json` (or `stt.json` once the run has
 * finished and the checkpoint is gone), the stage ids of the Run Plans under `_v2/`, the
 * checkpoint's age and `ps` output, and hands them here.
 *
 * "Running" is decided from `ps` alone, and deliberately simply: a `run-stt.ts` process
 * is this run's when its argv contains the run's directory name (`--resume <run>`, or a
 * path) or a `--name` whose slug is the directory name after its timestamp. Processes that
 * never write a run (`--status`, `--plan-only`, `--report-only`, `--aggregate`) are not
 * counted. A run started without `--name` has only a timestamp for a directory, so no argv
 * names it; any other live `run-stt.ts` process is listed so the reader can judge, and the
 * checkpoint's age (rewritten after every scored clip) is the second signal.
 */

import type { SampleDemand } from "./sample-cursor";
import {
  flattenDatasetResults,
  makeVariantKey,
  normalizeDatasetResults,
} from "./results-schema";

/** One planned Combination, from a `_v2/<datasetKey>__<bucket>__<modelId>.plan.json`. */
export interface PlannedStage {
  datasetKey: string;
  /** The Harness bucket from the stage id, so the leaf it fills can be found. */
  bucket: string;
  modelId: string;
  /** `toIndex - fromIndex` of the plan, or null when the plan could not be read. */
  clipCount: number | null;
}

export interface RunProcesses {
  /** `run-stt.ts` processes whose argv names this run. */
  matching: number[];
  /** Other live `run-stt.ts` processes that write runs, named or not. */
  other: number[];
}

export interface RunStatusInput {
  runName: string;
  /** Which file the numbers came from. A checkpoint wins when both exist. */
  source: "checkpoint" | "stt.json";
  /** The parsed `checkpoint.json` or `stt.json`. Read defensively: it is disk data. */
  data: unknown;
  /** Every Run Plan in `_v2/`, or null when the run has no `_v2/` directory. */
  planned: PlannedStage[] | null;
  processes: RunProcesses;
  /** Seconds since `checkpoint.json` was last written, or null without one. */
  checkpointAgeSec: number | null;
}

interface PartialLike {
  utterancesDone?: number;
  totalWer?: number;
  totalRefWords?: number;
  failures?: number;
  totalAudioSec?: number;
  totalWallSec?: number;
}

interface InProgressLike {
  harness?: string;
  modelId?: string;
  datasetKey?: string;
  partial?: PartialLike;
  range?: { startIndex?: number; endIndex?: number };
}

interface LeafLike {
  wer?: number;
  wordErrors?: number;
  referenceWords?: number;
  failures?: number;
  peakRSS_MB?: number | { max?: number } | null;
  speedV2?: { responseMsPerAudioSec?: number | null } | null;
}

interface Row {
  key: string;
  datasetKey: string;
  cells: string[];
  note?: string;
}

const HEADER = [
  "model",
  "dataset",
  "WER",
  "errors/words",
  "ms/s",
  "RSS MB",
  "fail",
];

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function pct(value: number | null): string {
  return value === null ? "-" : `${(value * 100).toFixed(2)}%`;
}

function count(value: unknown): string {
  const n = num(value);
  return n === null ? "?" : String(n);
}

function peakRss(value: LeafLike["peakRSS_MB"]): string {
  const n = typeof value === "number" ? value : num(value?.max);
  return n === null ? "-" : String(Math.round(n));
}

function msPerSec(value: number | null): string {
  return value === null ? "-" : value.toFixed(1);
}

function formatAge(seconds: number): string {
  if (seconds < 120) return `${Math.round(seconds)}s`;
  if (seconds < 7200) return `${Math.round(seconds / 60)}m`;
  if (seconds < 172800) return `${Math.round(seconds / 3600)}h`;
  return `${Math.round(seconds / 86400)}d`;
}

function formatDemand(demand: unknown): string | null {
  const d = demand as Partial<SampleDemand> | undefined;
  if (d?.mode === "delta") return `--samples ${d.count}`;
  if (d?.mode === "target") return `--to ${d.depth}`;
  return null;
}

function leafRow(key: string, datasetKey: string, leaf: LeafLike): Row {
  const wer = num(leaf.wer);
  return {
    key,
    datasetKey,
    cells: [
      key,
      datasetKey,
      pct(wer),
      `${count(leaf.wordErrors)}/${count(leaf.referenceWords)}`,
      msPerSec(num(leaf.speedV2?.responseMsPerAudioSec)),
      peakRss(leaf.peakRSS_MB),
      count(leaf.failures),
    ],
  };
}

function inProgressRow(
  key: string,
  inProgress: InProgressLike,
  plannedClips: number | null,
): Row {
  const partial = inProgress.partial ?? {};
  const errors = num(partial.totalWer);
  const words = num(partial.totalRefWords);
  const audio = num(partial.totalAudioSec);
  const wall = num(partial.totalWallSec);
  const start = num(inProgress.range?.startIndex);
  const end = num(inProgress.range?.endIndex);
  const total = start !== null && end !== null ? end - start : plannedClips;
  return {
    key,
    datasetKey: inProgress.datasetKey ?? "?",
    cells: [
      key,
      inProgress.datasetKey ?? "?",
      pct(errors !== null && words ? errors / words : null),
      `${count(errors)}/${count(words)}`,
      msPerSec(wall !== null && audio ? (wall * 1000) / audio : null),
      "-",
      count(partial.failures),
    ],
    note: `in progress ${count(partial.utterancesDone)}/${total ?? "?"} clips`,
  };
}

function alignRows(rows: string[][]): string[] {
  const widths = rows[0].map((_, column) =>
    Math.max(...rows.map((row) => row[column].length)),
  );
  return rows.map((row) =>
    row
      .map((cell, column) =>
        column === row.length - 1 ? cell : cell.padEnd(widths[column]),
      )
      .join("  ")
      .trimEnd(),
  );
}

function livenessText(input: RunStatusInput, finished: boolean): string {
  const { matching, other } = input.processes;
  if (matching.length > 0) {
    return `RUNNING (run-stt pid ${matching.join(", ")} names this run)`;
  }
  const otherText =
    other.length > 0
      ? `; other run-stt pid ${other.join(", ")} alive, argv does not name this run`
      : "";
  if (finished) return `finished${otherText}`;
  return `NOT RUNNING (no run-stt process names this run${otherText}); resume: bun run bench:stt -- --resume ${input.runName}`;
}

/** The whole `--status` report, as lines joined with `\n`. */
export function formatRunStatus(input: RunStatusInput): string {
  const data = (input.data ?? {}) as Record<string, unknown>;
  const flat = {
    ...flattenDatasetResults(normalizeDatasetResults(data.librispeech)),
    ...flattenDatasetResults(normalizeDatasetResults(data.fleurs)),
  };
  const inProgress =
    input.source === "checkpoint" &&
    data.inProgress &&
    typeof data.inProgress === "object"
      ? (data.inProgress as InProgressLike)
      : null;
  const inProgressKey =
    inProgress?.modelId !== undefined
      ? makeVariantKey(
          (inProgress.harness ?? "crispasr") as Parameters<
            typeof makeVariantKey
          >[0],
          inProgress.modelId,
        )
      : null;

  const doneRows: Row[] = [];
  for (const [datasetKey, models] of Object.entries(flat)) {
    for (const [key, leaf] of Object.entries(models)) {
      doneRows.push(leafRow(key, datasetKey, leaf as LeafLike));
    }
  }
  doneRows.sort(
    (a, b) =>
      a.key.localeCompare(b.key) || a.datasetKey.localeCompare(b.datasetKey),
  );
  const done = new Set(doneRows.map((row) => `${row.key}|${row.datasetKey}`));

  const plannedFor = (key: string, datasetKey: string) =>
    input.planned?.find(
      (stage) =>
        makeVariantKey(
          stage.bucket as Parameters<typeof makeVariantKey>[0],
          stage.modelId,
        ) === key && stage.datasetKey === datasetKey,
    ) ?? null;

  const rows = [...doneRows];
  let running = 0;
  if (inProgress && inProgressKey) {
    const id = `${inProgressKey}|${inProgress.datasetKey}`;
    if (!done.has(id)) {
      done.add(id);
      running = 1;
      rows.push(
        inProgressRow(
          inProgressKey,
          inProgress,
          plannedFor(inProgressKey, inProgress.datasetKey ?? "")?.clipCount ??
            null,
        ),
      );
    }
  }

  // Grouped by model, one line each, so a 30-Combination plan stays a few lines.
  const remaining = new Map<string, string[]>();
  let remainingCount = 0;
  for (const stage of input.planned ?? []) {
    const key = makeVariantKey(
      stage.bucket as Parameters<typeof makeVariantKey>[0],
      stage.modelId,
    );
    if (done.has(`${key}|${stage.datasetKey}`)) continue;
    remainingCount++;
    const list = remaining.get(key) ?? [];
    list.push(
      stage.clipCount === null
        ? stage.datasetKey
        : `${stage.datasetKey} (${stage.clipCount})`,
    );
    remaining.set(key, list);
  }

  const finished = input.source === "stt.json";
  const summary = [
    `${doneRows.length} done`,
    ...(running ? ["1 in progress"] : []),
    ...(input.planned
      ? [
          `${remainingCount} ${finished ? "missing" : "pending"} of ${input.planned.length} planned`,
        ]
      : ["no _v2 plans, pending unknown"]),
  ].join(", ");

  const lines = [
    `${input.runName}: ${livenessText(input, finished)}`,
    [
      `source ${input.source}`,
      ...(input.checkpointAgeSec === null
        ? []
        : [`checkpoint written ${formatAge(input.checkpointAgeSec)} ago`]),
      ...(formatDemand(data.demand) ? [formatDemand(data.demand)!] : []),
      summary,
    ].join("; "),
  ];
  if (typeof data.description === "string" && data.description.length > 0) {
    const text = data.description.replace(/\s+/g, " ");
    lines.push(
      `description: ${text.length > 120 ? `${text.slice(0, 117)}...` : text}`,
    );
  }
  if (rows.length > 0) {
    const table = alignRows([
      [...HEADER, ""],
      ...rows.map((row) => [...row.cells, row.note ?? ""]),
    ]);
    lines.push(...table);
  }
  for (const [key, datasets] of remaining) {
    lines.push(
      `${finished ? "missing" : "pending"} ${key}: ${datasets.join(", ")}`,
    );
  }
  return lines.join("\n");
}

/** Flags of `run-stt.ts` invocations that never write a Benchmark Run. */
const READ_ONLY_FLAGS = [
  "--status",
  "--plan-only",
  "--report-only",
  "--aggregate",
];

/** What `makeRunDir` does to a `--name` before appending it to the timestamp. */
function runNameSlug(name: string): string {
  return name.replace(/[^a-zA-Z0-9_-]/g, "-").replace(/-+/g, "-");
}

/**
 * Split `ps -Ao pid=,command=` output into the `run-stt.ts` processes that name this run
 * and the others. See the module comment for the rule.
 */
export function findRunProcesses(
  psOutput: string,
  runName: string,
  selfPid: number,
): RunProcesses {
  const out: RunProcesses = { matching: [], other: [] };
  const stamped = /^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}_(.+)$/.exec(runName);
  for (const line of psOutput.split("\n")) {
    const match = /^\s*(\d+)\s+(.*)$/.exec(line);
    if (!match) continue;
    const pid = Number(match[1]);
    const command = match[2];
    if (pid === selfPid || !command.includes("run-stt.ts")) continue;
    // Quotes stripped: a parent shell's argv shows `'... --status'`, and it is a
    // `--status` invocation too, not a run.
    const argv = command
      .split(/\s+/)
      .map((token) => token.replace(/^['"]+|['"]+$/g, ""));
    if (argv.some((token) => READ_ONLY_FLAGS.includes(token))) continue;
    const nameIndex = argv.indexOf("--name");
    const name = nameIndex === -1 ? undefined : argv[nameIndex + 1];
    const names =
      argv.some(
        (token) => token === runName || token.endsWith(`/${runName}`),
      ) ||
      (stamped !== null &&
        name !== undefined &&
        runNameSlug(name) === stamped[1]);
    (names ? out.matching : out.other).push(pid);
  }
  return out;
}

/**
 * The newest run directory that has a `checkpoint.json` or an `stt.json`.
 *
 * Newest by name: run directories start with their UTC start time, so the name order is
 * the start order.
 */
export function pickLatestRun(
  names: readonly string[],
  hasRunFile: (name: string) => boolean,
): string | null {
  const runs = names
    .filter((name) => /^\d{4}-\d{2}-\d{2}/.test(name))
    .sort()
    .reverse();
  return runs.find(hasRunFile) ?? null;
}
