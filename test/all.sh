#!/bin/sh
# Runs the browser checks, five at a time. Each one has its own server and port.
# sh test/all.sh                          everything
# sh test/all.sh "e2e wordle" "crowd race"  just these
cd "$(dirname "$0")/.." || exit 1
if [ $# -eq 0 ]; then
  set -- "e2e race" "e2e impostor" "crowd race" "crowd impostor" "e2e wordle" "e2e charades" "crowd wordle" "crowd charades" "e2e sketch" "crowd sketch" "e2e trivia" "crowd trivia" "e2e snow" "e2e duel" "e2e tug" "crowd snow" "crowd duel" "crowd tug" "e2e slice" "crowd slice" "e2e flick" "crowd flick"
fi
printf '%s\n' "$@" | xargs -P 5 -L 1 sh -c '
  start=$(date +%s); out=$(node "test/$0.mjs" "$1" 2>&1); code=$?
  echo "[$0 $1] exit $code after $(( $(date +%s) - start ))s
$(echo "$out" | tail -14)"
  exit $code'
