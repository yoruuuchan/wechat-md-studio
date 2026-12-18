#!/usr/bin/env bash
# Stage a script onto the Reed host (default: sg2gb) with byte-exact LF endings.
#
#   wsl -e bash scripts/stage-to-server.sh <windows-or-wsl-path> [remote-path]
#   DEPLOY_HOST=sg2gb wsl -e bash scripts/stage-to-server.sh <path> [remote-path]
#
# Run it *inside* WSL (as above). Reading through WSL's /mnt keeps the bytes
# exactly as written; piping from PowerShell rewrites the final newline as CRLF
# and bash then fails on the last line with `$'\r': command not found`.
set -euo pipefail

SRC="$1"
REMOTE_PATH="${2:-/tmp/staged.sh}"
DEPLOY_HOST="${DEPLOY_HOST:-sg2gb}"

# Accept a Windows path (E:\a\b) and translate it to /mnt/e/a/b.
case "$SRC" in
  [A-Za-z]:\\*)
    drive=$(printf '%s' "${SRC%%:*}" | tr 'A-Z' 'a-z')
    rest="${SRC#*:}"
    rest="${rest//\\//}"
    SRC="/mnt/$drive$rest"
    ;;
esac

if [ ! -f "$SRC" ]; then
  echo "no such file: $SRC" >&2
  exit 1
fi

echo "staging $SRC -> $DEPLOY_HOST:$REMOTE_PATH"
cat "$SRC" | ssh -o ConnectTimeout=20 -o BatchMode=yes "$DEPLOY_HOST" "cat > $REMOTE_PATH && chmod +x $REMOTE_PATH"
ssh -o ConnectTimeout=20 -o BatchMode=yes "$DEPLOY_HOST" "printf '  remote: %s lines, %s CR\n' \"\$(wc -l < $REMOTE_PATH)\" \"\$(tr -cd '\r' < $REMOTE_PATH | wc -c)\""
