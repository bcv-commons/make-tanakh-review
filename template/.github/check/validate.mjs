// The checks of FORMAT.md section 6, run by .github/workflows/validate.yml on every pull request and every push to main and
// approved. Validation only: it reads the repository and never writes a file.
//
//   node .github/check/validate.mjs <repo root> [--keys keys.json] [--changed changed.txt] [--author <login>] [--repo <name>]
//
// --keys: the clause keys of the pinned layout per verse (layout_keys.py); without it the keys are not checked (said once).
// --changed: the files a pull request changes (one per line); files other than chapter files are named in a notice.
// Alternative drafts (`.tanakh/alternatives/<kind>/<BOOK>/<BOOK>_<CCC>.*`, FORMAT.md section 9) are chapters too and get every
// chapter check, plus their own front matter keys.
// --author: the pull request's author; a pull request by anyone but a publisher (.tanakh/publisher.json `publishers[].login`) that
// touches the derived files (the alternatives, .tanakh/runs/, .tanakh/clause-features.json, .parts, .choices, .flags, .trace, .tanakh/rules/proposals.json) gets a notice.
// --repo: the repository's name (default: from GITHUB_REPOSITORY), which .tanakh/language.json must match.
// The edit records (.tanakh/edits/, FORMAT.md section 10) and .tanakh/language.json (section 11) are checked for their form.
// format.js and vendor/tokenize.js are copies of make-tanakh-review's src/lib/format.js and src/lib/vendor/tokenize.js (its
// tests keep them identical); the tokeniser is the published reference of bcv-commons/compact-alignments.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  parseMd, mdVerses, parseUnits, unitId, parseNotes, headerHash, hashInput, tokenize, tokenSpans, cleanText, refKey, PROFILES, ALIGN_ITEM,
  mdPartial, REPO_NAME,
} from "./format.js";

const CHAPTER = /^([A-Z0-9]{3})\/\1_(\d{3})\.(md|units|notes|align|parts)$/;
const ALT = /^\.tanakh\/alternatives\/([a-z0-9-]+)\/([A-Z0-9]{3})\/\2_(\d{3})\.(md|units|notes|align|parts)$/;
const ALT_DIR = ".tanakh/alternatives/", ALT_README = `${ALT_DIR}README.md`;
const EDITS = /^\.tanakh\/edits\/([A-Z0-9]{3})\/\1_(\d{3})\/(\d{8}T\d{6}Z)-([A-Za-z0-9-]+)\.jsonl$/;
const EDIT_OPS = new Set(["M", "R", "U", "WO"]);
const EDIT_CATS = new Set(["SPELL", "TONE", "AFFIX", "FUNC", "WORD", "NEW", "ORDER", "SPLIT", "JOIN", "CHOICE", "OTHER"]);
const DERIVED = (p) => p.startsWith(ALT_DIR) || p.startsWith(".tanakh/runs/") || p === ".tanakh/clause-features.json" || /\.(parts|choices|flags|trace)$/.test(p)
  || p === ".tanakh/rules/proposals.json";
const BOOK_DIR = /^[A-Z0-9]{3}\//;
const SIDECARS = ["units", "notes", "align"];
const NOTE_KINDS = new Set(["T", "E", "H", "N"]);
const UNITS_HEADER = /^# units: (authored|aligned|edited|migrated)\b/;
// the files a language repository holds besides its chapters (the template's)
const OTHER = [/^(README\.md|LICENSE|FORMAT\.md|CONTRIBUTING\.md|CODEOWNERS|roles\.json|\.gitignore|\.gitattributes)$/, /^\.github\//, /^\.tanakh\//];
const SECRETS = [
  [/-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/, "a private key"],
  [/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36}\b/, "a GitHub token"],
  [/\bgithub_pat_[A-Za-z0-9_]{60,}/, "a GitHub token"],
  [/\bAKIA[0-9A-Z]{16}\b/, "an AWS access key"],
  [/\bhf_[A-Za-z0-9]{34,}\b/, "a Hugging Face token"],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/, "a Slack token"],
  [/\bsk-ant-[A-Za-z0-9_-]{20,}/, "an Anthropic key"],
  [/\bsk-(?:proj-)?[A-Za-z0-9_-]{40,}/, "an API key"],
];

