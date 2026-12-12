// The CI checks of a language repository (template/.github/check, FORMAT.md section 6): the copies of the shared code stay
// identical to the editor's, a well-formed chapter passes, and each rule catches what it is for.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { validate, joinPieces } from "../template/.github/check/validate.mjs";
import { buildChapter, readChapter } from "../src/lib/chapter.js";
import { applyBox } from "../src/lib/units.js";
import { chapterFiles, files, A, B, C, D } from "./fixture.js";

test("the template's copies of format.js and the tokeniser are the editor's", () => {
  for (const [copy, src] of [["template/.github/check/format.js", "src/lib/format.js"], ["template/.github/check/vendor/tokenize.js", "src/lib/vendor/tokenize.js"]])
    assert.equal(fs.readFileSync(copy, "utf8"), fs.readFileSync(src, "utf8"), `${copy} differs from ${src}: copy it over`);
});

const KEYS = { JOS: { "1:1": [A, B, C], "1:2": [D] } };
const repo = (texts = chapterFiles(), extra = {}) => new Map(Object.entries({ "README.md": "# x\n", ".tanakh/layout.json": "{}", ...files("JOS/JOS_001", texts), ...extra }));
const problems = (r, opts = { keys: KEYS }) => validate(r, opts).errors.map((e) => `${e.file}${e.line ? `:${e.line}` : ""} ${e.msg}`);
const edit = (ext, from, to) => { const t = chapterFiles(); assert.ok(t[ext].includes(from), from); return { ...t, [ext]: t[ext].replace(from, to) }; };

test("a well-formed chapter passes, also after an edit in the editor", () => {
  assert.deepEqual(problems(repo()), []);
  const c = readChapter(chapterFiles());
  assert.deepEqual(problems(repo(buildChapter(c, applyBox(c.list, 0, "Efter at Moses døde,").units).files)), []);
  assert.match(validate(repo(), {}).notices[0].msg, /not checked/);
});

test("a text change without its sidecars is stale", () => {
  const p = problems(repo(edit("md", "Min tjener er død.", "Min tjener er døde.")));
  assert.equal(p.length, 3);
  for (const ext of ["units", "notes", "align"]) assert.ok(p.some((x) => x.startsWith(`JOS/JOS_001.${ext}:2 stale`)), ext);
});

test("the .md: order, front matter, white space", () => {
  assert.match(problems(repo(edit("md", "\n1:2\t", "\n1:2\t \t")))[0], /white space/);   // (also stale)
  assert.ok(problems(repo(edit("md", "book: JOS", "book: GEN"))).some((x) => /no line "book: JOS"/.test(x)));
  const swapped = chapterFiles();
  swapped.md = swapped.md.replace(/(1:1\t.*\n)(1:2\t.*\n)/, "$2$1");
  assert.ok(problems(repo(swapped)).some((x) => /out of order/.test(x)));
});

test(".units: keys in the layout, Hebrew order, no key twice, ranges in the verse, one unit per token", () => {
  const p = (from, to) => problems(repo(edit("units", from, to)));
  assert.match(p(`${D}:0-3`, `060010020011-060010020099:0-3`)[0], /JOS_001\.units:4 1:2: .* is not a clause of JOS 1:2/);
  assert.match(p(`${A}:0-4 ${B}:5-8`, `${B}:0-4 ${A}:5-8`)[0], /out of the source.s order/);
  assert.match(p(`${C}:=`, `${B}:=`)[0], /twice/);
  assert.match(p(`${D}:0-3`, `${D}:0-4`)[0], /outside the verse \(4 tokens\)/);
  assert.match(p(`${B}:5-8`, `${B}:4-8`)[0], /token 4 is in two units/);
  assert.deepEqual(p(`${A}:0-4 ${B}:5-8`, `${A}:0-2 ${A}.2:3-4 ${B}:5-8`), []);           // a translator's split
  assert.deepEqual(problems(repo(edit("units", `${D}:0-3`, `060010020011-060010020099:0-3`)), {}), []);   // no keys: not checked
});

