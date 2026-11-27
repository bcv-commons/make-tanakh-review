// The fallback glosses from bcv-commons/lexeme-alignments (config.lexemeGlosses): fetched at the pinned revision, kept on disk
// and in memory, a missing language remembered, a network failure not.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const data = fs.mkdtempSync(path.join(os.tmpdir(), "mtr-lg-"));
process.env.MTR_DATA = data;                      // before config is loaded: its cache goes here, not to .local
const C = await import("../src/lib/config.js");

test("lexemeGlosses: the pinned file, cached; 404 remembered; a failure retried", async () => {
  const calls = [];
  const top = { format: "lexeme-glosses/1", language: "dan", sources: ["dan_det"], function: [], lexemes: { "hbo:0430": [["gud", 1705]] } };
  let down = true;
  C.useFetch(async (url) => {
    calls.push(url);
    if (url.includes("iso=xyz")) return new Response("no", { status: 404 });
    if (down) throw new Error("offline");
    return new Response(JSON.stringify(top), { status: 200 });
  });
  assert.equal(await C.lexemeGlosses("dan"), null);                                       // offline
  down = false;
  assert.equal(await C.lexemeGlosses("dan"), null);                                       // not retried at once
  assert.equal(calls.length, 1);
  assert.equal(await C.lexemeGlosses("xyz"), null);
  assert.equal(await C.lexemeGlosses("xyz"), null);
  assert.equal(calls.filter((u) => u.includes("xyz")).length, 1);                         // 404 remembered
  assert.match(calls[0], new RegExp(`/datasets/bcv-commons/lexeme-alignments/resolve/${C.LEXEME_GLOSSES.revision}/iso=dan/top\\.json$`));
  assert.equal(await C.lexemeGlosses("../x"), null);
  const kept = path.join(data, "lexeme-glosses", C.LEXEME_GLOSSES.revision, "eng.json");
  fs.mkdirSync(path.dirname(kept), { recursive: true });
  fs.writeFileSync(kept, JSON.stringify({ ...top, language: "eng" }));
  assert.equal((await C.lexemeGlosses("eng")).language, "eng");                            // from the disk, no fetch
  assert.ok(!calls.some((u) => u.includes("iso=eng")));
});

test("a dialect's repo (gsw-be) falls back on its language's editions; the publisher's overview from Hugging Face", async () => {
  const calls = [];
  C.useFetch(async (url) => {
    calls.push(url);
    if (url.includes("iso=gsw")) return new Response(JSON.stringify({ format: "lexeme-glosses/1", lexemes: {} }), { status: 200 });
    if (url.endsWith("/gsw-be/review_overview.md")) return new Response("# Overview\n\nGEN 1: ready.\n", { status: 200 });
    return new Response("no", { status: 404 });
  });
  assert.ok(await C.lexemeGlosses("gsw-be"));
  assert.ok(calls.some((u) => u.includes("iso=gsw/top.json")));
  assert.equal(await C.lexemeGlosses("gsw-Bern"), null);
  assert.deepEqual(C.overviewUrls("hf://datasets/larsgson/language-analysis/gsw-be"), {
    raw: "https://huggingface.co/datasets/larsgson/language-analysis/resolve/main/gsw-be/review_overview.md",
    page: "https://huggingface.co/datasets/larsgson/language-analysis/blob/main/gsw-be/review_overview.md" });
  assert.equal(C.overviewUrls("hf://datasets/a/b").raw, "https://huggingface.co/datasets/a/b/resolve/main/review_overview.md");
  for (const bad of ["https://huggingface.co/datasets/a/b", "hf://datasets/a/b/../c", "hf://models/a/b", "hf://datasets/a"]) assert.equal(C.overviewUrls(bad), null, bad);
  const o = await C.reviewOverview("hf://datasets/larsgson/language-analysis/gsw-be");
  assert.match(o.text, /GEN 1: ready/);
  const n = calls.length;
  await C.reviewOverview("hf://datasets/larsgson/language-analysis/gsw-be");
  assert.equal(calls.length, n);                                                           // kept ten minutes
  assert.equal(await C.reviewOverview("hf://datasets/larsgson/language-analysis/none"), null);
});
