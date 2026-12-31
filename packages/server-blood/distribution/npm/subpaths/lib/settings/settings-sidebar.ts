import { z } from 'zod';
import { binding } from '../../native.js';
import { sidebarSectionFilterSchema } from './sidebar-section-filter.js';
import { sidebarSectionIdSchema as id, sidebarStringList } from './sidebar-schemas.js';
import type * as API from '../../../contracts/lib/settings/settings-sidebar.js';
export type { SidebarSection } from '../../../contracts/lib/settings/settings-sidebar.js';

const builtin = ['pages', 'chats', 'pinned', 'work', 'projects'];
const name = z.string().trim().min(1).transform(value => value.slice(0, 60));
const pins = z.object({ id, name });
const section = z.union([
  z.object({ kind: z.literal('builtin'), id: z.enum(builtin) }),
  z.object({ kind: z.literal('custom'), id, name, grouping: z.enum(['time', 'project']).catch('time'),
    filter: sidebarSectionFilterSchema, claims: z.boolean().catch(false), hideWhenEmpty: z.boolean().catch(true) }),
]);
const pages = sidebarStringList(z.string().trim().min(1).max(128));
const hidden = sidebarStringList(id);
const list = binding<<T>(rows: readonly unknown[], schema: z.ZodType<T>, reserved: string[], max: number) => T[]>('sidebar.list');
export const sanitizeSidebarSections: typeof API.sanitizeSidebarSections = rows => list(rows, section, builtin, 24 + builtin.length);
export const keepOmittedBuiltinSections = binding<typeof API.keepOmittedBuiltinSections>('sidebar.keep');
export const sanitizeSidebarSettings: typeof API.sanitizeSidebarSettings = (input, output) => {
  if (Array.isArray(input.sidebarSections)) output.sidebarSections = sanitizeSidebarSections(input.sidebarSections);
  if (Array.isArray(input.sidebarPinLists)) output.sidebarPinLists = list(input.sidebarPinLists, pins, ['pinned'], 24);
  if (Array.isArray(input.sidebarHiddenSections)) output.sidebarHiddenSections = hidden.parse(input.sidebarHiddenSections);
  for (const key of ['sidebarPageOrder', 'sidebarHiddenPages'] as const) {
    if (Array.isArray(input[key])) output[key] = pages.parse(input[key]);
  }
  if (typeof input.sidebarEdgePeekEnabled === 'boolean') output.sidebarEdgePeekEnabled = input.sidebarEdgePeekEnabled;
};
