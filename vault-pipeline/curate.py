#!/usr/bin/env python3
"""Select and summarise daily vault candidates with GitHub Models.

Reads candidates.json from vault_pipeline.py fetch, asks GitHub Models to pick
~10 write-ups and ~4–5 CVEs, fetches the chosen source pages, and writes
selected.json (for vault_pipeline.py publish) plus ingest.json (for chsbrbot).

Stdlib only. Never prints GITHUB_TOKEN.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request

import vault_pipeline as vp

DEFAULT_ENDPOINT = "https://models.github.ai/inference/chat/completions"
DEFAULT_MODEL = "openai/gpt-4.1-mini"
WRITEUP_TARGET = 10
CVE_TARGET = 5
PAGE_CHARS = 8000
MAX_RETRIES = 4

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


def log(*a):
    print(*a, file=sys.stderr, flush=True)


def models_token():
    return os.environ.get("GITHUB_TOKEN") or os.environ.get("MODELS_TOKEN") or ""


def extract_json(text):
    """Parse a JSON object from a model reply, including fenced blocks."""
    if not text or not str(text).strip():
        raise ValueError("empty model response")
    s = str(text).strip()
    if s == "OK":
        raise RuntimeError(
            "GitHub Models returned the retired placeholder body 'OK'. "
            "The models.github.ai inference API is no longer serving completions."
        )
    fence = re.search(r"```(?:json)?\s*(\{.*\}|\[.*\])\s*```", s, re.S)
    if fence:
        s = fence.group(1)
    else:
        start, end = s.find("{"), s.rfind("}")
        if start >= 0 and end > start:
            s = s[start:end + 1]
    return json.loads(s)


def _sleep_retry(attempt, retry_after=None):
    if retry_after:
        try:
            time.sleep(min(float(retry_after), 30))
            return
        except ValueError:
            pass
    time.sleep(min(2 ** attempt, 16))


def chat_complete(messages, *, model=None, endpoint=None, token=None, timeout=90):
    """Call GitHub Models chat/completions. Retries rate limits and 5xx."""
    endpoint = endpoint or os.environ.get("MODELS_ENDPOINT") or DEFAULT_ENDPOINT
    model = model or os.environ.get("MODELS_MODEL") or DEFAULT_MODEL
    token = token if token is not None else models_token()
    if not token:
        raise RuntimeError("GITHUB_TOKEN is unset; GitHub Models needs models: read")
    body = json.dumps({
        "model": model,
        "messages": messages,
        "temperature": 0.2,
    }).encode()
    last = None
    for attempt in range(MAX_RETRIES):
        req = urllib.request.Request(endpoint, data=body, method="POST", headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
            "Accept": "application/json",
            "User-Agent": "chethober-bots-vault-pipeline",
        })
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                raw = r.read().decode("utf-8", "replace")
                ctype = (r.headers.get("Content-Type") or "").lower()
        except urllib.error.HTTPError as e:
            raw = e.read().decode("utf-8", "replace") if e.fp else ""
            last = f"HTTP {e.code}: {raw[:180]}"
            if e.code in (429, 500, 502, 503, 504) and attempt < MAX_RETRIES - 1:
                _sleep_retry(attempt, e.headers.get("Retry-After") if e.headers else None)
                continue
            raise RuntimeError(last) from e
        except Exception as e:
            last = f"{type(e).__name__}: {e}"[:180]
            if attempt < MAX_RETRIES - 1:
                _sleep_retry(attempt)
                continue
            raise RuntimeError(last) from e
        if raw.strip() == "OK" or "json" not in ctype and not raw.lstrip().startswith("{"):
            raise RuntimeError(
                "GitHub Models returned a non-JSON body "
                f"(content-type {ctype or 'unknown'}): {raw.strip()[:80]!r}. "
                "The hosted inference API appears unavailable."
            )
        try:
            payload = json.loads(raw)
        except json.JSONDecodeError as e:
            last = f"JSON parse: {e}"
            if attempt < MAX_RETRIES - 1:
                _sleep_retry(attempt)
                continue
            raise RuntimeError(last) from e
        content = (((payload.get("choices") or [{}])[0].get("message") or {}).get("content"))
        if not content:
            last = "empty choices[0].message.content"
            if attempt < MAX_RETRIES - 1:
                _sleep_retry(attempt)
                continue
            raise RuntimeError(last)
        return content
    raise RuntimeError(last or "GitHub Models request failed")


def chat_json(messages, **kwargs):
    """Call the model and parse JSON, retrying on parse failures."""
    last = None
    for attempt in range(3):
        try:
            return extract_json(chat_complete(messages, **kwargs))
        except (ValueError, json.JSONDecodeError, RuntimeError) as e:
            last = e
            if "retired placeholder" in str(e) or "no longer serving" in str(e) or "unavailable" in str(e):
                raise
            log(f"model JSON retry {attempt + 1}: {e}")
            messages = list(messages) + [{
                "role": "user",
                "content": "Your previous reply was not valid JSON. Reply with a single JSON object only.",
            }]
    raise RuntimeError(f"could not parse model JSON: {last}")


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


def fetch_page(url):
    if not url:
        return ""
    try:
        raw = vp.http(url, timeout=25, max_bytes=1_500_000)
    except Exception as e:
        log(f"fetch failed {url}: {e}")
        return ""
    if isinstance(raw, bytes):
        text = raw.decode("utf-8", "replace")
    else:
        text = str(raw)
    return vp.trim(text, PAGE_CHARS)


def extract_code(page):
    blocks = re.findall(r"```[\w+-]*\n(.*?)```", page or "", re.S)
    if blocks:
        return "\n\n".join(b.strip() for b in blocks[:2] if b.strip())[:1500]
    return ""


def compact_candidates(cands):
    def slim_w(w):
        keep = ("id", "kind", "title", "url", "published", "source", "author", "ghsa_id",
                "h1_id", "cve_id", "severity", "cvss", "in_kev", "cve_already_covered_in_vault",
                "cve_note_in_vault", "packages", "cwes", "summary")
        return {k: w[k] for k in keep if k in w and w[k] not in (None, "", [], False)}

    def slim_c(c):
        keep = ("id", "cve_id", "title", "url", "published", "source", "in_kev", "ghsa_id",
                "cvss", "cvss_vector", "severity", "cwes", "packages", "summary")
        return {k: c[k] for k in keep if k in c and c[k] not in (None, "", [], False)}

    return {
        "date": cands.get("date"),
        "vuln_classes": list((cands.get("vuln_classes") or vp.CLASSES).keys()),
        "writeups": [slim_w(w) for w in cands.get("writeups") or []],
        "cves": [slim_c(c) for c in cands.get("cves") or []],
    }


def pick_heuristic(cands, n_writeups=WRITEUP_TARGET, n_cves=CVE_TARGET):
    writeups = []
    for w in cands.get("writeups") or []:
        writeups.append(w)
        if len(writeups) >= n_writeups:
            break
    cves = []
    for c in cands.get("cves") or []:
        cves.append(c)
        if len(cves) >= n_cves:
            break
    return writeups, cves


def pick_with_model(cands, n_writeups=WRITEUP_TARGET, n_cves=CVE_TARGET):
    slim = compact_candidates(cands)
    prompt = (
        "You curate a daily security vault. Select the highest-signal items.\n"
        f"Pick up to {n_writeups} write-ups/advisories and up to {n_cves} CVEs.\n"
        "Skip low-signal marketing, duplicates, and CVEs already covered when a better uncovered CVE exists.\n"
        "Prefer technical write-ups (PortSwigger, Project Zero, Assetnote, watchTowr, GHSA with detail, HackerOne).\n"
        "Prefer KEV / critical / high CVEs.\n"
        "Reply with JSON only: {\"writeup_ids\": [\"W1\", ...], \"cve_ids\": [\"C1\", ...]}\n"
        "Use only ids that appear in the candidate lists.\n\n"
        + json.dumps(slim, ensure_ascii=False)
    )
    data = chat_json([
        {"role": "system", "content": "You are a careful security researcher. Output JSON only."},
        {"role": "user", "content": prompt},
    ])
    w_ids = [str(x) for x in (data.get("writeup_ids") or [])]
    c_ids = [str(x) for x in (data.get("cve_ids") or [])]
    by_w = {w["id"]: w for w in cands.get("writeups") or []}
    by_c = {c["id"]: c for c in cands.get("cves") or []}
    writeups = [by_w[i] for i in w_ids if i in by_w][:n_writeups]
    cves = [by_c[i] for i in c_ids if i in by_c][:n_cves]
    if len(writeups) < min(3, n_writeups) or (cands.get("cves") and not cves):
        hw, hc = pick_heuristic(cands, n_writeups, n_cves)
        writeups = writeups or hw
        cves = cves or hc
    return writeups, cves


NO_CODE = "The source does not publish a code excerpt or payload. Do not treat this as a reconstructed diff."


def grounded_writeup(item, page):
    title = item.get("title") or "Untitled write-up"
    url = item.get("url") or ""
    summary = item.get("summary") or ""
    facts = vp.trim(page or summary, 1200) or summary or title
    cls = infer_class(" ".join([title, summary, page or "", " ".join(item.get("cwes") or [])]), item.get("cwes"))
    code = extract_code(page) or NO_CODE
    short = vp.safe_filename(re.sub(r"^CVE-\d{4}-\d+\s*[:\-–]?\s*", "", title))[:80] or "write-up"
    cves = [item["cve_id"]] if item.get("cve_id") else []
    return {
        "short_title": short,
        "title": title,
        "source": url,
        "source_label": item.get("ghsa_id") or (f"H1#{item['h1_id']}" if item.get("h1_id") else "original"),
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
        "_kind": item.get("kind"),
        "_ghsa_id": item.get("ghsa_id"),
        "_h1_id": item.get("h1_id"),
        "_cve_id": item.get("cve_id"),
        "_severity": item.get("severity"),
        "_summary": vp.trim(summary or facts, 280),
    }


def grounded_cve(item, page):
    cid = item["cve_id"].upper()
    title = item.get("title") or cid
    summary = item.get("summary") or page or title
    facts = vp.trim((page or "") + " " + summary, 1400)
    cls = infer_class(" ".join([title, summary, page or "", " ".join(item.get("cwes") or [])]), item.get("cwes"))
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
        "index_summary": vp.trim(summary, 220),
        "summary": vp.trim(facts, 900),
        "root_cause": vp.trim(facts, 900),
        "vulnerable_code": code,
        "patched_code": "See the vendor advisory or patch commit. No patched excerpt was published in the fetched source."
        if code == NO_CODE else "See the vendor advisory or patch commit for the official fix.",
        "code_lang": "text",
        "affected_versions": "See NVD / the vendor advisory.",
        "impact": vp.trim(summary, 400),
        "fix": "Apply the vendor advisory or upgrade to a fixed release listed on NVD.",
        "detection": [
            "Watch vendor advisories and NVD for this CVE id.",
            "Search logs and asset inventory for the affected product names.",
        ],
        "sources_line": f"Source: [NVD - {cid}](https://nvd.nist.gov/vuln/detail/{cid})",
    }


def summarise_with_model(writeups, cves, pages):
    payload = {
        "writeups": [{**{k: w.get(k) for k in (
            "id", "kind", "title", "url", "published", "source", "author", "ghsa_id",
            "h1_id", "cve_id", "severity", "cvss", "cwes", "packages", "summary") if w.get(k)},
                      "page": pages.get(w.get("url") or "", "")} for w in writeups],
        "cves": [{**{k: c.get(k) for k in (
            "id", "cve_id", "title", "url", "published", "source", "in_kev", "ghsa_id",
            "ghsa_url", "cvss", "cvss_vector", "severity", "cwes", "packages", "summary") if c.get(k)},
                  "page": pages.get(c.get("url") or "", "")} for c in cves],
        "vuln_classes": list(vp.CLASSES),
    }
    prompt = (
        "Write vault notes from the fetched source pages. Rules:\n"
        "- Use ONLY facts present in the candidate metadata or the fetched page text.\n"
        "- NEVER invent code diffs, payloads, version numbers, CVSS scores, or exploit steps.\n"
        "- If the source has no code, set steps / vulnerable_code / patched_code to a short note that the source did not publish code.\n"
        "- vuln_class / vuln_classes must be from vuln_classes.\n"
        "- Keep Telegram summaries under 280 characters.\n"
        "Return JSON: {\"writeups\": [...selected.json writeup objects...], "
        "\"cves\": [...selected.json CVE objects...], "
        "\"ingest\": [{\"kind\",\"title\",\"url\",\"summary\",\"source\",\"cve_id\",\"ghsa_id\",\"h1_id\",\"severity\",\"published\"}]}\n"
        "Write-up objects need: short_title, title, source, vuln_class, tldr, technique, steps, why, takeaways.\n"
        "CVE objects need: cve_id, short_title, affected_software, vuln_classes, summary, root_cause, "
        "vulnerable_code, patched_code, affected_versions, impact, fix, detection.\n\n"
        + json.dumps(payload, ensure_ascii=False)
    )
    return chat_json([
        {"role": "system", "content": "You write grounded security notes. Never invent facts or code. JSON only."},
        {"role": "user", "content": prompt},
    ])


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


def validate_selected(sel):
    return vp.validate_selection(sel, vault=".")


def curate(cands, *, mode=None, n_writeups=WRITEUP_TARGET, n_cves=CVE_TARGET):
    mode = (mode or os.environ.get("CURATE_MODE") or "auto").lower()
    date = cands.get("date") or vp.today().isoformat()
    used = "heuristic"
    writeups = cves = None
    if mode in ("auto", "models"):
        try:
            writeups, cves = pick_with_model(cands, n_writeups, n_cves)
            used = "models"
        except Exception as e:
            if mode == "models":
                raise
            log(f"GitHub Models selection unavailable ({e}); using ranked candidates")
    if writeups is None:
        writeups, cves = pick_heuristic(cands, n_writeups, n_cves)

    pages = {}
    for item in list(writeups) + list(cves):
        url = item.get("url")
        if url and url not in pages:
            pages[url] = fetch_page(url)
            if item.get("ghsa_url") and item["ghsa_url"] not in pages:
                pages[item["ghsa_url"]] = fetch_page(item["ghsa_url"])

    selected = None
    model_ingest = None
    if used == "models":
        try:
            selected = summarise_with_model(writeups, cves, pages)
            selected["date"] = date
            if isinstance(selected.get("ingest"), list):
                model_ingest = selected.get("ingest")
        except Exception as e:
            if mode == "models":
                raise
            log(f"GitHub Models summarisation unavailable ({e}); writing grounded extractive notes")
            used = "heuristic"
            selected = None
    if selected is None:
        selected = {
            "date": date,
            "writeups": [grounded_writeup(w, pages.get(w.get("url") or "", "")) for w in writeups],
            "cves": [grounded_cve(c, pages.get(c.get("url") or "", "") or pages.get(c.get("ghsa_url") or "", ""))
                     for c in cves],
        }

    # Drop model items that fail validation rather than publishing invented junk.
    cleaned_w, cleaned_c = [], []
    for w in selected.get("writeups") or []:
        trial = {"writeups": [w], "cves": []}
        if not vp.validate_selection(trial, vault="."):
            cleaned_w.append(w)
        else:
            log("dropping invalid write-up from model output:", w.get("short_title") or w.get("title"))
    for c in selected.get("cves") or []:
        trial = {"writeups": [], "cves": [c]}
        if not vp.validate_selection(trial, vault="."):
            cleaned_c.append(c)
        else:
            log("dropping invalid CVE from model output:", c.get("cve_id"))
    if not cleaned_w and writeups:
        cleaned_w = [grounded_writeup(w, pages.get(w.get("url") or "", "")) for w in writeups]
        used = "heuristic"
    if not cleaned_c and cves:
        cleaned_c = [grounded_cve(c, pages.get(c.get("url") or "", "")) for c in cves]
        used = "heuristic"

    selected = {"date": date, "writeups": cleaned_w, "cves": cleaned_c, "curate_mode": used}
    public = strip_internal(selected)
    if model_ingest:
        ingest_doc = {"date": date, "items": model_ingest}
    else:
        ingest_doc = ingest_from_writeups(cleaned_w, date)
    errs = validate_selected(public)
    if errs:
        raise RuntimeError("selected.json failed validation: " + "; ".join(errs[:8]))
    return public, ingest_doc, used


def main():
    ap = argparse.ArgumentParser(description="Curate candidates.json into selected.json + ingest.json")
    ap.add_argument("--input", default=os.path.join(vp.HERE, "candidates.json"))
    ap.add_argument("--selected", default=os.path.join(vp.HERE, "selected.json"))
    ap.add_argument("--ingest", default=os.path.join(vp.HERE, "ingest.json"))
    ap.add_argument("--mode", choices=("auto", "models", "heuristic"), default=None)
    ap.add_argument("--max-writeups", type=int, default=WRITEUP_TARGET)
    ap.add_argument("--max-cves", type=int, default=CVE_TARGET)
    ap.add_argument("--dry-run", action="store_true", help="write outputs only; no side effects beyond local files")
    args = ap.parse_args()
    cands = json.load(open(args.input, encoding="utf-8"))
    selected, ingest, used = curate(cands, mode=args.mode, n_writeups=args.max_writeups, n_cves=args.max_cves)
    with open(args.selected, "w", encoding="utf-8") as f:
        json.dump(selected, f, ensure_ascii=False, indent=1)
    with open(args.ingest, "w", encoding="utf-8") as f:
        json.dump(ingest, f, ensure_ascii=False, indent=1)
    print(f"curate: mode={used} writeups={len(selected['writeups'])} cves={len(selected['cves'])} "
          f"ingest={len(ingest.get('items') or [])} dry_run={bool(args.dry_run)}")
    print(f"wrote {args.selected} and {args.ingest}")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as e:
        print(f"ERROR: {vp._redact(str(e))}")
        sys.exit(2)
