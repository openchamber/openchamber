import { z } from 'zod';
import { sidebarSectionIdSchema, sidebarStringList } from './sidebar-schemas.js';

const ids = sidebarStringList(sidebarSectionIdSchema);
const phrases = sidebarStringList(z.string().trim().min(1).transform(value => value.slice(0, 100)));
const values = z.object({
  states: sidebarStringList(z.enum(['running', 'needs-answer', 'waiting-on-you', 'unread', 'failed', 'looks-done'])).catch([]),
  work: sidebarStringList(z.enum(['in-work', 'done'])).catch([]),
  pins: ids.catch([]),
  kinds: sidebarStringList(z.enum(['session', 'lead', 'worktree', 'space', 'run', 'scheduled'])).catch([]),
  links: sidebarStringList(z.enum(['pr', 'issue', 'tracker', 'plan', 'goal'])).catch([]),
  projectIds: sidebarStringList(z.string().trim().min(1).max(4096)).catch([]),
  folders: ids.catch([]),
  activity: z.enum(['any', 'today', 'two-days', 'week', 'stalled']).catch('any'),
  text: z.union([z.string().transform(value => [value]), z.array(z.unknown())])
    .transform(rows => phrases.parse(rows).slice(0, 12)).catch([]),
}).partial();
export const sidebarSectionFilterSchema = values.extend({ exclude: values.optional().catch(undefined) }).catch({});
