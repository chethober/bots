#!/usr/bin/env python3
"""Pipeline for Cheth's security vault (chethober/Notes), run every 4 hours.

Subcommands:
  fetch    pull vault, collect fresh candidates from public sources, dedupe, write compact candidates.json
  publish  render selected.json into vault notes + backlinks, verify, commit, push
  verify   run the vault checks standalone

Stdlib only. Never prints NOTES_TOKEN / GITHUB_VAULT_TOKEN.
"""
import argparse, base64, concurrent.futures as cf, datetime as dt, glob, hashlib, html, json, os
import re, shutil, subprocess, sys, tempfile, time, urllib.error, urllib.parse, urllib.request
import xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime
from zoneinfo import ZoneInfo

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_VAULT = os.environ.get("VAULT_DIR", os.path.join(HERE, ".vault"))
REPO_URL = os.environ.get("NOTES_REPO_URL", "https://github.com/chethober/Notes.git")
TZ = ZoneInfo("Asia/Tehran")
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"

# Vulns/<Class> display names (most common label used in the vault)
CLASSES = {
    "API": "API", "AccessControl": "Access Control", "Authentication": "Authentication",
    "BusinessLogic": "Business Logic", "CORS": "CORS Misconfigurations", "CSRF": "CSRF",
    "Clickjacking": "Clickjacking", "CommandInjection": "OS Command Injection", "DoS": "Denial of Service",
    "FileUpload": "File Upload", "GraphQL": "GraphQL", "InformationDisclosure": "Information Disclosure",
    "InsecureDeserialization": "Insecure Deserialization", "JWT": "JWT Attacks", "NoSQL": "NoSQL Injection",
    "PathTraversal": "Path Traversal", "PrototypePollution": "Prototype Pollution",
    "RaceConditions": "Race Conditions", "RequestSmuggling": "HTTP Request Smuggling", "SQLi": "SQL Injection",
    "SSRF": "SSRF", "SSTI": "SSTI", "WebCacheDeception": "Web Cache Deception",
    "WebCachePoisoning": "Web Cache Poisoning", "WebLLM": "Web LLM / Agent Attacks", "WebSockets": "WebSockets",
    "XSS": "Cross-Site Scripting", "XXE": "XXE",
}
SHEETS = {
    "API": "API", "AccessControl": "Access Control", "Authentication": "Authentication",
    "BusinessLogic": "Business Logic", "CORS": "CORS", "CSRF": "CSRF", "Clickjacking": "Clickjacking",
    "CommandInjection": "Command Injection", "DoS": "DoS", "FileUpload": "File Upload", "GraphQL": "GraphQL",
    "InformationDisclosure": "Information Disclosure", "InsecureDeserialization": "Deserialization",
    "JWT": "JWT", "NoSQL": "NoSQL", "PathTraversal": "Path Traversal",
    "PrototypePollution": "Prototype Pollution", "RaceConditions": "Race Conditions",
    "RequestSmuggling": "Request Smuggling", "SQLi": "SQLi", "SSRF": "SSRF", "SSTI": "SSTI",
    "WebCacheDeception": "Web Cache Deception", "WebCachePoisoning": "Web Cache Poisoning", "WebLLM": "WebLLM",
    "WebSockets": "WebSockets", "XSS": "XSS", "XXE": "XXE",
}
INDEX_SECTIONS = {
    1: "## 1. Remote Code Execution & OS Command Injection",
    2: "## 2. Expression Language (OGNL / SpEL) & SSTI",
    3: "## 3. Insecure Deserialization & Object Injection",
    4: "## 4. SQL Injection & Database Exploitation",
    5: "## 5. Path Traversal & Arbitrary File Manipulation",
    6: "## 6. Server-Side Request Forgery (SSRF)",
    7: "## 7. Authentication Bypass & Broken Access Control",
    8: "## 8. XML External Entity (XXE) Injection",
    9: "## 9. Memory Corruption & Information Disclosure",
    10: "## 10. Client-Side, Prototype Pollution & Cryptographic Flaws",
}
SECTION_BY_CLASS = {
    "CommandInjection": 1, "SSTI": 2, "InsecureDeserialization": 3, "SQLi": 4, "NoSQL": 4,
    "PathTraversal": 5, "FileUpload": 5, "SSRF": 6, "Authentication": 7, "AccessControl": 7, "JWT": 7,
    "CSRF": 7, "BusinessLogic": 7, "API": 7, "XXE": 8, "InformationDisclosure": 9, "DoS": 9,
    "XSS": 10, "PrototypePollution": 10, "CORS": 10, "Clickjacking": 10, "WebCacheDeception": 10,
    "WebCachePoisoning": 10, "RequestSmuggling": 10, "WebSockets": 10, "WebLLM": 10, "RaceConditions": 10,
    "GraphQL": 7,
}

RSS_FEEDS = [
    ("PortSwigger Research", "https://portswigger.net/research/rss"),
    ("Google Project Zero", "https://projectzero.google/feed.xml"),
    ("Assetnote", "https://www.assetnote.io/resources/research/rss.xml"),
    ("watchTowr Labs", "https://labs.watchtowr.com/rss/"),
    ("Searchlight Cyber", "https://slcyber.io/research/rss.xml"),
    # Include Security RSS (https://blog.includesecurity.com/feed/) returns 403; omitted.
    ("ProjectDiscovery", "https://blog.projectdiscovery.io/rss/"),
    ("Sonar", "https://www.sonarsource.com/blog/rss.xml"),
    ("Wiz Research", "https://www.wiz.io/feed/rss.xml"),
    ("JFrog Security Research", "https://jfrog.com/blog/feed/"),
    ("DEVCORE", "https://devco.re/rss.xml"),
    ("Quarkslab", "https://blog.quarkslab.com/feeds/all.rss.xml"),
    ("Check Point Research", "https://research.checkpoint.com/feed/"),
    ("Rapid7", "https://www.rapid7.com/blog/rss/"),
    ("Embrace The Red", "https://embracethered.com/blog/index.xml"),
    ("Praetorian", "https://www.praetorian.com/blog/feed/"),
    ("Flatt Security", "https://blog.flatt.tech/feed"),
    ("Medium #bug-bounty", "https://medium.com/feed/tag/bug-bounty"),
    ("Medium #infosec", "https://medium.com/feed/tag/infosec"),
]

RESEARCH_KW = re.compile(
    r"\b(vulnerab|exploit|bypass|xss|cross-site|ssrf|sqli|sql injection|injection|rce|remote code|"
    r"deseriali[sz]|prototype pollution|smuggl|takeover|ato\b|auth(entication)? bypass|privilege|idor|"
    r"path traversal|cache poison|cache deception|race condition|write-?up|bug bounty|disclos|0-?day|zero-day|"
    r"cve-\d|ghsa-|sandbox escape|memory corruption|use-after-free|confused deputy|prompt injection|"
    r"oauth|saml|jwt|csrf|xxe|template injection|ssti|parser differential|supply chain)", re.I)
STRONG_KW = re.compile(
    r"\b(xss|cross-site|ssrf|sqli|sql injection|idor|rce|remote code|bypass|account takeover|ato\b|"
    r"prototype pollution|smuggl|deseriali[sz]|path traversal|cache poison|race condition|oauth|saml|jwt|"
    r"csrf|xxe|ssti|template injection|cve-\d|ghsa-|0-?day|zero-day|write-?up|vulnerabilit|exploit)", re.I)
SKIP_TITLE_KW = re.compile(r"\b(webinar|podcast|episode|hiring|we.re hiring|event|meetup|newsletter|introduction to|how to start|beginner|roadmap|cheat ?sheet|top \d+|guide for|priorities|results:|awarded|imperative|plan for|announc|launch|release notes|released|now available|report:? \d{4}|state of|survey|forecast|predictions|award|partner(ship)?)\b", re.I)

CVE_RE = re.compile(r"CVE-\d{4}-\d{4,7}", re.I)
GHSA_RE = re.compile(r"GHSA(?:-[23456789cfghjmpqrvwx]{4}){3}", re.I)
H1_RE = re.compile(r"hackerone\.com/reports/(\d+)")


def today():
    return dt.datetime.now(TZ).date()


def log(*a):
    print(*a, file=sys.stderr, flush=True)


