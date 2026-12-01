#!/usr/bin/env bash
# Every tracked text file is checked out with LF, on Windows too (.gitattributes: `* text=auto
# eol=lf`), so a build there reads the bytes Linux and macOS read: the browser extension the
# Windows app carries has the release's build id, and the bundled third-party data stays byte for
# byte as published. The exceptions are what .gitattributes marks `eol=crlf` (Windows batch files)
# and the `-text` files, kept as committed: one of those is flagged only when it is checked out
# with CRLF that its commit does not have.
# Two things fail the check, and it prints the fix for each: a checkout that keeps CRLF copies
# written before (Git does not rewrite a file it considers unchanged, so a Windows clone made with
# core.autocrlf on before .gitattributes asked for LF keeps them), and a text file committed with
# CRLF, which Git's own commits do not make (a tool that writes objects directly can).
# CI runs this on the Windows runner, where Git checks out with core.autocrlf on; make check runs
# it first, before the formatters and tests that would misread such a checkout.
# Usage: scripts/check-line-endings.sh
set -euo pipefail
cd "$(dirname "$0")/.."
# `git ls-files --eol`: "<index eol> <work tree eol> <attributes>" TAB "<path>", e.g.
# "i/lf    w/crlf  attr/text=auto eol=lf	README.md". Each file found comes out tagged: `stale`
# (checked out with CRLF its commit does not have), `stale-text` (the same, for a -text file) or
# `committed` (a text file committed with CRLF).
found=$(git ls-files --eol | awk -F'\t' '
  { split($1, f, / +/); i = substr(f[1], 3); w = substr(f[2], 3) }
  $1 ~ /eol=crlf/ { next }
  $1 ~ /attr\/-text/ { if (w ~ /^(crlf|mixed)$/ && i != w) print "stale-text\t" $2; next }
  i ~ /^(crlf|mixed)$/ { print "committed\t" $2; next }
  w ~ /^(crlf|mixed)$/ { print "stale\t" $2 }')
# The paths with one of the tags given (a regular expression), in Git's order.
tagged() { awk -F'\t' -v tags="^($1)\$" '$1 ~ tags { print $2 }' <<<"$found"; }
# The first 20 paths of a list, each after the prefix given.
first() { awk -v prefix="$2" 'NR <= 20 { print prefix $0 }' <<<"$1"; }
stale=$(tagged 'stale|stale-text')
stale_text=$(tagged 'stale-text')
committed=$(tagged 'committed')
if [ -n "$stale" ]; then
  echo "check-line-endings: checked out with CRLF that the commit does not have:"
  first "$stale" ""
  echo "check-line-endings: $(wc -l <<<"$stale") file(s) in all"
  echo "Git keeps these copies: it does not rewrite a file it considers unchanged. Check every file"
  echo "out again once; this discards uncommitted changes, so commit or stash your own first, and"
  echo "only yours (git stash push -- <your files>):"
  echo "  git rm -r -q --cached :/ && git reset -q --hard"
  if [ -n "$stale_text" ]; then
    echo "Keep these files, which stay byte for byte as committed (-text), out of that commit or"
    echo "stash: their CRLF copies are what is wrong, and 'git add --renormalize' would stage them too."
    first "$stale_text" "  "
  fi
fi
if [ -n "$committed" ]; then
  echo "check-line-endings: committed with CRLF, though .gitattributes asks for LF:"
  first "$committed" ""
  echo "check-line-endings: $(wc -l <<<"$committed") file(s) in all"
  echo "Commit them again with LF (after the fix above, if there is one), then run this check again:"
  echo "  git add --renormalize -- <file>... && git commit"
fi
if [ -n "$stale$committed" ]; then
  exit 1
fi
echo "check-line-endings: OK"
