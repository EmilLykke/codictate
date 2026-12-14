/**
 * Download the Term Test's TTS audio from its Hugging Face dataset repo, at the commit
 * pinned in `benchmarks/term-test/v<version>/audio-lock.json`, and verify every clip's
 * sha256 against the lock.
 *
 * The repo mirrors `benchmarks/datasets/termtest/`, so a clip lands at
 * `benchmarks/datasets/termtest/v1/<lang>/<sentenceId>.wav`.
 *
 *   bun benchmarks/scripts/download-term-test.ts [--version N]
 */

import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import {
  TERM_TEST_VERSION,
  loadTermTestDataset,
  type TermTestAudioLock,
} from "../stt/term-test/dataset";
import {
  TERM_TEST_CORPUS,
  sha256File,
  termTestClipId,
} from "../stt/term-test/manifest";

const DATASETS_DIR = join(import.meta.dir, "../datasets");

/** Every clip whose file is missing or whose sha256 differs from the lock. */
export function verifyTermTestAudio(
  lock: TermTestAudioLock,
  version: number,
  datasetsDir: string = DATASETS_DIR,
): string[] {
  const problems: string[] = [];
  for (const clip of lock.clips) {
    const path = join(
      datasetsDir,
      termTestClipId(version, clip.language, clip.sentenceId),
    );
    if (!existsSync(path)) {
      problems.push(`missing: ${path}`);
      continue;
    }
    const actual = sha256File(path);
    if (actual !== clip.sha256) {
      problems.push(
        `sha256 mismatch: ${path} (got ${actual}, locked ${clip.sha256})`,
      );
    }
  }
  return problems;
}

export async function downloadTermTest(
  version: number = TERM_TEST_VERSION,
): Promise<void> {
  const { audioLock } = loadTermTestDataset(version);
  if (audioLock.hfRevision === null) {
    throw new Error(
      `The Term Test v${version} audio is not published yet: hfRevision in ` +
        `benchmarks/term-test/v${version}/audio-lock.json is null. Generate it with ` +
        `benchmarks/term-test/generate-audio.py, upload it to ${audioLock.hfRepo}, and ` +
        `pin the commit there first.`,
    );
  }
  if (audioLock.clips.length === 0) {
    throw new Error(
      `audio-lock.json pins ${audioLock.hfRepo}@${audioLock.hfRevision} but lists no ` +
        `clips, so nothing could be verified. Refusing to download unverified audio.`,
    );
  }

  const target = join(DATASETS_DIR, TERM_TEST_CORPUS);
  mkdirSync(target, { recursive: true });
  console.log(
    `[term-test] downloading ${audioLock.hfRepo}@${audioLock.hfRevision} (v${version}) via hf ...`,
  );
  const proc = Bun.spawn(
    [
      "hf",
      "download",
      audioLock.hfRepo,
      "--repo-type",
      "dataset",
      "--revision",
      audioLock.hfRevision,
      "--include",
      `v${version}/*`,
      "--local-dir",
      target,
    ],
    { stdout: "inherit", stderr: "inherit" },
  );
  await proc.exited;
  if (proc.exitCode !== 0) {
    throw new Error(`hf download failed for ${audioLock.hfRepo}`);
  }

  const problems = verifyTermTestAudio(audioLock, version);
  if (problems.length > 0) {
    throw new Error(
      `Term Test v${version} audio does not match audio-lock.json:\n  ${problems.join("\n  ")}`,
    );
  }
  console.log(
    `[term-test] v${version}: ${audioLock.clips.length} clips verified`,
  );
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const flag = args.indexOf("--version");
  const version = flag === -1 ? TERM_TEST_VERSION : Number(args[flag + 1]);
  if (!Number.isInteger(version) || version < 1) {
    console.error(
      "Usage: bun benchmarks/scripts/download-term-test.ts [--version N]",
    );
    process.exit(1);
  }
  downloadTermTest(version).catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
