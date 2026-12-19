#!/usr/bin/env python3
"""Deterministic curation for the daily vault pipeline.

Reads candidates.json from vault_pipeline.py fetch, ranks and selects
~10 write-ups and ~4–5 CVEs, fetches the chosen source pages, and writes
template-formatted selected.json (for vault_pipeline.py publish) plus
ingest.json (for chsbrbot). No LLM or external model is used.

Stdlib only.
"""
from __future__ import annotations

import argparse
import html
import json
import os
import re
import sys

import vault_pipeline as vp

WRITEUP_TARGET = 10
CVE_TARGET = 5
PAGE_CHARS = 8000
PER_SOURCE_CAP = 3

CLASS_HINTS = [
    ("XSS", re.compile(r"\b(xss|cross-site scripting|dompurify|innerhtml)\b", re.I)),
    ("SSRF", re.compile(r"\bssrf|server-side request\b", re.I)),
    ("SQLi", re.compile(r"\b(sqli|sql injection)\b", re.I)),
    ("SSTI", re.compile(r"\b(ssti|template injection|ognl|spel)\b", re.I)),
    ("XXE", re.compile(r"\bxxe|xml external\b", re.I)),
    ("CSRF", re.compile(r"\bcsrf|cross-site request\b", re.I)),
    ("JWT", re.compile(r"\bjwt\b", re.I)),
    ("PathTraversal", re.compile(r"\b(path traversal|directory traversal|lfi|rfi)\b", re.I)),
    ("FileUpload", re.compile(r"\b(file upload|unrestricted upload)\b", re.I)),
    ("CommandInjection", re.compile(r"\b(rce|remote code|command injection|os command)\b", re.I)),
    ("InsecureDeserialization", re.compile(r"\b(deseriali[sz]|object injection)\b", re.I)),
    ("PrototypePollution", re.compile(r"\bprototype pollution\b", re.I)),
    ("RequestSmuggling", re.compile(r"\b(request smuggling|http smuggling)\b", re.I)),
    ("WebCachePoisoning", re.compile(r"\bcache poison", re.I)),
    ("WebCacheDeception", re.compile(r"\bcache deception\b", re.I)),
    ("RaceConditions", re.compile(r"\brace condition\b", re.I)),
    ("Authentication", re.compile(r"\b(auth(entication)? bypass|account takeover|ato)\b", re.I)),
    ("AccessControl", re.compile(r"\b(idor|broken access|privilege escalation|authorization)\b", re.I)),
    ("InformationDisclosure", re.compile(r"\b(information disclosure|info leak|path disclosure)\b", re.I)),
    ("CORS", re.compile(r"\bcors\b", re.I)),
    ("Clickjacking", re.compile(r"\bclickjack", re.I)),
    ("GraphQL", re.compile(r"\bgraphql\b", re.I)),
    ("NoSQL", re.compile(r"\bnosql\b", re.I)),
    ("WebLLM", re.compile(r"\b(prompt injection|llm|mcp)\b", re.I)),
    ("WebSockets", re.compile(r"\bwebsocket", re.I)),
    ("BusinessLogic", re.compile(r"\bbusiness logic\b", re.I)),
    ("API", re.compile(r"\b(api abuse|broken object|bola)\b", re.I)),
    ("DoS", re.compile(r"\b(denial of service|\bdos\b)\b", re.I)),
]

CWE_CLASS = {
    "CWE-79": "XSS", "CWE-89": "SQLi", "CWE-918": "SSRF", "CWE-22": "PathTraversal",
    "CWE-78": "CommandInjection", "CWE-94": "CommandInjection", "CWE-502": "InsecureDeserialization",
    "CWE-611": "XXE", "CWE-352": "CSRF", "CWE-287": "Authentication", "CWE-306": "Authentication",
    "CWE-639": "AccessControl", "CWE-862": "AccessControl", "CWE-863": "AccessControl",
    "CWE-200": "InformationDisclosure", "CWE-434": "FileUpload", "CWE-1321": "PrototypePollution",
    "CWE-444": "RequestSmuggling", "CWE-1336": "SSTI", "CWE-74": "CommandInjection",
}

