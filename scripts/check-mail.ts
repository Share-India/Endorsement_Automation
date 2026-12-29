// Signs in to the mailbox set in .env without sending, changing or storing anything.
import { checkMailbox } from '../lib/email/check';

const lines = await checkMailbox();
lines.forEach((l) => console.log(l.ok ? 'OK     ' : 'PROBLEM', l.text));
process.exitCode = lines.every((l) => l.ok) ? 0 : 1;
