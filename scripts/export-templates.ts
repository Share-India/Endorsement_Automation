// Writes the current bulk templates to the templates folder.
import fs from 'node:fs';
import { asSystem, pool } from '../lib/db';
import { activeTemplate, buildTemplate } from '../lib/bulk';

fs.mkdirSync('templates', { recursive: true });
await asSystem(async (tx) => { for (const t of await tx.all('SELECT id FROM endorsement_types WHERE active AND bulk_enabled ORDER BY sort')) { const x = await activeTemplate(tx, t.id); fs.writeFileSync(`templates/${x.code}_template_v${x.version}.xlsx`, await buildTemplate(x)); console.log(`${x.code}_template_v${x.version}.xlsx`); } });
await pool().end();
