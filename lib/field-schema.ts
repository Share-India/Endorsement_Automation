import { z } from 'zod';

const t = (label: string, max = 200) => z.string({ error: `${label} is missing` }).trim().min(1, `${label} is missing`).max(max, `${label} is too long`);
export const field = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/, 'Field keys use small letters, numbers and _'), label: t('Field label', 80), type: z.enum(['text', 'textarea', 'number', 'date', 'select', 'email', 'phone']), required: z.boolean().default(false), identity: z.boolean().optional(), past: z.boolean().optional(),
  options: z.array(z.string().trim().min(1).max(100)).max(100).optional(), min: z.number().optional(), max: z.number().optional(), help: z.string().max(200).optional(),
  pattern: z.string().max(200).refine((p) => { try { new RegExp(p); return true; } catch { return false; } }, 'The pattern is not valid').optional(),
}).refine((f) => f.type !== 'select' || f.options?.length, { message: 'A choice field needs at least one option', path: ['options'] });
