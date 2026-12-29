// A local mailbox for development and tests: real SMTP and IMAP on this computer only. Nothing leaves it.
// Open http://localhost:8025 to see what was sent and to answer as the insurance company.
import http from 'node:http';
import net from 'node:net';
import { randomUUID } from 'node:crypto';
import MailComposer from 'nodemailer/lib/mail-composer';
import { SMTPServer } from 'smtp-server';
import { simpleParser, type ParsedMail } from 'mailparser';

export type Reply = { from: string; subject?: string; text: string; to?: string; messageId?: string; inReplyTo?: string; references?: string[]; headers?: Record<string, string>; attachments?: { filename: string; content: Buffer | string; contentType?: string }[] };
export async function startMail({ smtp = 2525, imap = 2143, address = 'service.ins@shareindia.co.in' } = {}) {
  const inbox: Buffer[] = [], sentFolder: Buffer[] = [], sent: { raw: Buffer; mail: ParsedMail; to: string[] }[] = [];
  const state = { refuseLogin: false, failNext: 0, logins: 0 };
  const server = new SMTPServer({ authOptional: false, allowInsecureAuth: true, disabledCommands: ['STARTTLS'], size: 60 * 1048576,
    onAuth: (_a, _s, cb) => { state.logins++; state.refuseLogin ? cb(new Error('Authentication failed')) : cb(null, { user: 'test' }); },
    onRcptTo: (a, _s, cb) => { if (state.failNext > 0 && a.address.startsWith('endorsements@')) { state.failNext--; return cb(Object.assign(new Error('Try again later'), { responseCode: 451 })); } a.address.startsWith('refuse@') ? cb(Object.assign(new Error('No such user'), { responseCode: 550 })) : cb(); },
    onData: (stream, session, cb) => { const b: Buffer[] = []; stream.on('data', (x) => b.push(x)); stream.on('end', async () => { const raw = Buffer.concat(b); sent.push({ raw, mail: await simpleParser(raw), to: session.envelope.rcptTo.map((r) => r.address) }); cb(null, 'Accepted for local delivery'); }); } });
  server.on('error', () => {});
  await new Promise<void>((ok, no) => { server.server.once('error', no); server.listen(smtp, '127.0.0.1', ok); });

  const validity = Math.floor(Date.now() / 1000);
  const imapServer = net.createServer((s) => {
    let buf = Buffer.alloc(0), box = inbox, literal: { tag: string; folder: string; size: number } | null = null;
    const w = (x: string | Buffer) => s.write(x), set = (r: string, n: number) => r.split(',').flatMap((p) => { const [a, b] = p.split(':').map((x) => (x === '*' ? n : +x)); const lo = Math.min(a, b ?? a), hi = Math.max(a, b ?? a); return Array.from({ length: Math.max(0, hi - lo + 1) }, (_, i) => lo + i); }).filter((u) => u >= 1 && u <= n);
    s.on('error', () => {}); w('* OK Local test mailbox\r\n');
    const line = (l: string) => {
      const [, tag, cmd, rest = ''] = l.match(/^(\S+) (UID \S+|\S+) ?(.*)$/i) ?? [], ok = (t = 'Done') => w(`${tag} OK ${t}\r\n`);
      if (!tag) return;
      switch (cmd.toUpperCase()) {
        case 'CAPABILITY': w('* CAPABILITY IMAP4rev1 SPECIAL-USE\r\n'); return ok();
        case 'LOGIN': return state.refuseLogin ? void w(`${tag} NO [AUTHENTICATIONFAILED] Authentication failed\r\n`) : ok();
        case 'NAMESPACE': w('* NAMESPACE (("" ".")) NIL NIL\r\n'); return ok();
        case 'LIST': case 'LSUB': w('* LIST (\\HasNoChildren) "." INBOX\r\n* LIST (\\HasNoChildren \\Sent) "." INBOX.Sent\r\n'); return ok();
        case 'SELECT': case 'EXAMINE': box = /sent/i.test(rest) ? sentFolder : inbox; w(`* ${box.length} EXISTS\r\n* 0 RECENT\r\n* FLAGS (\\Seen)\r\n* OK [UIDVALIDITY ${validity}] Ok\r\n* OK [UIDNEXT ${box.length + 1}] Ok\r\n`); return ok(`[${cmd.toUpperCase() === 'EXAMINE' ? 'READ-ONLY' : 'READ-WRITE'}] Done`);
        case 'UID SEARCH': { const r = rest.match(/UID (\S+)/i)?.[1]; w(`* SEARCH ${set(r ?? '1:*', box.length).join(' ')}\r\n`); return ok(); }
        case 'UID FETCH': for (const u of set(rest.split(' ')[0], box.length)) { w(`* ${u} FETCH (UID ${u} BODY[] {${box[u - 1].length}}\r\n`); w(box[u - 1]); w(')\r\n'); } return ok();
        case 'APPEND': { const n = rest.match(/\{(\d+)\+?\}$/); literal = { tag, folder: rest, size: +n![1] }; w('+ Ready\r\n'); return; }
        case 'LOGOUT': w('* BYE\r\n'); ok(); s.end(); return;
        default: return ok();
      }
    };
    s.on('data', (d: Buffer) => { buf = Buffer.concat([buf, d]);
      for (;;) {
        if (literal) { if (buf.length < literal.size) return; (/sent/i.test(literal.folder) ? sentFolder : inbox).push(Buffer.from(buf.subarray(0, literal.size))); buf = buf.subarray(literal.size); w(`${literal.tag} OK Done\r\n`); literal = null; if (buf.subarray(0, 2).toString() === '\r\n') buf = buf.subarray(2); continue; }
        const i = buf.indexOf('\r\n'); if (i < 0) return; const l = buf.subarray(0, i).toString(); buf = buf.subarray(i + 2); line(l);
      } });
  });
  await new Promise<void>((ok, no) => { imapServer.once('error', no); imapServer.listen(imap, '127.0.0.1', ok); });
  /** Puts an email into the inbox, as if the insurer had sent it. */
  const deliver = async (r: Reply) => { const messageId = r.messageId ?? `<${randomUUID()}@insurer.test>`; inbox.push(await new MailComposer({ ...r, to: r.to ?? address, subject: r.subject ?? '', messageId, date: new Date() } as any).compile().build()); return messageId; };
  return { inbox, sent, sentFolder, state, deliver, stop: async () => { imapServer.close(); await new Promise<void>((ok) => server.close(() => ok())); } };
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('scripts/dev-mail.ts')) {
  const m = await startMail({ smtp: +(process.env.SMTP_PORT || 2525), imap: +(process.env.IMAP_PORT || 2143) }), h = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  http.createServer(async (req, res) => {
    const local = /^(localhost|127\.0\.0\.1):8025$/.test(req.headers.host ?? '') && (!req.headers.origin || /^http:\/\/(localhost|127\.0\.0\.1):8025$/.test(req.headers.origin));
    if (!local) { res.writeHead(403).end(); return; }
    if (req.method === 'POST') {
      let b = ''; for await (const c of req) b += c; const f = new URLSearchParams(b), o = m.sent[+f.get('n')!];
      await m.deliver({ from: f.get('from')!, subject: `Re: ${o.mail.subject}`, text: `${f.get('text')}\n\nOn Mon, Share India <service.ins@shareindia.co.in> wrote:\n> ${o.mail.text?.split('\n').join('\n> ')}`, inReplyTo: o.mail.messageId, references: [o.mail.messageId!], attachments: f.get('pdf') ? [{ filename: 'Endorsement_Copy.pdf', content: '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF', contentType: 'application/pdf' }] : [] });
      res.writeHead(303, { location: '/' }).end(); return;
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(`<!doctype html><title>Local test mailbox</title><style>body{font:15px system-ui;max-width:860px;margin:2rem auto;padding:0 1rem;color:#1d2939}article{border:1px solid #dfe4ec;border-radius:8px;padding:1rem;margin:1rem 0}pre{white-space:pre-wrap;background:#f4f6f9;padding:.8rem}textarea,input[type=email]{width:100%;box-sizing:border-box;margin:.3rem 0;padding:.4rem}</style><h1>Local test mailbox</h1><p>${m.sent.length} emails sent by the portal. The portal reads replies about once a minute, or at once with "Send and read now" under Integrations.</p>` +
      m.sent.map((s, n) => `<article><b>${h(s.mail.subject)}</b><br>To ${h(s.to.join(', '))}${s.mail.attachments.length ? `<br>Attachments: ${h(s.mail.attachments.map((a) => a.filename).join(', '))}` : ''}<details><summary>Text</summary><pre>${h(s.mail.text)}</pre></details>${s.mail.headers.has('auto-submitted') ? '' : `<details><summary>Reply as the insurer</summary><form method="post"><input type="hidden" name="n" value="${n}"><input type="email" name="from" value="${h(s.to[0])}"><textarea name="text" rows="4">Dear Team, the requested endorsement has been processed. Please find the attached endorsement copy.</textarea><label><input type="checkbox" name="pdf" value="1" checked> Attach an endorsement copy</label> <button>Send reply</button></form></details>`}</article>`).reverse().join(''));
  }).listen(8025, '127.0.0.1', () => console.log('Test mailbox: http://localhost:8025'));
}
