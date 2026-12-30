import { z } from 'zod';
import { sidebarSectionIdSchema, sidebarStringList } from './sidebar-schemas.js';

const sidebarIds = sidebarStringList(sidebarSectionIdSchema);
const sidebarProjectIds = sidebarStringList(z.string().trim().min(1).max(4096));

const sidebarFilterValuesSchema = z.object({
  states: sidebarStringList(z.enum(['running', 'needs-answer', 'waiting-on-you', 'unread', 'failed', 'looks-done'])).catch([]),
  work: sidebarStringList(z.enum(['in-work', 'done'])).catch([]),
  pins: sidebarIds.catch([]),
  kinds: sidebarStringList(z.enum(['session', 'lead', 'worktree', 'space', 'run', 'scheduled'])).catch([]),
  links: sidebarStringList(z.enum(['pr', 'issue', 'tracker', 'plan', 'goal'])).catch([]),
  projectIds: sidebarProjectIds.catch([]),
  folders: sidebarIds.catch([]),
  activity: z.enum(['any', 'today', 'two-days', 'week', 'stalled']).catch('any'),
  text: z.union([z.string().transform((value) => [value]), z.array(z.unknown())]).transform((entries) => (
    [...new Set(entries.flatMap((entry) => {
      const phrase = z.string().trim().transform((value) => value.slice(0, 100)).safeParse(entry);
      return phrase.success && phrase.data ? [phrase.data] : [];
    }))].slice(0, 12)
  )).catch([]),
}).partial();

export const sidebarSectionFilterSchema = sidebarFilterValuesSchema
  .extend({ exclude: sidebarFilterValuesSchema.optional().catch(undefined) })
  .catch({});
