# vault-pipeline — security notes for `chethober/Notes` and `@chsbrbot`

GitHub Actions runs this every 4 hours at minute 37 (`.github/workflows/chsbrbot-vault.yml`, cron `37 */4 * * *`). There is no external bot or agent runtime, and curation does not call an LLM. Fetch and publish skip notes already in `chethober/Notes`; ingest skips write-ups already stored in `chsbrbot`. A run with nothing new makes no Notes commit.

| Step | What |
|---|---|
| 1 | `vault_pipeline.py fetch`: pull `chethober/Notes` when `NOTES_TOKEN` is set, gather candidates, dedupe, write `candidates.json` |
| 2 | `curate.py`: rank candidates, pick ~10 write-ups and ~4–5 CVEs, fetch the chosen pages, fill note templates, write `selected.json` and `ingest.json` |
| 3 | `vault_pipeline.py publish`: render notes + backlinks, verify, commit, push to Notes |
| 4 | `chsbrbot` `endpoints/ingest`: store the write-ups for the daily/weekly digest (no instant Telegram pushes) |

Python 3.9+ standard library only. The Notes token is read from `$NOTES_TOKEN` (or `$GITHUB_VAULT_TOKEN`) and passed to git through a temporary `GIT_ASKPASS` helper.

If `NOTES_TOKEN` is unset, clone and publish are skipped with a clear log. Fetch still runs (`--allow-missing-vault`).

Selection is rule- and ranking-based: source kind, severity, CVSS, KEV, and a penalty when the vault already covers the CVE. Notes are filled from candidate metadata and the fetched page. Code blocks are copied only when the source actually publishes them; otherwise the template says the source did not publish a code excerpt.

The broken Include Security RSS feed (HTTP 403) is omitted.

## Commands

```bash
python3 vault-pipeline/vault_pipeline.py fetch --output vault-pipeline/candidates.json
python3 vault-pipeline/curate.py --input vault-pipeline/candidates.json
python3 vault-pipeline/vault_pipeline.py publish --input vault-pipeline/selected.json --dry-run
python3 -m unittest vault-pipeline/tests/test_pipeline.py -v
```

`--dry-run` on publish renders and verifies in a temporary copy; the vault is not modified.

## Setup

Repository secrets / settings:

| Name | Required | Purpose |
|---|---|---|
| `NOTES_TOKEN` | for Notes publish | Fine-grained PAT with contents read/write on `chethober/Notes` |
| `CHSBRBOT_TGCLOUD_TOKEN` | for ingest | Already used by `chsbrbot-tick.yml` |
| `GITHUB_TOKEN` | automatic | Higher GHSA API limit during fetch |

Run **chsbrbot vault** from the Actions tab with **dry_run** left on (the default for manual runs) before enabling live pushes. Scheduled runs are live.

See [`vault_pipeline.py`](vault_pipeline.py) for the `selected.json` field list used by `publish`.
