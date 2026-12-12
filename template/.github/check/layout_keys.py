"""The clause keys of the pinned layouts, per verse, for validate.mjs (FORMAT.md sections 3 and 6). Reads only.

    python3 .github/check/layout_keys.py <repo root> <out.json> [--cache DIR]

Reads .tanakh/layout.json (dataset and revision of bcv-commons/hebrew-clause-layout and of bcv-commons/greek-nt-clause-layout),
fetches at those revisions from Hugging Face data/clauses-<BOOK>.parquet for every Hebrew book folder and data/clauses.parquet
(one file) when there is a New Testament book folder, in the repository and under .tanakh/alternatives/<kind>/ (kept in
--cache), and writes
{BOOK: {"c:v": [key, ...]}}: a verse's clauses in the layout's order (seg), each as its span `first-last` (the clause key and
the last word over all its segments), a clause met again in the verse as `/2`, `/3` (its next segment). The Greek layout's
clause key is its `clause` column, or the line's own `first` on the few lines that have none. Needs pyarrow.
The layouts' clauses and word ids are MACULA Hebrew's and MACULA Greek's (CC BY 4.0)."""
import collections
import json
import os
import sys
import time
import urllib.request

import pyarrow.parquet as pq

HEBREW = set("GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM EZK DAN "
              "HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL".split())
GREEK = set("MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD "
            "REV".split())


def fetch(url, dest):
    for attempt in range(4):
        try:
            tmp = dest + ".part"
            with urllib.request.urlopen(url, timeout=60) as r, open(tmp, "wb") as out:
                out.write(r.read())
            os.replace(tmp, dest)
            return
        except Exception as e:  # network trouble: retry, then give up loudly
            if attempt == 3:
                raise SystemExit(f"cannot fetch {url}: {e}")
            time.sleep(5 * (attempt + 1))


def spans(rows, key):
    """{"c:v": [key, ...]} for one book's rows: each clause as `key-last` (its highest last word), later segments `/2`, ..."""
    last = collections.defaultdict(str)
    for r in rows:
        last[key(r)] = max(last[key(r)], r["last"])
    out, seen = collections.defaultdict(list), collections.Counter()
    for r in sorted(rows, key=lambda r: (r["chapter"], r["verse"], r["seg"])):
        k = key(r)
        seen[k] += 1
        out[f"{r['chapter']}:{r['verse']}"].append(f"{k}-{last[k]}" + (f"/{seen[k]}" if seen[k] > 1 else ""))
    return out


def keys(path):
    rows = pq.read_table(path, columns=["chapter", "verse", "seg", "clause_key", "last"]).to_pylist()
    return spans(rows, lambda r: r["clause_key"])


def greek_keys(path, books):
    rows = pq.read_table(path, columns=["book", "chapter", "verse", "seg", "clause", "first", "last"]).to_pylist()
    by = collections.defaultdict(list)
    for r in rows:
        if r["book"] in books:
            by[r["book"]].append(r)
    return {b: spans(by[b], lambda r: r["clause"] or r["first"]) for b in books}


def cached(cache, pin, name):
    folder = os.path.join(os.path.expanduser(cache), pin["revision"])
    os.makedirs(folder, exist_ok=True)
    p = os.path.join(folder, name)
    if not os.path.exists(p):
        fetch(f"https://huggingface.co/datasets/{pin['dataset']}/resolve/{pin['revision']}/data/{name}", p)
    return p


def main(argv):
    root, dest = argv[0], argv[1]
    cache = argv[argv.index("--cache") + 1] if "--cache" in argv else os.path.join(root, ".layout-cache")
    layout = json.load(open(os.path.join(root, ".tanakh", "layout.json"), encoding="utf-8"))
    folders = [root]
    alts = os.path.join(root, ".tanakh", "alternatives")   # the alternative drafts' books (FORMAT.md section 9)
    if os.path.isdir(alts):
        folders += [os.path.join(alts, k) for k in os.listdir(alts) if os.path.isdir(os.path.join(alts, k))]
    books = {d for f in folders for d in os.listdir(f) if (d in HEBREW or d in GREEK) and os.path.isdir(os.path.join(f, d))}
    hebrew, greek = sorted(books & HEBREW), sorted(books & GREEK)
    out = {}
    if hebrew:
        pin = layout["hebrew-clause-layout"]
        for b in hebrew:
            out[b] = keys(cached(cache, pin, f"clauses-{b}.parquet"))
        print(f"{pin['dataset']}@{pin['revision'][:12]}: keys of {len(hebrew)} books ({' '.join(hebrew)})")
    if greek:
        pin = layout["greek-nt-clause-layout"]
        out.update(greek_keys(cached(cache, pin, "clauses.parquet"), set(greek)))
        print(f"{pin['dataset']}@{pin['revision'][:12]}: keys of {len(greek)} books ({' '.join(greek)})")
    with open(dest, "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"))


if __name__ == "__main__":
    main(sys.argv[1:])
