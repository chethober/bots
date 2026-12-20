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
            with open(selected, "w", encoding="utf-8") as f:
                json.dump({"date": "2026-12-18", "writeups": [SAMPLE_WRITEUP], "cves": [SAMPLE_CVE]}, f)
            args = vp.argparse.Namespace(
                vault=vault, input=selected, dry_run=True, no_pull=True, no_push=True,
                date=None, message=None, show_diff=False, preview_dir=os.path.join(tmp, "preview"),
            )
            rc = vp.cmd_publish(args)
            self.assertEqual(rc, 0)
            self.assertFalse(os.path.exists(os.path.join(vault, "Articles", "2026-12-18 - Example SSRF write-up.md")))
            self.assertTrue(os.path.exists(os.path.join(tmp, "preview", "Articles", "2026-12-18 - Example SSRF write-up.md")))
            self.assertTrue(os.path.exists(os.path.join(tmp, "preview", "CVEs", "CVE-2026-10001.md")))

    def test_publish_empty_selection_makes_no_commit(self):
        with tempfile.TemporaryDirectory() as tmp:
            vault = os.path.join(tmp, "vault")
            mini_vault(vault)
            selected = os.path.join(tmp, "selected.json")
            with open(selected, "w", encoding="utf-8") as f:
                json.dump({"date": "2026-12-20", "writeups": [], "cves": []}, f)
            args = vp.argparse.Namespace(
                vault=vault, input=selected, dry_run=False, no_pull=True, no_push=True,
                date=None, message=None, show_diff=False, preview_dir=None,
            )
            self.assertEqual(vp.cmd_publish(args), 0)
            _, log = vp.git(["log", "--oneline"], cwd=vault)
            self.assertEqual(len(log.splitlines()), 1)
            _, dirty = vp.git(["status", "--porcelain"], cwd=vault)
            self.assertEqual(dirty, "")

    def test_publish_skips_already_published_notes(self):
        with tempfile.TemporaryDirectory() as tmp:
            vault = os.path.join(tmp, "vault")
            mini_vault(vault)
            selected = os.path.join(tmp, "selected.json")
            payload = {"date": "2026-12-18", "writeups": [SAMPLE_WRITEUP], "cves": [SAMPLE_CVE]}
            with open(selected, "w", encoding="utf-8") as f:
                json.dump(payload, f)
            args = vp.argparse.Namespace(
                vault=vault, input=selected, dry_run=False, no_pull=True, no_push=True,
                date=None, message=None, show_diff=False, preview_dir=None,
            )
            self.assertEqual(vp.cmd_publish(args), 0)
            _, first_log = vp.git(["log", "--oneline"], cwd=vault)
            self.assertEqual(len(first_log.splitlines()), 2)
            payload["date"] = "2026-12-20"
            with open(selected, "w", encoding="utf-8") as f:
                json.dump(payload, f)
            self.assertEqual(vp.cmd_publish(args), 0)
            _, second_log = vp.git(["log", "--oneline"], cwd=vault)
            self.assertEqual(second_log, first_log)
            articles = [n for n in os.listdir(os.path.join(vault, "Articles")) if n.endswith(".md")]
            self.assertEqual(sorted(articles), ["2026-12-18 - Example SSRF write-up.md", "Index.md"])
            scan = vp.scan_vault(vault)
            self.assertIn(vp.norm_url(SAMPLE_WRITEUP["source"]), scan["urls"])
            self.assertIn("CVE-2026-10001", scan["cve_files"])


