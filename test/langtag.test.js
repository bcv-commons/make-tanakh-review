// The official language tag explained for the reviewers (src/lib/langtag.js; FORMAT.md section 11).
import { test } from "node:test";
import assert from "node:assert/strict";
import { tagParts, tagTitle } from "../src/lib/langtag.js";

test("a tag's parts: language, country, subdivision, private use; the repo's name where the language is not known", () => {
  assert.deepEqual(tagParts("gsw-CH-u-sd-chbe").map((p) => p.code), ["gsw", "CH", "chbe"]);
  assert.match(tagParts("gsw-CH-u-sd-chbe")[2].what, /ISO 3166-2 CH-BE/);
  assert.deepEqual(tagParts("bar-DE-u-sd-deby-x-opf").map((p) => p.code), ["bar", "DE", "deby", "x-opf"]);
  assert.match(tagParts("pfl-DE-x-kurpf")[2].what, /private use/);
  assert.deepEqual(tagParts("de-CH-1996").map((p) => p.code), ["de", "CH", "1996"]);
  assert.match(tagParts("zzq", "Some Language")[0].what, /Some Language/);
  assert.equal(tagParts("bcc", "Southern Balochi")[0].code, "bcc");                 // not rewritten to the macrolanguage
  assert.deepEqual(tagParts("not a tag!"), []);
  assert.match(tagTitle("da"), /^Official language tag \(BCP 47\): da\nda: language: Danish$/);
});
