#!/usr/bin/env bash
# Adds the portal's site to the nginx that already runs on this server. Other sites keep running:
# the new site is tested first, taken out again if the test fails, and nginx is only reloaded, never restarted.
#   sudo bash deploy/install-nginx.sh
set -euo pipefail
cd "$(dirname "$0")/.."; dir="${NGINX_DIR:-/etc/nginx}"; to="$dir/conf.d/endorsement.conf"
if [ "$(id -u)" != 0 ] && [ -z "${NGINX_DIR:-}" ]; then echo "Run it with sudo."; exit 1; fi
[ -f .env ] || { echo "Run 'bash deploy/make-env.sh' first."; exit 1; }
port=$(sed -n 's/^WEB_PORT=\([0-9]\{1,5\}\)[[:space:]]*$/\1/p' .env | tail -1); port="${port:-3000}"
command -v nginx >/dev/null || { echo "nginx is not installed on this server. Nothing was changed."; exit 1; }
nginx -t 2>/dev/null || { echo "The present nginx settings already have an error (run: nginx -t). Nothing was changed."; exit 1; }
if [ -e "$to" ]; then echo "$to exists already, so it was left alone. It may hold the HTTPS settings made by certbot."; exit 1; fi
mkdir -p "$dir/conf.d"; sed "s/127\.0\.0\.1:3000/127.0.0.1:$port/g" deploy/nginx.conf > "$to"
undo() { rm -f "$to"; echo "$1 The new file was removed again; your other sites are untouched."; exit 1; }
nginx -t || undo "nginx did not accept the new site."
nginx -T 2>/dev/null | grep "configuration file .*endorsement.conf" >/dev/null || undo "This nginx does not read $dir/conf.d."
if command -v systemctl >/dev/null && systemctl is-active --quiet nginx; then systemctl reload nginx; else nginx -s reload; fi
echo "Added. The portal's site leads to port $port. Next: sudo certbot --nginx --redirect -d endorsement.shareindiainsurance.com"
