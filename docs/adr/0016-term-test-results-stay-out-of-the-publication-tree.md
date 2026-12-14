# Term Test results stay out of the publication tree

Accepted 2026-12-14, from codictate#116.

The Term Test (see `GLOSSARY.md`) runs through the speech benchmark with the same Run Plans, run records, fingerprints and Sample Cursors as FLEURS and LibriSpeech. Written to the usual place, `benchmarks/results/`, its runs would be published. The site's ingest reads every run directory there over the GitHub API, `_v2/*.run.json` included, with no allow-list. `--aggregate` merges everything it finds into the `stt.json` at the results root, which the site and the app's ratings are built from. A Term Test run would show up as a Benchmark Run on the site, and its few synthetic clips would sit beside FLEURS numbers as if they measured the same thing.

The decision is that **Term Test results live in `benchmarks/term-test/results/`**, a committed tree of their own, **and never in `benchmarks/results/`**. Three walls hold it, each enough on its own:

1. `--term-test` moves the results tree to `benchmarks/term-test/results/` (or an absolute `--out`), and the run refuses to start if that tree is the production one.
2. Every Run Plan and run record write checks its `datasetId`. A `termtest/` one is refused under the production tree, whatever the flags said.
3. `--aggregate` on the production tree refuses to run while any run there has a non-empty `termTest` block in its `stt.json`, or a `_v2` plan or record with a `termtest/` datasetId. A Term Test result copied in by hand still cannot reach the aggregate.

A Term Test run writes no per-run `report.md` or charts. `--term-test-report` scores every Term Test run in its own tree and writes one `report.md` and `summary.json` there.

## Considered Options

- **Write Term Test runs to `benchmarks/results/` and teach the site and `--aggregate` to skip them.** Rejected. It needs a matching change in the site repository, and a reader that forgets the filter publishes the run with no error anywhere. The one thing that must never happen would rest on every current and future reader remembering a rule.
- **Use `--out` for each Term Test run, outside the repository.** Rejected. Term Test results are evidence for the training decision in #116 and belong in version control. An `--out` tree also has to be retyped on every run, and one forgotten flag writes into the production tree.
- **Keep the Term Test out of the speech benchmark, as a separate tool.** Rejected by the #116 spec. It would lose the Sample Cursor, the fingerprint and the hardware record, and the comparison with other Speech Models would no longer be on the same harness.

## Consequences

- The site, the app's ratings and the publication pipeline need no change, and cannot show a Term Test number.
- The Term Test's Sample Cursor and coverage read only its own tree, so a Term Test run never moves a production cursor.
- `docs/BENCHMARK_CONTRACT.md` names `benchmarks/term-test/results/` as a tree that is not a publication source.
- Publishing a Term Test result later, for example on a Codictator model card, is a deliberate copy of numbers from `report.md`, not a change to these walls.
