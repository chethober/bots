#!/usr/bin/env python3
"""Unit tests for vault_pipeline.py and curate.py. No network."""
from __future__ import annotations

import json
import os
import sys
import tempfile
import unittest
from unittest import mock

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

import curate  # noqa: E402
import vault_pipeline as vp  # noqa: E402


def write(path, text):
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)


def mini_vault(root):
    os.makedirs(os.path.join(root, "Articles"), exist_ok=True)
    os.makedirs(os.path.join(root, "CVEs"), exist_ok=True)
    os.makedirs(os.path.join(root, "Vulns", "payloads"), exist_ok=True)
    write(os.path.join(root, "Articles", "Index.md"), "# Articles\n")
    sections = "\n\n".join(vp.INDEX_SECTIONS[i] + "\n" for i in range(1, 11))
    write(os.path.join(root, "CVEs", "Index.md"), "# CVEs\n\n" + sections + "\n")
    for cls in vp.CLASSES:
        write(os.path.join(root, "Vulns", f"{cls}.md"),
              f"# {cls}\n\n## Recent write-ups & techniques\n\n## CVEs\n\n## Practice & Progress\n")
        write(os.path.join(root, "Vulns", "payloads", f"{cls}.md"),
              f"# {cls} payloads\n\n## To try / unverified\n```text\n\n```\n")
    vp.git(["init", "-q"], cwd=root)
    vp.git(["config", "user.name", "test"], cwd=root)
    vp.git(["config", "user.email", "test@example.com"], cwd=root)
    vp.git(["add", "-A"], cwd=root)
    vp.git(["commit", "-q", "-m", "init"], cwd=root)


SAMPLE_WRITEUP = {
    "short_title": "Example SSRF write-up",
    "title": "Example SSRF in Acme Gateway",
    "source": "https://example.com/ssrf",
    "published": "2026-12-18",
    "author": "Researcher",
    "platform": "Example",
    "vuln_class": "SSRF",
    "tldr": "An SSRF lets attackers reach internal hosts.",
    "technique": "The gateway fetches a user-supplied URL.",
    "steps": "The source does not publish a code excerpt.",
    "why": "The URL is not allow-listed.",
    "takeaways": ["Allow-list outbound fetches."],
}

SAMPLE_CVE = {
    "cve_id": "CVE-2026-10001",
    "short_title": "Acme Gateway SSRF",
    "affected_software": "Acme Gateway",
    "vuln_classes": ["SSRF"],
    "summary": "Acme Gateway fetches attacker-controlled URLs.",
    "root_cause": "Missing allow-list on the fetch URL.",
    "vulnerable_code": "The source does not publish a code excerpt.",
    "patched_code": "See the vendor advisory.",
    "affected_versions": "before 1.2.3",
    "impact": "Internal network access.",
    "fix": "Upgrade to 1.2.3.",
    "detection": ["Check the gateway version."],
}


class PipelineTests(unittest.TestCase):
    def test_include_security_feed_removed(self):
        names = [n for n, _ in vp.RSS_FEEDS]
        urls = [u for _, u in vp.RSS_FEEDS]
        self.assertNotIn("Include Security", names)
        self.assertFalse(any("includesecurity.com" in u for u in urls))

    def test_vault_token_prefers_notes_token(self):
        with mock.patch.dict(os.environ, {"NOTES_TOKEN": "notes", "GITHUB_VAULT_TOKEN": "vault"}, clear=False):
            self.assertEqual(vp.vault_token(), "notes")
        with mock.patch.dict(os.environ, {"GITHUB_VAULT_TOKEN": "vault"}, clear=False):
            os.environ.pop("NOTES_TOKEN", None)
            self.assertEqual(vp.vault_token(), "vault")

    def test_validate_selection_accepts_complete_input(self):
        errs = vp.validate_selection({"writeups": [SAMPLE_WRITEUP], "cves": [SAMPLE_CVE]}, ".")
        self.assertEqual(errs, [])

    def test_validate_selection_rejects_missing_fields(self):
        errs = vp.validate_selection({"writeups": [{"title": "x"}], "cves": [{"cve_id": "nope"}]}, ".")
        self.assertTrue(any("missing" in e for e in errs))
        self.assertTrue(any("bad cve_id" in e for e in errs))

    def test_publish_dry_run_writes_nothing(self):
        with tempfile.TemporaryDirectory() as tmp:
            vault = os.path.join(tmp, "vault")
            mini_vault(vault)
            selected = os.path.join(tmp, "selected.json")
            json.dump({"date": "2026-12-18", "writeups": [SAMPLE_WRITEUP], "cves": [SAMPLE_CVE]}, open(selected, "w"))
            args = vp.argparse.Namespace(
                vault=vault, input=selected, dry_run=True, no_pull=True, no_push=True,
                date=None, message=None, show_diff=False, preview_dir=os.path.join(tmp, "preview"),
            )
            rc = vp.cmd_publish(args)
            self.assertEqual(rc, 0)
            self.assertFalse(os.path.exists(os.path.join(vault, "Articles", "2026-12-18 - Example SSRF write-up.md")))
            self.assertTrue(os.path.exists(os.path.join(tmp, "preview", "Articles", "2026-12-18 - Example SSRF write-up.md")))
            self.assertTrue(os.path.exists(os.path.join(tmp, "preview", "CVEs", "CVE-2026-10001.md")))


