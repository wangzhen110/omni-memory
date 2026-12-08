# TAP evidence archive

Each `docs/evidence/<version>.json` records the test run that a release report
is allowed to quote. `tapSha256` is the SHA-256 of the `.test-results.tap` bytes
at capture time, and `summaryLine` / `durationLine` / `durationLineNote` /
`adrLines` / `indexLine` are the exact lines the completion report must contain.
`durationLineNote` distinguishes a single-process wall clock from a duration
assembled out of several `--test-shard` segments; the latter is not comparable
across releases without reading the note. `shardCount` is the machine-readable
half of the same claim: it defaults to 1 and is set with `--shard-count` when a
release assembles multiple segments. The generator refuses a multi-shard run
with the single-process default note, and refuses a single-process run whose
note describes shards. A raw TAP with more than one `TAP version 13` header is
also refused unless the run declares a shard count.

`check-docs` repeats the consistency check on the current version's archive:
`shardCount > 1` requires a note without `single-process`, while `shardCount ===
1` requires a note containing it. The 4.9.28 archive predates `shardCount` and
is read as 1 for compatibility; it is intentionally not rewritten.

4.9.30 starts reading `docs/evidence/<version>-shards.txt` as the machine-checked
side of a multi-shard run. The ledger may contain more than one `Node ... shards:`
block; the archive must match exactly one block on `shardCount`, `tests`,
`duration_ms`, and the `MERGED` TAP bytes/sha256. Within that block, every shard
index must appear once and the per-shard `tests/pass/fail/skipped/duration_ms`
sums must equal `TOTAL`. 4.9.29 already ships a valid ledger, so the new gate is
exercised against it before 4.9.30 is released; its files are not rewritten.

The 10k p95 performance budget remains a single-run gate (ADR-020). The 4.9.29
Linux VM first run reported 458.6ms > 300ms and passed on an immediate rerun
without a code change; this is retained as an ambient-load risk note, not a
reason to change the budget to a median of three or to hide a red run.

The 4.9.27 archive predates `durationLineNote` and is intentionally not
rewritten: its completion report states that the 512119.53 ms value is the sum of
eight `--test-shard` segments plus the docs gate, not a single-process wall
clock. New archives must carry the note.

`check-docs` validates the current package version's evidence on every run and
also checks the TAP hash when `--release` is used. Normal CI intentionally does
not compare the hash: `npm test` regenerates `.test-results.tap`, so its bytes
change on every run.

## 4.9.17 / 4.9.18 / 4.9.19 exceptions

The 4.9.17, 4.9.18 and 4.9.19 archives are marked `"tapArchived": false`. Their
TAP bytes were overwritten by the next full-suite run before the evidence file
was added, and `git log --all -- '*4.9.17*.tap'` / `'*4.9.18*.tap'` /
`'*4.9.19*.tap'` find no archived copy. The values in those JSON files are
self-reported from the retained file at capture time; they cannot be re-hashed
or independently replayed. 4.9.19 also carries an explicit `verification`
sentence naming that limitation.

The current release's evidence can be checked against `.test-results.tap` only
on the release workstation: `check:release` compares the hash before the next
`npm test` rewrites the file. Once a later version runs its suite, that file is
no longer a historical archive; only the JSON values remain.
