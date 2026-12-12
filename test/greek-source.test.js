// New Testament books (2026-12-12): the source side is Greek (bcv-commons/greek-nt-clauses with MACULA Greek's glosses, or
// DATA/hebrew/<BOOK>/<CCC>.json from tools/build_hebrew.py without the network); NT books sort after the Tanakh's.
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
  const { hebrew, sourceLang, BOOK_ORDER, maculaFile, maculaGreekFile, maculaGreekGlosses } = await import("../src/lib/config.js?greek");
  assert.equal(maculaGreekFile("EPH"), "Nestle1904/lowfat/10-ephesians.xml");
  assert.equal(maculaGreekFile("GEN"), null);
  assert.deepEqual(maculaGreekGlosses('<w ref="EPH 1:1!1" gloss="Paul" xml:id="n49001001001">Παῦλος</w><w xml:id="n49001001002" gloss="an &amp; apostle">'),
    { "49001001001": "Paul", "49001001002": "an & apostle" });
  assert.equal(sourceLang("EPH"), "grc");
  assert.equal(sourceLang("GEN"), "hbo");
  assert.ok(BOOK_ORDER.indexOf("MAL") < BOOK_ORDER.indexOf("MAT"));
  assert.equal(maculaFile("MAT", 1), null);
  const got = await hebrew("EPH", 1);
  assert.equal(got.lang, "grc");
  assert.equal(got.verses[1][0].words[0].surface, "Παῦλος");
});
