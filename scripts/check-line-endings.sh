#!/usr/bin/env bash
# Every tracked text file is checked out with LF, on Windows too (.gitattributes: `* text=auto
# eol=lf`), so a build there reads the bytes Linux and macOS read: the browser extension the
# Windows app carries has the release's build id, and the bundled third-party data stays byte for
# byte as published. The exceptions are what .gitattributes marks `-text` (kept as committed) or
# `eol=crlf` (Windows batch files). CI runs this on the Windows runner, where Git checks out with
# core.autocrlf on; elsewhere it passes trivially.
# Usage: scripts/check-line-endings.sh
set -euo pipefail
cd "$(dirname "$0")/.."
# `git ls-files --eol`: "<index eol> <work tree eol> <attributes>" TAB "<path>".
bad=$(git ls-files --eol | awk -F'\t' '
  $1 ~ /w\/(crlf|mixed)/ && $1 !~ /attr\/-text/ && $1 !~ /eol=crlf/ { print $2 }')
if [ -n "$bad" ]; then
  echo "check-line-endings: checked out with CRLF, though .gitattributes asks for LF:"
  sed -n '1,20p' <<<"$bad"
  echo "check-line-endings: $(wc -l <<<"$bad") file(s) in all"
  exit 1
fi
echo "check-line-endings: OK"
