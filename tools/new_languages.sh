#!/bin/sh
# Create language repositories in the global-tanakh organisation: for each name, the public repo (empty), its topics and the
# branch rules "main and approved" (tools/ruleset.json). Safe to run again: whatever exists is left as it is. Run by the user
# (gh signed in as an organisation owner); nothing here pushes content: the publisher (a make-tanakh work copy) writes the
# first main and approved, copying template/ at a pinned commit (FORMAT.md section 11; .tanakh/template.json).
#   sh tools/new_languages.sh dan pfl bar-wien ...
# A name is the ISO 639-3 code, or the code and a dialect's place tag (gsw-be). The App is installed on all of the org's
# repositories, so a new repo is in the editor as soon as it has the topic and a main branch. Organisation admins and the App
# skip the rules, so the publisher's first push may come before or after this.
# Some minutes after the publisher's first push: sh tools/check_workflow.sh <the same names> (GitHub may not start the format
# check in a new repository by itself).
set -e
ORG=${ORG:-global-tanakh}; RULES=$(cd "$(dirname "$0")" && pwd)/ruleset.json
[ $# -gt 0 ] || { echo "usage: sh tools/new_languages.sh <code>[-<variety>] ..." >&2; exit 1; }
for L in "$@"; do
  echo "$L" | grep -Eq '^[a-z]{3}(-[a-z0-9]{2,8})?$' || { echo "$L: <code> or <code>-<variety> (gsw-be)" >&2; exit 1; }
done
for L in "$@"; do
  R=$ORG/$L; ISO=${L%%-*}
  if gh api "repos/$R" --silent 2>/dev/null; then echo "$R: exists"
  else gh repo create "$R" --public --description "Tanakh drafts, clause by clause (CC0)" >/dev/null; echo "$R: created"; fi
  gh api -X PUT "repos/$R/topics" -f 'names[]=global-tanakh' -f 'names[]=tanakh' -f "names[]=$ISO" >/dev/null
  if [ -n "$(gh api "repos/$R/rulesets" --jq '.[] | select(.name == "main and approved") | .id')" ]; then echo "$R: rules in place"
  else gh api -X POST "repos/$R/rulesets" --input "$RULES" --silent; echo "$R: rules set"; fi
done
