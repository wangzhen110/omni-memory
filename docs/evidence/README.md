# TAP evidence archive

Each `docs/evidence/<version>.json` records the test run that a release report
is allowed to quote. `tapSha256` is the SHA-256 of the `.test-results.tap` bytes
at capture time, and `summaryLine` / `durationLine` / `adrLines` / `indexLine`
are the exact lines the completion report must contain.

`check-docs` validates the current package version's evidence on every run and
also checks the TAP hash when `--release` is used. Normal CI intentionally does
not compare the hash: `npm test` regenerates `.test-results.tap`, so its bytes
change on every run.

## 4.9.17 / 4.9.18 exceptions

The 4.9.17 and 4.9.18 archives are marked `"tapArchived": false`. Their TAP
bytes were overwritten by the next full-suite run before the evidence file was
added, and `git log --all -- '*4.9.17*.tap'` / `'*4.9.18*.tap'` find no archived
copy. The values in both JSON files are self-reported from the retained file at
capture time; they cannot be re-hashed or independently replayed.

The current release's evidence can be checked against `.test-results.tap` only
on the release workstation: `check:release` compares the hash before the next
`npm test` rewrites the file. Once a later version runs its suite, that file is
no longer a historical archive; only the JSON values remain.