test(".notes and .align: anchors, kinds, profiles, positions, item forms", () => {
  assert.match(problems(repo(edit("notes", "1:2\tT\t4", "1:2\tT\t5")))[0], /anchor 5 is outside/);
  assert.match(problems(repo(edit("notes", "1:1\tE", "1:1\tQ")))[0], /kind "Q"/);
  assert.match(problems(repo(edit("align", "1:2\tb\n", "1:2\tx\n")))[0], /profile "x"/);
  assert.match(problems(repo(edit("align", "0:1 1:3", "0:1 1:4")))[0], /1:4 names a token outside/);
  assert.match(problems(repo(edit("align", "+4,7>2", "+4,9>2")))[0], /\+4,9>2 names a token outside/);
  assert.match(problems(repo(edit("align", "u3@5", "u3@x")))[0], /cannot read u3@x/);
});

test("files: only chapter files in a book folder, no stray files, no secrets, no sidecar without its text", () => {
  assert.match(problems(repo(undefined, { "JOS/notes.txt": "x" }))[0], /not a chapter file/);
  assert.match(problems(repo(undefined, { "build.sh": "x" }))[0], /not a file of a language repository/);
  assert.match(problems(repo(undefined, { ".github/x.yml": `token: ghp_${"a".repeat(36)}` }))[0], /GitHub token/);
  assert.match(problems(repo(undefined, { "JOS/JOS_002.align": "x" }))[0], /without its text file/);
  const n = validate(repo(), { keys: KEYS, changed: ["JOS/JOS_001.md", "README.md"] }).notices;
  assert.match(n.at(-1).msg, /README\.md.*github\.com/);
});

