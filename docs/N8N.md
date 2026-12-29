# n8n workflows

The portal's own worker already does all of this. Use n8n if you want to see runs and get alerts there.
Running both is safe. If you use only n8n, all of workflows 1 to 3 must be active.

| File in `n8n` | When | What it does |
|---|---|---|
| `1-send-emails.json` | every minute | Sends the queue |
| `2-read-inbox.json` | every minute | Reads, matches and classifies new replies |
| `3-sla-reminders.json` | every hour | Marks overdue requests and reminds the team |
| `4-health-check.json` | every 5 minutes | Fails, and so raises the alert, when the portal is down |
| `5-failure-alert.json` | when one of the others fails | Emails IT support |

## Cost

The self-hosted Community edition is free for a company's own internal use. No n8n subscription is needed. It runs in Docker
on the same server as the portal; nothing is installed on an office computer.

> Written for n8n 3.7.6 from its documentation. These workflows have not been run in n8n yet, so test each one by hand first.

## Set up on the portal's server

1. `deploy/make-env.sh` already put a token in `.env` as `AUTOMATION_TOKEN`. Show it with `grep AUTOMATION_TOKEN .env`.
2. Start n8n:

   ```
   docker compose --profile n8n up -d
   ```
3. Import the five workflows:

   ```
   docker compose --profile n8n exec -u node n8n n8n import:workflow --separate --input=/workflows
   ```
   Importing again later overwrites changes made in n8n, and switches these workflows off until you publish them again.
4. On your own computer, open a tunnel to the server and keep the window open:

   ```
   ssh -L 5678:localhost:5678 USER@SERVER
   ```
   The second 5678 is the server's `N8N_PORT`; check it with `grep N8N_PORT .env`. For AWS Lightsail add your key: `ssh -i KEY.pem -L ...`
5. Open http://localhost:5678 and create the owner account straight away. It stays on your server.
6. In workflow 1, open **Call the portal** and create a **Header Auth** credential. Name: `Authorization`. Value: `Bearer ` followed by the token.
   Choose the same credential in workflows 2 and 3.
7. In workflow 5, open **Email IT support**, create an SMTP credential, and enter the recipient. Use another mailbox than service.ins if you can.
8. Run workflows 1 to 4 once by hand. Then press **Publish** in all five.

The portal address (`http://web:3000`) and the failure alert are already filled in. Add `--profile n8n` to later `docker compose` commands
that should include n8n. It cannot be opened from the internet, and nginx refuses outside calls to `/api/automation/`.

### n8n somewhere else

Change **Portal address** in workflows 1 to 4 to the portal's HTTPS address, and allow that server's IP address in [nginx.conf](../deploy/nginx.conf).

A mailbox problem is not a failed run: the answer then has a `note` that explains it, and the Integrations page shows it too.

## Letting n8n read the mailbox itself

Only needed if the portal cannot reach the mail server. Send each complete raw email (RFC 822, with headers) as the body of
`POST /api/automation/inbound`. The portal recognises emails it already has.
