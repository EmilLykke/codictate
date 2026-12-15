# Term Test

The Term Test measures whether a Speech Model spells and cases brand and tech terms exactly: "OpenAI", not "Open AI"; "iOS", not "IOS"; "Wispr Flow", not "Whisper flow". It is a dataset in the speech benchmark, with a manifest, a fingerprint, the Warmup Reservation and a Sample Cursor like FLEURS and LibriSpeech, but its results live in their own tree and never reach the site, the app's ratings or `--aggregate`.

It exists to answer one question before any training starts (codictate#116): is Fluid Speech Pro clearly behind Whisper large-v3-turbo on terms? If not, Codictator is not trained.

The words used here (Term Test, Seen Term, Unseen Term) are defined in `GLOSSARY.md`.

## What is in this folder

| Path | What it is |
| --- | --- |
| `v1/terms.json` | The term list, each term's casing stratum, and the Unseen draw (`seed`, `unseenFraction`, `unseen`) |
| `v1/sentences.json` | The English and Danish sentences. Each lists its terms, one entry per occurrence, spelled exactly as the text has them |
| `v1/audio-lock.json` | The published synthetic audio: Hugging Face repo, pinned commit (`hfRevision`), engine, and one entry per clip with its sha256, voice and seed |
| `v1/own-recordings.json` | Which 18 sentences per language the maintainer reads aloud (the first 3 are warmups) |
| `generate-audio.py` | Makes the synthetic audio with VoxCPM2 |
| `training-lexicon/v1.json` | The Training Lexicon: Codictator's training term list. Not Term Test data, nothing in it is scored |
| `results/` | Term Test Benchmark Runs and the latest `report.md` and `summary.json`. Never under `benchmarks/results/` (ADR-0016) |

A dataset version is never edited in place. Changing a term, a sentence or the audio makes `v2/`, which gets its own manifests, fingerprints and cursors.

## Pools

Each language has a synthetic pool and, on the maintainer's machine, an own-recordings pool:

| Dataset key | Audio | Clip ID |
| --- | --- | --- |
| `en-v1`, `da-v1` | VoxCPM2 voices, from Hugging Face | `termtest/v1/en/en-001.wav` |
| `en-v1-own`, `da-v1-own` | The maintainer's own voice, local only | `local/termtest/v1/en/en-001.wav` |

The synthetic audio downloads to `benchmarks/datasets/termtest/v1/<lang>/<sentenceId>.wav`. Own recordings go in `benchmarks/datasets/local/termtest/v1/<lang>/<sentenceId>.wav`, named after the sentence ids in `own-recordings.json`. They are never committed or published. An own pool with no files is skipped without a word; one with some files missing is refused, because a partial pool would change its fingerprint.

Cohere Transcribe has no Danish and Edda no English, so a model is skipped on a pool whose language it does not support, and the plan preview says so.

## Running it

```bash
# Download the synthetic audio on its own (checks every file's sha256 against audio-lock.json).
# A --term-test run also downloads it unless you pass --skip-download.
bun run benchmarks/scripts/download-term-test.ts

# Measure the comparison set on both languages
bun run bench:stt -- --term-test en,da --name term-test-baseline --description "Term Test baseline" \
  --models parakeet-tdt-0.6b-v3,fluid-speech-pro-q4_k,large-v3-turbo-q5_0

# Score every Term Test run and write results/report.md and results/summary.json
bun run bench:stt -- --term-test-report
```

`--term-test` takes `en`, `da`, `en,da` or `all`, needs `--models` or `--candidate`, and cannot be combined with `--splits` or `--languages`. Runs go to `benchmarks/term-test/results/` unless `--out` names another absolute directory. A Term Test run never writes into `benchmarks/results/`: the runner refuses.

The report is scored from each Sample's raw transcript every time it is generated, so a scorer fix re-scores old runs without measuring anything again.

## What the report shows

Per model and pool, and per model pooled over every pool it was measured on:

- **Term accuracy.** The share of term occurrences the transcript holds with exact spelling and casing, for all terms, Seen Terms and Unseen Terms. Matching is not done on the WER normaliser, which lowercases. Longer terms are matched first, so "Wispr Flow" does not also count as a "Wispr". A plural or possessive `s` or `'s` right after a term still counts ("GitHubs", "OpenAI's"). Extra terms the transcript adds are not penalised.
- **WER**, on normalised text, as everywhere else in the benchmark.
- **Punctuation F1.** Commas, periods, question marks and exclamation marks, compared on the words the reference and the transcript share after alignment.

Intervals are 95% percentile bootstraps (10,000 replicates, fixed seed) that resample whole sentences, stratified by language.

Warmups are never scored. Failed and timed-out Samples are counted and left out.

## The training gate

The report compares Whisper large-v3-turbo (`large-v3-turbo-q5_0`) with Fluid Speech Pro (`fluid-speech-pro-q4_k`) on the clips both were measured on, paired. The gate is **open**, and training may start, only when the whole interval for "Whisper turbo minus Fluid Speech Pro" term accuracy lies above zero. Otherwise there is no clear gap, and nothing is trained. Candidates do not change it.

## Scoring a candidate

A Codictator candidate is a local GGUF, not a catalog Speech Model. Score it with `--candidate`, beside the two reference models, so the report can compare them on the same clips:

```bash
bun run bench:stt -- --term-test all --name codictator-r1 --description "Codictator r1 on the Term Test" \
  --models fluid-speech-pro-q4_k,large-v3-turbo-q5_0 \
  --candidate candidate-codictator-r1=/Users/me/codictator/release/codictator-r1-q4_k.gguf
bun run bench:stt -- --term-test-report
```

The id must start with `candidate-`. The candidate runs exactly as Fluid Speech Pro does, and its GGUF's path and sha256 are recorded on every Run Plan and run record. The flag's full rules are in [../README.md](../README.md#candidate-ggufs).

## The pass bar

With a candidate in the tree, the report adds a **Pass bar** section with the Term Test half of codictate#116's pass bar, one table per candidate. Each line compares the candidate with one reference model on the clips both were measured on, as point estimates:

- (a) term accuracy at least Whisper large-v3-turbo's;
- (a) Unseen Term accuracy at least Fluid Speech Pro's;
- (b) WER at most 1 point worse than Fluid Speech Pro's.

A line with no shared clip, or nothing to count on them, reads "Not judged", and so does the candidate until every line can be judged. Part (c), FLEURS Danish and Swedish WER, is measured outside the Term Test: FLEURS `sv_se` and `fi_fi` into an `--out` tree, as [../README.md](../README.md#fleurs-sv_se-and-fi_fi) describes.

## Making the synthetic audio

The audio comes from VoxCPM2 (Apache-2.0), used only for the Term Test and never for training. You need [uv](https://docs.astral.sh/uv/) and a Mac with Apple Silicon; the script runs on the GPU (MPS) when it can.

```bash
# See every clip, voice and seed, and write nothing
uv run benchmarks/term-test/generate-audio.py --dry-run

# Generate all of them
uv run benchmarks/term-test/generate-audio.py
```

The first run downloads the VoxCPM2 weights (about 5 GB) at a pinned commit. The script pins `voxcpm`, PyTorch and the audio libraries, and resolves everything else as of voxcpm 2.0.3's release day, so the same command gets the same environment.

Every sentence is read by one of four voices per language, taken in turn in sentence order. The English voices are made with VoxCPM2's Voice Design: a short description of the speaker ("A man in his forties with a British accent") placed before the text. Danish Voice Design came out with Swedish and German accents, and Fluid Speech Pro's language detection followed the accent, so the Danish voices are cloned instead from four FLEURS da_dk test-split speakers (CC BY 4.0), two women and two men. Cloning reads a FLEURS clip and its transcript as a prompt, so FLEURS da_dk must be on disk to generate Danish audio. These eight voices belong to the Term Test only: the Codictator training data uses a different TTS engine and must never clone these FLEURS speakers or reuse these descriptions.

The script writes 16 kHz mono 16-bit WAVs and records each clip's sha256, voice and seed in `audio-lock.json`. It refuses to overwrite existing WAVs unless you pass `--force`. Writing new audio sets `hfRevision` back to `null`, because no published commit holds it yet.

Seeds make a run repeatable in intent, but GPU generation is not bit-exact across machines or library versions. The sha256 in the lock is what pins the audio, not the seed.

### Listen before you publish

TTS can mispronounce a term, skip a word or read the voice description aloud. Listen to every clip, or at least a few per voice and every clip with a hard term (iOS, NVIDIA, MitID, e-Boks). Regenerate a bad clip with another seed:

```bash
uv run benchmarks/term-test/generate-audio.py --only en-014,da-007 --seed 2000 --force
```

`--only` replaces just those clips in the lock and keeps the rest.

## Publishing the audio to Hugging Face

The synthetic audio lives in the public dataset repo `emillykkegrann/codictate-term-test`, so anyone can download it without a token. Run the write commands with `env -u HF_TOKEN`, so the CLI uses your logged-in account (`hf auth login`) rather than a read-only token from the environment.

1. Create the repo, once:

   ```bash
   env -u HF_TOKEN hf repos create emillykkegrann/codictate-term-test --repo-type dataset --no-private
   ```

2. Upload the version folder. Files go under `v1/` in the repo: each clip's `path` in `audio-lock.json` without its `termtest/` prefix:

   ```bash
   env -u HF_TOKEN hf upload emillykkegrann/codictate-term-test \
     benchmarks/datasets/termtest/v1 v1 \
     --repo-type dataset --commit-message "Term Test v1 audio"
   ```

3. Find the commit you just made. The upload prints its URL; or ask the Hub for the latest commit:

   ```bash
   curl -s https://huggingface.co/api/datasets/emillykkegrann/codictate-term-test | python3 -c "import json,sys; print(json.load(sys.stdin)['sha'])"
   ```

4. Pin it: set `hfRevision` in `v1/audio-lock.json` to that full commit hash.

5. Check the pin end to end: move your local `benchmarks/datasets/termtest/` aside, run `bun run benchmarks/scripts/download-term-test.ts`, and confirm every file passes its sha256 check.

6. Commit `audio-lock.json`.

Until `hfRevision` is set, the downloader refuses to run. The benchmark only ever downloads the pinned commit, so a later upload to the repo changes nothing until the lock is updated.

## Own recordings

Read each sentence in `own-recordings.json` in a normal dictation voice, in the order listed, into your usual microphone. Save each as a 16 kHz mono 16-bit WAV named `<sentenceId>.wav` in `benchmarks/datasets/local/termtest/v1/<lang>/`, for example with `ffmpeg -i en-001.m4a -ar 16000 -ac 1 -sample_fmt s16 en-001.wav`. Read the text exactly as written, including the terms, since the reference is the text.

## Training Lexicon

`training-lexicon/v1.json` is the term list Codictator's synthetic training scripts draw from (codictate#116): about 700 terms, mostly English tech terms, plus Danish brands and our own product names, each with its casing stratum. It lives here so one test can guard the Term Test: `benchmarks/stt/term-test/training-lexicon.test.ts` fails if the lexicon contains an Unseen Term, a term that contains one ("MySQL" for "SQL") or a term contained in one ("Claude" for "Claude Code"), or if it is missing a Seen Term.

The Term Test's own sentences, voices and speakers never go into training scripts, whatever the lexicon holds. A changed lexicon is a new version (`v2.json`), never an edit in place.
