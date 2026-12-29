import { route } from '@/lib/api';
import { saveConfig } from '@/lib/admin';

export const PUT = route(['super_admin'], async ({ req, actor }) => saveConfig(actor, await req.json()));
