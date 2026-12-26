import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test';
import type { Root } from 'react-dom/client';

import { installDom } from '@/components/chat/engine/native/testing/dom';
import type { CustomSidebarSection } from '@/lib/sidebarSections';

// React reads the DOM once when react-dom loads, so the globals go in before it.
const dom = installDom();
const { act } = await import('react');
const { createRoot } = await import('react-dom/client');
const { TooltipProvider } = await import('@/components/ui/tooltip');
const { I18nProvider } = await import('@/lib/i18n');
const {
  createSidebarSectionFromTemplate,
  DEFAULT_SIDEBAR_SECTIONS,
  EMPTY_SIDEBAR_SECTION_FILTER,
} = await import('@/lib/sidebarSections');
const { useSessionDisplayStore } = await import('@/stores/useSessionDisplayStore');
const { SidebarSectionsManager } = await import('./SidebarSectionsManager');
const { closeSectionsManager, editSection } = await import('./sectionActions');

let host: HTMLDivElement;
let root: Root;

const group: CustomSidebarSection = {
  ...createSidebarSectionFromTemplate('projects', 'Recent'),
  id: 'recent',
  filter: { ...EMPTY_SIDEBAR_SECTION_FILTER, projectIds: ['p1'] },
};
const saved = (section: CustomSidebarSection): CustomSidebarSection => {
  useSessionDisplayStore.getState().setSections([...DEFAULT_SIDEBAR_SECTIONS, section]);
  const stored = useSessionDisplayStore.getState().sections.find((entry) => entry.kind === 'custom');
  if (stored?.kind !== 'custom') throw new Error('section was not saved');
  return stored;
};
const buttonNamed = (name: string) => [...document.querySelectorAll<HTMLElement>('button')].find((button) => button.textContent?.trim() === name);
const alsoInProjects = () => [...document.querySelectorAll('label')]
  .find((label) => label.textContent?.includes('Also show under projects'));
const press = async (name: string) => {
  const target = name === 'switch' ? alsoInProjects()?.querySelector('span') : buttonNamed(name);
  if (!target) throw new Error(`${name} is not shown`);
  await act(async () => target.click());
  if (name !== 'switch') expect(buttonNamed(name)?.getAttribute('aria-pressed')).toBe('true');
};

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  closeSectionsManager();
  useSessionDisplayStore.getState().setSections([...DEFAULT_SIDEBAR_SECTIONS]);
  host.remove();
});

afterAll(() => dom.restore());

for (const { name, open, clicks, checked, claims } of [
  { name: 'a saved group of projects changed to matching sessions keeps its works under their projects', open: () => editSection(saved(group), false), clicks: ['Matching sessions'], checked: true, claims: false },
  { name: 'turning the switch off survives a change to whole projects and back', open: () => editSection(saved(group), false), clicks: ['Matching sessions', 'switch', 'Whole projects', 'Matching sessions'], checked: false, claims: true },
  { name: 'a saved section with the switch off keeps it off through a change to whole projects and back', open: () => editSection(saved({ ...group, grouping: 'time', claims: true }), false), clicks: ['Whole projects', 'Matching sessions'], checked: false, claims: true },
]) test(name, async () => {
  const anchor = { current: host };
  await act(async () => open());
  await act(async () => root.render(<I18nProvider><TooltipProvider><SidebarSectionsManager anchor={anchor} trigger={anchor} pages={false} /></TooltipProvider></I18nProvider>));
  for (const click of clicks) await press(click);

  expect(alsoInProjects()?.querySelector('[role="switch"]')?.getAttribute('aria-checked')).toBe(String(checked));
  await act(async () => document.querySelector<HTMLButtonElement>('button[type="submit"]')?.click());
  expect(useSessionDisplayStore.getState().sections.find((entry) => entry.kind === 'custom')).toMatchObject({ id: 'recent', grouping: 'time', claims });
});
