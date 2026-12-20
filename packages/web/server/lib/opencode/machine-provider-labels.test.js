import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, expect, it, vi } from 'vitest';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'provider-labels-'));
vi.stubEnv('XDG_CONFIG_HOME', path.join(root, 'xdg'));
vi.stubEnv('OPENCODE_CONFIG', '');
const { machineProviderLabels, providerLabelEdit } = await import('./machine-provider-labels.js');
afterAll(() => { vi.unstubAllEnvs(); fs.rmSync(root, { recursive: true, force: true }); });

it('rejects a partial base price and clears the base without erasing its tiers', () => {
  const dir = path.join(root, 'prices');
  fs.mkdirSync(dir);
  const file = path.join(dir, 'opencode.json');
  const tier = { tier: { type: 'context', size: 1000 }, input: 2, output: 3 };
  fs.writeFileSync(file, JSON.stringify({ providers: { sample: { models: { m: { cost: [tier] } } } } }));
  const edit = (fields) => machineProviderLabels('sample', dir, { providerID: 'sample', models: [],
    version: machineProviderLabels('sample', dir).version, metadata: [{ id: 'm', fields }] });
  expect(edit({ inputPrice: 1 })).toBeNull();
  expect(edit({ inputPrice: 1, outputPrice: 2 })).not.toBeNull();
  expect(edit({ inputPrice: null, outputPrice: null })).not.toBeNull();
  expect(JSON.parse(fs.readFileSync(file)).providers.sample.models.m.cost).toEqual([tier]);
});

it('updates public model fields and a supplied header without projecting or replacing private overlays', () => {
  const dir = path.join(root, 'metadata');
  fs.mkdirSync(dir);
  const file = path.join(dir, 'opencode.json');
  const privateHeaders = { Authorization: 'private-fixture' };
  fs.writeFileSync(file, JSON.stringify({ providers: { sample: { headers: privateHeaders, models: {
    model: { variants: [{ id: 'high', headers: privateHeaders }], cost: { input: 1, output: 2 }, limit: { context: 10 } },
  } } } }));
  const before = machineProviderLabels('sample', dir);
  expect(JSON.stringify(before)).not.toContain('private-fixture');
  const edit = providerLabelEdit.parse({ providerID: 'sample', version: before.version, models: [],
    header: { name: 'X-Test', value: 'write-only' }, limits: [{ id: 'model', output: 5 }],
    metadata: [{ id: 'model', fields: { inputPrice: 3, tools: true, variants: ['low', 'high'] } }] });
  expect(machineProviderLabels('sample', dir, edit)).not.toBeNull();
  const saved = JSON.parse(fs.readFileSync(file)).providers.sample;
  expect(saved.headers).toEqual({ ...privateHeaders, 'X-Test': 'write-only' });
  expect(saved.models.model).toMatchObject({ cost: { input: 3, output: 2 }, limit: { context: 10, output: 5 },
    variants: [{ id: 'low' }, { id: 'high', headers: privateHeaders }], capabilities: { tools: true } });
  expect(JSON.stringify(machineProviderLabels('sample', dir))).not.toContain('write-only');
});

it('writes only requested labels in the last provider layer and preserves untouched labels verbatim', () => {
  const checkout = path.join(root, 'checkout');
  fs.mkdirSync(checkout);
  const providerID = 'custom:fixture';
  const inherited = { name: 'Base', models: { first: { name: ' padded ' }, second: { name: 'm'.repeat(600) } } };
  const lower = path.join(checkout, 'opencode.json');
  const upper = path.join(checkout, 'opencode.jsonc');
  const serialize = (provider) => JSON.stringify({ providers: { [providerID]: provider } });
  fs.writeFileSync(lower, serialize(inherited));
  fs.writeFileSync(upper, serialize({ name: 'Override', headers: { fixture: 'fixture-only' } }));
  const view = machineProviderLabels(providerID, checkout);
  expect(view.name).toBe('Override');
  const edit = providerLabelEdit.parse({ providerID, version: view.version, name: 'Renamed', models: [] });
  expect(machineProviderLabels(providerID, checkout, edit)).not.toBeNull();
  expect(machineProviderLabels(providerID, checkout, edit)).toBeNull();
  expect(machineProviderLabels(providerID, checkout)).toMatchObject({ name: 'Renamed', models: view.models });
  expect(fs.readFileSync(lower, 'utf8')).toBe(serialize(inherited));
  expect(JSON.parse(fs.readFileSync(upper)).providers[providerID]).toEqual({ name: 'Renamed', headers: { fixture: 'fixture-only' } });
});

it('finds a provider only in the second project file and leaves an invalid ancestor untouched', () => {
  const checkout = path.join(root, 'parent', 'repo');
  fs.mkdirSync(checkout, { recursive: true });
  const broken = path.join(root, 'parent', 'opencode.json');
  fs.writeFileSync(broken, '{ broken');
  fs.writeFileSync(path.join(checkout, 'opencode.json'), '{}');
  fs.writeFileSync(path.join(checkout, 'opencode.jsonc'), '{"providers":{"fixture":{"name":"Original"}}}');
  const view = machineProviderLabels('fixture', checkout);
  expect(view?.name).toBe('Original');
  machineProviderLabels('fixture', checkout, { providerID: 'fixture', version: view.version, name: 'Renamed', models: [] });
  expect(machineProviderLabels('fixture', checkout)?.name).toBe('Renamed');
  expect(fs.readFileSync(broken, 'utf8')).toBe('{ broken');
});

