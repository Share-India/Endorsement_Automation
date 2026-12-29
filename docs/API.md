# API

All addresses start with the portal's address. Bodies and answers are JSON unless stated otherwise.

**Sign-in.** Portal routes use the session cookie from `POST /api/auth/login`. Automation routes use `Authorization: Bearer <AUTOMATION_TOKEN>`.
Requests from other websites are refused. Everyone gets only the records they may see; a hidden record answers 404.

**Errors.** `{ "error": "message", "fields": { "name": "message" } }`, where `fields` is optional.
400 invalid request, 401 not signed in, 403 not allowed, 404 not found, 409 conflict, 413 too large, 422 invalid field, 429 too many attempts, 503 not configured or database down.

**Forms with files** are `multipart/form-data`: one part `data` with JSON, any number of `files`, and `sheet` for a bulk file.

**Statuses**: `submitted`, `sent`, `acknowledged`, `under_process`, `info_required`, `info_submitted`, `on_hold`, `approved`, `completed`, `rejected`.

## Account

| Route | Body | Purpose |
|---|---|---|
| `POST /api/auth/login` | `email, password` | Sign in |
| `POST /api/auth/logout` | | Sign out |
| `POST /api/auth/password` | `current, next` | Change password |
| `POST /api/auth/forgot` | `email` | Send a reset link. The answer is the same for unknown addresses. |
| `POST /api/auth/reset` | `token, next` | Set a password from a link |
| `GET /api/notifications` | | Latest 100 |
| `POST /api/notifications` | `id` (optional) | Mark one or all as read |
| `GET /api/live` | | `version` changes when something visible changes; `unread` count |

## Endorsements

`GET /api/endorsements` lists, with these optional filters: `q`, `status`, `insurer`, `org`, `type`, `policyType`, `assigned`,
`from` and `to` (YYYY-MM-DD, Indian time), `view`, `sort`, `dir`, `page`.
`view` is one of `today, pending, not_sent, with_insurer, processing, client, review, overdue, completed, rejected, open, attention, unassigned`.

`POST /api/endorsements` (client, form with files) submits one request and returns `{ id, ref }`:

```json
{
  "policy": { "policyId": "uuid" },
  "typeId": "uuid",
  "insuredName": "Name on the policy",
  "description": "What must change",
  "effectiveDate": "2027-01-01",
  "remarks": "",
  "details": { "employee_id": "E-201" },
  "idempotencyKey": "a new uuid for each submission"
}
```

For a policy that is not listed, `policy` is `{ insurerId, policyNumber, policyType, insuredName }`.
`details` holds the extra fields of the endorsement type. Repeating a request with the same `idempotencyKey` does not create a second one.

`GET /api/endorsements/{id}` returns one request with its history, emails and documents. Clients do not receive internal comments.

`POST /api/endorsements/{id}/{action}`:

| Action | Who | Body |
|---|---|---|
| `reply` | client | form: `data.message`, `files` |
| `documents` | staff | form: `data.category` (`client_submitted`, `insurer_communication`, `additional_information`, `final_copy`), `data.clientVisible`, `files` |
| `status` | staff | `status, note, infoKind` (`information`, `documents`, `clarification`) |
| `assign` | staff | `userId` or `null` |
| `comment` | staff | `body, visibility` (`internal`, `client`) |
| `follow-up` | staff | `message, documentIds`; emails the insurer in the same conversation |
| `send` | staff | Queues the first request to the insurer |

`POST /api/assign` (staff): `ids, userId` assigns up to 200 requests.

## Bulk upload

| Route | Purpose |
|---|---|
| `GET /api/bulk/{typeId}?format={formatId}` | Download the file to fill in: the insurer's own list, or the portal's template without `format` |
| `POST /api/bulk/preview` | Check a file. Nothing is saved. |
| `POST /api/bulk/errors` | The file with an error report, as Excel |
| `POST /api/bulk/submit` | Create one request for each valid record |

The three POST routes (client) are forms with `sheet` and `data` containing `policy` and `typeId`. `submit` also accepts `files`.

## Insurer formats (client)

When the insurer has its own format for the chosen type, individual and bulk submissions must carry its `formatId`; bulk also carries `common`,
the answers that apply to every record. A missing or replaced format gives 409, and nothing is saved.
`POST /api/formats` with `{ formatId, details, known }` returns the filled file as a draft without saving anything.

## Documents and exports

| Route | Purpose |
|---|---|
| `GET /api/documents/{id}` | Download a document of an endorsement |
| `GET /api/attachments/{id}` | Download an email attachment |
| `GET /api/export/endorsements` | The filtered list as Excel (same filters as the list) |
| `GET /api/export/report` | Turnaround report as Excel (staff) |

## Emails (staff)

| Route | Body |
|---|---|
| `POST /api/emails/{id}` | `{ "action": "resend" }` or `{ "action": "visibility", "visible": true }` |
| `POST /api/review/{id}` | `{ "dismiss": true }` or `{ endorsementIds, status, infoKind, visible, note }`; `status: null` files the email without a status change |

## Administration (super admin)

| Route | Purpose |
|---|---|
| `GET, POST /api/admin/{resource}` | List, add. Resources: `organisations, clients, employees, policies, insurers, types` |
| `PUT /api/admin/{resource}/{id}` | Change. For `clients` and `employees`, adding and changing also take `password` (empty: email a link, or keep the present one) and `must_change` (default true: they choose their own at the next sign-in) |
| `POST /api/admin/{resource}/{id}` | New password link (clients and employees) |
| `POST /api/admin/formats` | Multipart form: `data` `{ action, insurerId, typeIds, id?, fields? }` and the file as `sheet`. `analyse` finds the blanks, `sample` returns an example, `save` stores a new version |
| `GET, DELETE /api/admin/formats/{id}` | The original file; stop using this format |
| `PUT /api/admin/config` | Change workflow rules: `{ "key": value }` |
| `POST /api/admin/mailbox` | `{ "action": "test" }` checks the login, `{ "action": "run" }` sends and reads now |

The fields of each resource are defined at the top of `lib/admin.ts`. Records are switched off with `active: false`, not deleted.

## Automation

Safe to call at any time and any number of times. Each answers with counts.

| Route | Purpose |
|---|---|
| `POST /api/automation/outbox` | Send the queue |
| `POST /api/automation/inbox` | Read new mail |
| `POST /api/automation/sla` | Mark overdue requests and remind the team |
| `POST /api/automation/inbound` | Body: one raw email (RFC 822), at most 40 MB |

`GET /api/health` needs no sign-in: `{"ok":true}`, or 503 when the database cannot be reached.