test("edit records and language.json: their form", () => {
  const ok = { ref: "1:1", who: "ann", when: "2026-11-10T08:15:30.123Z", op: "R", cat: "WORD", scope: "this" };
  const P = ".tanakh/edits/JOS/JOS_001/20261110T081530Z-ann.jsonl";
  assert.deepEqual(problems(repo(undefined, { [P]: JSON.stringify(ok) + "\n", ".tanakh/language.json": '{"code":"dan","name":"Danish","native":"dansk","bcp47":"da"}' })), []);
  const bad = (row) => problems(repo(undefined, { [P]: JSON.stringify({ ...ok, ...row }) + "\n" }));
  assert.match(bad({ who: "bo" })[0], /not the file's login ann/);
  assert.match(bad({ op: "X" })[0], /op "X"/);
  assert.match(bad({ cat: "MAYBE" })[0], /cat "MAYBE"/);
  assert.match(bad({ ref: "2:1" })[0], /not a verse of chapter 1/);
  assert.match(problems(repo(undefined, { [P]: "{x\n" }))[0], /not a JSON line/);
  assert.match(problems(repo(undefined, { ".tanakh/edits/JOS/x.jsonl": "" }))[0], /not an edit record/);
  assert.match(problems(repo(undefined, { ".tanakh/language.json": '{"code":"da","name":"Danish","bcp47":"da"}' }))[0], /ISO 639-3/);
  const n = validate(repo(), { keys: KEYS, changed: ["JOS/JOS_001.md", P] }).notices;
  assert.ok(!n.some((x) => /github\.com/.test(x.msg)));                               // the editor's own records: no notice
});

test("dialects, publishers and partial chapters (2026-11-27, with make-tanakh-work)", () => {
  const L = (j) => ({ ".tanakh/language.json": JSON.stringify({ name: "Bernese German", bcp47: j.variety ? `${j.code}-x-${j.variety}` : j.code, ...j }) });
  const probs = (extra, repoName) => validate(repo(undefined, extra), { keys: KEYS, repo: repoName }).errors.map((e) => e.msg);
  // the repository is <code> or <code>-<variety>; language.json keeps the ISO code
  assert.deepEqual(probs(L({ code: "gsw", variety: "be" }), "gsw-be"), []);
  assert.deepEqual(probs(L({ code: "dan" }), "dan"), []);
  assert.match(probs(L({ code: "gsw" }), "gsw-be")[0], /repository is gsw-be, the file says gsw/);
  assert.match(probs(L({ code: "gsw", variety: "Bern!" }), null)[0], /variety/);
  assert.match(probs(L({ code: "gsw-be" }), "gsw-be")[0], /ISO 639-3/);
  // the official tag (BCP 47): the code's language, a dialect's place
  const T = (code, variety, bcp47) => probs({ ".tanakh/language.json": JSON.stringify({ code, ...(variety ? { variety } : {}), name: "X", bcp47 }) }, null);
  for (const [c, v, t] of [["gsw", "be", "gsw-CH-u-sd-chbe"], ["bar", "wien", "bar-AT-u-sd-at9"], ["bar", "opf", "bar-DE-u-sd-deby-x-opf"],
    ["pfl", "kurpf", "pfl-DE-x-kurpf"], ["dan", null, "da"], ["dan", null, "dan"], ["acm", null, "acm"], ["bcc", null, "bcc"], ["ava", null, "av"]])
    assert.deepEqual(T(c, v, t), [], t);
  assert.match(T("dan", null, "de")[0], /language de is not the code dan \(or da\)/);
  assert.match(T("gsw", "be", "gsw")[0], /names its place/);
  assert.match(T("pfl", "kurpf", "pfl-x-pfalz")[0], /not the variety kurpf/);
  assert.match(T("pfl", null, "pfl-DE-x-kurpf")[0], /no variety/);
  assert.match(T("dan", null, "not a tag!")[0], /official language tag/);
  // publishers: a list; the first form (one object) still reads; each login once, analysis on Hugging Face
  const P = (j) => ({ ".tanakh/publisher.json": JSON.stringify(j) });
  const two = { publishers: [{ login: "mtw-bot", name: "make-tanakh-work", url: "https://github.com/x/y", analysis: "hf://datasets/larsgson/language-analysis/gsw-be" },
    { login: "other-bot", analysis: "hf://datasets/someone/language-analysis" }] };
  assert.deepEqual(probs(P(two)), []);
  assert.deepEqual(probs(P({ login: "mtg-bot", name: "make-tanakh-grammar" })), []);
  assert.match(probs(P({ publishers: [{ login: "a" }, { login: "a" }] }))[0], /a twice/);
  assert.match(probs(P({ publishers: [{ login: "a", analysis: "https://huggingface.co/x" }] }))[0], /analysis/);
  assert.match(probs(P({ publishers: [] }))[0], /at least one/);
  const derived = (author) => validate(repo(undefined, P(two)), { keys: KEYS, changed: ["JOS/JOS_001.parts"], author }).notices.some((x) => /derived/.test(x.msg));
  assert.equal(derived("other-bot"), false);                                         // any listed publisher writes them
  assert.equal(derived("ann"), true);
  // a partial chapter: the line names exactly the verses in the text
  const t = chapterFiles();
  const part = (line, drop) => {
    const c = { ...t, md: t.md.replace("chapter: 1\n", `chapter: 1\n${line}\n`) };
    return problems(repo(c)).filter((x) => /partial/.test(x));
  };
  assert.deepEqual(part('partial: "1-2"'), []);
  assert.match(part('partial: "1"')[0], /in the text, not listed: 2/);
  assert.match(part('partial: "1-3"')[0], /not in the text: 3/);
  assert.match(part("partial: 1-2")[0], /quoted/);
  assert.match(part('partial: "2-1"')[0], /cannot read/);
});

test(".parts: derived, a verse hash per row (stale = a notice), one cell per token, the pieces give the token", async () => {
  const { createHash } = await import("node:crypto");
  const h = (ref, t) => createHash("sha256").update(`${ref}\t${t}`, "utf8").digest("hex").slice(0, 8);
  const V1 = "Efter at Moses var død, sagde HERREN til Josva:", V2 = "Min tjener er død.";
  const cells = (ws) => ws.map((w, i) => `${i}=${w}`).join("\t");
  const good = ["Ef:p1|ter:stem", "at:whole", "Moses:whole", "var:whole", "død:whole", "sag:stem|de:s1:m:de-pst:verb", "HERREN:whole", "til:whole", "Josva:whole"];
  const parts = (rows) => `# parts: make-tanakh-parts/1; splitter morphs.py@0123456789ab; unicode 15.1\n${rows.join("\n")}\n`;
  const P = (rows) => problems(repo(undefined, { "JOS/JOS_001.parts": parts(rows) }));
  assert.deepEqual(P([`1:1\t${h("1:1", V1)}\t${cells(good)}`, `1:2\t${h("1:2", V2)}\t${cells(["Min:whole", "tjen:stem|er:s1", "er:whole", "død:whole"])}`]), []);
  assert.match(P([`1:1\t${h("1:1", V1)}\t${cells(good.slice(0, 8))}`])[0], /8 cells for 9 tokens/);
  assert.match(P([`1:1\t${h("1:1", V1)}\t${cells(["Ef:p1|tr:stem", ...good.slice(1)])}`])[0], /token 0: the pieces give "Eftr"/);
  assert.match(P([`1:1\t${h("1:1", V1)}\t${cells(["Efter:root", ...good.slice(1)])}`])[0], /cannot read the piece/);
  const stale = validate(repo(undefined, { "JOS/JOS_001.parts": parts([`1:1\t00000000\t${cells(good)}`]) }), { keys: KEYS });
  assert.deepEqual(stale.errors, []);
  assert.match(stale.notices.find((n) => /stale/.test(n.msg)).msg, /1 verse row/);
  assert.match(problems(repo(undefined, { "JOS/JOS_001.parts": "# parts: other\n" }))[0], /make-tanakh-parts\/1/);
  assert.match(problems(repo(undefined, { "JOS/JOS_002.parts": parts([]) }))[0], /without its text file/);
  // a tone piece puts its marks back: Kuni Joshua 1:7 token 37 (make-tanakh-grammar's row)
  assert.deepEqual(joinPieces("nø:stem|:tone:tone-proh@4:\u0300;2:\u1DC4|qav:s0:m:-qav:verb"), { word: "nø\u0300qa\u1DC4v".normalize("NFC") });
  assert.match(joinPieces("nø:stem|:tone:x@9:\u0300|qav:s0").error, /outside the word/);
  assert.match(P([`1:1\t${h("1:1", V1)}\t${cells(["Efter:stem|:tone:H@1:\u0301", ...good.slice(1)])}`])[0], /the pieces give "Efteŕ"/);
});

test("a New Testament chapter: Greek keys of 11 digits, checked against the Greek layout's keys", () => {
  const G = { [A]: "49001001001-49001001006", [B]: "49001001007-49001001014", [C]: "49001001015-49001001016", [D]: "49001002001-49001002005" };
  const greek = (t) => Object.fromEntries(Object.entries(t).map(([ext, s]) => [ext,
    Object.entries(G).reduce((x, [h, g]) => x.split(h).join(g), s).replace("book: JOS", "book: EPH").replace("hebrew-clause-layout", "greek-nt-clause-layout")]));
  const nt = (t = greek(chapterFiles())) => new Map(Object.entries({ "README.md": "# x\n", ".tanakh/layout.json": "{}", ...files("EPH/EPH_001", t) }));
  const keys = { EPH: { "1:1": [G[A], G[B], G[C]], "1:2": [G[D]] } };
  assert.deepEqual(validate(nt(), { keys }).errors, []);
  const wrong = greek(chapterFiles());
  wrong.units = wrong.units.replace(`${G[D]}:`, "49001002001-49001002009:");
  assert.match(validate(nt(wrong), { keys }).errors[0].msg, /is not a clause of EPH 1:2/);
  assert.match(validate(nt(), { keys: KEYS }).notices.map((n) => n.msg).join("\n"), /EPH: not in the pinned layouts/);
});