NO_CODE = "The source does not publish a code excerpt or payload."
NO_PATCH = "See the vendor advisory or patch commit. No patched excerpt was published in the fetched source."
KIND_RANK = {"blog": 3, "hackerone": 2, "advisory": 1}
SEV_RANK = {"critical": 4, "high": 3, "medium": 2, "low": 1}


def log(*a):
    print(*a, file=sys.stderr, flush=True)


def infer_class(text, cwes=None):
    for cwe in cwes or []:
        key = str(cwe).split(":")[0].strip().upper()
        if key in CWE_CLASS:
            return CWE_CLASS[key]
    blob = text or ""
    for cls, rx in CLASS_HINTS:
        if rx.search(blob):
            return cls
    return "InformationDisclosure"


def fetch_raw(url):
    if not url:
        return ""
    try:
        raw = vp.http(url, timeout=25, max_bytes=1_500_000)
    except Exception as e:
        log(f"fetch failed {url}: {e}")
        return ""
    if isinstance(raw, bytes):
        return raw.decode("utf-8", "replace")
    return str(raw)


def page_text(raw):
    return vp.trim(raw or "", PAGE_CHARS)


def extract_code(raw):
    """Return only code that actually appears in the fetched source."""
    text = raw or ""
    blocks = re.findall(r"```[\w+-]*\n(.*?)```", text, re.S)
    if not blocks:
        blocks = re.findall(r"(?is)<pre[^>]*>(.*?)</pre>", text)
    if not blocks:
        blocks = re.findall(r"(?is)<code[^>]*>(.*?)</code>", text)
    cleaned = []
    for block in blocks:
        piece = html.unescape(re.sub(r"(?s)<[^>]+>", "", block)).strip()
        if piece:
            cleaned.append(piece)
        if len(cleaned) >= 2:
            break
    return "\n\n".join(cleaned)[:1500]


def writeup_rank(item):
    score = KIND_RANK.get(item.get("kind"), 0)
    score += SEV_RANK.get(str(item.get("severity") or "").lower(), 0)
    if item.get("in_kev"):
        score += 4
    if item.get("cvss"):
        try:
            score += 1 if float(item["cvss"]) >= 9 else 0
        except (TypeError, ValueError):
            pass
    if item.get("cve_already_covered_in_vault"):
        score -= 4
    if item.get("bounty_usd"):
        score += 1
    return (score, item.get("published") or "", item.get("id") or "")


def cve_rank(item):
    score = 0
    if item.get("in_kev"):
        score += 10
    score += SEV_RANK.get(str(item.get("severity") or "").lower(), 0)
    try:
        cvss = float(item.get("cvss") or 0)
    except (TypeError, ValueError):
        cvss = 0
    if cvss >= 9:
        score += 3
    elif cvss >= 8:
        score += 1
    return (score, item.get("published") or "", item.get("cve_id") or "")


def pick_writeups(cands, n=WRITEUP_TARGET):
    pool = [w for w in (cands.get("writeups") or []) if w.get("url") and w.get("title")]
    pool.sort(key=writeup_rank, reverse=True)
    picked, per_src = [], {}
    for item in pool:
        src = item.get("source") or item.get("kind") or "unknown"
        if per_src.get(src, 0) >= PER_SOURCE_CAP:
            continue
        per_src[src] = per_src.get(src, 0) + 1
        picked.append(item)
        if len(picked) >= n:
            return picked
    for item in pool:
        if item not in picked:
            picked.append(item)
        if len(picked) >= n:
            break
    return picked


def pick_cves(cands, n=CVE_TARGET):
    pool = [c for c in (cands.get("cves") or []) if c.get("cve_id")]
    pool.sort(key=cve_rank, reverse=True)
    return pool[:n]


