#!/usr/bin/env bash
# Makes the server's .env: the real address, new random passwords and the n8n token. Run once, in the project folder:
#   bash deploy/make-env.sh
# Email stays off, and the mailbox password stays empty, until you fill them in (docs/EMAIL_SETUP.md).
set -euo pipefail
url="${1:-https://endorsement.shareindiainsurance.com}"
if [ -e .env ]; then echo ".env already exists, so nothing was changed. New passwords would lock the portal out of its database."; exit 1; fi
umask 077
# The first free port from the given one on, so that nothing already running on this server is disturbed
busy() { if command -v ss >/dev/null 2>&1; then ss -ltnH | awk '{print $4}' | grep -E "[:.]$1\$" >/dev/null; else (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; fi; }
free_port() { local p=$1; while busy "$p"; do p=$((p + 1)); done; echo "$p"; }
web=$(free_port 3000); n8n=$(free_port 5678)
secret() { openssl rand -hex 32; }
owner=$(secret); app=$(secret); token=$(secret)
# Docker Compose sets the database addresses and STORAGE_DIR itself; demo logins are not for a server
sed -E -e '/^(DATABASE_URL|MIGRATION_DATABASE_URL|STORAGE_DIR|SEED_PASSWORD)=/d' \
  -e "s|^APP_URL=.*|APP_URL=$url|" -e "s|^AUTOMATION_TOKEN=.*|AUTOMATION_TOKEN=$token|" -e 's|^MAIL_MODE=.*|MAIL_MODE=off|' .env.example > .env.new
printf '\n# --- Docker database (do not change after the first start) ---\nPOSTGRES_PASSWORD=%s\nAPP_DB_PASSWORD=%s\n' "$owner" "$app" >> .env.new
printf '\n# --- Ports on this server (only reachable from the server itself) ---\nWEB_PORT=%s\nN8N_PORT=%s\n' "$web" "$n8n" >> .env.new
mv .env.new .env
echo "Made .env for $url. The secrets are only in that file. Ports: portal $web, n8n $n8n."
