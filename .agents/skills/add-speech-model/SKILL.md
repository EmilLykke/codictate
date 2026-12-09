---
name: add-speech-model
description: The end-to-end procedure for shipping a new Speech Model or Quantization in Codictate, from the Mirror decision through the app, verification, Mac benchmark, site publish and blog post. Use when adding a new speech model, a new Quantization of an existing one, or a new Speech Engine, on desktop or iOS.
---

# Add a Speech Model

A Speech Model ships in five places: the desktop app (`codictate/`), the iPhone app when it is offered there (`codictate-app/`), the Mac benchmark (`codictate/benchmarks/`), the website (`codicate-releases/`) and a blog post. The work is done when every Quantization is in all of the places it belongs. Commit and push each finished, verified step on `main` before starting the next.

Worked example: Cohere Transcribe 2, December 2026. Read the commits' file lists (`git show --stat <hash>`) to see what a step touches:

| Step | Repo | Commits |
|---|---|---|
| App, desktop | codictate | `09a1e93` (new Speech Engine), `bd74213` (more Quantizations of an existing one) |
| App, iOS | codictate-app | `0a1f7cd` |
| Benchmark and ratings | codictate | `0797089`, `4940b34` |
| Site | codicate-releases | `4c89c96`, `f764745`, `dd3a265` |
| Blog | codicate-releases | `b990bb7`, `31a92f0` |

## 1. Decide, with the user

These are the user's decisions. Put each to them with a recommendation and wait for the answers before writing code.

- **Speech Engine.** A new Speech Engine, or a Speech Model on an existing one? Check `GLOSSARY.md` and `docs/agents/speech-engines.md`. A model on a different backend or with a different language set is its own Speech Engine (ADR-0004, ADR-0014).
- **Mirror or upstream.** A Mirror exists for three reasons (see Mirror in `GLOSSARY.md`): the source is gated, it needs a conversion, or it could change or disappear. Without the first two, download from upstream pinned to a commit with a sha256 per file (ADR-0014). Ask; the user has said no to a Mirror when only the third reason applied.
- **Quantizations per platform.** On the Mac, offer every Quantization upstream publishes. On iOS, offer only small ones that fit the keyboard's Dictation AU.
- **Curated.** Which one or two Quantizations show in the main list. The rest go under Browse all models.
- **Licence.** It must allow redistribution. It goes in `NOTICE` and `docs/licenses/`.

Write the resolved terms into `GLOSSARY.md` and, when the choice is hard to reverse, an ADR in `docs/adr/`.

Done when: every decision above has the user's answer, and the glossary and any ADR are committed.

## 2. Build it into the apps

- **Desktop:** follow `docs/agents/speech-engines.md` and `docs/agents/manual-test-suites.md`. Every Quantization needs a catalog entry in `src/shared/speech-models.ts` (pinned revision, sha256, size, platforms, curated, languages) and its section in `docs/agents/speech-engines.md`. A Parakeet, Cohere Transcribe or ekko GGUF also needs its pinned size in `model-download-reachability-targets.ts`; `bun run test` names any model the live download check would miss.
- **iOS, when offered:** follow `codictate-app/AGENTS.md` ("ModelManager -- three files that must stay in sync", "TranscriptionEngine -- files that must stay consistent").

Done when: `bun run test`, tsc and lint pass in each repo touched, and the change is pushed.

## 3. Prove it works

On this Mac, for every Quantization:

- Download it from the Browse all models window. The download keeps showing in the main list after the window closes, and the model installs.
- Transcribe a real recording in each language it claims, through the app or `codictate transcribe` (`docs/CLI.md`).
- Run `model-download-reachability.manual.ts`. Run `long-audio.manual.ts` when the model runs on crispasr or parakeet-cli.
- Use `bun run benchmarks/run-stt.ts --status` to see how a benchmark run is going.
- For iOS: build and dictate once on a real iPhone, or tell the user that this is still open.

Done when: every Quantization has transcribed real speech, both manual checks are green, and anything not run (Windows hardware, a real iPhone) is named to the user.

## 4. Benchmark on the Mac

Follow `benchmarks/README.md`. The benchmark measures the Mac catalog, so pick targets from it, never from what iOS ships.

- Every Quantization offered on the Mac, at full depth (every clip), on every dataset in a language the model speaks.
- One named run per model family, so each run reads as one story on the site.
- These runs take hours. Run them in the background and keep working.

Done when: every Quantization has a result on every dataset in its languages, with zero failures.

## 5. Publish the numbers

In `codictate`:

1. Commit the run folders, then `bun run benchmarks/run-stt.ts --aggregate`.
2. `bun benchmarks/stt/generate-ratings.ts` (see "Keeping the UI in sync" in `benchmarks/README.md`).
3. Re-pin `benchmarks/stt/results-archive.manual.ts` to the new run count.
4. Commit and push. The site reads only what is pushed.

In `codicate-releases`:

1. `GITHUB_TOKEN=$(gh auth token) npm run generate:benchmarks`.
2. Give every new Model ID a display name, size and languages in `src/lib/benchmark-results/stt-benchmarks.ts`, and a page in `model-guides.ts` for a curated one.
3. Run `bun test` and re-pin the live-archive tests it names. Run tsc and eslint through `rtk proxy` and check the exit code.
4. Push. Vercel deploys `main` on push.

Done when: `codictate.app/benchmarks` shows a row with an accuracy for every new Quantization (count them in the live page), and the ratings in the app match.

## 6. Tell people

- A blog post in `codicate-releases/_posts/`, written with that repo's `blog-writing-guide` skill: what it is, how it compares with the models we already ship, which Quantization to pick, and what it can't do. Check every number against `benchmarks/results/stt.json`. Leave older posts as they are, and link to them.
- If the model is not in a released build yet, say "coming in the next update", and tell the user to update the post when it ships.
- When iOS changed, an App Store "What's New" file for the next version, in the same seven languages as the last one (`app-store-whats-new-<version>.md` in the parent folder).

Done when: the post is live and every claim in it matches a measured number.

## 7. Clean up

Delete the benchmark-only weights from `~/Library/Application Support/codictate/models` and any scratch copies. Keep every model the user has selected in `main-config.json`.

Done when: only the user's own models are left.
