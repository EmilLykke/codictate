import { afterAll, describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { seededShuffle } from "../../scripts/build-manifests";
import { manifestFingerprint, reservedWarmups } from "../sample-cursor";
import {
  TERM_TEST_CORPUS,
  buildTermTestManifests,
  isOwnRecordingsKey,
  sha256File,
  termTestClipId,
  termTestDatasetKeys,
  termTestLanguageOf,
} from "./manifest";

const root = mkdtempSync(join(tmpdir(), "term-test-manifest-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const EN_IDS = ["en-001", "en-002", "en-003", "en-004", "en-005", "en-006"];
const DA_IDS = ["da-001", "da-002", "da-003", "da-004"];
const OWN_EN = ["en-002", "en-004", "en-005", "en-006"];

/** A valid 16 kHz mono s16 WAV of `samples` samples of silence. */
function wavBytes(samples: number, fill = 0): Buffer {
  const data = samples * 2;
  const b = Buffer.alloc(44 + data, fill);
  b.write("RIFF", 0, "ascii");
  b.writeUInt32LE(36 + data, 4);
  b.write("WAVE", 8, "ascii");
  b.write("fmt ", 12, "ascii");
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24);
  b.writeUInt32LE(32000, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36, "ascii");
  b.writeUInt32LE(data, 40);
  return b;
}

function writeTermTestDir(name: string, versions: number[]): string {
  const dir = join(root, name);
  for (const version of versions) {
    const v = join(dir, `v${version}`);
    mkdirSync(v, { recursive: true });
    const sentences = [...EN_IDS, ...DA_IDS].map((id) => ({
      id,
      language: id.slice(0, 2),
      text: `Push sentence ${id} to GitHub.`,
      terms: ["GitHub"],
    }));
    writeFileSync(
      join(v, "terms.json"),
      JSON.stringify({
        version,
        seed: 1,
        unseenFraction: 0.25,
        terms: [{ term: "GitHub", stratum: "inner-caps" }],
        unseen: [],
      }),
    );
    writeFileSync(join(v, "sentences.json"), JSON.stringify(sentences));
    writeFileSync(
      join(v, "own-recordings.json"),
      JSON.stringify({ en: OWN_EN, da: [] }),
    );
    writeFileSync(
      join(v, "audio-lock.json"),
      JSON.stringify({
        hfRepo: "x/y",
        hfRevision: "abc",
        engine: "test",
        clips: EN_IDS.map((id, i) => ({
          sentenceId: id,
          language: "en",
          path: termTestClipId(version, "en", id),
          sha256: sha256File(writeWav(join(root, "lock-src", `${id}.wav`), i)),
          voice: "v",
          seed: i,
        })),
      }),
    );
  }
  return dir;
}

function writeWav(path: string, index: number): string {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, wavBytes(1600 * (index + 1)));
  return path;
}

/** A datasets dir holding the en TTS pool (and the own en pool when asked). */
function writeDatasetsDir(
  name: string,
  { own = false, versions = [1] }: { own?: boolean; versions?: number[] } = {},
): string {
  const dir = join(root, name);
  for (const v of versions) {
    EN_IDS.forEach((id, i) =>
      writeWav(join(dir, termTestClipId(v, "en", id)), i),
    );
    if (own) {
      OWN_EN.forEach((id, i) =>
        writeWav(join(dir, termTestClipId(v, "en", id, true)), i),
      );
    }
  }
  return dir;
}

const termTestDir = writeTermTestDir("term-test", [1, 2]);

describe("Term Test dataset keys", () => {
  test("four keys per version, TTS pools first", () => {
    expect(termTestDatasetKeys(1)).toEqual([
      "en-v1",
      "da-v1",
      "en-v1-own",
      "da-v1-own",
    ]);
  });

  test("language and own-ness come from the key", () => {
    expect(termTestLanguageOf("en-v1")).toBe("en");
    expect(termTestLanguageOf("da-v1-own")).toBe("da");
    expect(isOwnRecordingsKey("da-v1-own")).toBe(true);
    expect(isOwnRecordingsKey("en-v1")).toBe(false);
    expect(() => termTestLanguageOf("da_dk")).toThrow(
      /not a Term Test dataset key/,
    );
  });

  test("clipIds name the corpus, the version and the language", () => {
    expect(TERM_TEST_CORPUS).toBe("termtest");
    expect(termTestClipId(1, "en", "en-001")).toBe("termtest/v1/en/en-001.wav");
    expect(termTestClipId(1, "da", "da-007", true)).toBe(
      "local/termtest/v1/da/da-007.wav",
    );
  });
});

describe("buildTermTestManifests", () => {
  const datasetsDir = writeDatasetsDir("datasets-full", { own: true });

  test("entries carry the clipId as identity and as the fingerprinted id", () => {
    const manifests = buildTermTestManifests(datasetsDir, termTestDir, {
      version: 1,
      languages: ["en"],
      withDurations: false,
    });
    const entry = manifests["en-v1"].find((e) => e.sentenceId === "en-003")!;
    expect(entry.clipId).toBe("termtest/v1/en/en-003.wav");
    expect(entry.id).toBe(entry.clipId);
    expect(entry.audioPath).toBe(join(datasetsDir, entry.clipId));
    expect(entry.transcript).toBe("Push sentence en-003 to GitHub.");
    expect(entry.language).toBe("en");
    expect(entry.audioDurationSec).toBe(0);
    const own = manifests["en-v1-own"].map((e) => e.clipId).sort();
    expect(own).toEqual(OWN_EN.map((id) => `local/termtest/v1/en/${id}.wav`));
  });

  test("absent pools are skipped", () => {
    const manifests = buildTermTestManifests(datasetsDir, termTestDir, {
      version: 1,
      languages: ["en", "da"],
      withDurations: false,
    });
    // da TTS audio is not on disk, and da has no own-recording list.
    expect(Object.keys(manifests).sort()).toEqual(["en-v1", "en-v1-own"]);
    const withoutOwn = writeDatasetsDir("datasets-no-own");
    expect(
      Object.keys(
        buildTermTestManifests(withoutOwn, termTestDir, {
          version: 1,
          languages: ["en"],
          withDurations: false,
        }),
      ),
    ).toEqual(["en-v1"]);
  });

  test("a partial pool is refused, TTS or own", () => {
    const partialTts = writeDatasetsDir("datasets-partial-tts");
    unlinkSync(join(partialTts, termTestClipId(1, "en", "en-004")));
    expect(() =>
      buildTermTestManifests(partialTts, termTestDir, {
        version: 1,
        languages: ["en"],
        withDurations: false,
      }),
    ).toThrow(/en-v1 is incomplete: 5 of 6/);

    const partialOwn = writeDatasetsDir("datasets-partial-own", { own: true });
    unlinkSync(join(partialOwn, termTestClipId(1, "en", "en-005", true)));
    expect(() =>
      buildTermTestManifests(partialOwn, termTestDir, {
        version: 1,
        languages: ["en"],
        withDurations: false,
      }),
    ).toThrow(/en-v1-own is incomplete: 3 of 4/);
  });

  test("hashes are checked against the audio lock when asked", () => {
    const ok = writeDatasetsDir("datasets-hash-ok");
    expect(
      buildTermTestManifests(ok, termTestDir, {
        version: 1,
        languages: ["en"],
        withDurations: false,
        verifyHashes: true,
      })["en-v1"].length,
    ).toBe(6);

    const tampered = writeDatasetsDir("datasets-hash-bad");
    writeFileSync(
      join(tampered, termTestClipId(1, "en", "en-002")),
      wavBytes(1600, 1),
    );
    const build = (verifyHashes: boolean) =>
      buildTermTestManifests(tampered, termTestDir, {
        version: 1,
        languages: ["en"],
        withDurations: false,
        verifyHashes,
      });
    expect(() => build(true)).toThrow(
      /en-002\.wav does not match audio-lock\.json/,
    );
    expect(build(false)["en-v1"].length).toBe(6);
  });

  test("order is the seeded shuffle of the sorted clips, the same every build", () => {
    const build = () =>
      buildTermTestManifests(datasetsDir, termTestDir, {
        version: 1,
        languages: ["en"],
        withDurations: false,
      })["en-v1"].map((e) => e.sentenceId);
    expect(build()).toEqual(build());
    expect(build()).toEqual(seededShuffle(EN_IDS, 42));
  });

  test("warmups are the first three of the seeded order", () => {
    const entries = buildTermTestManifests(datasetsDir, termTestDir, {
      version: 1,
      languages: ["en"],
      withDurations: false,
    })["en-v1"];
    expect(reservedWarmups(entries).map((e) => e.sentenceId)).toEqual(
      seededShuffle(EN_IDS, 42).slice(0, 3),
    );
  });

  test("a version bump changes every clipId and so the fingerprint", () => {
    const both = writeDatasetsDir("datasets-two-versions", {
      versions: [1, 2],
    });
    const fingerprint = (version: number) =>
      manifestFingerprint(
        buildTermTestManifests(both, termTestDir, {
          version,
          languages: ["en"],
          withDurations: false,
        })[`en-v${version}`].map((e) => e.id),
      );
    expect(fingerprint(2)).not.toBe(fingerprint(1));
  });

  test("durations are read by default", () => {
    const entries = buildTermTestManifests(datasetsDir, termTestDir, {
      version: 1,
      languages: ["en"],
    })["en-v1"];
    const first = entries.find((e) => e.sentenceId === "en-001")!;
    expect(first.audioDurationSec).toBeCloseTo(0.1, 5);
  });

  test("an own-recording id that is not a sentence of that language is refused", () => {
    const dir = writeTermTestDir("term-test-bad-own", [1]);
    writeFileSync(
      join(dir, "v1", "own-recordings.json"),
      JSON.stringify({ en: [], da: ["en-001"] }),
    );
    expect(() =>
      buildTermTestManifests(datasetsDir, dir, {
        version: 1,
        languages: ["da"],
        withDurations: false,
      }),
    ).toThrow(/"en-001" is not a da sentence/);
  });
});
