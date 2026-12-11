import { expect, test } from 'bun:test';
import { changesNodeSidebar, nodeSidebarOf } from './sidebar.js';

test('a machine tells the sections its own sidebar shows, and the ones it hides', () => {
  const section = { kind: 'custom', id: 's1', name: 'Clients', grouping: 'project', filter: { projectIds: ['p1'] }, claims: true, hideWhenEmpty: false };
  expect(nodeSidebarOf({ sidebarSections: [section, { kind: 'nonsense' }], sidebarHiddenSections: ['s2'], sidebarShowPinnedSection: false, sessionWorkEnabled: false })).toEqual({
    sections: expect.arrayContaining([section]), hiddenSections: ['s2', 'pinned', 'work'],
  });
  expect(nodeSidebarOf({}).hiddenSections).toEqual([]);
  expect(changesNodeSidebar(['themeId', 'sidebarSections'])).toBe(true);
  expect(changesNodeSidebar(['themeId'])).toBe(false);
});
