#!/usr/bin/env bash
# Every tracked text file is checked out with LF, on Windows too (.gitattributes: `* text=auto
# eol=lf`), so a build there reads the bytes Linux and macOS read: the browser extension the
# Windows app carries has the release's build id, and the bundled third-party data stays byte for
# byte as published. The exceptions are what .gitattributes marks `eol=crlf` (Windows batch files)
# and `-text` (kept as committed: a `-text` file passes only when its checkout has the line endings
# of the committed file). CI runs this on the Windows runner, where Git checks out with
# core.autocrlf on; elsewhere it passes trivially.
# Usage: scripts/check-line-endings.sh
set -euo pipefail
cd "$(dirname "$0")/.."
# `git ls-files --eol`: "<index eol> <work tree eol> <attributes>" TAB "<path>", e.g.
# "i/lf    w/crlf  attr/text=auto eol=lf	README.md".
bad=$(git ls-files --eol | awk -F'\t' '
  { split($1, f, / +/); i = substr(f[1], 3); w = substr(f[2], 3) }
  w ~ /^(crlf|mixed)$/ && $1 !~ /eol=crlf/ && !($1 ~ /attr\/-text/ && i == w) { print $2 }')
if [ -n "$bad" ]; then
  echo "check-line-endings: checked out with CRLF that .gitattributes does not ask for:"
  sed -n '1,20p' <<<"$bad"
  echo "check-line-endings: $(wc -l <<<"$bad") file(s) in all"
  echo "A clone made with core.autocrlf on before .gitattributes asked for LF keeps the CRLF copies"
  echo "Git wrote then. Check every file out again once; this discards uncommitted changes, so commit"
  echo "or stash them first:"
  echo "  git rm -r -q --cached . && git reset -q --hard"
  echo "Not 'git add --renormalize .': in such a clone it would commit CRLF into the -text files."
  exit 1
fi
echo "check-line-endings: OK"
