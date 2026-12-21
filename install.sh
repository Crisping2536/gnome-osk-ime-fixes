#!/usr/bin/env bash
set -euo pipefail

UUID="osk-stable-height@local"
SRC_DIR="$(cd "$(dirname "$0")" && pwd)/extensions/$UUID"
DEST_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$UUID"

mkdir -p "$DEST_DIR"
cp -f "$SRC_DIR/metadata.json" "$SRC_DIR/extension.js" "$SRC_DIR/stylesheet.css" "$DEST_DIR/"

if gnome-extensions enable "$UUID" 2>/dev/null; then
  echo "Enabled $UUID."
else
  CUR=$(gsettings get org.gnome.shell enabled-extensions)
  NEW=$(python3 - "$CUR" "$UUID" << 'PY'
import ast, sys
arr = list(ast.literal_eval(sys.argv[1].strip()))
if sys.argv[2] not in arr:
    arr.append(sys.argv[2])
print(str(arr))
PY
)
  gsettings set org.gnome.shell enabled-extensions "$NEW"
  echo "Pre-enabled $UUID in gsettings. Log out and log back in (Wayland) to activate."
fi
