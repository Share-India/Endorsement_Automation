# Connect the mailbox

The portal uses `service.ins@shareindia.co.in` to send requests and read replies.
The password goes only into the `.env` file on the server. It is never shown in the portal, stored in the database or written to logs.

## 1. Fill in the settings

In `.env`:

```
MAIL_ADDRESS=service.ins@shareindia.co.in
MAIL_USER=service.ins@shareindia.co.in
MAIL_PASSWORD=the mailbox password
SMTP_HOST=mail.shareindia.co.in
SMTP_PORT=465
IMAP_HOST=mail.shareindia.co.in
IMAP_PORT=993
```

The host answers on these ports with a valid certificate (checked 29 December 2026); **signing in has not been tested**. In cPanel, open
Email Accounts, then Connect Devices for this mailbox, and compare. If sending uses port 587, set `SMTP_PORT=587`;
encryption is then switched on automatically. If `.env` still has the local test mailbox (`127.0.0.1` or `localhost`), replace
those hosts and ports too. If the password contains `#` or spaces, put it between single quotes.

## 2. Test the login

On the Docker server run `docker compose exec web npx tsx scripts/check-mail.ts`; elsewhere `npm run mail:check`. It signs in to both servers. It sends nothing and changes nothing. Three lines should say `OK`.

| Message | What to do |
|---|---|
| the login was refused | Check the password. Repeated failures can block the server's address in cPanel. |
| timeout or connection refused | Check host and port, and whether the firewall allows the server to connect out. |
| certificate error | Use the host name shown in cPanel, which matches its certificate. |
| No Sent folder found | Sending still works, but no copy is kept in the mailbox. |

## 3. Trial run without contacting insurers

```
MAIL_MODE=live
MAIL_REDIRECT_ALL_TO=your.own.address@shareindia.co.in
```

Restart the app and worker (in Docker: `docker compose up -d`). Every outgoing email, including those to clients, now goes to that one address. Submit a request
and check the email.

To test replies, add a test insurance company whose endorsement email is an address you control, and list its domain.
Then answer an email from there. Do not use a `shareindia.co.in` address as the test insurer.

## 4. Go live

Clear `MAIL_REDIRECT_ALL_TO` and restart. Before this, check every insurer's endorsement email under Insurance companies.
**Emails still waiting in the queue go to the real recipients once the redirect is removed**, so look at the Email log first.

## Reading the inbox

- The first connection starts from now. To read older mail as well, set `IMAP_BACKFILL_DAYS` before the first start.
- Emails stay in the inbox. The portal does not delete or move them.
- Only the inbox is read. Mailbox rules that move insurer emails to other folders hide them from the portal. Check the spam folder now and then.
- Emails that have nothing to do with an endorsement also arrive here. Those from unknown senders go to Email review, where staff can dismiss them.

## Delivery quality

Ask whoever manages the domain to confirm that SPF, DKIM and DMARC are set for `shareindia.co.in`. Without them, insurers may see requests as spam.

## Moving to Google Workspace or Microsoft 365

Set the provider's IMAP and SMTP hosts and the four `MAIL_OAUTH_*` values; the password is then not used.
This has not been tested with a real provider.
