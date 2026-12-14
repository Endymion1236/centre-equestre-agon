#!/bin/bash
set -euo pipefail
test "${NEXT_PUBLIC_FIREBASE_PROJECT_ID:-}" = demo-club-assistant
test "${FIRESTORE_EMULATOR_HOST:-}" = 127.0.0.1:18080
test "${FIREBASE_AUTH_EMULATOR_HOST:-}" = 127.0.0.1:19099
for testfile in "$@"; do
  curl -fsS -X DELETE http://127.0.0.1:18080/emulator/v1/projects/demo-club-assistant/databases/'(default)'/documents >/dev/null
  curl -fsS -X DELETE http://127.0.0.1:19099/emulator/v1/projects/demo-club-assistant/accounts >/dev/null
  node --import tsx --test "$testfile"
done
