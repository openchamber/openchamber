import { z } from 'zod';
import { binding } from '../../native.js';
import { sanitizeSidebarSections } from '../settings/settings-sidebar.js';
import type * as Sidebar from '../../../contracts/lib/node-self/sidebar.js';
export type { NodeSidebar } from '../../../contracts/lib/node-self/sidebar.js';

const enabled = z.boolean().catch(true);
const schema = z.object({
  sidebarSections: z.array(z.unknown()).catch([]),
  sidebarHiddenSections: z.array(z.string()).catch([]),
  sidebarShowPinnedSection: enabled, sidebarShowWorkSection: enabled, sessionWorkEnabled: enabled,
});
const keys = new Set<string>(schema.keyof().options);
const hidden = binding<(saved: z.output<typeof schema>) => string[]>('spaces.hiddenSections');
export const changesNodeSidebar: typeof Sidebar.changesNodeSidebar = changed => changed.some(key => keys.has(key));
export const nodeSidebarOf: typeof Sidebar.nodeSidebarOf = settings => {
  const saved = schema.parse(settings);
  return { sections: sanitizeSidebarSections(saved.sidebarSections), hiddenSections: hidden(saved) };
};
