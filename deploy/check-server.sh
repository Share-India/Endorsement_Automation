#!/usr/bin/env bash
# Looks at the server before the portal is installed. It only reads; it changes, starts and stops nothing.
#   bash deploy/check-server.sh
domain="${1:-endorsement.shareindiainsurance.com}"; bad=0
ok() { echo "  OK     $1"; }; warn() { echo "  CHECK  $1"; }; stop() { echo "  STOP   $1"; bad=1; }
have() { command -v "$1" >/dev/null 2>&1; }
echo "Web server (your other app uses it, so it stays as it is)"
s=""; [ "$(id -u)" = 0 ] || s="sudo"
for p in 80 443; do
  who=$($s ss -ltnpH "sport = :$p" 2>/dev/null | grep -o '"[^"]*"' | sort -u | tr -d '"' | tr '\n' ' ')
  case "$who" in
    *nginx*) ok "port $p: nginx" ;;
    *docker*) stop "port $p is held by a Docker container. The portal must be added to that container's web server; do not install another nginx." ;;
    "") warn "port $p: nothing is listening" ;;
    *) stop "port $p is held by: $who. The portal must be added to that web server; do not install nginx." ;;
  esac
done
if have nginx; then ok "$(nginx -v 2>&1)"; else warn "the nginx command was not found"; fi
if have certbot; then ok "certbot is installed"; else warn "certbot is not installed"; fi
echo "Docker"
if have docker; then ok "$(docker --version)"; else warn "Docker is not installed"; fi
if have docker && docker compose version >/dev/null 2>&1; then ok "$(docker compose version)"; elif have docker; then warn "the docker compose plugin is missing, or your user may not use Docker yet"; fi
if docker ps >/dev/null 2>&1; then docker ps --format '         running: {{.Names}}  {{.Ports}}'; fi
echo "Space"
mem=$(awk '/MemTotal/{print int($2/1024)}' /proc/meminfo); free=$(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo); swap=$(awk '/SwapFree/{print int($2/1024)}' /proc/meminfo); disk=$(df -Pm . | awk 'NR==2{print int($4/1024)}')
echo "         memory ${mem} MB, available ${free} MB, free swap ${swap} MB, free disk ${disk} GB"
if [ $((free + swap)) -lt 3000 ]; then stop "less than 3 GB of available memory plus swap. Building could make your other app slow or stop it. Add swap first (docs/DEPLOYMENT.md)."; else ok "enough memory to build"; fi
if [ "$free" -lt 1500 ]; then warn "less than 1.5 GB of available memory. Leave n8n out, or use a larger instance."; fi
if [ "$disk" -lt 10 ]; then stop "less than 10 GB of free disk"; else ok "enough disk"; fi
echo "Network"
ip=$(curl -4 -s -m 8 https://checkip.amazonaws.com || true); dns=$(getent ahostsv4 "$domain" | awk 'NR==1{print $1}')
echo "         this server: ${ip:-unknown}, $domain: ${dns:-no address}"
if [ -n "$dns" ] && [ "$dns" = "$ip" ]; then ok "the domain points here"; else stop "the domain does not point to this server yet (Cloudflare, DNS only)"; fi
for p in 465 993; do if timeout 8 bash -c "</dev/tcp/mail.shareindia.co.in/$p" 2>/dev/null; then ok "mail server port $p can be reached"; else warn "mail server port $p cannot be reached"; fi; done
echo; if [ "$bad" = 0 ]; then echo "Ready. Nothing was changed."; else echo "Solve the lines marked STOP first. Nothing was changed."; exit 1; fi