it('adds and removes checkout-owned models without deleting inherited models or overwriting new private settings', () => {
  const checkout = path.join(root, 'membership');
  fs.mkdirSync(checkout);
  const lower = path.join(checkout, 'opencode.json');
  const upper = path.join(checkout, 'opencode.jsonc');
  fs.writeFileSync(lower, '{"providers":{"x":{"models":{"base":{"name":"Base"}}}}}');
  const write = (header) => fs.writeFileSync(upper, JSON.stringify({ providers: { x: { models: { local: { name: 'Local', headers: { fixture: header } } } } } }));
  write('initial');
  const base = { providerID: 'x', models: [], version: machineProviderLabels('x', checkout).version };
  expect(machineProviderLabels('x', checkout, { ...base, remove: ['base'] })).toBeNull();
  write('new');
  const change = { ...base, remove: ['local'], add: [{ id: 'added', name: 'Added' }] };
  expect(machineProviderLabels('x', checkout, change)).toBeNull();
  change.version = machineProviderLabels('x', checkout).version;
  expect(machineProviderLabels('x', checkout, change)).not.toBeNull();
  expect(machineProviderLabels('x', checkout).models).toEqual([{ id: 'base', name: 'Base', removable: false, enabled: true }, { id: 'added', name: 'Added', removable: true, enabled: true }]);
});

it('does not remove a disabling override or count it as a selectable replacement', () => {
  const dir = path.join(root, 'disabled-models');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'opencode.json'), '{"providers":{"x":{"models":{"catalog":{"disabled":true},"only":{"name":"Only"}}}}}');
  const view = machineProviderLabels('x', dir);
  expect(view.models.find((row) => row.id === 'catalog')).toMatchObject({ removable: false, enabled: false });
  for (const id of ['catalog', 'only']) expect(machineProviderLabels('x', dir, { providerID: 'x', version: view.version, models: [], remove: [id] })).toBeNull();
});

it.each([
  ['provider', true],
  ['providers', false],
])('interprets model activation using the %s section rules', (section, off) => {
  const dir = path.join(root, section);
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'opencode.json'), JSON.stringify({ [section]: { x: { models: {
    old: { status: 'deprecated', disabled: false }, current: { name: 'Current' },
  } } } }));
  const view = machineProviderLabels('x', dir);
  expect(view.models.find((row) => row.id === 'old').enabled).toBe(!off);
  expect(Boolean(machineProviderLabels('x', dir, { providerID: 'x', version: view.version, models: [], remove: ['current'] }))).toBe(!off);
});

it('sets and clears the OpenAI-compatible image package when toggling a remote model between image and chat', () => {
  const dir = path.join(root, 'image-package');
  fs.mkdirSync(dir);
  const file = path.join(dir, 'opencode.json');
  fs.writeFileSync(file, JSON.stringify({ providers: { sample: {
    package: 'aisdk:@ai-sdk/openai-compatible',
    models: { paint: { name: 'Paint' }, custom: { name: 'Custom', package: '@opencode/ai/providers/openrouter/images' } },
  } } }));
  const toggle = (id, type) => machineProviderLabels('sample', dir, {
    providerID: 'sample', models: [], version: machineProviderLabels('sample', dir).version, metadata: [{ id, fields: { type } }],
  });
  expect(toggle('paint', 'image')).not.toBeNull();
  expect(JSON.parse(fs.readFileSync(file)).providers.sample.models.paint).toMatchObject({
    name: 'Paint', type: 'image', package: '@opencode/ai/providers/openai-compatible/images',
  });
  expect(toggle('custom', 'image')).not.toBeNull();
  expect(JSON.parse(fs.readFileSync(file)).providers.sample.models.custom.package).toBe('@opencode/ai/providers/openrouter/images');
  expect(toggle('paint', 'chat')).not.toBeNull();
  expect(JSON.parse(fs.readFileSync(file)).providers.sample.models.paint).toEqual({ name: 'Paint', type: 'chat' });
});

it('uses the packages inherited from a lower config layer when marking a project model as an image model', () => {
  const dir = path.join(root, 'inherited-image-package');
  const userFile = path.join(root, 'xdg', 'opencode', 'opencode.json');
  fs.mkdirSync(dir);
  fs.mkdirSync(path.dirname(userFile), { recursive: true });
  const userConfig = JSON.stringify({ providers: { layered: {
    package: 'aisdk:@ai-sdk/openai-compatible',
    models: { custom: { package: '@opencode/ai/providers/openrouter/images' } },
  } } });
  fs.writeFileSync(userFile, userConfig);
  const file = path.join(dir, 'opencode.json');
  fs.writeFileSync(file, JSON.stringify({ providers: { layered: { models: { paint: { name: 'Paint' }, custom: { name: 'Custom' } } } } }));
  expect(machineProviderLabels('layered', dir, {
    providerID: 'layered', models: [], version: machineProviderLabels('layered', dir).version,
    metadata: ['paint', 'custom'].map((id) => ({ id, fields: { type: 'image' } })),
  })).not.toBeNull();
  expect(JSON.parse(fs.readFileSync(file)).providers.layered).toEqual({ models: {
    paint: { name: 'Paint', type: 'image', package: '@opencode/ai/providers/openai-compatible/images' },
    custom: { name: 'Custom', type: 'image' },
  } });
  expect(fs.readFileSync(userFile, 'utf8')).toBe(userConfig);
});