const sha256 = (s) => crypto.createHash("sha256").update(s, "utf8").digest("hex");
const lineOf = (text, prefix) => { const i = text.split("\n").findIndex((l) => l.startsWith(prefix)); return i < 0 ? undefined : i + 1; };

// files: Map(path -> text). keys: { BOOK: { "c:v": ["first-last", "first-last/2", ...] } } or null. changed: [path] or null.
// Returns { errors: [{ file, line, msg }], notices: [{ file, msg }], chapters }.
export function validate(files, { keys = null, changed = null, author = null, repo = null } = {}) {
  const errors = [], notices = [];
  const err = (file, msg, line) => errors.push({ file, line, msg });
  const chapters = new Map();

  for (const [file, text] of files) {
    for (const [re, what] of SECRETS) if (re.test(text)) err(file, `looks like ${what}: never commit secrets`, lineOf(text, text.split("\n").find((l) => re.test(l))));
    const a = ALT.exec(file);
    if (a) { const base = file.replace(/\.\w+$/, ""); if (!chapters.has(base)) chapters.set(base, { book: a[2], ch: Number(a[3]), alt: a[1] }); chapters.get(base)[a[4]] = text; continue; }
    if (file.startsWith(".tanakh/edits/")) { checkEdits(file, text, err); continue; }
    if (file === ".tanakh/language.json") { checkLanguage(file, text, err, repo); continue; }
    if (file === ".tanakh/publisher.json") { checkPublishers(file, text, err); continue; }
    if (file.startsWith(ALT_DIR)) { if (file !== ALT_README) err(file, "not a file of the alternative drafts: .tanakh/alternatives/ holds README.md and <kind>/<BOOK>/<BOOK>_<CCC>.md, .units, .notes, .align (FORMAT.md section 9)"); continue; }
    const m = CHAPTER.exec(file);
    if (m) { const base = file.replace(/\.\w+$/, ""); if (!chapters.has(base)) chapters.set(base, { book: m[1], ch: Number(m[2]) }); chapters.get(base)[m[3]] = text; continue; }
    if (BOOK_DIR.test(file) && !file.startsWith(".")) err(file, "not a chapter file: a book folder holds <BOOK>_<CCC>.md, .units, .notes, .align and .parts only");
    else if (!OTHER.some((re) => re.test(file))) err(file, "not a file of a language repository (FORMAT.md section 6)");
  }

  if (!keys) notices.push({ file: "", msg: "clause keys not checked against the pinned layout (no --keys)" });
  const unchecked = new Set();
  for (const [base, c] of [...chapters].sort()) {
    const f = (ext) => `${base}.${ext}`;
    if (c.alt) {
      const missing = ["md", ...SIDECARS].filter((ext) => c[ext] === undefined);
      if (c.md !== undefined && missing.length) err(f(missing[0]), `an alternative draft has all four files: ${missing.map((x) => f(x)).join(", ")} missing`);
      if (!files.has(`${c.book}/${c.book}_${String(c.ch).padStart(3, "0")}.md`)) notices.push({ file: f("md"), msg: `an alternative of ${c.book} ${c.ch}, which the repository does not have` });
    }
    if (c.md === undefined) { for (const ext of [...SIDECARS, "parts"]) if (c[ext] !== undefined) err(f(ext), `a sidecar without its text file ${f("md")}`); continue; }
    const md = parseMd(c.md);
    for (const e of md.errors) { const n = /^line (\d+)/.exec(e); err(f("md"), e, n ? Number(n[1]) : undefined); }
    if (!md.front.includes(`book: ${c.book}`)) err(f("md"), `front matter: no line "book: ${c.book}"`, 2);
    if (!md.front.includes(`chapter: ${c.ch}`)) err(f("md"), `front matter: no line "chapter: ${c.ch}"`, 2);
    if (c.alt) {
      const kind = md.front.find((l) => /^alternative:/.test(l)), built = md.front.find((l) => /^built:/.test(l));
      if (!kind || !new RegExp(`^alternative:\\s*"${c.alt}"\\s*$`).test(kind)) err(f("md"), `front matter: an alternative draft needs the line alternative: "${c.alt}" (its folder's kind)`, 2);
      if (!built || !/^built:\s*"\d{4}-\d{2}-\d{2}"\s*$/.test(built)) err(f("md"), `front matter: an alternative draft needs the line built: "YYYY-MM-DD"`, 2);
    }
    const verses = mdVerses(md), count = new Map();
    for (const v of verses) {
      const line = lineOf(c.md, `${v.ref}\t`);
      if (Number(v.ref.split(":")[0]) !== c.ch) err(f("md"), `verse ${v.ref} is not in chapter ${c.ch}`, line);
      if (v.text !== cleanText(v.text)) err(f("md"), `verse ${v.ref}: white space as the converter writes it (single spaces, none at the ends, no tab)`, line);
      count.set(v.ref, tokenize(v.text).length);
    }
    const part = mdPartial(md);
    if (part && part.error) err(f("md"), part.error, lineOf(c.md, "partial:"));
    else if (part) {
      const have = verses.map((v) => Number(v.ref.split(":")[1])).filter((n) => Number.isInteger(n));
      const said = new Set(part.verses), missing = part.verses.filter((n) => !have.includes(n)), extra = have.filter((n) => !said.has(n));
      if (missing.length || extra.length) err(f("md"), `partial: ${JSON.stringify(part.text)} does not match the verses in the text`
        + `${missing.length ? ` (not in the text: ${missing.join(", ")})` : ""}${extra.length ? ` (in the text, not listed: ${extra.join(", ")})` : ""}`
        + "; a chapter with all its verses has no partial line", lineOf(c.md, "partial:"));
    }
    const hash = sha256(hashInput(verses));
    const verseIn = (ext, ref, line) => { if (count.has(ref)) return true; err(f(ext), `verse ${ref} is not in the text`, line); return false; };

    for (const ext of SIDECARS) {
      if (c[ext] === undefined) continue;
      const h = headerHash(c[ext].split("\n").filter((l) => l.startsWith("#")));
      if (!h) err(f(ext), "no `# text <sha256>` line in the header");
      else if (h !== hash) err(f(ext), `stale: its text hash does not match ${f("md")} (the text changed without this file)`, lineOf(c[ext], "# text "));
    }
    if (c.units === undefined && !c.alt) notices.push({ file: f("md"), msg: "no .units file: the editor cannot open this chapter" });

    if (c.units !== undefined) {
      const U = parseUnits(c.units);
      if (!UNITS_HEADER.test(c.units)) err(f("units"), "the first line must be `# units: authored | aligned | edited | migrated; ...`", 1);
      else if (c.alt && !/^# units: (authored|migrated)\b/.test(c.units)) err(f("units"), "an alternative draft is written in clause lines: `# units: authored; ...`", 1);
      for (const e of U.errors) err(f("units"), e, lineOf(c.units, `${e.split(":")[0]}\t`));
      const layout = keys ? keys[c.book] : null;
      if (keys && !layout) unchecked.add(c.book);
      for (const [ref, list] of U.verses) {
        const line = lineOf(c.units, `${ref}\t`);
        if (!verseIn("units", ref, line)) continue;
        const n = count.get(ref), owner = new Array(n).fill(0), ids = new Set();
        let at = -1;
        for (const u of list) {
          const id = unitId(u), k = u.key + u.seg;
          if (ids.has(id)) err(f("units"), `${ref}: ${id} twice`, line);
          ids.add(id);
          if (layout) {
            const i = (layout[ref] || []).indexOf(k);
            if (i < 0) err(f("units"), `${ref}: ${k} is not a clause of ${c.book} ${ref} in the pinned layout (.tanakh/layout.json)`, line);
            else if (i < at) err(f("units"), `${ref}: ${k} is out of the source's order (the layout's)`, line);
            else at = i;
          }
          for (const [a, b] of u.ranges || []) {
            if (a > b || b >= n) { err(f("units"), `${ref}: ${id}:${a}-${b} is outside the verse (${n} tokens)`, line); continue; }
            for (let t = a; t <= b; t++) owner[t]++;
          }
        }
        const twice = owner.findIndex((x) => x > 1);
        if (twice >= 0) err(f("units"), `${ref}: token ${twice} is in two units`, line);
      }
    }

    if (c.notes !== undefined) {
      const N = parseNotes(c.notes);
      for (const e of N.errors) err(f("notes"), e);
      for (const nt of N.notes) {
        const line = lineOf(c.notes, `${nt.ref}\t${nt.kind}\t${nt.anchor}\t`);
        if (!verseIn("notes", nt.ref, line)) continue;
        if (!NOTE_KINDS.has(nt.kind)) err(f("notes"), `${nt.ref}: note kind ${JSON.stringify(nt.kind)} is not T, E, H or N`, line);
        if (nt.anchor > count.get(nt.ref)) err(f("notes"), `${nt.ref}: anchor ${nt.anchor} is outside the verse (${count.get(nt.ref)} tokens)`, line);
        if (!nt.text.trim()) err(f("notes"), `${nt.ref}: an empty note`, line);
      }
    }

    if (c.parts !== undefined) checkParts(f("parts"), c.parts, verses, err, notices);

    if (c.align !== undefined) {
      const seen = new Set();
      c.align.split("\n").forEach((l, i) => {
        if (l === "" || l.startsWith("#")) return;
        const line = i + 1, cols = l.split("\t");
        if (cols.length !== 4 || !/^\d+$/.test(cols[0])) { err(f("align"), "a row is `verse<TAB>main links<TAB>function links<TAB>profile`", line); return; }
        const ref = `${c.ch}:${Number(cols[0])}`;
        if (seen.has(ref)) err(f("align"), `verse ${cols[0]} twice`, line);
        seen.add(ref);
        if (!verseIn("align", ref, line)) return;
        if (!(cols[3] in PROFILES)) err(f("align"), `verse ${cols[0]}: profile ${JSON.stringify(cols[3])} is not one of ${Object.keys(PROFILES).join(" ")}`, line);
        const n = count.get(ref);
        for (const it of `${cols[1]} ${cols[2]}`.split(" ").filter(Boolean)) {
          if (!ALIGN_ITEM.test(it)) { err(f("align"), `verse ${cols[0]}: cannot read ${it}`, line); continue; }
          const pos = it.startsWith("+") ? it.slice(1).split(",").map((x) => [Number(x.split(">")[0])])
            : /^\d+:/.test(it) ? it.split(":")[1].split(",").map((x) => x.split("-").map(Number)) : [];
          if (pos.some(([a, b = a]) => a > b || b >= n)) err(f("align"), `verse ${cols[0]}: ${it} names a token outside the verse (${n} tokens)`, line);
        }
      });
    }
  }
  const kinds = new Set([...chapters.values()].filter((c) => c.alt).map((c) => c.alt));
  if (kinds.size) {
    const readme = files.get(ALT_README);
    if (readme === undefined) err(ALT_README, `missing: one line per kind of alternative draft (${[...kinds].sort().join(", ")})`);
    else for (const k of [...kinds].sort()) if (!readme.split("\n").some((l) => l.trim().startsWith(`- \`${k}\``))) err(ALT_README, `no line "- \`${k}\` (...)" for the alternative drafts in .tanakh/alternatives/${k}/`);
  }
  for (const b of unchecked) notices.push({ file: b, msg: `${b}: not in the pinned layouts, its clause keys are not checked` });

  if (changed) {
    const pubs = publisherLogins(files.get(".tanakh/publisher.json"));
    const derived = changed.filter((p) => p && DERIVED(p));
    if (derived.length && !(author && pubs.includes(author)))
      notices.push({ file: "", msg: `this pull request${author ? ` by ${author}` : ""} changes derived files (${derived.length}: the alternatives, .tanakh/runs/, clause-features.json, .parts, .choices, .flags, .trace, rule proposals): only the publishers${pubs.length ? ` (${pubs.join(", ")})` : ""} write them, they are never edited` });
    const other = changed.filter((p) => p && !CHAPTER.test(p) && !DERIVED(p) && !EDITS.test(p));
    if (other.length) notices.push({ file: "", msg: `this pull request changes files other than chapter files (${other.join(", ")}): it is merged on github.com, not in the editor` });
  }
  return { errors, notices, chapters: chapters.size };
}

// <BOOK>_<CCC>.parts (FORMAT.md section 12, derived, written by the publisher): per verse a hash of its own and one cell per
// token, `n=<text>:<slot>[:<morph id>]|...`; the pieces joined (the tone marks put back) give the token. A row whose verse hash
// does not match the verse is stale: a notice, not an error (the publisher rebuilds it).
const PARTS_HEADER = /^# parts: make-tanakh-parts\/1;/;
const SLOT = /^(whole|stem|[psi]\d+)$/;

// A cell's pieces joined, the tone marks put back: `:tone[:<label>]@<pos>:<mark>;<pos>:<mark>...` puts each mark on the pos-th
// letter cluster (a base letter with its marks) from the whole word's end. Returns the word (NFC), or an error message.
export function joinPieces(pieces) {
  let joined = "";
  const tones = [];
  for (const p of pieces.split("|")) {
    if (p.startsWith(":tone")) {
      const at = p.indexOf("@");
      if (at < 0) return { error: `cannot read the tone piece ${JSON.stringify(p)}` };
      for (const e of p.slice(at + 1).split(";")) {
        const m = /^@?(\d+):(\p{M}+)$/u.exec(e);
        if (!m) return { error: `cannot read the tone piece ${JSON.stringify(p)}` };
        tones.push([Number(m[1]), m[2]]);
      }
      continue;
    }
    const [txt, slot] = p.split(":");
    if (!txt || !SLOT.test(slot || "")) return { error: `cannot read the piece ${JSON.stringify(p)}` };
    joined += txt;
  }
  const clusters = joined.normalize("NFD").match(/\P{M}\p{M}*/gu) || [];
  for (const [pos, mark] of tones) {
    if (pos < 1 || pos > clusters.length) return { error: `the tone mark at ${pos} is outside the word (${clusters.length} letters)` };
    clusters[clusters.length - pos] += mark;
  }
  return { word: clusters.join("").normalize("NFC") };
}
function checkParts(file, text, verses, err, notices) {
  const lines = text.split("\n");
  if (!PARTS_HEADER.test(lines[0] || "")) err(file, "the first line must be `# parts: make-tanakh-parts/1; splitter ...; unicode ...`", 1);
  const byRef = new Map(verses.map((v) => [v.ref, v.text])), seen = new Set();
  let stale = 0;
  lines.forEach((l, i) => {
    if (!l || l.startsWith("#")) return;
    const line = i + 1, [ref, hash, ...cells] = l.split("\t");
    if (seen.has(ref)) err(file, `verse ${ref} twice`, line);
    seen.add(ref);
    if (!byRef.has(ref)) { err(file, `verse ${ref} is not in the text`, line); return; }
    const vt = byRef.get(ref);
    if (!/^[0-9a-f]{8}$/.test(hash || "")) { err(file, `${ref}: the verse hash is 8 hex digits`, line); return; }
    if (sha256(`${ref}\t${vt}`).slice(0, 8) !== hash) { stale++; return; }
    const s = vt.normalize("NFC"), spans = tokenSpans(s), toks = tokenize(vt);
    if (cells.length !== spans.length) { err(file, `${ref}: ${cells.length} cells for ${spans.length} tokens`, line); return; }
    cells.forEach((cell, t) => {
      const m = /^(\d+)=(.+)$/.exec(cell);
      if (!m || Number(m[1]) !== t) { err(file, `${ref}: cell ${t + 1} is not \`${t}=<pieces>\``, line); return; }
      const r = joinPieces(m[2]);
      if (r.error) { err(file, `${ref}: token ${t}: ${r.error}`, line); return; }
      const surface = s.slice(spans[t].start, spans[t].end), j = r.word;
      const ok = j === surface.normalize("NFC") || j === toks[t].normalize("NFC");
      if (!ok) err(file, `${ref}: token ${t}: the pieces give ${JSON.stringify(j)}, the token is ${JSON.stringify(surface)}`, line);
    });
  });
  if (stale) notices.push({ file, msg: `${stale} verse row(s) stale (the verse changed since the parts were made): the publisher rebuilds them` });
}

// One edit record file: its name, and each line a JSON object with the agreed fields (FORMAT.md section 10)
function checkEdits(file, text, err) {
  const m = EDITS.exec(file);
  if (!m) { err(file, "not an edit record: .tanakh/edits/<BOOK>/<BOOK>_<CCC>/<yyyymmddThhmmssZ>-<login>.jsonl (FORMAT.md section 10)"); return; }
  text.split("\n").forEach((l, i) => {
    if (!l.trim()) return;
    let r;
    try { r = JSON.parse(l); } catch { err(file, "not a JSON line", i + 1); return; }
    if (!r || typeof r !== "object" || Array.isArray(r)) { err(file, "a row is a JSON object", i + 1); return; }
    if (typeof r.ref !== "string" || !new RegExp(`^${Number(m[2])}:\\d+$`).test(r.ref)) err(file, `ref ${JSON.stringify(r.ref)} is not a verse of chapter ${Number(m[2])}`, i + 1);
    if (r.who !== m[4]) err(file, `who ${JSON.stringify(r.who)} is not the file's login ${m[4]}`, i + 1);
    if (!EDIT_OPS.has(r.op)) err(file, `op ${JSON.stringify(r.op)} is not M, R, U or WO`, i + 1);
    if (!EDIT_CATS.has(r.cat)) err(file, `cat ${JSON.stringify(r.cat)} is not one of ${[...EDIT_CATS].join(" ")}`, i + 1);
    if (typeof r.when !== "string" || Number.isNaN(Date.parse(r.when))) err(file, "when is not a time", i + 1);
    if (r.scope !== undefined && !["this", "similar"].includes(r.scope)) err(file, `scope ${JSON.stringify(r.scope)} is not this or similar`, i + 1);
  });
}

// .tanakh/language.json: { code, variety?, name, native?, bcp47 }; with the repository's name known (--repo, or GITHUB_REPOSITORY
// in CI), the name must be `<code>` or `<code>-<variety>`.
function checkLanguage(file, text, err, repo) {
  let j;
  try { j = JSON.parse(text); } catch { err(file, "not JSON"); return; }
  if (!j || typeof j !== "object") { err(file, "an object { code, name, native, bcp47 }"); return; }
  if (!/^[a-z]{3}$/.test(j.code || "")) err(file, "code: the ISO 639-3 code (three letters), as the repository is named");
  if (j.variety !== undefined && !/^[a-z0-9]{2,8}$/.test(j.variety)) err(file, "variety: the place tag of a dialect's repository (2 to 8 lower-case letters or digits, e.g. be, wien)");
  const want = j.variety ? `${j.code}-${j.variety}` : j.code;
  if (repo && REPO_NAME.test(repo) && typeof j.code === "string" && repo !== want) err(file, `the repository is ${repo}, the file says ${want} (code${j.variety ? " and variety" : ""}): the repository is named <code> or <code>-<variety>`);
  if (typeof j.name !== "string" || !j.name.trim()) err(file, "name: the language's name in English");
  let tag = null;
  try { if (typeof j.bcp47 !== "string" || Intl.getCanonicalLocales(j.bcp47).length !== 1) throw 0; tag = new Intl.Locale(j.bcp47); } catch { err(file, "bcp47: the official language tag, BCP 47 (da, gsw-CH-u-sd-chbe, pfl-DE-x-kurpf, ...)"); }
  if (tag && typeof j.code === "string") {
    // its language is the code, or the code's two-letter form (dan: da); a dialect's tag names its place, a plain language's none
    let two = null;
    try { const c = Intl.getCanonicalLocales(j.code)[0]; if (c.length === 2) two = c; } catch { /* not a tag */ }
    const language = j.bcp47.split("-")[0].toLowerCase();         // as written: Intl's reading maps bcc to bal, dik to din
    if (language !== j.code && language !== two) err(file, `bcp47: its language ${language} is not the code ${j.code}${two ? ` (or ${two})` : ""}`);
    const lower = j.bcp47.toLowerCase(), sd = /-u-(?:[a-z0-9]{2,8}-)*?sd-[a-z0-9]{3,8}/.test(lower), x = /(?:^|-)x-(.+)$/.exec(lower);
    if (j.variety && !sd && !x) err(file, `bcp47: a dialect's tag names its place: -u-sd-<ISO 3166-2 subdivision> where there is one (gsw-CH-u-sd-chbe), else -x-${j.variety} (pfl-DE-x-kurpf)`);
    if (j.variety && x && !x[1].split("-").includes(j.variety)) err(file, `bcp47: the private use part -x-${x[1]} is not the variety ${j.variety}`);
    if (!j.variety && (sd || x)) err(file, "bcp47: a place in the tag, but no variety: a dialect's repository is <code>-<variety>");
  }
}

// .tanakh/publisher.json (FORMAT.md section 13): { publishers: [{ login, name?, url?, analysis? }] }, the work copies that publish
// drafts here. The logins of the listed publishers (an unreadable file names none; the old single { login, ... } is read too).
const ANALYSIS = /^hf:\/\/datasets\/[A-Za-z0-9][\w.-]*\/[\w.-]+(\/[\w.-]+)*$/;
function publisherList(text) {
  let j;
  try { j = JSON.parse(text || "null"); } catch { return null; }
  if (!j || typeof j !== "object") return null;
  return Array.isArray(j.publishers) ? j.publishers : typeof j.login === "string" ? [j] : null;
}
const publisherLogins = (text) => (publisherList(text) || []).map((p) => p && p.login).filter((l) => typeof l === "string" && l);
function checkPublishers(file, text, err) {
  let j;
  try { j = JSON.parse(text); } catch { err(file, "not JSON"); return; }
  if (j && !Array.isArray(j.publishers) && typeof j.login === "string") j = { publishers: [j] };   // the first form, one publisher
  if (!j || !Array.isArray(j.publishers) || !j.publishers.length) { err(file, "an object { publishers: [{ login, name, url, analysis }] } with at least one publisher"); return; }
  const seen = new Set();
  j.publishers.forEach((p, i) => {
    const at = `publishers[${i}]`;
    if (!p || typeof p !== "object") { err(file, `${at}: an object { login, name, url, analysis }`); return; }
    if (typeof p.login !== "string" || !/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(\[bot\])?$/.test(p.login)) err(file, `${at}: login, the GitHub account that opens the publisher's pull requests`);
    else if (seen.has(p.login)) err(file, `${at}: ${p.login} twice`); else seen.add(p.login);
    if (p.name !== undefined && (typeof p.name !== "string" || !p.name.trim())) err(file, `${at}: name, a non-empty string`);
    if (p.url !== undefined && !/^https:\/\/\S+$/.test(p.url)) err(file, `${at}: url, an https:// address`);
    if (p.analysis !== undefined && !ANALYSIS.test(p.analysis)) err(file, `${at}: analysis, hf://datasets/<owner>/<dataset>[/<folder>]`);
  });
}

// ---- the command line
function listFiles(root) {
  try {
    return execFileSync("git", ["-C", root, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 1 << 28 }).split("\0").filter(Boolean);
  } catch {
    const out = [], walk = (d) => { for (const e of fs.readdirSync(path.join(root, d), { withFileTypes: true })) {
      const p = d ? `${d}/${e.name}` : e.name;
      if (e.name === ".git" || e.name === "node_modules") continue;
      if (e.isDirectory()) walk(p); else out.push(p);
    } };
    walk("");
    return out;
  }
}

function main(argv) {
  const root = argv[0] || ".";
  const opt = (name) => { const i = argv.indexOf(name); return i < 0 ? null : argv[i + 1]; };
  const files = new Map();
  for (const p of listFiles(root)) {
    const full = path.join(root, p);
    if (!fs.existsSync(full) || fs.statSync(full).size > 8 << 20) continue;
    files.set(p, fs.readFileSync(full, "utf8"));
  }
  const keys = opt("--keys") ? JSON.parse(fs.readFileSync(opt("--keys"), "utf8")) : null;
  const changed = opt("--changed") ? fs.readFileSync(opt("--changed"), "utf8").split("\n").filter(Boolean) : null;
  const repo = opt("--repo") || (process.env.GITHUB_REPOSITORY || "").split("/")[1] || null;
  const { errors, notices, chapters } = validate(files, { keys, changed, author: opt("--author"), repo });
  const gh = !!process.env.GITHUB_ACTIONS, esc = (s) => String(s).replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
  for (const n of notices) console.log(gh ? `::notice${n.file ? ` file=${n.file}` : ""}::${esc(n.msg)}` : `notice: ${n.file ? `${n.file}: ` : ""}${n.msg}`);
  for (const e of errors) console.log(gh ? `::error file=${e.file}${e.line ? `,line=${e.line}` : ""}::${esc(e.msg)}` : `${e.file}${e.line ? `:${e.line}` : ""}: ${e.msg}`);
  const summary = `${chapters} chapters, ${files.size} files: ${errors.length ? `${errors.length} problems` : "all checks passed"}`;
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) {
    const rows = errors.slice(0, 200).map((e) => `| \`${e.file}${e.line ? `:${e.line}` : ""}\` | ${e.msg.replace(/\|/g, "\\|")} |`);
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Chapter format (FORMAT.md section 6)\n\n${summary}\n\n`
      + (rows.length ? `| file | problem |\n|---|---|\n${rows.join("\n")}\n${errors.length > 200 ? `\n(${errors.length - 200} more)\n` : ""}` : "")
      + notices.map((n) => `- ${n.msg}\n`).join(""));
  }
  return errors.length ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