class CurateTests(unittest.TestCase):
    def test_extract_json_from_fence(self):
        data = curate.extract_json("```json\n{\"writeup_ids\": [\"W1\"]}\n```")
        self.assertEqual(data["writeup_ids"], ["W1"])

    def test_extract_json_rejects_retired_ok(self):
        with self.assertRaises(RuntimeError) as ctx:
            curate.extract_json("OK")
        self.assertIn("retired placeholder", str(ctx.exception))

    def test_chat_complete_retries_429_then_parses(self):
        calls = {"n": 0}

        class Resp:
            def __init__(self, body, headers=None):
                self._body = body.encode()
                self.headers = headers or {"Content-Type": "application/json"}

            def read(self):
                return self._body

            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

        def fake_urlopen(req, timeout=0):
            calls["n"] += 1
            if calls["n"] == 1:
                err = curate.urllib.error.HTTPError(req.full_url, 429, "slow", {"Retry-After": "0"}, None)
                err.read = lambda: b"rate"
                raise err
            body = json.dumps({"choices": [{"message": {"content": "{\"ok\": true}"}}]})
            return Resp(body)

        with mock.patch.object(curate.urllib.request, "urlopen", fake_urlopen), \
                mock.patch.object(curate.time, "sleep", lambda *_: None):
            text = curate.chat_complete([{"role": "user", "content": "hi"}], token="t")
        self.assertEqual(json.loads(text), {"ok": True})
        self.assertEqual(calls["n"], 2)

    def test_chat_complete_detects_retired_plain_ok(self):
        class Resp:
            headers = {"Content-Type": "text/plain"}

            def read(self):
                return b"OK"

            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

        with mock.patch.object(curate.urllib.request, "urlopen", lambda *a, **k: Resp()):
            with self.assertRaises(RuntimeError) as ctx:
                curate.chat_complete([{"role": "user", "content": "hi"}], token="t")
        self.assertIn("non-JSON", str(ctx.exception))

    def test_heuristic_curate_and_dry_run_files(self):
        cands = {
            "date": "2026-12-18",
            "writeups": [{
                "id": "W1", "kind": "blog", "title": "Acme SSRF write-up",
                "url": "https://example.com/ssrf", "published": "2026-12-17",
                "source": "PortSwigger Research", "summary": "SSRF in Acme Gateway via URL fetch.",
                "cve_id": "CVE-2026-10001",
            }],
            "cves": [{
                "id": "C1", "cve_id": "CVE-2026-10001", "title": "Acme Gateway SSRF",
                "url": "https://nvd.nist.gov/vuln/detail/CVE-2026-10001",
                "published": "2026-12-17", "cvss": 8.6, "severity": "HIGH",
                "cwes": ["CWE-918"], "summary": "Acme Gateway fetches attacker URLs.",
            }],
        }
        with mock.patch.object(curate, "fetch_page", lambda url: "Acme Gateway SSRF. Fetch any URL. No code sample."):
            selected, ingest, used = curate.curate(cands, mode="heuristic")
        self.assertEqual(used, "heuristic")
        self.assertEqual(vp.validate_selection(selected, "."), [])
        self.assertEqual(selected["writeups"][0]["vuln_class"], "SSRF")
        self.assertIn("does not publish", selected["cves"][0]["vulnerable_code"])
        self.assertEqual(ingest["items"][0]["url"], "https://example.com/ssrf")
        self.assertNotIn("_kind", selected["writeups"][0])

    def test_models_selection_uses_returned_ids(self):
        cands = {
            "date": "2026-12-18",
            "writeups": [
                {"id": "W1", "kind": "blog", "title": "Low", "url": "https://example.com/a", "summary": "xss"},
                {"id": "W2", "kind": "blog", "title": "High", "url": "https://example.com/b", "summary": "ssrf"},
            ],
            "cves": [{"id": "C1", "cve_id": "CVE-2026-1", "title": "One", "url": "https://nvd.nist.gov/vuln/detail/CVE-2026-1"}],
        }

        def fake_json(messages, **kwargs):
            text = messages[-1]["content"]
            if "writeup_ids" in text:
                return {"writeup_ids": ["W2"], "cve_ids": ["C1"]}
            return {
                "writeups": [SAMPLE_WRITEUP],
                "cves": [SAMPLE_CVE],
                "ingest": [{"kind": "blog", "title": SAMPLE_WRITEUP["title"], "url": SAMPLE_WRITEUP["source"],
                            "summary": "short"}],
            }

        with mock.patch.object(curate, "chat_json", fake_json), \
                mock.patch.object(curate, "fetch_page", lambda url: "page"):
            selected, ingest, used = curate.curate(cands, mode="models", n_writeups=1, n_cves=1)
        self.assertEqual(used, "models")
        self.assertEqual(selected["writeups"][0]["source"], SAMPLE_WRITEUP["source"])
        self.assertEqual(ingest["items"][0]["summary"], "short")


if __name__ == "__main__":
    unittest.main()
