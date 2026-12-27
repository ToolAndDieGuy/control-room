#!/bin/sh
# Control Room's tests.
#   sh dev/test.sh            architecture check, JS unit tests, Python tests (Home Assistant's own pytest package)
#   sh dev/test.sh e2e        the above, then a real Home Assistant driven in headless Chrome (needs Python Playwright
#                             and Chrome; MUSHROOM=/path/to/mushroom.js adds the real Mushroom pack)
# CR_VENV: a Python 3.14 virtualenv with homeassistant and pytest-homeassistant of the same version.
set -e
cd "$(dirname "$0")/.."
VENV="${CR_VENV:-$(pwd)/../ha-test/venv314}"
echo "== architecture"
node dev/check-boundaries.mjs
echo "== JS unit tests"
node --test dev/tests/js/*.test.mjs
echo "== Python tests ($VENV)"
(cd dev/tests/backend && "$VENV/bin/python" -m pytest -q -p no:cacheprovider)
if [ "$1" = "e2e" ]; then
  WORK="${CR_E2E_WORK:-/tmp/control-room-e2e}"
  mkdir -p "$WORK"
  echo "== end to end ($WORK)"
  for part in e2e pack; do
    sh dev/e2e/prepare.sh "$VENV" "$WORK" "$MUSHROOM"
    mkdir -p "$WORK/shots"
    CR_E2E_WORK="$WORK" python3 "dev/e2e/$part.py"
  done
  pkill -f "$VENV/bin/hass -c $WORK/config" || true
fi
