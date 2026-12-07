import fs from 'node:fs/promises';
import path from 'node:path';

import { check, eventually, startStand } from '../stand.js';

import type { JsonObject } from '@openchamber/account-core';

type Settings = JsonObject;

const stand = await startStand();
const [a, b] = stand.instances;
if (!a || !b) throw new Error('The stand needs two instances');
const settingsOf = (instance: typeof a, surface = 'web') => instance.api<Settings>('/api/config/settings', { query: { surface } });
const save = (instance: typeof a, changes: Settings, surface = 'web') =>
  instance.api('/api/config/settings', { method: 'PUT', body: changes, query: { surface } });

try {
  await save(a, { themeId: 'stand-nord', locale: 'uk', nativeNotificationsEnabled: true });
  await save(a, { fontSize: 120 }, 'mobile');
  await save(b, { themeId: 'b-own-theme' });
  await a.syncNow('profile');
  await b.syncNow('profile');
  const firstStatus = await b.syncStatus();
  check(JSON.stringify(firstStatus.status).includes('"profile":{"state":"needs-choice"'), 'b, which has its own settings, asks before its first sync');
  await b.api('/api/openchamber-account/sync/first-sync', { body: { choice: 'account' } });
  await b.syncNow('profile');
  const onB = await settingsOf(b);
  check(onB.themeId === 'stand-nord' && onB.locale === 'uk', 'a profile change on a reaches b');
  check(onB.nativeNotificationsEnabled !== true, 'a machine-bound key stays on a');
  check((await settingsOf(b, 'mobile')).fontSize === 120, 'a per-surface value keeps its surface on b');

  await save(a, { themeId: 'stand-dracula' });
  await save(b, { locale: 'de' });
  await a.syncNow('profile');
  await b.syncNow('profile');
  await a.syncNow('profile');
  for (const instance of [a, b]) {
    const settings = await settingsOf(instance);
    check(settings.themeId === 'stand-dracula' && settings.locale === 'de', `different keys edited on both machines both survive on ${instance.name}`);
  }

  const preferencesFile = path.join(a.dataDir, 'preferences.json');
  const preferences = JSON.parse(await fs.readFile(preferencesFile, 'utf8'));
  preferences.fields.responseStyleCustomInstructions = { value: 'typed in an editor', updatedAt: Date.now() };
  await fs.writeFile(preferencesFile, JSON.stringify(preferences, null, 2));
  const edited = Date.now();
  await eventually(async () => (await settingsOf(a)).responseStyleCustomInstructions === 'typed in an editor', 'a reads the edited file').catch(async (error) => {
    console.log(JSON.stringify(await settingsOf(a)).slice(0, 400));
    throw error;
  });
  await eventually(async () => (await settingsOf(b)).responseStyleCustomInstructions === 'typed in an editor', 'a preferences.json edited in an editor on a reaches b without a manual sync', 30_000).catch(async (error) => {
    console.log('a', JSON.stringify((await a.syncStatus()).status), 'commits', stand.server.commits());
    console.log('b', JSON.stringify((await b.syncStatus()).status));
    throw error;
  });
  console.log(`  (took ${Date.now() - edited} ms)`);
} finally {
  await stand.stop();
}
