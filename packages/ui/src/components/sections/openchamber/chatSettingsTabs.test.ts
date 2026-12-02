import { expect, test } from 'bun:test';
import { SETTINGS_ANCHOR_PAGES } from '@/lib/settings/search';
import { chatSettingsTabForSearchTarget } from './chatSettingsTabs';

test('every Chat settings search result opens the tab that shows it', () => {
  const chatAnchors = [...SETTINGS_ANCHOR_PAGES].filter(([, page]) => page === 'chat').map(([id]) => id);
  expect(chatAnchors.length).toBeGreaterThan(0);
  expect(chatAnchors.filter((id) => chatSettingsTabForSearchTarget(id) === null)).toEqual([]);
});
