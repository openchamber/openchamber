import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/notifications', `${name}.js`))
  : `@openchamber/web/server/lib/notifications/${name}.js`);
const locales = await load('template-locales');
const { pullRequestNotificationTitle } = await load('pull-request-locales');
const tags = Object.keys(locales.NOTIFICATION_TEXT_BY_LOCALE);
assert.equal(tags.length, 17);
for (const tag of tags) {
  const regional = ` ${tag.toUpperCase().replace('-', '_')}_test `;
  assert.equal(locales.normalizeNotificationLocale(regional), tag);
  assert.equal(locales.notificationTexts(regional), locales.NOTIFICATION_TEXT_BY_LOCALE[tag]);
  const templates = locales.defaultNotificationTemplates(regional);
  assert.notEqual(templates.completion, templates.subtask);
  const titles = ['merged', 'closed', 'removed', 'checks-failed'].map(event => pullRequestNotificationTitle(tag, event));
  console.log(JSON.stringify([tag, locales.notificationTexts(tag), templates, titles]));
}
assert.equal(locales.normalizeNotificationLocale('pt'), 'en');
assert.equal(locales.normalizeNotificationLocale(null), 'en');
assert.equal(locales.renderNotificationText('{a} {b} {c}', { a: 0, c: 'x' }), '0  x');
assert.deepEqual(locales.withTemplateDefaults({ title: ' x ', message: '  ' }, { title: 'other', message: 'ok' }), { title: ' x ', message: 'ok' });
