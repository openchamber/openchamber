import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/account-sync/adapters', `${name}.js`))
  : `@openchamber/web/server/lib/account-sync/adapters/${name}.js`);
const { createThemesAdapter } = await load('themes');
const { jsonItem, fileItem } = await load('support');
const document = { background: { image: 'art.png' }, fontFiles: ['personal.ttf'], backgroundImageRevision: 'old' };
const themes = new Map([['night', { document, imageName: 'art.png', image: Buffer.from('old'), imageStamp: 's' }]]);
const changes = [];
const adapter = createThemesAdapter({ themeRuntime: {
  async readSyncThemes() { return themes; },
  async importTheme(id, update) {
    assert.equal(id, 'night');
    const change = update(themes);
    changes.push(change);
    return change.result;
  },
} });
const listing = await adapter.list();
const [theme, background] = await Promise.all(listing.items.map(async ({ key, scope }) => {
  const { item, revision } = await adapter.read(key);
  return { key, scope, type: 'put', item, expectedRevision: revision };
}));
assert.deepEqual(theme.item, jsonItem({ background: document.background }));
const stale = await adapter.apply([{ ...background, expectedRevision: null }, theme]);
assert.deepEqual(stale.map(entry => entry.result), ['deferred', 'changed']);
assert.equal(changes[0].document, undefined);
const mismatch = await adapter.apply([theme, { ...background, item: fileItem(Buffer.from('new'), { name: 'other.png' }) }]);
assert.deepEqual(mismatch.map(entry => entry.result), ['deferred', 'deferred']);
const written = await adapter.apply([background, theme]);
assert.equal(changes[2].document.fontFiles, document.fontFiles);
assert.deepEqual(changes[2].background, { name: 'art.png', image: Buffer.from('old') });
assert.deepEqual(written.map(entry => entry.result), ['applied', 'applied']);
console.log(JSON.stringify({ listing, stale, mismatch, written }));
