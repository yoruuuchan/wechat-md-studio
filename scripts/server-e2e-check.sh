#!/usr/bin/env bash
# End-to-end proof of the objective's image criterion:
#   upload an image -> public /api/img/<key> -> 302 -> 200 image/png
# Prints the public result and cleans up after itself.
set -euo pipefail

APP="http://127.0.0.1:3100"
PUBLIC="https://wechat.yoru-and-akari.dev"
ENV_FILE=/opt/mopai/app/.env

ACCESS_KEY=$(sudo grep '^ACCESS_KEY=' "$ENV_FILE" | cut -d= -f2-)

JAR=$(mktemp)
trap 'rm -f "$JAR"' EXIT

echo "== login =="
curl -4 -sS -m 15 -c "$JAR" -X POST -H 'Content-Type: application/json' \
  -d "{\"json\":{\"accessKey\":\"$ACCESS_KEY\"}}" "$APP/api/trpc/auth.login" | head -c 80; echo

echo "== upload =="
PNG='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
RESP=$(curl -4 -sS -m 30 -b "$JAR" -X POST -H 'Content-Type: application/json' \
  -d "{\"json\":{\"name\":\"final-check.png\",\"contentBase64\":\"$PNG\",\"contentType\":\"image/png\"}}" \
  "$APP/api/trpc/storage.upload")
KEY=$(printf '%s' "$RESP" | python3 -c 'import sys,json; print(json.load(sys.stdin)["result"]["data"]["json"]["key"])')
[[ "$KEY" == *-mopai-1-* ]] || { echo "owner upload failed"; exit 1; }

echo "== public fetch of the address that lands in copied HTML =="
echo "  $PUBLIC/api/img/$KEY"
CODE=$(curl -4 -sS -m 25 -o /dev/null -w '%{http_code}' "$PUBLIC/api/img/$KEY")
FINAL=$(curl -4 -sS -m 25 -L -o /dev/null -w '%{http_code} %{content_type} %{size_download}B' "$PUBLIC/api/img/$KEY")
echo "  first response : $CODE (expect 302)"
echo "  after redirect : $FINAL (expect 200 image/png 70B)"

echo "== cleanup =="
# The normal deletion path removes the ledger row only after the host confirms
# deletion. Never drop a row by hand if the storage API is unavailable.
curl -4 -sS -m 30 -b "$JAR" -X POST -H 'Content-Type: application/json' \
  -d "{\"json\":{\"key\":\"$KEY\"}}" "$APP/api/trpc/storage.remove" \
  | python3 -c 'import sys,json; assert json.load(sys.stdin)["result"]["data"]["json"]["ok"] is True'
# /api/img always redirects, even after deletion. Follow it to check the object.
AFTER=$(curl -4 -sS -L -m 20 -o /dev/null -w '%{http_code}' "$PUBLIC/api/img/$KEY")
echo "  after delete -> $AFTER (expect 404)"
[[ "$CODE" == 302 && "$FINAL" == "200 image/png "* && "$AFTER" == 404 ]]