# ---------------------------------------------------------------- HTTP
def http(url, data=None, headers=None, timeout=25, max_bytes=12_000_000):
    h = {"User-Agent": UA, "Accept": "*/*"}
    if headers:
        h.update(headers)
    body = None
    if data is not None:
        body = json.dumps(data).encode()
        h["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=body, headers=h)
    last = None
    for attempt in range(2):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read(max_bytes)
        except urllib.error.HTTPError as e:
            last = f"HTTP {e.code}"
            if e.code in (429, 500, 502, 503, 504) and attempt == 0:
                time.sleep(3)
                continue
            break
        except Exception as e:  # timeout, DNS, TLS ...
            last = f"{type(e).__name__}: {e}"[:160]
            if attempt == 0:
                time.sleep(2)
                continue
    raise RuntimeError(last or "unknown error")


def strip_html(s):
    if not s:
        return ""
    s = re.sub(r"(?is)<(script|style)[^>]*>.*?</\1>", " ", s)
    s = re.sub(r"(?s)<[^>]+>", " ", s)
    s = html.unescape(s)
    s = re.sub(r"```.*?```", " ", s, flags=re.S)
    s = re.sub(r"!?\[([^\]]*)\]\([^)]*\)", r"\1", s)
    s = re.sub(r"(^|\s)#{1,6}(?=\s|$)", r"\1", s)
    s = s.replace("**", "").replace("__", "").replace("`", "")
    return re.sub(r"\s+", " ", s).strip()


def trim(s, n=600):
    s = strip_html(s or "")
    if len(s) <= n:
        return s
    cut = s[:n]
    sp = cut.rfind(" ")
    return (cut[:sp] if sp > n * 0.6 else cut).rstrip(" ,;:.") + "…"


def parse_date(s):
    if not s:
        return None
    s = s.strip()
    try:
        return parsedate_to_datetime(s).date()
    except Exception:
        pass
    m = re.match(r"(\d{4})-(\d{2})-(\d{2})", s)
    if m:
        try:
            return dt.date(int(m[1]), int(m[2]), int(m[3]))
        except ValueError:
            return None
    return None


def norm_url(u):
    if not u:
        return ""
    try:
        p = urllib.parse.urlsplit(u.strip())
    except Exception:
        return u.strip().lower()
    host = (p.netloc or "").lower()
    if host.startswith("www."):
        host = host[4:]
    path = urllib.parse.unquote(p.path or "").rstrip("/")
    q = ""
    if p.query and not host.endswith("medium.com"):
        keep = [(k, v) for k, v in urllib.parse.parse_qsl(p.query) if not k.lower().startswith("utm_")]
        q = urllib.parse.urlencode(keep)
    return host + path + ("?" + q if q else "")


def norm_title(t):
    t = html.unescape(t or "").lower()
    t = re.sub(r"[^\w\s]", " ", t)
    return re.sub(r"\s+", " ", t).strip()


# ---------------------------------------------------------------- git
def vault_token():
    """Fine-grained PAT for chethober/Notes. NOTES_TOKEN is preferred; GITHUB_VAULT_TOKEN is the original name."""
    return os.environ.get("NOTES_TOKEN") or os.environ.get("GITHUB_VAULT_TOKEN") or ""


def _redact(s):
    tok = vault_token()
    if tok:
        s = s.replace(tok, "***")
    gh = os.environ.get("GITHUB_TOKEN") or ""
    if gh:
        s = s.replace(gh, "***")
    return re.sub(r"//[^/@\s]+@", "//***@", s)


def git(args, cwd, check=True, auth=False):
    env = os.environ.copy()
    cmd = ["git"]
    askpass = None
    tok = vault_token()
    if auth and tok:
        # token is passed through the environment only; never argv, never .git/config
        env["NOTES_TOKEN"] = tok
        fd, askpass = tempfile.mkstemp(prefix="vp_askpass_", suffix=".sh")
        with os.fdopen(fd, "w") as f:
            f.write('#!/bin/sh\ncase "$1" in\n  Username*) echo "x-access-token" ;;\n'
                    '  *) printf "%s\\n" "$NOTES_TOKEN" ;;\nesac\n')
        os.chmod(askpass, 0o700)
        env["GIT_ASKPASS"] = askpass
        env["GIT_TERMINAL_PROMPT"] = "0"
        # ignore any credentials embedded in the remote URL
        cmd += ["-c", "credential.helper="]
    try:
        p = subprocess.run(cmd + args, cwd=cwd, env=env, capture_output=True, text=True, timeout=180)
    finally:
        if askpass:
            os.unlink(askpass)
    out = _redact((p.stdout or "") + (p.stderr or ""))
    if check and p.returncode != 0:
        raise RuntimeError(f"git {' '.join(args)} failed ({p.returncode}): {out.strip()[:400]}")
    return p.returncode, out.strip()


def empty_vault_scan():
    return {"cves": set(), "ghsas": set(), "h1": set(), "urls": set(), "titles": set(),
            "article_files": set(), "cve_files": set(), "counts": {"articles": 0, "cve_notes": 0}}


def sync_vault(vault, pull=True):
    if not os.path.isdir(os.path.join(vault, ".git")):
        parent = os.path.dirname(os.path.abspath(vault)) or "."
        os.makedirs(parent, exist_ok=True)
        git(["clone", REPO_URL, vault], cwd=parent, auth=True)
        return "cloned"
    if not pull:
        return "no-pull"
    _, dirty = git(["status", "--porcelain"], cwd=vault)
    if dirty:
        return "dirty-skip-pull"
    rc, out = git(["pull", "--ff-only", "--quiet"], cwd=vault, check=False, auth=True)
    return "pulled" if rc == 0 else f"pull-failed: {out[:200]}"


# ---------------------------------------------------------------- vault scan
def scan_vault(vault):
    d = {"cves": set(), "ghsas": set(), "h1": set(), "urls": set(), "titles": set(), "article_files": set(),
         "cve_files": set(), "counts": {}}
    arts = [p for p in glob.glob(os.path.join(vault, "Articles", "*.md"))
            if os.path.basename(p) not in ("Index.md", "_Template.md", "_Writeup-Template.md")]
    cves = [p for p in glob.glob(os.path.join(vault, "CVEs", "*.md"))
            if os.path.basename(p) not in ("Index.md", "_Template.md")]
    for p in arts:
        base = os.path.basename(p)[:-3]
        d["article_files"].add(base)
        t = open(p, encoding="utf-8", errors="ignore").read()
        d["cves"].update(x.upper() for x in CVE_RE.findall(t + " " + base))
        d["ghsas"].update(x.upper() for x in GHSA_RE.findall(t + " " + base))
        d["h1"].update(H1_RE.findall(t))
        m = re.search(r"^source:\s*(\S+)", t, re.M)
        if m:
            d["urls"].add(norm_url(m.group(1)))
        for u in re.findall(r"\]\((https?://[^)\s]+)\)", t):
            d["urls"].add(norm_url(u))
        title = re.sub(r"^\d{4}-\d{2}-\d{2} - ", "", base)
        d["titles"].add(norm_title(title))
        h = re.search(r"^# (.+)$", t, re.M)
        if h:
            d["titles"].add(norm_title(h.group(1)))
    for p in cves:
        base = os.path.basename(p)[:-3]
        d["cve_files"].add(base.upper())
        t = open(p, encoding="utf-8", errors="ignore").read()
        d["cves"].update(x.upper() for x in CVE_RE.findall(base))
        d["ghsas"].update(x.upper() for x in GHSA_RE.findall(t))
    # ids mentioned anywhere else in the vault (Vulns notes etc.)
    for p in glob.glob(os.path.join(vault, "Vulns", "**", "*.md"), recursive=True):
        t = open(p, encoding="utf-8", errors="ignore").read()
        d["cves"].update(x.upper() for x in CVE_RE.findall(t))
        d["ghsas"].update(x.upper() for x in GHSA_RE.findall(t))
        d["h1"].update(H1_RE.findall(t))
    d["counts"] = {"articles": len(arts), "cve_notes": len(cves)}
    return d


# ---------------------------------------------------------------- sources
def src_kev():
    j = json.loads(http("https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json", timeout=40))
    out = []
    for v in j.get("vulnerabilities", []):
        out.append({
            "kind": "cve", "source_name": "CISA KEV", "cve_id": v["cveID"].upper(),
            "title": f"{v.get('vendorProject','')} {v.get('product','')}: {v.get('vulnerabilityName','')}".strip(),
            "url": f"https://nvd.nist.gov/vuln/detail/{v['cveID']}", "published": v.get("dateAdded"),
            "in_kev": True, "kev_ransomware": v.get("knownRansomwareCampaignUse"),
            "summary": (v.get("shortDescription", "") + (" Required action: " + v["requiredAction"] if v.get("requiredAction") else "")),
            "refs": [r for r in re.split(r"\s*[;\n]\s*|\s+;\s+", v.get("notes", "")) if r.startswith("http")][:3],
        })
    return out


def _ghsa_item(a, name):
    cvss = a.get("cvss_severities") or {}
    v3 = (cvss.get("cvss_v3") or {})
    score = v3.get("score") or (a.get("cvss") or {}).get("score")
    vector = v3.get("vector_string") or (a.get("cvss") or {}).get("vector_string")
    pkgs = sorted({(x.get("package") or {}).get("name", "") for x in a.get("vulnerabilities") or [] if x.get("package")})
    eco = sorted({(x.get("package") or {}).get("ecosystem", "") for x in a.get("vulnerabilities") or [] if x.get("package")})
    return {
        "kind": "ghsa", "source_name": name, "ghsa_id": a["ghsa_id"].upper(),
        "cve_id": (a.get("cve_id") or "").upper() or (
            CVE_RE.search(a.get("summary") or "").group(0).upper() if CVE_RE.search(a.get("summary") or "") else None),
        "title": a.get("summary", ""), "url": a.get("html_url"),
        "published": (a.get("published_at") or "")[:10], "severity": a.get("severity"),
        "cvss": score or None, "cvss_vector": vector or None,
        "cwes": [c.get("cwe_id") for c in a.get("cwes") or []][:4],
        "packages": pkgs[:4], "ecosystem": eco[:3],
        "summary": a.get("description") or "",
        "refs": [r for r in (a.get("references") or []) if r != a.get("html_url")][:4],
    }


def _ghsa_query(params, name):
    url = "https://api.github.com/advisories?" + urllib.parse.urlencode(params)
    headers = {"Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28"}
    tok = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN")
    if tok:
        headers["Authorization"] = f"Bearer {tok}"
    return [_ghsa_item(a, name) for a in json.loads(http(url, headers=headers, timeout=30))]


def src_ghsa_reviewed():
    return _ghsa_query({"type": "reviewed", "per_page": 100, "sort": "published", "direction": "desc"}, "GHSA reviewed")


def src_ghsa_unreviewed():
    return _ghsa_query({"type": "unreviewed", "per_page": 100, "sort": "published", "direction": "desc"}, "GHSA unreviewed")


def src_ghsa_critical():
    return _ghsa_query({"type": "reviewed", "severity": "critical", "per_page": 50, "sort": "published", "direction": "desc"}, "GHSA critical")


def src_nvd(days):
    end = dt.datetime.now(dt.timezone.utc)
    start = end - dt.timedelta(days=max(days, 3))
    fmt = "%Y-%m-%dT%H:%M:%S.000"
    url = ("https://services.nvd.nist.gov/rest/json/cves/2.0?resultsPerPage=2000"
           f"&pubStartDate={start.strftime(fmt)}&pubEndDate={end.strftime(fmt)}")
    j = json.loads(http(url, timeout=60))
    out = []
    for it in j.get("vulnerabilities", []):
        c = it["cve"]
        desc = next((d["value"] for d in c.get("descriptions", []) if d.get("lang") == "en"), "")
        if desc.startswith("** REJECT"):
            continue
        metrics = c.get("metrics", {})
        score = vector = sev = None
        for k in ("cvssMetricV31", "cvssMetricV30", "cvssMetricV40"):
            if metrics.get(k):
                m = metrics[k][0]
                score = m["cvssData"].get("baseScore")
                vector = m["cvssData"].get("vectorString")
                sev = m["cvssData"].get("baseSeverity") or m.get("baseSeverity")
                break
        cwes = []
        for w in c.get("weaknesses", []):
            for d in w.get("description", []):
                if d.get("value", "").startswith("CWE-") and d["value"] not in cwes:
                    cwes.append(d["value"])
        out.append({
            "kind": "cve", "source_name": "NVD", "cve_id": c["id"].upper(), "title": trim(desc, 110),
            "url": f"https://nvd.nist.gov/vuln/detail/{c['id']}", "published": (c.get("published") or "")[:10],
            "cvss": score, "cvss_vector": vector, "severity": sev, "cwes": cwes[:4], "summary": desc,
            "refs": [r["url"] for r in c.get("references", [])][:4],
        })
    return out


def src_h1(days):
    q = {"query": "query { search(index: CompleteHacktivityReportIndex, query_string: \"disclosed:true\", from: 0, size: 100, sort: {field: \"disclosed_at\", direction: DESC}) { nodes { ... on HacktivityDocument { report { _id title disclosed_at substate } team { handle name } severity_rating total_awarded_amount cve_ids } } } }"}
    j = json.loads(http("https://hackerone.com/graphql", data=q, timeout=30))
    if "errors" in j and not j.get("data"):
        raise RuntimeError("GraphQL error: " + str(j["errors"])[:150])
    out = []
    for n in (j.get("data") or {}).get("search", {}).get("nodes", []) or []:
        r = n.get("report") or {}
        if not r.get("_id"):
            continue
        team = n.get("team") or {}
        out.append({
            "kind": "h1", "source_name": "HackerOne", "h1_id": str(r["_id"]), "title": r.get("title", ""),
            "url": f"https://hackerone.com/reports/{r['_id']}", "published": (r.get("disclosed_at") or "")[:10],
            "author": team.get("name") or team.get("handle"), "severity": n.get("severity_rating"),
            "bounty": n.get("total_awarded_amount"), "cve_id": (n.get("cve_ids") or [None])[0],
            "summary": "",
        })
    return out


def _rss(name, url):
    raw = http(url, timeout=25)
    raw = re.sub(rb"[\x00-\x08\x0b\x0c\x0e-\x1f]", b"", raw)  # strip illegal XML control chars
    try:
        root = ET.fromstring(raw)
    except ET.ParseError:
        # escape bare '&' and retry
        fixed = re.sub(rb"&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)", b"&amp;", raw)
        root = ET.fromstring(fixed)
    items = []
    ns = {"a": "http://www.w3.org/2005/Atom", "dc": "http://purl.org/dc/elements/1.1/",
          "content": "http://purl.org/rss/1.0/modules/content/"}
    nodes = root.findall(".//item") or root.findall(".//a:entry", ns)
    for it in nodes:
        def txt(path):
            e = it.find(path, ns)
            return (e.text or "") if e is not None else ""
        title = txt("title") or txt("a:title")
        link = txt("link")
        if not link:
            for e in it.findall("a:link", ns):
                if e.get("rel", "alternate") == "alternate":
                    link = e.get("href", "")
                    break
        date = txt("pubDate") or txt("a:published") or txt("a:updated") or txt("dc:date")
        desc = txt("description") or txt("a:summary") or txt("content:encoded") or txt("a:content")
        author = txt("dc:creator") or txt("a:author/a:name") or txt("author")
        items.append({"kind": "blog", "source_name": name, "platform": name, "title": html.unescape(title).strip(),
                      "url": link.strip(), "published": (parse_date(date).isoformat() if parse_date(date) else None),
                      "author": strip_html(author) or None, "summary": desc})
    return items


# ---------------------------------------------------------------- fetch
def cmd_fetch(args):
    t0 = time.time()
    vault = args.vault
    if args.allow_missing_vault and not os.path.isdir(vault):
        sync = "missing-vault"
        d = empty_vault_scan()
    else:
        sync = "skipped (--no-pull)" if args.no_pull else sync_vault(vault)
        d = scan_vault(vault) if os.path.isdir(vault) else empty_vault_scan()
    ref = dt.date.fromisoformat(args.date) if args.date else today()
    cutoff = ref - dt.timedelta(days=args.days)

    jobs = {"CISA KEV": src_kev, "GHSA reviewed": src_ghsa_reviewed, "GHSA unreviewed": src_ghsa_unreviewed,
            "GHSA critical": src_ghsa_critical, "NVD": lambda: src_nvd(args.days), "HackerOne": lambda: src_h1(args.days)}
    for name, url in RSS_FEEDS:
        jobs[f"RSS {name}"] = (lambda n=name, u=url: _rss(n, u))

    results, status = {}, {}
    with cf.ThreadPoolExecutor(max_workers=10) as ex:
        futs = {ex.submit(fn): name for name, fn in jobs.items()}
        for f in cf.as_completed(futs):
            name = futs[f]
            try:
                results[name] = f.result()
                status[name] = {"ok": True, "items": len(results[name])}
            except Exception as e:
                results[name] = []
                status[name] = {"ok": False, "error": str(e)[:160]}

    kev_ids = {x["cve_id"] for x in results.get("CISA KEV", [])}
    nvd_by_cve = {x["cve_id"]: x for x in results.get("NVD", [])}
    ghsa_by_cve = {}
    for k in ("GHSA reviewed", "GHSA critical", "GHSA unreviewed"):
        for g in results.get(k, []):
            if g.get("cve_id"):
                ghsa_by_cve.setdefault(g["cve_id"], g)

    dup_stats = {"writeups": 0, "cves": 0}

    def seen_writeup(it):
        u = norm_url(it.get("url"))
        if u and u in d["urls"]:
            return True
        if it.get("ghsa_id") and it["ghsa_id"].upper() in d["ghsas"]:
            return True
        if it.get("h1_id") and str(it["h1_id"]) in d["h1"]:
            return True
        return norm_title(it.get("title")) in d["titles"]

    def fresh(it):
        pd = parse_date(it.get("published") or "")
        return pd is None or pd >= cutoff

    # ---- writeup candidates
    wpool, wkeys = [], set()
    sev_rank = {"critical": 4, "high": 3, "medium": 2, "low": 1}

    def add_w(it, score):
        key = it.get("ghsa_id") or it.get("url")
        if not key or key in wkeys:
            return
        if seen_writeup(it):
            dup_stats["writeups"] += 1
            return
        wkeys.add(key)
        it = dict(it)
        it["_score"] = score
        wpool.append(it)

    for g in results.get("GHSA reviewed", []) + results.get("GHSA critical", []):
        if not fresh(g) or SKIP_TITLE_KW.search(g["title"] or ""):
            continue
        s = 3 + sev_rank.get((g.get("severity") or "").lower(), 0)
        if g.get("cve_id") in kev_ids:
            s += 4
        desc = strip_html(g.get("summary"))
        if len(desc) > 400:
            s += 1  # detailed advisory ~ writeup quality
        add_w(g, s)
    for h in results.get("HackerOne", []):
        if not fresh(h):
            continue
        s = 4 + sev_rank.get((h.get("severity") or "").lower(), 0)
        if h.get("bounty"):
            s += 1
        add_w(h, s)
    for name, _ in RSS_FEEDS:
        for b in results.get(f"RSS {name}", []):
            if not fresh(b) or not b.get("url"):
                continue
            t = (b.get("title") or "") + " " + strip_html(b.get("summary"))[:500]
            if SKIP_TITLE_KW.search(b.get("title") or "") or not RESEARCH_KW.search(t):
                continue
            top_research = name in ("PortSwigger Research", "Google Project Zero", "Assetnote", "watchTowr Labs",
                                        "Searchlight Cyber")
            # vendor/news blogs: the title itself must be about a vulnerability / technique
            if not top_research and not STRONG_KW.search(b.get("title") or ""):
                continue
            if re.search(r"\b(introducing|meet|webinar|summit|conference|inventory|visibility|"
                         r"vulnerability management|building an?|scanner)\b", b.get("title") or "", re.I):
                continue
            s = 5 if name in ("PortSwigger Research", "Google Project Zero", "Assetnote", "watchTowr Labs",
                               "Searchlight Cyber") else (1 if name.startswith("Medium") else 3)
            if CVE_RE.search(t):
                s += 1
            b = dict(b)
            b["cve_id"] = (CVE_RE.search(t).group(0).upper() if CVE_RE.search(t) else None)
            if b["cve_id"] and b["cve_id"] in d["cves"]:
                s -= 4  # follow-up / detection article about a CVE the vault already covers
            add_w(b, s)

    wpool.sort(key=lambda x: (x["_score"], x.get("published") or ""), reverse=True)
    # diversify: cap per source so one feed can't dominate
    picked, per_src = [], {}
    for it in wpool:
        src = it["source_name"]
        cap = 6 if src.startswith("GHSA") else 4
        if per_src.get(src, 0) >= cap:
            continue
        per_src[src] = per_src.get(src, 0) + 1
        picked.append(it)
        if len(picked) >= args.max_writeups:
            break
    if len(picked) < args.max_writeups:  # relax caps if not enough
        for it in wpool:
            if it not in picked:
                picked.append(it)
            if len(picked) >= args.max_writeups:
                break

    writeups = []
    for i, it in enumerate(picked, 1):
        cve = it.get("cve_id")
        nvd = nvd_by_cve.get(cve) if cve else None
        e = {"id": f"W{i}", "kind": {"ghsa": "advisory", "h1": "hackerone", "blog": "blog"}[it["kind"]],
             "title": it.get("title"), "url": it.get("url"), "published": it.get("published"),
             "source": it.get("source_name")}
        if it.get("author"):
            e["author"] = it["author"]
        if it.get("ghsa_id"):
            e["ghsa_id"] = it["ghsa_id"]
        if it.get("h1_id"):
            e["h1_id"] = it["h1_id"]
        if cve:
            e["cve_id"] = cve
            e["cve_note_in_vault"] = cve in d["cve_files"]
        if it.get("severity"):
            e["severity"] = it["severity"]
        cv = it.get("cvss") or (nvd or {}).get("cvss")
        if cv:
            e["cvss"] = cv
        if cve and cve in kev_ids:
            e["in_kev"] = True
        if cve and cve in d["cves"]:
            e["cve_already_covered_in_vault"] = True
        if it.get("packages"):
            e["packages"] = it["packages"]
        if it.get("cwes") or (nvd or {}).get("cwes"):
            e["cwes"] = it.get("cwes") or nvd.get("cwes")
        if it.get("bounty"):
            e["bounty_usd"] = it["bounty"]
        summ = it.get("summary") or (nvd or {}).get("summary") or ""
        if summ:
            e["summary"] = trim(summ, 600)
        refs = [r for r in (it.get("refs") or []) if r]
        if refs:
            e["refs"] = refs[:3]
        writeups.append(e)

    # ---- CVE candidates
    cpool, ckeys = {}, {}

    def seen_cve(cid, ghsa=None):
        return (cid and cid.upper() in d["cves"]) or (ghsa and ghsa.upper() in d["ghsas"])

    def add_c(cid, it, score):
        if not cid:
            return
        cid = cid.upper()
        if cid in cpool:
            cpool[cid]["_score"] = max(cpool[cid]["_score"], score)
            for k in ("cvss", "cvss_vector", "severity", "cwes", "ghsa_id", "packages"):
                if not cpool[cid].get(k) and it.get(k):
                    cpool[cid][k] = it[k]
            if it.get("in_kev"):
                cpool[cid]["in_kev"] = True
            return
        if seen_cve(cid, it.get("ghsa_id")):
            dup_stats["cves"] += 1
            return
        it = dict(it)
        it["_score"] = score
        cpool[cid] = it

    for k in results.get("CISA KEV", []):
        pd = parse_date(k.get("published") or "")
        if pd and pd >= ref - dt.timedelta(days=max(args.days, 14)):
            add_c(k["cve_id"], k, 10)
    for g in results.get("GHSA critical", []) + results.get("GHSA reviewed", []):
        if not g.get("cve_id") or not fresh(g):
            continue
        sev = (g.get("severity") or "").lower()
        if sev not in ("critical", "high"):
            continue
        add_c(g["cve_id"], g, 4 + sev_rank.get(sev, 0) + (3 if g["cve_id"] in kev_ids else 0))
    for n in results.get("NVD", []):
        if not fresh(n):
            continue
        sc = n.get("cvss") or 0
        if sc < 8.0 and n["cve_id"] not in kev_ids:
            continue
        add_c(n["cve_id"], n, 2 + (3 if sc >= 9 else 1) + (3 if n["cve_id"] in kev_ids else 0))

    clist = sorted(cpool.items(), key=lambda kv: (kv[1]["_score"], kv[1].get("published") or ""), reverse=True)[:args.max_cves]
    # enrich with NVD details where missing (bounded number of calls)
    cves = []
    for i, (cid, it) in enumerate(clist, 1):
        nvd = nvd_by_cve.get(cid)
        g = ghsa_by_cve.get(cid)
        if nvd is None and (not it.get("cvss") or not it.get("cwes")) and i <= args.max_cves:
            try:
                jj = json.loads(http(f"https://services.nvd.nist.gov/rest/json/cves/2.0?cveId={cid}", timeout=25))
                vv = jj.get("vulnerabilities") or []
                if vv:
                    c = vv[0]["cve"]
                    desc = next((x["value"] for x in c.get("descriptions", []) if x.get("lang") == "en"), "")
                    m = (c.get("metrics", {}).get("cvssMetricV31") or c.get("metrics", {}).get("cvssMetricV30") or [{}])[0]
                    nvd = {"summary": desc, "cvss": (m.get("cvssData") or {}).get("baseScore"),
                           "cvss_vector": (m.get("cvssData") or {}).get("vectorString"),
                           "severity": (m.get("cvssData") or {}).get("baseSeverity"),
                           "cwes": [dd["value"] for w in c.get("weaknesses", []) for dd in w.get("description", [])
                                    if dd.get("value", "").startswith("CWE-")][:4],
                           "refs": [r["url"] for r in c.get("references", [])][:4]}
                time.sleep(0.7)
            except Exception:
                nvd = None
        e = {"id": f"C{i}", "cve_id": cid, "title": (g or {}).get("title") or it.get("title"),
             "url": f"https://nvd.nist.gov/vuln/detail/{cid}", "published": it.get("published"),
             "source": it.get("source_name"), "in_kev": bool(it.get("in_kev") or cid in kev_ids)}
        gh = (g or {}).get("ghsa_id") or it.get("ghsa_id")
        if gh:
            e["ghsa_id"] = gh
            e["ghsa_url"] = (g or it).get("url")
        for k in ("cvss", "cvss_vector", "severity", "cwes", "packages"):
            v = it.get(k) or (nvd or {}).get(k) or (g or {}).get(k)
            if v:
                e[k] = v
        summ = (nvd or {}).get("summary") or (g or {}).get("summary") or it.get("summary") or ""
        if summ:
            e["summary"] = trim(summ, 600)
        refs = [r for r in ((it.get("refs") or []) + ((g or {}).get("refs") or []) + ((nvd or {}).get("refs") or [])) if r]
        refs = list(dict.fromkeys(refs))[:4]
        if refs:
            e["refs"] = refs
        cves.append(e)

    out = {
        "generated_at": dt.datetime.now(TZ).isoformat(timespec="seconds"),
        "date": ref.isoformat(), "window_days": args.days,
        "vault": {"path": vault, "sync": sync, **d["counts"]},
        "sources": dict(sorted(status.items())),
        "duplicates_skipped": dup_stats,
        "vuln_classes": CLASSES,
        "cve_index_sections": {str(k): v[3:] for k, v in INDEX_SECTIONS.items()},
        "writeups": writeups, "cves": cves,
    }
    os.makedirs(os.path.dirname(os.path.abspath(args.output)), exist_ok=True)
    with open(args.output, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=None if args.compact else 1,
                  separators=(",", ":") if args.compact else None)
    ok = [k for k, v in status.items() if v["ok"]]
    bad = [k for k, v in status.items() if not v["ok"]]
    print(f"vault: {sync} ({d['counts']['articles']} articles, {d['counts']['cve_notes']} CVE notes)")
    print("sources ok: " + ", ".join(f"{k}={status[k]['items']}" for k in sorted(ok)))
    if bad:
        print("sources failed: " + ", ".join(f"{k} ({status[k]['error']})" for k in sorted(bad)))
    print(f"duplicates skipped: writeups={dup_stats['writeups']} cves={dup_stats['cves']}")
    print(f"candidates: {len(writeups)} writeups, {len(cves)} CVEs -> {args.output} ({os.path.getsize(args.output)} bytes) in {time.time()-t0:.1f}s")
    return 0 if ok else 2


# ---------------------------------------------------------------- minimal YAML check
def parse_frontmatter(text):
    """Return (dict, errors). Supports the flat 'key: value' / inline list frontmatter used in Articles/."""
    if not text.startswith("---\n"):
        return None, ["missing opening ---"]
    end = text.find("\n---", 4)
    if end < 0:
        return None, ["missing closing ---"]
    block = text[4:end]
    fm, errs = {}, []
    for ln in block.split("\n"):
        if not ln.strip() or ln.lstrip().startswith("#"):
            continue
        m = re.match(r"^([A-Za-z_][\w-]*):\s*(.*)$", ln)
        if not m:
            errs.append(f"bad frontmatter line: {ln[:60]}")
            continue
        k, v = m.group(1), m.group(2)
        v = re.sub(r"\s+#\s.*$", "", v).strip() if not v.startswith(("'", '"', "[", "http")) else v.strip()
        if v.startswith("["):
            if not v.endswith("]"):
                errs.append(f"{k}: unclosed list")
            inner = v[1:-1]
            # split on commas outside quotes
            parts, cur, q = [], "", None
            for ch in inner:
                if q:
                    cur += ch
                    if ch == q:
                        q = None
                elif ch in "'\"":
                    q = ch
                    cur += ch
                elif ch == ",":
                    parts.append(cur.strip())
                    cur = ""
                else:
                    cur += ch
            if cur.strip():
                parts.append(cur.strip())
            if q:
                errs.append(f"{k}: unterminated quote")
            fm[k] = [p.strip("'\"") for p in parts]
        else:
            if v[:1] in ("{", "&", "*", "!", "|", ">", "%", "@", "`"):
                errs.append(f"{k}: value starts with reserved YAML char {v[:1]!r}")
            if v[:1] not in ("'", '"') and ": " in v:
                errs.append(f"{k}: unquoted ': ' in value")
            if v[:1] in ("'", '"') and not (len(v) >= 2 and v[-1] == v[0]):
                errs.append(f"{k}: unterminated quote")
            fm[k] = v.strip("'\"")
    return fm, errs


def yq(v):
    """Plain scalar if safe, else double-quoted."""
    v = str(v).strip()
    if v == "":
        return ""
    if (v[0] in "[{'\">|*&!%@`?#-" or ": " in v or " #" in v or v.endswith(":") or "\n" in v):
        return json.dumps(v, ensure_ascii=False)
    return v


def ylist(items):
    out = []
    for x in items:
        x = str(x).strip()
        out.append(json.dumps(x, ensure_ascii=False) if re.search(r"[,\[\]{}#'\"]", x) or ": " in x else x)
    return "[" + ", ".join(out) + "]"


# ---------------------------------------------------------------- rendering helpers
def as_list(x):
    if x is None:
        return []
    if isinstance(x, list):
        return [str(i) for i in x if str(i).strip()]
    return [str(x)]


def md_block(x):
    if isinstance(x, list):
        return "\n".join(str(i).rstrip() for i in x).strip()
    return str(x or "").strip()


def bullets(x):
    items = x if isinstance(x, list) else [l for l in str(x or "").split("\n") if l.strip()]
    out = []
    for i in items:
        s = str(i).rstrip()
        out.append(s if re.match(r"^\s*([-*]|\d+\.)\s", s) else "- " + s.strip())
    return "\n".join(out)


def code_block(content, lang="text"):
    c = md_block(content)
    if c.startswith("```"):
        return c
    return f"```{lang or ''}\n{c}\n```"


def safe_filename(s):
    s = re.sub(r"[\\/#\[\]^|:?*\"<>]", " ", str(s))
    s = s.replace("\n", " ")
    return re.sub(r"\s+", " ", s).strip().strip(".")[:110]


def wl(cls, display=None):
    return f"[[Vulns/{cls}|{display or CLASSES[cls]}]]"


def sheet(cls):
    return f"[[Vulns/payloads/{cls}|{SHEETS[cls]} sheet]]"


def link_md(item):
    if isinstance(item, str):
        return item
    label = item.get("label") or item.get("title") or item.get("url")
    return f"[{label}]({item['url']})" if item.get("url") else str(label)


def classes_of(item):
    vc = item.get("vuln_class")
    primary = vc[0] if isinstance(vc, list) and vc else vc
    also = as_list(item.get("also_classes"))
    if isinstance(vc, list):
        also = vc[1:] + also
    also = [c for c in dict.fromkeys(also) if c != primary]
    return primary, also


def render_writeup(w, date, cve_notes_after):
    primary, also = classes_of(w)
    cves = [c.upper() for c in as_list(w.get("cves"))]
    tags = as_list(w.get("tags"))
    src = w["source"]
    src_label = w.get("source_label") or "original"
    fm = [
        "---", "type: writeup", f"date_added: {date}", f"published: {w.get('published') or date}",
        f"author: {yq(w.get('author', ''))}", f"source: {src}", f"platform: {yq(w.get('platform', ''))}",
        f"vuln_class: {ylist(w['vuln_class']) if isinstance(w.get('vuln_class'), list) else primary}", f"tags: {ylist(tags)}",
        f"cves: {ylist(cves)}", "---",
    ]
    if cves:
        parts = []
        for c in cves:
            if c in cve_notes_after:
                parts.append(f"[[CVEs/{c}]]")
            else:
                parts.append(f"*(no dedicated note — see [NVD](https://nvd.nist.gov/vuln/detail/{c}))*")
        cve_part = "  ·  **CVEs:** " + ", ".join(parts)
    else:
        cve_part = "  ·  **CVEs:** " + (w.get("no_cve_note") or "*(none)*")
    cls_line = wl(primary, w.get("class_display"))
    if also:
        cls_line += "  ·  also " + ", ".join(wl(c) for c in also)
    callout = [
        "> [!NOTE]", f"> **Class:** {cls_line}",
        f"> **Payloads:** {sheet(primary)}{cve_part}  ·  **Map:** [[Articles/Index|Articles]]",
        f"> **Author:** {w.get('author_display') or w.get('author', '')}  ·  **Published:** {w.get('published_display') or w.get('published') or date}  ·  **Source:** [{src_label}]({src})",
        f"> **Platform:** {w.get('platform_display') or w.get('platform', '')}",
    ]
    refs = [f"- Original: [{w.get('source_title') or src_label}]({src})"]
    for r in w.get("references") or []:
        if isinstance(r, dict) and r.get("kind"):
            refs.append(f"- {r['kind']}: " + link_md(r))
        else:
            refs.append("- " + (r if isinstance(r, str) and re.match(r"^\w[\w ]*: ", r) else "Related: " + link_md(r)))
    rel = [f"[[Vulns/{primary}]]", f"[[Vulns/payloads/{primary}]]"] + [f"[[Vulns/{c}]]" for c in also]
    rel += [f"[[CVEs/{c}]]" for c in cves if c in cve_notes_after]
    rel += [f"[[{a}]]" if not str(a).startswith("Articles/") else f"[[{a}]]" for a in as_list(w.get("related_articles"))]
    refs.append("- Related: " + ", ".join(rel))
    body = [
        f"# {w['title']}", "",
        *callout, "", "---", "",
        "## TL;DR", md_block(w["tldr"]), "",
        "## Technique / root cause", md_block(w["technique"]), "",
        "## Steps / payloads", code_block(w["steps"], w.get("steps_lang", "text")), "",
        "## Why it works", md_block(w["why"]), "",
        "## Takeaways for my hunting", bullets(w["takeaways"]), "",
        "## References", *refs, "",
    ]
    return "\n".join(fm + body)


def render_cve(c, related_articles):
    cid = c["cve_id"].upper()
    classes = as_list(c.get("vuln_classes")) or as_list(c.get("vuln_class"))
    displays = c.get("class_displays") or {}
    rel = [f"[[Vulns/{k}|{displays.get(k) or CLASSES[k]}]]" for k in classes]
    rel += [f"[[Articles/{a}]]" for a in related_articles]
    nvd = f"[NVD - {cid}](https://nvd.nist.gov/vuln/detail/{cid})"
    adv = [link_md(a) for a in c.get("advisories") or []]
    score = str(c.get("cvss_score", "")).strip()
    sev = str(c.get("cvss_severity", "")).upper().strip()
    vec = str(c.get("cvss_vector", "")).strip()
    cvss_line = f"{score} ({sev})" if sev else score
    if vec:
        cvss_line += f" — `{vec}`"
    if c.get("cvss_note"):
        cvss_line += f" ({c['cvss_note']})"
    if c.get("in_kev") and "KEV" not in cvss_line:
        cvss_line += ". Exploited in the wild — CISA KEV"
    cwe = c.get("cwe", "")
    if isinstance(cwe, list):
        cwe = "; ".join(cwe)
    L = [
        f"# {cid}: {c['short_title']}", "",
        "> [!NOTE]",
        f"> **Affected Software:** {c['affected_software']}  ",
        f"> **Vulnerability Class:** {c.get('vuln_class_label') or ' / '.join(CLASSES[k] for k in classes)} | **CWE:** {cwe}  ",
        f"> **CVSS v3 Score:** {cvss_line}  ",
        f"> **Official Advisory:** " + " | ".join([nvd] + adv) + "  ",
        "> **Related Notes:** " + " · ".join(rel), "",
        "---", "",
        "## 1. Vulnerability Summary", md_block(c["summary"]), "",
        "---", "",
        "## 2. Root Cause Analysis (Mechanics)", md_block(c["root_cause"]), "",
        "---", "",
        "## 3. Vulnerable Code Flow vs. Patched Code", "",
        f"### Vulnerable Logic{(' (' + c['vulnerable_label'] + ')') if c.get('vulnerable_label') else ''}",
        code_block(c["vulnerable_code"], c.get("code_lang", "text")), "",
        f"### Patched Logic{(' (' + c['patched_label'] + ')') if c.get('patched_label') else ''}",
        code_block(c["patched_code"], c.get("patched_lang", c.get("code_lang", "text"))),
    ]
    if c.get("patch_note"):
        L += [md_block(c["patch_note"])]
    L += [
        "", "---", "",
        "## 4. Impact & Affected Versions",
        f"- **Affected Versions:** {md_block(c['affected_versions'])}",
        f"- **Scope of Impact:** {md_block(c['impact'])}", "",
        "---", "",
        "## 5. Official Remediation & Mitigation", "",
        "### Primary Fix", md_block(c["fix"]),
    ]
    if c.get("workaround"):
        L += ["", f"### {c.get('workaround_heading') or 'Workaround'}", md_block(c["workaround"])]
    L += ["", "---", "", "## 6. Detection & Defensive Verification", bullets(c["detection"]), ""]
    if c.get("sources_line"):
        L += [md_block(c["sources_line"]), ""]
    return "\n".join(L)


# ---------------------------------------------------------------- backlinks (vault-relative root)
def _lines(root, p):
    return open(os.path.join(root, p), encoding="utf-8").read().split("\n")


def _write(root, p, L):
    with open(os.path.join(root, p), "w", encoding="utf-8") as f:
        f.write("\n".join(L))


def _insert_top(L, heading, new_lines, placeholder_prefix=None):
    h = next(i for i, l in enumerate(L) if l.strip() == heading)
    at = h + 1
    if at < len(L) and L[at].strip() == "":
        at += 1
    if placeholder_prefix and at < len(L) and L[at].strip().startswith(placeholder_prefix):
        L[at:at + 1] = new_lines
    else:
        L[at:at] = new_lines
    return L


def add_recent(root, cls, line, article_base):
    p = f"Vulns/{cls}.md"
    L = _lines(root, p)
    if any(f"[[Articles/{article_base}]]" in l for l in L):
        return False
    _write(root, p, _insert_top(L, "## Recent write-ups & techniques", [line], "- _one-line link"))
    return True


def add_cve_vuln(root, cls, line, cid):
    p = f"Vulns/{cls}.md"
    L = _lines(root, p)
    if any(f"[[CVEs/{cid}]]" in l for l in L):
        return False
    if not any(l.strip() == "## CVEs" for l in L):
        # create just above Practice & Progress
        idx = next((i for i, l in enumerate(L) if l.strip() == "## Practice & Progress"), len(L))
        L[idx:idx] = ["## CVEs", "", line, ""]
    else:
        _insert_top(L, "## CVEs", [line], "- _link each related")
    _write(root, p, L)
    return True


def add_index(root, section_no, block, cid):
    p = "CVEs/Index.md"
    L = _lines(root, p)
    if any(f"[[{cid}]]" in l or f"[[CVEs/{cid}]]" in l for l in L):
        return False
    heading = INDEX_SECTIONS[section_no]
    h = next(i for i, l in enumerate(L) if l.strip() == heading)
    at = h + 1
    if at < len(L) and L[at].strip() == "":
        at += 1
    L[at:at] = block + [""]
    _write(root, p, L)
    return True


def add_payload(root, cls, block, marker):
    p = f"Vulns/payloads/{cls}.md"
    if not os.path.exists(os.path.join(root, p)):
        return False
    L = _lines(root, p)
    if any(marker in l for l in L):
        return False
    h = next(i for i, l in enumerate(L) if l.strip() == "## To try / unverified")
    f = next(i for i in range(h, len(L)) if L[i].startswith("```"))
    block = [b.rstrip() for b in block]
    if block and block[-1] != "":
        block.append("")
    L[f + 1:f + 1] = block
    _write(root, p, L)
    return True


# ---------------------------------------------------------------- verification
WL_RE = re.compile(r"\[\[([^\]\|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]")


def verify_vault(root, new_files=(), baseline_unresolved=None):
    errors, warnings = [], []
    files = set()
    for p in glob.glob(os.path.join(root, "**", "*.md"), recursive=True):
        files.add(os.path.relpath(p, root))
    basenames = {os.path.splitext(os.path.basename(f))[0] for f in files}

    def exists(t):
        t = t.strip()
        if t + ".md" in files or t in files:
            return True
        return "/" not in t and t in basenames

    unresolved = []
    for f in sorted(files):
        txt = open(os.path.join(root, f), encoding="utf-8", errors="ignore").read()
        # ignore wikilinks inside code fences
        txt_nc = re.sub(r"(?ms)^```.*?^```", "", txt)
        for m in WL_RE.findall(txt_nc):
            if not exists(m):
                unresolved.append((f, m))
    base = set(baseline_unresolved or [])
    newset = set(new_files)
    for f, m in unresolved:
        if (f, m) in base and f not in newset:
            continue
        errors.append(f"broken wikilink: {f} -> [[{m}]]")

    # frontmatter of writeups
    for p in sorted(glob.glob(os.path.join(root, "Articles", "*.md"))):
        b = os.path.basename(p)
        if b in ("Index.md", "_Template.md", "_Writeup-Template.md"):
            continue
        rel = os.path.relpath(p, root)
        t = open(p, encoding="utf-8").read()
        if not t.startswith("---\n"):
            if rel in newset:
                errors.append(f"{rel}: no frontmatter")
            continue
        fm, errs = parse_frontmatter(t)
        if rel in newset:
            for e in errs:
                errors.append(f"{rel}: {e}")
            if fm:
                for k in ("type", "date_added", "published", "source", "vuln_class"):
                    if not fm.get(k):
                        errors.append(f"{rel}: frontmatter '{k}' missing/empty")
                if fm.get("type") != "writeup":
                    errors.append(f"{rel}: type must be writeup")
                vcs = fm.get("vuln_class")
                for v in (vcs if isinstance(vcs, list) else [vcs]):
                    if v and v not in CLASSES:
                        errors.append(f"{rel}: vuln_class '{v}' is not a Vulns/ note")
                for k in ("date_added", "published"):
                    if fm.get(k) and not re.match(r"^\d{4}-\d{2}-\d{2}$", str(fm[k])):
                        errors.append(f"{rel}: {k} not YYYY-MM-DD")
        elif errs:
            warnings.append(f"{rel}: pre-existing frontmatter issue: {errs[0]}")

    # CVE notes: no frontmatter, sections present
    cve_files = [os.path.basename(p)[:-3] for p in glob.glob(os.path.join(root, "CVEs", "CVE-*.md"))]
    for c in cve_files:
        rel = f"CVEs/{c}.md"
        if rel not in newset:
            continue
        t = open(os.path.join(root, rel), encoding="utf-8").read()
        if t.startswith("---"):
            errors.append(f"{rel}: CVE notes must not have frontmatter")
        for s in range(1, 7):
            if not re.search(rf"^## {s}\. ", t, re.M):
                errors.append(f"{rel}: missing section {s}")
        idx = open(os.path.join(root, "CVEs", "Index.md"), encoding="utf-8").read()
        if f"[[{c}]]" not in idx:
            errors.append(f"{rel}: not listed in CVEs/Index.md")

    # duplicates: CVE note filenames, article source URLs, article filenames
    dup = [c for c in set(cve_files) if cve_files.count(c) > 1]
    if dup:
        errors.append(f"duplicate CVE files: {dup}")
    srcs = {}
    for p in glob.glob(os.path.join(root, "Articles", "*.md")):
        t = open(p, encoding="utf-8").read()
        if not re.search(r"^type:\s*writeup", t, re.M):
            continue
        m = re.search(r"^source:\s*(\S+)", t, re.M)
        if m:
            srcs.setdefault(norm_url(m.group(1)), []).append(os.path.basename(p))
    for u, names in srcs.items():
        if len(names) > 1:
            msg = f"duplicate article source {u}: {names}"
            if any("Articles/" + n in newset for n in names):
                errors.append(msg)
            else:
                warnings.append("pre-existing " + msg)
    # new writeups must be backlinked on their primary Vulns note
    for rel in newset:
        if rel.startswith("Articles/"):
            base = os.path.basename(rel)[:-3]
            t = open(os.path.join(root, rel), encoding="utf-8").read()
            fm, _ = parse_frontmatter(t)
            vc = (fm or {}).get("vuln_class")
            vc = vc[0] if isinstance(vc, list) and vc else vc
            if vc in CLASSES and f"[[Articles/{base}]]" not in open(os.path.join(root, f"Vulns/{vc}.md"), encoding="utf-8").read():
                errors.append(f"{rel}: no backlink on Vulns/{vc}.md")
    return errors, warnings, unresolved


def baseline_unresolved(vault):
    """Unresolved links in the untouched vault (HEAD), to not fail on pre-existing issues."""
    _, _, unres = verify_vault(vault)
    return unres


# ---------------------------------------------------------------- publish
WRITEUP_REQUIRED = ["short_title", "title", "source", "vuln_class", "tldr", "technique", "steps", "why", "takeaways"]
CVE_REQUIRED = ["cve_id", "short_title", "affected_software", "summary", "root_cause", "vulnerable_code",
                "patched_code", "affected_versions", "impact", "fix", "detection"]


def validate_selection(sel, vault):
    errs = []
    ws = sel.get("writeups") or []
    cs = sel.get("cves") or []
    if not isinstance(ws, list) or not isinstance(cs, list):
        return ["'writeups' and 'cves' must be lists"]
    for i, w in enumerate(ws):
        tag = f"writeups[{i}]"
        for k in WRITEUP_REQUIRED:
            if not w.get(k):
                errs.append(f"{tag}: missing '{k}'")
        if w.get("source") and not re.match(r"^https?://", w["source"]):
            errs.append(f"{tag}: source must be a URL")
        p, also = classes_of(w)
        for c in [p] + also:
            if c and c not in CLASSES:
                errs.append(f"{tag}: vuln class '{c}' invalid; use one of: {', '.join(CLASSES)}")
        for pb in w.get("payload_blocks") or ([w["payload_block"]] if w.get("payload_block") else []):
            if pb.get("class") and pb["class"] not in CLASSES:
                errs.append(f"{tag}: payload_block class '{pb['class']}' invalid")
    for i, c in enumerate(cs):
        tag = f"cves[{i}]"
        for k in CVE_REQUIRED:
            if not c.get(k):
                errs.append(f"{tag}: missing '{k}'")
        if c.get("cve_id") and not re.fullmatch(r"CVE-\d{4}-\d{4,7}", c["cve_id"].upper()):
            errs.append(f"{tag}: bad cve_id '{c['cve_id']}'")
        cls = as_list(c.get("vuln_classes")) or as_list(c.get("vuln_class"))
        if not cls:
            errs.append(f"{tag}: missing 'vuln_classes'")
        for k in cls:
            if k not in CLASSES:
                errs.append(f"{tag}: vuln class '{k}' invalid; use one of: {', '.join(CLASSES)}")
        s = c.get("index_section")
        if s is not None and str(s) not in {str(k) for k in INDEX_SECTIONS}:
            errs.append(f"{tag}: index_section must be 1-10")
    return errs


def build_changes(root, sel, date):
    """Apply rendering + backlinks inside `root`. Returns report dict."""
    rep = {"created": [], "modified": set(), "skipped": [], "warnings": []}
    existing_cves = {os.path.basename(p)[:-3].upper() for p in glob.glob(os.path.join(root, "CVEs", "CVE-*.md"))}
    d = scan_vault(root)
    ws = sel.get("writeups") or []
    cs = sel.get("cves") or []

    # decide which CVEs will exist after this run
    new_cves = []
    for c in cs:
        cid = c["cve_id"].upper()
        if cid in existing_cves:
            rep["skipped"].append(f"{cid}: CVE note already exists")
            continue
        new_cves.append(c)
    cve_after = existing_cves | {c["cve_id"].upper() for c in new_cves}

    # writeups
    art_for_cve = {}
    written_articles = []
    batch_urls, batch_names = set(), set()
    for w in ws:
        base = f"{date} - {safe_filename(w['short_title'])}"
        rel = f"Articles/{base}.md"
        u = norm_url(w["source"])
        dup = None
        if u in d["urls"] or u in batch_urls:
            dup = "source URL already in vault"
        elif any(g.upper() in d["ghsas"] for g in GHSA_RE.findall(w["source"])):
            dup = "GHSA already in vault"
        elif any(h in d["h1"] for h in H1_RE.findall(w["source"])):
            dup = "HackerOne report already in vault"
        elif os.path.exists(os.path.join(root, rel)) or base in batch_names:
            dup = "file already exists"
        elif norm_title(w["short_title"]) in d["titles"]:
            rep["warnings"].append(f"{base}: a note with a very similar title exists (not skipped)")
        if dup:
            rep["skipped"].append(f"{base}: {dup}")
            continue
        batch_urls.add(u)
        batch_names.add(base)
        with open(os.path.join(root, rel), "w", encoding="utf-8") as f:
            f.write(render_writeup(w, date, cve_after))
        rep["created"].append(rel)
        written_articles.append((base, w))
        for c in as_list(w.get("cves")):
            art_for_cve.setdefault(c.upper(), base)

    # CVE notes
    written_cves = []
    for c in new_cves:
        cid = c["cve_id"].upper()
        rels = []
        if c.get("related_article"):
            ra = c["related_article"]
            ra = ra[:-3] if ra.endswith(".md") else ra
            ra = ra[len("Articles/"):] if ra.startswith("Articles/") else ra
            if os.path.exists(os.path.join(root, "Articles", ra + ".md")):
                rels.append(ra)
            else:
                rep["warnings"].append(f"{cid}: related_article '{ra}' not found; omitted")
        elif cid in art_for_cve:
            rels.append(art_for_cve[cid])
        else:  # an older article about this CVE?
            for p in glob.glob(os.path.join(root, "Articles", "*.md")):
                if cid in open(p, encoding="utf-8").read() and re.match(r"\d{4}-\d{2}-\d{2} - ", os.path.basename(p)):
                    rels.append(os.path.basename(p)[:-3])
                    break
        rel = f"CVEs/{cid}.md"
        with open(os.path.join(root, rel), "w", encoding="utf-8") as f:
            f.write(render_cve(c, rels))
        rep["created"].append(rel)
        written_cves.append((c, rels))

    # backlinks: writeups -> primary (+ extra) Vulns notes, payload sheets
    for base, w in written_articles:
        primary, also = classes_of(w)
        hook = md_block(w.get("backlink_hook") or trim(md_block(w["tldr"]), 200)).replace("\n", " ")
        line = f"- [[Articles/{base}]] — {hook} [source]({w['source']})"
        targets = [primary] + [x for x in as_list(w.get("backlink_classes")) if x in CLASSES and x != primary]
        for cls in dict.fromkeys(targets):
            if add_recent(root, cls, line, base):
                rep["modified"].add(f"Vulns/{cls}.md")
        blocks = w.get("payload_blocks") or ([w["payload_block"]] if w.get("payload_block") else [])
        for pb in blocks:
            cls = pb.get("class") or primary
            lines = pb.get("lines") or []
            if isinstance(lines, str):
                lines = lines.split("\n")
            if not lines:
                continue
            if not any(l.lstrip().startswith("#") for l in lines[:1]):
                lines = [f"# {w['short_title']}"] + list(lines)
            if not any("# Source:" in l for l in lines):
                extra = "".join(f" · [[CVEs/{c.upper()}]]" for c in as_list(w.get("cves")) if c.upper() in cve_after)
                lines = list(lines[:1]) + [f"# Source: {w['source']} · [[Articles/{base}]]{extra}"] + list(lines[1:])
            if add_payload(root, cls, lines, f"[[Articles/{base}]]"):
                rep["modified"].add(f"Vulns/payloads/{cls}.md")

    # backlinks: CVEs -> CVEs/Index.md + Vulns notes
    for c, rels in written_cves:
        cid = c["cve_id"].upper()
        classes = as_list(c.get("vuln_classes")) or as_list(c.get("vuln_class"))
        displays = c.get("class_displays") or {}
        sec = c.get("index_section") or SECTION_BY_CLASS.get(classes[0], 9)
        sec = int(sec)
        title = c["short_title"] + (" (KEV)" if c.get("in_kev") and "KEV" not in c["short_title"] else "")
        rn = [f"[[Vulns/{k}|{displays.get(k) or CLASSES[k]}]]" for k in classes] + [f"[[Articles/{a}]]" for a in rels]
        block = [f"- **[[{cid}]]** — *{title}*",
                 "  " + md_block(c.get("index_summary") or trim(md_block(c["summary"]), 220)).replace("\n", " "),
                 "  *Related Notes:* " + ", ".join(rn)]
        if add_index(root, sec, block, cid):
            rep["modified"].add("CVEs/Index.md")
        for k in classes:
            if add_cve_vuln(root, k, f"- [[CVEs/{cid}]] — {c['short_title']}", cid):
                rep["modified"].add(f"Vulns/{k}.md")
    rep["modified"] = sorted(rep["modified"])
    return rep


def cmd_publish(args):
    vault = args.vault
    sel = json.load(open(args.input, encoding="utf-8"))
    date = args.date or sel.get("date") or today().isoformat()
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", date):
        print(f"ERROR: bad date {date}")
        return 2
    if not args.dry_run and not args.no_pull:
        st = sync_vault(vault)
        if st.startswith("pull-failed") or st == "dirty-skip-pull":
            print(f"ERROR: vault not synced ({st}); fix or rerun with --no-pull")
            return 2
    _, dirty = git(["status", "--porcelain"], cwd=vault)
    if dirty and not args.dry_run:
        print("ERROR: vault has uncommitted changes; refusing to publish\n" + dirty)
        return 2
    if dirty:
        print("NOTE: vault has uncommitted changes (dry-run works on a copy of the working tree)")

    errs = validate_selection(sel, vault)
    if errs:
        print("INPUT ERRORS:")
        for e in errs:
            print("  - " + e)
        return 2

    base_unres = baseline_unresolved(vault)
    tmp = tempfile.mkdtemp(prefix="vp_stage_")
    stage = os.path.join(tmp, "vault")
    try:
        shutil.copytree(vault, stage, symlinks=True)
        rep = build_changes(stage, sel, date)
        new_files = rep["created"]
        errors, warnings, _ = verify_vault(stage, new_files, base_unres)
        warnings = rep["warnings"] + warnings
        print(f"date: {date}")
        print(f"created ({len(rep['created'])}): " + (", ".join(rep["created"]) or "-"))
        print(f"modified ({len(rep['modified'])}): " + (", ".join(rep["modified"]) or "-"))
        for s in rep["skipped"]:
            print("skipped: " + s)
        for s in warnings:
            print("warning: " + s)
        if errors:
            print(f"VERIFY FAILED ({len(errors)}):")
            for e in errors:
                print("  - " + e)
            return 1
        print(f"verify: OK (frontmatter, wikilinks, duplicates, backlinks; {len(base_unres)} pre-existing unresolved links ignored)")
        changed = rep["created"] + rep["modified"]
        if not changed:
            print("nothing to publish")
            return 0
        if args.dry_run:
            git(["add", "-A"], cwd=stage)
            _, stat = git(["diff", "--cached", "--stat"], cwd=stage)
            print("--- dry-run diff stat (vault NOT modified) ---\n" + stat)
            if args.show_diff:
                _, diff = git(["diff", "--cached"], cwd=stage)
                print(diff)
            if args.preview_dir:
                os.makedirs(args.preview_dir, exist_ok=True)
                for rel in changed:
                    dst = os.path.join(args.preview_dir, rel)
                    os.makedirs(os.path.dirname(dst), exist_ok=True)
                    shutil.copy2(os.path.join(stage, rel), dst)
                print(f"preview written to {args.preview_dir}")
            return 0
        # real publish: copy staged files into the vault
        for rel in changed:
            shutil.copy2(os.path.join(stage, rel), os.path.join(vault, rel))
        git(["add", "--"] + changed, cwd=vault)
        msg = args.message or f"vault-pipeline: write-ups & CVEs {date}"
        ident = []
        if git(["config", "user.name"], cwd=vault, check=False)[0] != 0:
            ident += ["-c", "user.name=github-actions[bot]"]
        if git(["config", "user.email"], cwd=vault, check=False)[0] != 0:
            ident += ["-c", "user.email=41898282+github-actions[bot]@users.noreply.github.com"]
        rc, out = git(ident + ["commit", "-q", "-m", msg], cwd=vault, check=False)
        if rc != 0:
            # roll back so the vault is left exactly as before
            git(["reset", "-q", "--hard", "HEAD"], cwd=vault, check=False)
            for rel in rep["created"]:
                if os.path.exists(os.path.join(vault, rel)):
                    os.unlink(os.path.join(vault, rel))
            print(f"ERROR: commit failed, changes rolled back: {out[:300]}")
            return 1
        _, head = git(["rev-parse", "--short", "HEAD"], cwd=vault)
        print(f"committed {head}: {msg}")
        if args.no_push:
            print("push skipped (--no-push)")
            return 0
        rc, out = git(["push", "-q", "origin", "HEAD"], cwd=vault, check=False, auth=True)
        if rc != 0:
            git(["pull", "--rebase", "-q"], cwd=vault, check=False, auth=True)
            rc, out = git(["push", "-q", "origin", "HEAD"], cwd=vault, check=False, auth=True)
        print("pushed to origin" if rc == 0 else f"PUSH FAILED: {out[:300]}")
        return 0 if rc == 0 else 1
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def cmd_verify(args):
    errors, warnings, unres = verify_vault(args.vault)
    for w in warnings:
        print("warning: " + w)
    if unres:
        print(f"unresolved wikilinks in vault: {len(unres)}")
        for f, m in unres[:40]:
            print(f"  {f} -> [[{m}]]")
    print("verify: " + ("OK" if not errors else f"{len(errors)} issue(s)"))
    for e in errors:
        print("  - " + e)
    return 0


def main():
    ap = argparse.ArgumentParser(description="Vault pipeline (fetch / publish / verify)")
    ap.add_argument("--vault", default=DEFAULT_VAULT, help=f"vault path (default {DEFAULT_VAULT})")
    sp = ap.add_subparsers(dest="cmd", required=True)
    f = sp.add_parser("fetch", help="collect & dedupe candidates")
    f.add_argument("--output", default=os.path.join(HERE, "candidates.json"))
    f.add_argument("--days", type=int, default=7, help="freshness window in days (default 7)")
    f.add_argument("--max-writeups", type=int, default=20)
    f.add_argument("--max-cves", type=int, default=14)
    f.add_argument("--date", help="reference date YYYY-MM-DD (default today, Asia/Tehran)")
    f.add_argument("--no-pull", action="store_true")
    f.add_argument("--allow-missing-vault", action="store_true",
                   help="fetch without a vault clone (no vault-side dedupe)")
    f.add_argument("--compact", action="store_true", help="write candidates.json without indentation")
    p = sp.add_parser("publish", help="render selected.json into the vault")
    p.add_argument("--input", required=True)
    p.add_argument("--dry-run", action="store_true", help="render+verify in a temp copy; vault untouched")
    p.add_argument("--no-push", action="store_true")
    p.add_argument("--no-pull", action="store_true")
    p.add_argument("--date", help="date_added / commit date (default: input 'date' or today)")
    p.add_argument("--message", help="commit message")
    p.add_argument("--show-diff", action="store_true", help="dry-run: print full diff")
    p.add_argument("--preview-dir", help="dry-run: also save rendered/changed files here")
    sp.add_parser("verify", help="check the vault")
    args = ap.parse_args()
    try:
        return {"fetch": cmd_fetch, "publish": cmd_publish, "verify": cmd_verify}[args.cmd](args)
    except Exception as e:
        print(f"ERROR: {_redact(str(e))}")
        return 2


if __name__ == "__main__":
    sys.exit(main())
