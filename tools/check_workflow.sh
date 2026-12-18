#!/bin/sh
# Does the format check (validate.yml) really start in these language repositories? After the first push to a new repository
# GitHub may list the workflow as active and still start no run for pushes or pull requests (seen 2026-11-28 to 2026-12-18 in
# dan, pfl and 14 more; cause unknown), so a pull request waits for "format" forever. A run started by hand (workflow_dispatch)
# does not count. What helps: a commit that touches the workflow file, by pull request.
#   sh tools/check_workflow.sh dan pfl ...          report only
#   sh tools/check_workflow.sh --open dan pfl ...   also open that pull request (branch ci/register-validate) where it is needed
# Run it some minutes after the publisher's first push (a run takes a moment to appear). Exit 1 when a repository still has no
# run. Safe to run again. Run by the user, who merges the pull requests; --open pushes over SSH (GIT_BASE).
set -e
ORG=${ORG:-global-tanakh}; GIT_BASE=${GIT_BASE:-git@github.com:$ORG}; FILE=.github/workflows/validate.yml; BRANCH=ci/register-validate; OPEN=
if [ "$1" = "--open" ]; then OPEN=1; shift; fi
[ $# -gt 0 ] || { echo "usage: sh tools/check_workflow.sh [--open] <repo> ..." >&2; exit 2; }
for L in "$@"; do
  echo "$L" | grep -Eq '^[a-z]{3}(-[a-z0-9]{2,8})?$' || { echo "$L: not a repository name (dan, gsw-be)" >&2; exit 2; }
done
status=0
runs() { gh api "repos/$1/actions/workflows/validate.yml/runs?event=$2&per_page=1" --jq .total_count; }
for L in "$@"; do
  R=$ORG/$L
  gh api "repos/$R/git/ref/heads/main" --silent 2>/dev/null || { echo "$L: no main branch yet (or no such repository)"; status=1; continue; }
  gh api "repos/$R/contents/$FILE?ref=main" --silent 2>/dev/null || { echo "$L: no $FILE on main"; status=1; continue; }
  push=$(runs "$R" push); pr=$(runs "$R" pull_request)
  if [ "$push" -gt 0 ]; then echo "$L: ok ($push push, $pr pull request runs)"; continue; fi
  url=$(gh pr list -R "$R" --head "$BRANCH" --state open --json url --jq '.[0].url // ""')
  if [ -n "$url" ]; then echo "$L: no push run yet; merge $url"; status=1; continue; fi
  if [ "$pr" -gt 0 ]; then echo "$L: ok for pull requests ($pr runs), no push run yet"; continue; fi
  status=1
  if [ -z "$OPEN" ]; then echo "$L: the format check has never started (--open makes the pull request)"; continue; fi
  # through git, not the API: a gh login usually lacks the `workflow` scope that changing this file takes there
  tmp=$(mktemp -d)
  git clone -q --depth 1 --branch main "$GIT_BASE/$L.git" "$tmp/r"
  awk -v d="$(date +%Y-%m-%d)" '/^name:/ && !n { print "# (Touched " d " so that GitHub starts this workflow for pull requests and pushes: tools/check_workflow.sh.)"; n = 1 } { print }' \
    "$tmp/r/$FILE" > "$tmp/new"
  cat "$tmp/new" > "$tmp/r/$FILE"
  git -C "$tmp/r" switch -q -c "$BRANCH"
  git -C "$tmp/r" commit -q -m "Register the validate workflow for pull requests and pushes" -- "$FILE"
  # a branch left from an earlier try is used as it is
  [ -n "$(git -C "$tmp/r" ls-remote origin "refs/heads/$BRANCH")" ] || git -C "$tmp/r" push -q origin "$BRANCH"
  rm -rf "$tmp"
  echo "$L: opened $(gh pr create -R "$R" --base main --head "$BRANCH" --title "Register the validate workflow for pull requests and pushes" \
    --body "One comment line in $FILE, so that GitHub starts the format check here: it had started no run after the first push (make-tanakh-review tools/check_workflow.sh).")"
done
exit $status
