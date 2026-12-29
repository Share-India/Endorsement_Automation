# Deployment

Address: **https://endorsement.shareindiainsurance.com**. You need a Linux server with Docker, nginx and certbot, about 2 GB of memory (4 GB with n8n),
and outgoing access to the mail server (ports 465 and 993). Nothing has to be installed on an office computer.

> The app was built from a clean copy of these files, and the Docker files were checked for correct syntax, but the containers
> themselves have not been built or started yet. Do not let clients in until the checklist at the end is done.

## 0. DNS

The domain is managed at Cloudflare. Under DNS, Records, add: type `A`, name `endorsement`, content = the server's public IP address,
proxy status **DNS only** (grey cloud). With the orange cloud, nginx sees Cloudflare instead of the visitor, and all visitors share one sign-in limit.
`nslookup endorsement.shareindiainsurance.com 1.1.1.1` must show the server's address before step 3. Ports 80 and 443 must be open.

## 1. Clone on the server

The repository is public, so no key is needed:

```
git clone https://github.com/Share-India/Endorsement_Automation.git endorsement-portal
cd endorsement-portal
bash deploy/check-server.sh
bash deploy/make-env.sh
```

Never commit `.env`, client documents or insurers' own files: everybody can read this repository. `.gitignore` keeps `.env`, `.devdb` and `storage` out.
Run `make-env.sh` while your other apps are running, so it sees which ports they use.

The last command makes `.env` on the server with the portal's address, random database passwords and the n8n token. Email is off until you set it up
([EMAIL_SETUP.md](EMAIL_SETUP.md)). Keep a copy of `.env` in a password manager, and never change the two database passwords after the first start.

### A server that already runs another app (AWS Lightsail)

- Take a **snapshot** of the instance first (Lightsail, Snapshots).
- Use the address the instance has now. Attaching a new static IP changes the public address, so every domain that already points here would need updating.
- Lightsail firewall: keep every rule that is there now. Add only 80 and 443 if they are missing. Do **not** open the portal's 3000 or n8n's 5678.
- The portal takes free ports by itself (`WEB_PORT` and `N8N_PORT` in `.env`), has its own database container, and limits its own memory.
- `bash deploy/check-server.sh` looks for problems and changes nothing. Solve every STOP line first.
- Never use `docker system prune`, `docker compose down -v`, or `systemctl restart` for nginx or Docker here. If Docker is already installed, do not install it again.

Too little memory? Add 4 GB of swap once (only if `swapon --show` prints nothing):

```
sudo fallocate -l 4G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

## 2. Start

```
docker compose up -d --build
docker compose ps
docker compose exec web npx tsx scripts/create-admin.ts "Full Name" name@shareindia.co.in
```

`migrate` creates the tables and stops; `web` and `worker` keep running. The last command prints a link for choosing the password; it opens after step 3 and works for 72 hours.

After every later change in `.env`, run `docker compose up -d` again. `docker compose restart` does not read the file again.

## 3. HTTPS

```
sudo bash deploy/install-nginx.sh
sudo certbot --nginx --redirect -d endorsement.shareindiainsurance.com
```

Then https://endorsement.shareindiainsurance.com/api/health should answer `{"ok":true}`. The portal itself listens only on the server's own `127.0.0.1`, on the `WEB_PORT` of `.env`.
The script adds one file, tests it, and takes it out again if nginx refuses it, so other sites keep running.
"502 Bad Gateway" while the containers run usually means SELinux: `sudo setsebool -P httpd_can_network_connect 1`.

If several web servers stand in front of the portal, the last one must see the real visitor address, or all visitors share one sign-in limit.

## 4. Backups

Back up the database and the files at the same time, every day, to another machine:

```
docker compose exec -T db pg_dump -U postgres -Fc endorsements > endorsements-$(date +%F).dump
docker run --rm -v endorsement-portal_files:/data:ro -v "$PWD":/backup alpine tar czf /backup/files-$(date +%F).tgz -C /data .
```

If you use n8n, back up its volume `endorsement-portal_n8n` the same way; it also holds the key that decrypts its saved credentials.

These files contain personal data, so encrypt them and limit access. Practise a restore before going live: load the dump with
`pg_restore` into an empty database, run the `migrate` service so the app login and its rights exist, and unpack the files.

## 5. Updates

Commit and push the change on your computer. On the server make a backup, then:

```
git pull
docker compose up -d --build
```

The server's `.env` and all data stay as they are. New database changes are applied automatically. If you use n8n, `docker compose --profile n8n up -d --build` includes it.
To go back, use the previous code. If the update changed the database, restore the backup too.

## 6. Watching it

- `docker compose logs -f web worker`
- `/api/health` for an uptime monitor
- Integrations page: last email sent, last inbox check, mailbox errors
- Overview, Needs a person: failed, returned or delayed emails

## Without Docker

Use PostgreSQL 18 (the tested version) and Node.js 22 or newer. Set `DATABASE_URL` (restricted login, created for you) and
`MIGRATION_DATABASE_URL` (owner). Then run `npm ci`, `npm run db:migrate` and `npm run build`, and keep `npm start` and
`npm run worker` running with systemd or pm2. Afterwards remove `MIGRATION_DATABASE_URL` from `.env`; only the migration needs it.
Do not use `npm run db:dev`, `mail:dev` or `db:seed` on a server.

## Before real clients use it

- [ ] HTTPS works and `APP_URL` matches it
- [ ] `npm run mail:check` is OK, and a trial with the redirect succeeded
- [ ] Every insurer has the right endorsement email and reply domains
- [ ] Time limits and workflow rules are agreed with the operations team
- [ ] A backup was restored successfully once
- [ ] If Gemini is used, the company agrees that insurer email text is sent to Google
