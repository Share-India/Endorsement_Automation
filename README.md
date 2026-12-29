# Endorsement Management and Automation Portal

Connects clients, Share India Insurance Brokers and insurance companies for policy endorsements.
A client submits a request, the portal emails the right insurer from `service.ins@shareindia.co.in`,
reads the replies, updates the status and gives the client the final copy.

| Document | Contents |
|---|---|
| [docs/EMAIL_SETUP.md](docs/EMAIL_SETUP.md) | Connect the real mailbox |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Put it on a server: Docker, HTTPS, backups, updates |
| [docs/N8N.md](docs/N8N.md) | Import and connect the n8n workflows |
| [docs/API.md](docs/API.md) | All API routes |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How it works, and why it is built this way |

## Install on a computer for testing

You need Node.js 22 or newer. A test database and a test mailbox are included, so nothing else is needed.

1. Install the packages: `npm ci`
2. Copy `.env.example` to `.env`. For testing, set these values:

   ```
   MAIL_MODE=live
   SMTP_HOST=localhost
   SMTP_PORT=2525
   IMAP_HOST=localhost
   IMAP_PORT=2143
   MAIL_PASSWORD=test
   ```

   Also replace both `change-me` database passwords, choose a `SEED_PASSWORD` for the demo logins, and set `AUTOMATION_TOKEN` if you want to try n8n.
3. Start the test database and leave it running: `npm run db:dev`
4. In a second window, start the test mailbox and leave it running: `npm run mail:dev`
5. In a third window, create the tables and the demo data: `npm run db:migrate`, then `npm run db:seed`
6. Build and start: `npm run build`, then `npm start`
7. In a fourth window, start the background worker: `npm run worker`

Open http://localhost:3000. The demo logins all use the password in `SEED_PASSWORD`:

| Login | Role |
|---|---|
| `admin@portal.test` | Super admin |
| `lead@portal.test` | Employee who sees all clients |
| `executive@portal.test` | Employee who sees only their own clients |
| `hr@aarohan.test`, `hr@bluepeak.test` | Clients of two different organisations |

Open http://localhost:8025 to see every email the portal sends and to answer as the insurer.
Nothing leaves the computer in this mode.

## First real start

1. Set up the server ([docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)) without demo data.
2. Create the first administrator: `npm run admin:create -- "Full Name" name@shareindia.co.in`
3. In the portal, under Administration, add in this order: insurance companies, employees, organisations, policies, client logins. For employees and client logins you can type a password (you then pass it on yourself, and they choose their own at first sign-in) or leave it empty to email them a link.
4. For each insurer, enter the endorsement email **and the domains it replies from**. Replies from other addresses always wait in Email review. Then add its own formats ([docs/FORMATS.md](docs/FORMATS.md)).
5. Check Endorsement types and Workflow rules. "Remind the team after" is 72 hours until you change it. It only reminds your own team.
6. Connect the mailbox ([docs/EMAIL_SETUP.md](docs/EMAIL_SETUP.md)), first with the trial redirect.

## Tests

| Command | What it checks |
|---|---|
| `npm test` | Classification of insurer wording, field validation, reading and filling insurer formats |
| `npm run typecheck` | Types |
| `npm run test:acceptance` | The complete workflows, with its own database, mail server and portal. Run `npm run build` first. |

The acceptance test covers individual submission, bulk upload, insurer replies, documents requested and answered,
completion with the final copy, and separation between clients. It also covers insurers' own Excel and Word formats, retries, returned emails, a refused
mailbox login, time limits and exports.

## Folders

`app` pages and API routes, `components` screens, `lib` business rules (`lib/email` for all mail handling),
`db/migrations` database, `worker` background jobs, `scripts` commands, `n8n` workflows,
`templates` bulk Excel templates, `deploy` web server example, `tests` tests.

For insurers without their own format, bulk templates are made from the fields of each endorsement type. After you change a type, clients automatically
download the new version. `npm run templates` refreshes the copies in `templates`.
`templates/example-insurer-formats` has three invented insurer files to try the format screen with.