class CurateTests(unittest.TestCase):
    def test_no_llm_client_remains(self):
        with open(os.path.join(ROOT, "curate.py"), encoding="utf-8") as f:
            source = f.read()
        for banned in ("models.github.ai", "CURATE_MODE", "MODELS_MODEL", "chat_complete", "GitHub Models"):
            self.assertNotIn(banned, source)

    def test_extract_code_from_fence_and_pre(self):
        self.assertIn("fetch(url)", curate.extract_code("intro\n```python\nfetch(url)\n```\n"))
        self.assertIn("GET /", curate.extract_code("<pre>GET / HTTP/1.1</pre>"))
        self.assertEqual(curate.extract_code("no code here"), "")

    def test_ranking_prefers_kev_and_skips_covered_followups(self):
        cands = {
            "writeups": [
                {"id": "W1", "kind": "advisory", "title": "Covered follow-up", "url": "https://example.com/a",
                 "source": "GHSA reviewed", "cve_already_covered_in_vault": True, "severity": "high"},
                {"id": "W2", "kind": "blog", "title": "PortSwigger SSRF", "url": "https://example.com/b",
                 "source": "PortSwigger Research", "severity": "high"},
            ],
            "cves": [
                {"id": "C1", "cve_id": "CVE-2026-10002", "title": "Medium", "cvss": 8.1, "severity": "HIGH"},
                {"id": "C2", "cve_id": "CVE-2026-10003", "title": "KEV", "cvss": 9.8, "severity": "CRITICAL", "in_kev": True},
            ],
        }
        writeups = curate.pick_writeups(cands, 1)
        cves = curate.pick_cves(cands, 1)
        self.assertEqual(writeups[0]["id"], "W2")
        self.assertEqual(cves[0]["cve_id"], "CVE-2026-10003")

    def test_template_curate_is_deterministic_and_grounded(self):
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
        pages = {
            "https://example.com/ssrf": "Acme Gateway SSRF.\n```http\nGET /fetch?url=http://169.254.169.254/\n```\n",
            "https://nvd.nist.gov/vuln/detail/CVE-2026-10001": "Acme Gateway fetches attacker URLs. No code sample.",
        }
        selected, ingest = curate.curate(cands, fetch=lambda url: pages.get(url, ""))
        again, _ = curate.curate(cands, fetch=lambda url: pages.get(url, ""))
        self.assertEqual(selected, again)
        self.assertEqual(vp.validate_selection(selected, "."), [])
        self.assertEqual(selected["writeups"][0]["vuln_class"], "SSRF")
        self.assertIn("169.254.169.254", selected["writeups"][0]["steps"])
        self.assertIn("does not publish", selected["cves"][0]["vulnerable_code"])
        self.assertEqual(ingest["items"][0]["url"], "https://example.com/ssrf")
        self.assertNotIn("_kind", selected["writeups"][0])

    def test_curate_empty_candidates(self):
        selected, ingest = curate.curate(
            {"date": "2026-12-20", "writeups": [], "cves": []}, fetch=lambda url: "",
        )
        self.assertEqual(selected, {"date": "2026-12-20", "writeups": [], "cves": []})
        self.assertEqual(ingest, {"date": "2026-12-20", "items": []})
        self.assertEqual(vp.validate_selection(selected, "."), [])

    def test_cli_dry_run_writes_outputs(self):
        cands = {
            "date": "2026-12-18",
            "writeups": [{
                "id": "W1", "kind": "blog", "title": "Acme SSRF write-up",
                "url": "https://example.com/ssrf", "summary": "SSRF in Acme Gateway.",
            }],
            "cves": [{
                "id": "C1", "cve_id": "CVE-2026-10001", "title": "Acme Gateway SSRF",
                "url": "https://nvd.nist.gov/vuln/detail/CVE-2026-10001",
                "cwes": ["CWE-918"], "summary": "Acme Gateway fetches attacker URLs.",
            }],
        }
        with tempfile.TemporaryDirectory() as tmp:
            inp = os.path.join(tmp, "candidates.json")
            selected = os.path.join(tmp, "selected.json")
            ingest = os.path.join(tmp, "ingest.json")
            with open(inp, "w", encoding="utf-8") as f:
                json.dump(cands, f)
            argv = ["curate.py", "--input", inp, "--selected", selected, "--ingest", ingest, "--dry-run"]
            with mock.patch.object(sys, "argv", argv), mock.patch.object(curate, "fetch_raw", lambda url: "SSRF page"):
                self.assertEqual(curate.main(), 0)
            self.assertTrue(os.path.exists(selected))
            self.assertTrue(os.path.exists(ingest))
            data = json.load(open(selected, encoding="utf-8"))
            self.assertEqual(vp.validate_selection(data, "."), [])


if __name__ == "__main__":
    unittest.main()
