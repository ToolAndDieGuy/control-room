#!/bin/sh
# Builds a throwaway Home Assistant config for the end-to-end run and starts Home Assistant on 127.0.0.1:8123.
#   sh dev/e2e/prepare.sh <venv with homeassistant> <work dir> [mushroom.js]
# The integration is linked in (edits show after a restart); the example card library is copied into
# /config/control_room/libraries; a fake card pack (and Mushroom, if given) go into /config/www/community.
set -e
VENV="$1"; WORK="$2"; MUSHROOM="$3"
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
CONF="$WORK/config"
pkill -f "$VENV/bin/hass -c $CONF" 2>/dev/null && sleep 3 || true
rm -rf "$CONF" "$WORK/tokens.json"
mkdir -p "$CONF/custom_components" "$CONF/www/community/fake-pack" "$CONF/control_room/libraries"
ln -s "$REPO/custom_components/control_room" "$CONF/custom_components/control_room"
cp -r "$REPO/dev/e2e/cr_test_devices" "$CONF/custom_components/cr_test_devices"
cp -r "$REPO/dev/e2e/cr_test_home" "$CONF/custom_components/cr_test_home"
python3 "$REPO/dev/e2e/house.py" "$CONF"
cp -r "$REPO/examples/library-template" "$CONF/control_room/libraries/my-cards"
cat > "$CONF/www/community/fake-pack/fake-pack.js" <<'EOF'
class FakePackCard extends HTMLElement {
  setConfig(config) { this._config = config; }
  set hass(hass) { this.innerHTML = `<ha-card style="padding:12px">Fake pack card: ${Object.keys(hass.states).length} entities</ha-card>`; }
  getCardSize() { return 1; }
  static getStubConfig() { return {}; }
}
customElements.define("fake-pack-card", FakePackCard);
window.customCards = window.customCards || [];
window.customCards.push({ type: "fake-pack-card", name: "Fake pack card", description: "A card pack stand-in" });
EOF
if [ -n "$MUSHROOM" ] && [ -f "$MUSHROOM" ]; then
  mkdir -p "$CONF/www/community/lovelace-mushroom"
  cp "$MUSHROOM" "$CONF/www/community/lovelace-mushroom/mushroom.js"
fi
cat > "$CONF/configuration.yaml" <<'EOF'
homeassistant:
  name: Control Room Test
  latitude: 42.53
  longitude: -85.43
  elevation: 270
  unit_system: us_customary
  time_zone: America/Detroit
  currency: USD
  country: US
  internal_url: http://127.0.0.1:8123
frontend:
config:
recorder:
  purge_keep_days: 10
  commit_interval: 1
history:
logbook:
sun:
logger:
  default: warning
  logs:
    custom_components.control_room: debug
EOF
python3 "$REPO/dev/e2e/fixture.py" >> "$CONF/configuration.yaml"
nohup "$VENV/bin/hass" -c "$CONF" > "$WORK/hass.log" 2>&1 &
for i in $(seq 1 90); do
  sleep 2
  code=$(curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:8123/api/onboarding 2>/dev/null || true)
  [ "$code" = "200" ] && break
done
[ "$code" = "200" ] || { echo "Home Assistant didn't answer; see $WORK/hass.log"; tail -30 "$WORK/hass.log"; exit 1; }
echo "Home Assistant is up ($CONF)"
