import { z } from 'zod';
import { route, sendSoon } from '@/lib/api';
import { assign } from '@/lib/endorsements';

export const POST = route(['employee', 'super_admin'], async ({ req, actor }) => { const b = z.object({ ids: z.array(z.uuid()).min(1).max(200), userId: z.uuid().nullable() }).parse(await req.json()); await assign(actor, b.ids, b.userId); sendSoon(); });
