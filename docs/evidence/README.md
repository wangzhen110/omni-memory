# TAP evidence archive

Each `docs/evidence/<version>.json` records the test run that a release report
is allowed to quote. `tapSha256` is the SHA-256 of the `.test-results.tap` bytes
at capture time, and `summaryLine` / `durationLine` / `adrLines` / `indexLine`
are the exact lines the completion report must contain.

`check-docs` validates the current package version's evidence on every run and
also checks the TAP hash when `--release` is used. Normal CI intentionally does
not compare the hash: `npm test` regenerates `.test-results.tap`, so its bytes
change on every run.

## 4.9.17 exception

The 4.9.17 archive is marked `"tapArchived": false`. Its TAP bytes were
overwritten by the 4.9.18 run before the evidence file was added, and
`git log --all -- '*4.9.17*.tap'` finds no archived copy. The values in
`4.9.17.json` are therefore self-reported from the retained file at capture
time; they cannot be re-hashed or independently replayed. Releases from 4.9.18
onward keep a verifiable TAP hash.
