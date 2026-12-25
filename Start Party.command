#!/bin/zsh -l
# Double-click this file to start the party. Close the window to stop it.
cd "$(dirname "$0")" || exit 1
[ -d node_modules ] || npm install
npm start
