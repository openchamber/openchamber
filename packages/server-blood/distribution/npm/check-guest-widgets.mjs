import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
async function exercise(file) {
  const module = name => import(pathToFileURL(file(`lib/${name}.js`)).href);
  const links = await module('guests/links');
  const tracker = await module('trackers/extension-descriptor');
  const sdk = createRequire(file('lib/guests/links.js'));
  const { fillGuestInlineWidget, requestedGuestCapabilities } = await import(pathToFileURL(sdk.resolve('@openchamber/sdk')).href);
  const { guestInlineWidgetSchema, guestInlineWidgetContributionSchema, parseManifestJson } =
    await import(pathToFileURL(sdk.resolve('@openchamber/sdk/schemas')).href);
  const urls = { origin: 'https://tasks.example.org', identifier: 'key-number', item: ['/{segments+}/task/{id}', '/view?id={id}'] };
  const widget = {
    name: 'Tracker', description: 'Issue', args: ['id'], triggers: { urls },
    widget: { parts: [{ text: 'Task {id}' }], action: { service: { path: '/get', body: { id: '{id}' } } } },
    content: { path: '/private' },
  };
  const declared = guestInlineWidgetContributionSchema.parse(widget);
  const [projected] = links.toPublicInlineWidgets([declared]);
  assert.equal(projected.widget, declared.widget);
  assert.notEqual(projected.args, declared.args);
  assert.equal(projected.content, true);
  assert.deepEqual(links.rebuildPublicInlineWidget(projected), projected);
  assert.equal(links.rebuildPublicInlineWidget({ ...projected, urls: { ...projected.urls, identifierPattern: 'invalid' } }), null);
  const filled = guestInlineWidgetSchema.parse(fillGuestInlineWidget(projected.widget, { id: 'a"{url}' }));
  assert.equal(filled.action.service.body.id, 'a"{url}');
  assert.equal(guestInlineWidgetSchema.safeParse({ parts: [] }).success, false);
  const capabilities = requestedGuestCapabilities({ inlineWidgets: [declared] });
  assert.deepEqual(capabilities, ['inlineWidgets']);
  const manifest = parseManifestJson(JSON.stringify({ id: 'tracker', name: 'Tracker', version: '1.0.0', apiVersion: 1,
    contributes: { inlineWidgets: [declared] } }));
  const publicLinks = links.toPublicLinks({ action: 'open', urls });
  assert.deepEqual(links.rebuildPublicLinks(publicLinks), publicLinks);
  const descriptor = tracker.buildExtensionTrackerDescriptor({
    guestId: 'tracker', contribution: { wire: 1, label: 'Tasks', capabilities: { comments: true },
      stateFilters: [], auth: { token: {} }, instances: { kind: 'fixed', origin: urls.origin },
      identifier: urls.identifier, urls: { item: urls.item } },
  });
  assert(Object.isFrozen(descriptor.urlPatterns[1].query));
  assert(Object.isFrozen(descriptor.capabilities.filters));
  const match = tracker.createDescriptorUrlMatcher(descriptor);
  assert.equal(match('https://tasks.example.org/a/b/task/pr-4'), 'PR-4');
  assert.equal(match('https://tasks.example.org/view?id=pr-5'), 'PR-5');
  assert.equal(match('https://other.example.org/view?id=pr-5'), null);
  const errors = ['/', '/..', '/{id}?key={id}', '/{segments+}/{segments+}/{id}'].map(path => {
    try { tracker.compileTrackerUrlTemplate(path, 'number'); } catch (error) { return error.message; }
    assert.fail(path);
  });
  return { projected, filled, capabilities, manifest, publicLinks, descriptor, errors };
}
assert.deepEqual(await exercise(path => require.resolve(`@openchamber/web/server/${path}`)),
  await exercise(path => resolve(reference, path)));
console.log('Public SDK widget schemas, substitution, link round-trip and frozen tracker descriptors match');