def facts_from(item, page):
    summary = (item.get("summary") or "").strip()
    excerpt = page_text(page)
    if summary and excerpt:
        return vp.trim(summary + " " + excerpt, 1200)
    return vp.trim(summary or excerpt or item.get("title") or "", 1200)


def template_writeup(item, page):
    title = item.get("title") or "Untitled write-up"
    url = item.get("url") or ""
    summary = item.get("summary") or ""
    facts = facts_from(item, page) or title
    cls = infer_class(" ".join([title, summary, page_text(page), " ".join(item.get("cwes") or [])]), item.get("cwes"))
    code = extract_code(page) or NO_CODE
    short = vp.safe_filename(re.sub(r"^CVE-\d{4}-\d+\s*[:\-–]?\s*", "", title))[:80] or "write-up"
    cves = [item["cve_id"]] if item.get("cve_id") else []
    source_label = item.get("ghsa_id") or (f"H1#{item['h1_id']}" if item.get("h1_id") else "original")
    return {
        "short_title": short,
        "title": title,
        "source": url,
        "source_label": source_label,
        "source_title": title,
        "published": item.get("published") or vp.today().isoformat(),
        "author": item.get("author") or item.get("source") or "",
        "platform": item.get("source") or "",
        "vuln_class": cls,
        "tags": [t for t in [item.get("source"), item.get("kind"), cls] if t],
        "cves": cves,
        "tldr": vp.trim(facts, 500),
        "technique": vp.trim(facts, 900),
        "steps": code,
        "steps_lang": "text",
        "why": vp.trim(summary or facts, 500),
        "takeaways": [
            f"Read the original write-up before testing: {url}" if url else "Read the original source before testing.",
            "Confirm the affected versions and patch status on the advisory or vendor page.",
        ],
        "references": ([{"kind": "Advisory", "label": item["ghsa_id"], "url": url}] if item.get("ghsa_id") else []),
        "backlink_hook": vp.trim(facts, 160),
        "_kind": item.get("kind") or "blog",
        "_ghsa_id": item.get("ghsa_id"),
        "_h1_id": item.get("h1_id"),
        "_cve_id": item.get("cve_id"),
        "_severity": item.get("severity"),
        "_summary": vp.trim(summary or facts, 280),
    }


def template_cve(item, page):
    cid = item["cve_id"].upper()
    title = item.get("title") or cid
    summary = item.get("summary") or ""
    facts = facts_from(item, page) or title
    cls = infer_class(" ".join([title, summary, page_text(page), " ".join(item.get("cwes") or [])]), item.get("cwes"))
    code = extract_code(page) or NO_CODE
    packages = item.get("packages") or []
    cwes = item.get("cwes") or []
    score = item.get("cvss")
    sev = (item.get("severity") or "").upper()
    return {
        "cve_id": cid,
        "short_title": vp.safe_filename(title)[:90] or cid,
        "affected_software": ", ".join(packages) if packages else "See the NVD entry and vendor advisory.",
        "vuln_classes": [cls],
        "cwe": "; ".join(cwes) if cwes else "Not stated in the fetched sources.",
        "cvss_score": "" if score is None else str(score),
        "cvss_severity": sev,
        "cvss_vector": item.get("cvss_vector") or "",
        "in_kev": bool(item.get("in_kev")),
        "advisories": ([{"label": item["ghsa_id"], "url": item.get("ghsa_url") or item.get("url")}]
                       if item.get("ghsa_id") else []),
        "index_section": vp.SECTION_BY_CLASS.get(cls, 9),
        "index_summary": vp.trim(summary or facts, 220),
        "summary": vp.trim(facts, 900),
        "root_cause": vp.trim(facts, 900),
        "vulnerable_code": code,
        "patched_code": NO_PATCH if code == NO_CODE else "See the vendor advisory or patch commit for the official fix.",
        "code_lang": "text",
        "affected_versions": "See NVD / the vendor advisory.",
        "impact": vp.trim(summary or facts, 400),
        "fix": "Apply the vendor advisory or upgrade to a fixed release listed on NVD.",
        "detection": [
            "Watch vendor advisories and NVD for this CVE id.",
            "Search logs and asset inventory for the affected product names.",
        ],
        "sources_line": f"Source: [NVD - {cid}](https://nvd.nist.gov/vuln/detail/{cid})",
    }


