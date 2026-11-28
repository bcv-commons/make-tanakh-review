// The official language tag (BCP 47, `.tanakh/language.json` `bcp47`; FORMAT.md section 11), shown to every reviewer beside the
// repository's short name, and explained part by part: the language, the country, an ISO 3166-2 subdivision (`-u-sd-`),
// registered variants, and private use (`-x-`, our place tag where no official code exists).
const names = (type) => { try { return new Intl.DisplayNames(["en"], { type }); } catch { return null; } };
const LANG = names("language"), REGION = names("region"), SCRIPT = names("script");
const nameOf = (dn, code) => { try { const n = dn && dn.of(code); return n && n !== code ? n : null; } catch { return null; } };

// [{ code, what }] for a valid tag, in the tag's order; [] when the tag cannot be read
export function tagParts(tag, name = null) {
  let loc;
  try { loc = new Intl.Locale(tag); } catch { return []; }
  const out = [], lower = tag.toLowerCase(), language = lower.split("-")[0];   // as written (Intl's reading maps bcc to bal)
  out.push({ code: language, what: `language: ${nameOf(LANG, language) || name || "ISO 639"}` });
  if (loc.script) out.push({ code: loc.script, what: `script: ${nameOf(SCRIPT, loc.script) || "ISO 15924"}` });
  if (loc.region) out.push({ code: loc.region, what: `country: ${nameOf(REGION, loc.region) || "ISO 3166"}` });
  const head = lower.split(/-[a-wyz0-9]-|-x-/)[0].split("-");
  for (const v of head.slice(1).filter((s) => /^([a-z0-9]{5,8}|\d[a-z0-9]{3})$/.test(s))) out.push({ code: v, what: "variant (IANA registered)" });
  const sd = /-u-(?:[a-z0-9]{2,8}-)*?sd-([a-z0-9]{3,8})/.exec(lower);
  if (sd) out.push({ code: sd[1], what: `subdivision: ISO 3166-2 ${sd[1].slice(0, 2).toUpperCase()}-${sd[1].slice(2).toUpperCase()}` });
  const x = /(?:^|-)x-(.+)$/.exec(lower);
  if (x) out.push({ code: `x-${x[1]}`, what: "private use: our place tag, no official code exists" });
  return out;
}

// one line for a tooltip: "gsw-CH-u-sd-chbe: gsw language: Swiss German; CH country: Switzerland; ..."
export const tagTitle = (tag, name = null) => `Official language tag (BCP 47): ${tag}\n` + tagParts(tag, name).map((p) => `${p.code}: ${p.what}`).join("\n");
