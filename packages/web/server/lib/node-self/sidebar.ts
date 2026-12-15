import { z } from 'zod';

import { sanitizeSidebarSections, type SidebarSection } from '../settings/settings-sidebar.js';

export interface NodeSidebar {
  sections: SidebarSection[];
  hiddenSections: string[];
}

const settingsSchema = z.object({
  sidebarSections: z.array(z.unknown()).catch([]),
  sidebarHiddenSections: z.array(z.string()).catch([]),
  sidebarShowPinnedSection: z.boolean().catch(true),
  sidebarShowWorkSection: z.boolean().catch(true),
  sessionWorkEnabled: z.boolean().catch(true),
});

const SIDEBAR_KEYS = new Set<string>(settingsSchema.keyof().options);

export const changesNodeSidebar = (changedKeys: readonly string[]) => changedKeys.some((key) => SIDEBAR_KEYS.has(key));

export const nodeSidebarOf = <Settings,>(settings: Settings): NodeSidebar => {
  const saved = settingsSchema.parse(settings);
  return {
    sections: sanitizeSidebarSections(saved.sidebarSections),
    hiddenSections: [
      ...saved.sidebarHiddenSections,
      ...(saved.sidebarShowPinnedSection ? [] : ['pinned']),
      ...(saved.sidebarShowWorkSection && saved.sessionWorkEnabled ? [] : ['work']),
    ],
  };
};
