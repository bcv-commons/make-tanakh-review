// New Testament books (2026-12-12): the source side is Greek, read from DATA/hebrew/<BOOK>/<CCC>.json (tools/build_hebrew.py)
// until the published dataset is pinned; NT books sort after the Tanakh's.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

test("NT books: Greek source, menu order, no MACULA Hebrew file", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mtr-greek-"));
  fs.mkdirSync(path.join(dir, "hebrew", "EPH"), { recursive: true });
  const ch = { format: "make-tanakh-hebrew/1", book: "EPH", chapter: 1, lang: "grc",
    verses: { 1: [{ key: "49001001001", kind: "VC", rule: "", words: [{ id: "49001001001", surface: "Παῦλος", gloss: "Paul", content: true }] }] } };
  fs.writeFileSync(path.join(dir, "hebrew", "EPH", "001.json"), JSON.stringify(ch));
  process.env.MTR_DATA = dir;
  const { hebrew, sourceLang, BOOK_ORDER, maculaFile } = await import("../src/lib/config.js?greek");
  assert.equal(sourceLang("EPH"), "grc");
  assert.equal(sourceLang("GEN"), "hbo");
  assert.ok(BOOK_ORDER.indexOf("MAL") < BOOK_ORDER.indexOf("MAT"));
  assert.equal(maculaFile("MAT", 1), null);
  const got = await hebrew("EPH", 1);
  assert.equal(got.lang, "grc");
  assert.equal(got.verses[1][0].words[0].surface, "Παῦλος");
  assert.deepEqual((await hebrew("JHN", 1)).verses, {});   // not built: empty, no error
});
