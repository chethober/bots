# vault-pipeline — daily security notes for `chethober/Notes` and `@chsbrbot`

GitHub Actions runs this every day (`.github/workflows/chsbrbot-vault.yml`). There is no external bot or agent runtime.

| Step | What |
|---|---|
| 1 | `vault_pipeline.py fetch`: pull `chethober/Notes` when `NOTES_TOKEN` is set, gather candidates, dedupe, write `candidates.json` |
| 2 | `curate.py`: GitHub Models selects ~10 write-ups and ~4–5 CVEs, fetches the chosen pages, writes `selected.json` and `ingest.json` |
| 3 | `vault_pipeline.py publish`: render notes + backlinks, verify, commit, push to Notes |
| 4 | `chsbrbot` `endpoints/ingest`: store the write-ups for the daily/weekly digest (no instant Telegram pushes) |

Python 3.9+ standard library only. The Notes token is read from `$NOTES_TOKEN` (or `$GITHUB_VAULT_TOKEN`) and passed to git through a temporary `GIT_ASKPASS` helper.

If `NOTES_TOKEN` is unset, clone and publish are skipped with a clear log. Fetch still runs (`--allow-missing-vault`).

GitHub Models is called at `https://models.github.ai/inference/chat/completions` with `GITHUB_TOKEN` and `permissions: models: read`. The model defaults to `openai/gpt-4.1-mini` (`MODELS_MODEL`). Rate limits and JSON parse failures are retried. If the hosted API is unavailable, `CURATE_MODE=auto` (the workflow default) writes ranked, source-grounded extractive notes and never invents code diffs.

The broken Include Security RSS feed (HTTP 403) is omitted.

## Commands

```bash
python3 vault-pipeline/vault_pipeline.py fetch --output vault-pipeline/candidates.json
python3 vault-pipeline/curate.py --input vault-pipeline/candidates.json --mode heuristic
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
| `GITHUB_TOKEN` | automatic | GitHub Models (`models: read`) and a higher GHSA API limit |
| `MODELS_MODEL` | optional Actions variable | Override the default model id |

Run **chsbrbot vault** from the Actions tab with **dry_run** left on (the default for manual runs) before enabling live pushes. Scheduled runs are live.

See [`vault_pipeline.py`](vault_pipeline.py) for the `selected.json` field list used by `publish`.
