# Architecture

```
Client / employee browser
        | HTTPS
   Next.js app  ------ PostgreSQL (data, email queue, audit)
        |        \---- private file folder (documents, raw emails)
        |
  background jobs  <-- started by the worker, or by n8n over HTTP
     |        |
   SMTP      IMAP      service.ins@shareindia.co.in
     |        |
    Insurance companies          Gemini (optional, suggestions only)
```

## Life of a request

1. The client submits. In one transaction the portal gives the reference `SI-END-YYYY-NNNNNN`, saves the request, and puts the insurer email in the queue. The request can never exist without its email, or the reverse.
2. A job sends the queue. Only after the mail server accepts the email does the status become Sent to Insurance Company.
3. A job reads new mail. Each email is stored as it arrived, matched to a request, and classified.
4. If the match and the wording are both sure, the status changes and the client is told. Otherwise it waits in Email review.

## Decisions

**IMAP and SMTP, not the Gmail or Microsoft API.** The mail records of `shareindia.co.in` point to a cPanel mail server, not to Google or Microsoft, so those APIs cannot reach this mailbox. If the mailbox moves, IMAP and SMTP also work there with OAuth 2.0 (the `MAIL_OAUTH_*` settings). That path has not been tested with a real provider.

**Client separation is enforced by the database.** The app uses a restricted database login. Every query runs with the current person's role and organisation, and PostgreSQL row-level security hides everything else. A mistake in a screen therefore cannot show another client's record. Employees see the clients assigned to them, or all clients when that is switched on for them.

**Emails go through a queue.** Every email has a unique key and its own Message-ID, so a repeated click, a restart or two jobs running together do not send it twice. Temporary failures are retried with growing pauses. If the connection breaks at the moment of delivery, nobody can know whether it arrived. Those emails are not resent automatically; an employee checks the Sent folder and decides.

**What makes a match.** In order: the reference number, the email conversation, then policy number with client name. The sender must also belong to the insurer of that request. An unknown sender, a failed sender check (SPF or DMARC), several references or conflicting clues always go to Email review.

**Fixed rules first, AI second.** The rules decide for known wording. Gemini is asked only when they cannot, and only if a key is set. Its answer can never approve, complete or reject a request.

**Rejections wait for a person.** This is the default for rule-based results too, because a wrong rejection harms the client most. Workflow rules can change which statuses apply without a person.

**Bulk emails: one per record or one per batch.** Each insurer has its own setting. With one email per batch, replies normally concern several records, so an employee chooses which ones the reply applies to.

**History cannot be rewritten.** Database triggers write the audit log and the status history, and refuse changes or deletion.

**Internal comments are separate.** They are stored with a visibility, and the database hides internal ones from client logins.

**Insurers' own formats.** The original Excel or Word file is kept, and only its blanks are written into, so logos, layout and formulas stay. A request keeps the version of the format it was made with. The completed file is made on the server when the request is submitted, and attached to the insurer's email. An insurer without a format for a type gets the standard email, with the details in the text.

**Time limits.** They only mark a request as overdue and remind the internal team. The first that exists applies: endorsement type, insurer, standard limit. The clock stops while the client is asked for something.

**Worker or n8n.** The logic lives in the app. n8n only decides when it runs and raises an alarm when it fails, so a changed workflow cannot break the matching rules. Locks in the database make it safe to use both.

**Time zone.** Times are stored in UTC and shown in Indian time.

## Limits to know

- Files: PDF, JPG, PNG, Word, Excel, CSV and ZIP up to 10 MB each, 10 files and 20 MB per submission. Bulk: 500 records per file.
- Insurer formats: .xlsx, .xls (BIFF8, edited in place by `lib/xls.ts`) and .docx. PDF and .doc must be converted first. Tick boxes in Word are not recognised.
- Uploaded files are checked by type and content, not scanned for viruses. Add a scanner on the server if your policy requires it.
- The sign-in limit is kept in memory. Use one web process, or rely on the limit in the web server.
- There is no two-step sign-in and no SMS or WhatsApp notification.