def ingest_from_writeups(writeups, date):
    items = []
    for w in writeups:
        items.append({
            "kind": w.get("_kind") or "blog",
            "title": w.get("title"),
            "url": w.get("source"),
            "summary": w.get("_summary") or vp.trim(w.get("tldr") or "", 280),
            "source": w.get("platform") or "",
            "cve_id": (w.get("cves") or [None])[0] if w.get("cves") else w.get("_cve_id"),
            "ghsa_id": w.get("_ghsa_id"),
            "h1_id": w.get("_h1_id"),
            "severity": w.get("_severity"),
            "published": w.get("published") or date,
        })
    return {"date": date, "items": items}


def strip_internal(sel):
    out = {"date": sel.get("date"), "writeups": [], "cves": sel.get("cves") or []}
    for w in sel.get("writeups") or []:
        out["writeups"].append({k: v for k, v in w.items() if not str(k).startswith("_")})
    return out


def curate(cands, *, n_writeups=WRITEUP_TARGET, n_cves=CVE_TARGET, fetch=None):
    fetch = fetch or fetch_raw
    date = cands.get("date") or vp.today().isoformat()
    writeups = pick_writeups(cands, n_writeups)
    cves = pick_cves(cands, n_cves)

    pages = {}
    for item in list(writeups) + list(cves):
        for url in (item.get("url"), item.get("ghsa_url")):
            if url and url not in pages:
                pages[url] = fetch(url)

    rendered_w = [template_writeup(w, pages.get(w.get("url") or "", "")) for w in writeups]
    rendered_c = [
        template_cve(c, pages.get(c.get("url") or "", "") or pages.get(c.get("ghsa_url") or "", ""))
        for c in cves
    ]
    public = strip_internal({"date": date, "writeups": rendered_w, "cves": rendered_c})
    ingest = ingest_from_writeups(rendered_w, date)
    errs = vp.validate_selection(public, vault=".")
    if errs:
        raise RuntimeError("selected.json failed validation: " + "; ".join(errs[:8]))
    return public, ingest


def main():
    ap = argparse.ArgumentParser(description="Curate candidates.json into selected.json + ingest.json")
    ap.add_argument("--input", default=os.path.join(vp.HERE, "candidates.json"))
    ap.add_argument("--selected", default=os.path.join(vp.HERE, "selected.json"))
    ap.add_argument("--ingest", default=os.path.join(vp.HERE, "ingest.json"))
    ap.add_argument("--max-writeups", type=int, default=WRITEUP_TARGET)
    ap.add_argument("--max-cves", type=int, default=CVE_TARGET)
    ap.add_argument("--dry-run", action="store_true", help="write outputs only; no side effects beyond local files")
    args = ap.parse_args()
    cands = json.load(open(args.input, encoding="utf-8"))
    selected, ingest = curate(cands, n_writeups=args.max_writeups, n_cves=args.max_cves)
    with open(args.selected, "w", encoding="utf-8") as f:
        json.dump(selected, f, ensure_ascii=False, indent=1)
    with open(args.ingest, "w", encoding="utf-8") as f:
        json.dump(ingest, f, ensure_ascii=False, indent=1)
    print(f"curate: writeups={len(selected['writeups'])} cves={len(selected['cves'])} "
          f"ingest={len(ingest.get('items') or [])} dry_run={bool(args.dry_run)}")
    print(f"wrote {args.selected} and {args.ingest}")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as e:
        print(f"ERROR: {vp._redact(str(e))}")
        sys.exit(2)
