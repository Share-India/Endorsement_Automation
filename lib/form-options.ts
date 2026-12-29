import { asSystem, config, withCtx, type Actor } from './db';
import type { Field } from './fields';
import type { ClientFormat } from './format-fields';
import { forClient, type Format } from './formats';

export type FormOptions = {
  policies: { id: string; policy_number: string; policy_type: string; insured_name: string; insurer_id: string; insurer: string }[]; insurers: { id: string; name: string; types: string[] }[];
  types: { id: string; name: string; description: string; fields: Field[]; policy_types: string[]; bulk_enabled: boolean }[]; policyTypes: string[]; orgName: string; formats: ClientFormat[];
};
/** Everything the request forms need. Insurer email addresses are never part of it. */
export async function formOptions(a: Actor): Promise<FormOptions> {
  const policyTypes = (await asSystem(config)).policy_types;
  return withCtx(a, async (tx) => ({
    policyTypes, orgName: (await tx.one('SELECT name FROM organisations WHERE id = $1', [a.orgId]))!.name,
    policies: await tx.all('SELECT p.id, p.policy_number, p.policy_type, p.insured_name, p.insurer_id, i.name insurer FROM policies p JOIN insurer_directory i ON i.id = p.insurer_id WHERE p.active AND i.active ORDER BY i.name, p.policy_number'),
    insurers: await tx.all('SELECT i.id, i.name, ARRAY(SELECT type_id FROM insurance_company_types x WHERE x.insurer_id = i.id) types FROM insurer_directory i WHERE i.active ORDER BY i.name'),
    types: await tx.all('SELECT id, name, description, fields, policy_types, bulk_enabled FROM endorsement_types WHERE active ORDER BY sort, name'),
    formats: (await tx.all<Format>('SELECT f.* FROM insurer_formats f JOIN insurer_directory i ON i.id = f.insurer_id WHERE f.active AND i.active')).map(forClient),
  }));
}
