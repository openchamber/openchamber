import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRoutingStore, parseEffectiveConfig, resolveEffectiveConfig, toStoredConfig } from './store.js';
import { BUILTIN_CATEGORIES } from './defaults.js';

const tempDirs = [];
const tempDir = async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'routing-store-'));
  tempDirs.push(directory);
  return directory;
};

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })));
});

const sampleConfig = (patch = {}) => ({
  enabled: true,
  fallback: { model: { providerID: 'anthropic', modelID: 'claude-sonnet-5' }, variant: 'medium' },
  minConfidence: 0.6,
  preserveCache: true,
  safetyNet: { enabled: true, threshold: 0.6 },
  categories: resolveEffectiveConfig(null).categories,
  ...patch,
});

describe('routing store', () => {
  it('resolves the defaults when nothing is stored', async () => {
    const store = createRoutingStore({ dataDir: await tempDir() });
    const config = await store.readConfig();
    expect(config.enabled).toBe(false);
    expect(config.fallback).toBeNull();
    expect(config.categories.map((c) => c.id)).toEqual(BUILTIN_CATEGORIES.map((c) => c.id));
    expect(config.categories.every((c) => c.builtin && c.enabled && c.model === null)).toBe(true);
  });

  it('stores only deviations from the built-ins and round-trips them', async () => {
    const dir = await tempDir();
    const store = createRoutingStore({ dataDir: dir });
    const config = sampleConfig();
    config.categories[0] = { ...config.categories[0], enabled: false };
    config.categories[3] = { ...config.categories[3], model: { providerID: 'openai', modelID: 'gpt-6-astra' }, variant: 'high', agent: 'plan' };
    config.categories.push({ id: 'my-refactors', builtin: false, enabled: true, name: 'My refactors', description: 'Refactors across modules.', model: null, variant: null, agent: null });
    await store.writeConfig(config);

    const stored = JSON.parse(await fs.readFile(path.join(dir, 'routing.json'), 'utf8'));
    expect(stored.categories).toEqual({
      trivial: { builtin: true, disabled: true },
      hard: { builtin: true, model: { providerID: 'openai', modelID: 'gpt-6-astra' }, variant: 'high', agent: 'plan' },
      'my-refactors': { builtin: false, name: 'My refactors', description: 'Refactors across modules.' },
    });
    expect(await store.readConfig()).toEqual(config);
  });

  it('keeps the cache setting on until it is turned off, also for clients that do not send it', async () => {
    expect(resolveEffectiveConfig(null).preserveCache).toBe(true);
    expect(resolveEffectiveConfig({ version: 1, enabled: true }).preserveCache).toBe(true);

    const store = createRoutingStore({ dataDir: await tempDir() });
    await store.writeConfig(sampleConfig({ preserveCache: false }));
    expect((await store.readConfig()).preserveCache).toBe(false);

    const { preserveCache: _omitted, ...older } = sampleConfig();
    expect(parseEffectiveConfig(older).preserveCache).toBe(true);
  });

  it('records a removed built-in as deleted and keeps the others', async () => {
    const config = sampleConfig();
    config.categories = config.categories.filter((c) => c.id !== 'research');
    const stored = toStoredConfig(config);
    expect(stored.categories.research).toEqual({ builtin: true, deleted: true });
    const resolved = resolveEffectiveConfig(stored);
    expect(resolved.categories.map((c) => c.id)).toEqual(['trivial', 'implement', 'hard']);
  });

  it('applies later built-in text to an untouched category but keeps an edited one', () => {
    const edited = resolveEffectiveConfig({ version: 1, categories: { hard: { builtin: true, description: 'My own hard.' } } });
    expect(edited.categories.find((c) => c.id === 'hard').description).toBe('My own hard.');
    expect(edited.categories.find((c) => c.id === 'trivial').description).toBe(BUILTIN_CATEGORIES[0].description);
  });

  it('rejects a malformed file instead of treating it as empty', async () => {
    const dir = await tempDir();
    await fs.writeFile(path.join(dir, 'routing.json'), '{"version":1,"categories":{"x":{"builtin":false}}}');
    const store = createRoutingStore({ dataDir: dir });
    await expect(store.readConfig()).rejects.toThrow(/Invalid routing.json/);
  });

  it('rejects an invalid PUT body with a 400 status', () => {
    expect(() => parseEffectiveConfig({ enabled: true })).toThrow(expect.objectContaining({ status: 400 }));
    const duplicate = sampleConfig();
    duplicate.categories = [...duplicate.categories, { ...duplicate.categories[0], builtin: false }];
    expect(() => parseEffectiveConfig(duplicate)).toThrow(/Duplicate category id/);
  });

  it('refuses the Auto sentinel as a fallback or category model', () => {
    const asFallback = sampleConfig({ fallback: { model: { providerID: 'openchamber', modelID: 'auto' }, variant: null } });
    expect(() => parseEffectiveConfig(asFallback)).toThrow(/Auto model cannot be a routing target/);
    const asCategory = sampleConfig();
    asCategory.categories = asCategory.categories.map((c, i) => (i === 0 ? { ...c, model: { providerID: 'openchamber', modelID: 'auto' } } : c));
    expect(() => parseEffectiveConfig(asCategory)).toThrow(/Auto model cannot be a routing target/);
  });

  it('keeps the token in its own 0600 file and clears it', async () => {
    const dir = await tempDir();
    const store = createRoutingStore({ dataDir: dir });
    expect(await store.readToken()).toBeNull();
    await store.writeToken('ts-secret');
    expect(await store.readToken()).toBe('ts-secret');
    const stat = await fs.stat(path.join(dir, 'routing-auth.json'));
    if (process.platform !== 'win32') expect(stat.mode & 0o777).toBe(0o600);
    expect(JSON.stringify(JSON.parse(await fs.readFile(path.join(dir, 'routing.json'), 'utf8').catch(() => '{}')))).not.toContain('ts-secret');
    await store.clearToken();
    expect(await store.readToken()).toBeNull();
  });

  it('round-trips the classifier pick and reads a broken file as no pick', async () => {
    const dir = await tempDir();
    const store = createRoutingStore({ dataDir: dir });
    expect(await store.readClassifierSource()).toBeNull();
    await store.writeClassifierSource('zen-key');
    expect(await store.readClassifierSource()).toBe('zen-key');
    await fs.writeFile(path.join(dir, 'classification.json'), '{"version":1,"source":"cloudflare"}');
    expect(await store.readClassifierSource()).toBeNull();
    await store.writeClassifierSource('custom');
    expect(await store.readClassifierSource()).toBe('custom');
    await store.writeClassifierSource('openai-decisions');
    expect(await createRoutingStore({ dataDir: dir }).readClassifierSource()).toBe('openai-decisions');
  });

  it('returns the saved classifier pick if a concurrent read captured the previous file', async () => {
    const store = createRoutingStore({ dataDir: await tempDir() });
    await store.writeClassifierSource('openai-decisions');
    const started = Promise.withResolvers();
    const resume = Promise.withResolvers();
    const readFile = fs.readFile.bind(fs);
    const read = vi.spyOn(fs, 'readFile').mockImplementationOnce(async (...args) => {
      const previous = await readFile(...args);
      started.resolve();
      await resume.promise;
      return previous;
    });
    try {
      const pending = store.readClassifierSource();
      await started.promise;
      await store.writeClassifierSource('off');
      resume.resolve();
      await expect(pending).resolves.toBe('off');
    } finally {
      read.mockRestore();
    }
  });

  it('keeps the custom endpoint in its own 0600 file, round-trips it and clears it', async () => {
    const dir = await tempDir();
    const store = createRoutingStore({ dataDir: dir });
    expect(await store.readCustomEndpoint()).toBeNull();
    const endpoint = { url: 'https://jev.example.com/v1/systemone', model: 'jev-latest', key: 'own-secret' };
    await store.writeCustomEndpoint(endpoint);
    await store.writeToken('ts-secret');
    expect(await store.readCustomEndpoint()).toEqual(endpoint);
    expect(await store.readToken()).toBe('ts-secret');
    const stat = await fs.stat(path.join(dir, 'classifier-endpoint.json'));
    if (process.platform !== 'win32') expect(stat.mode & 0o777).toBe(0o600);
    await store.writeCustomEndpoint({ url: endpoint.url, model: 'jev-1.13' });
    expect(await store.readCustomEndpoint()).toEqual({ url: endpoint.url, model: 'jev-1.13' });
    await store.clearCustomEndpoint();
    expect(await store.readCustomEndpoint()).toBeNull();
    expect(await store.readToken()).toBe('ts-secret');
  });

  it.each(['replace', 'delete'])('sees a confirmed endpoint %s even if a read captured the old file', async (change) => {
    const dir = await tempDir();
    const store = createRoutingStore({ dataDir: dir });
    const original = { url: 'https://old.example/decision', model: 'fixture' };
    const replacement = { ...original, url: 'https://new.example/decision' };
    await store.writeCustomEndpoint(original);
    const started = Promise.withResolvers();
    const resume = Promise.withResolvers();
    const readFile = fs.readFile.bind(fs);
    const read = vi.spyOn(fs, 'readFile').mockImplementationOnce(async (...args) => {
      const previous = await readFile(...args);
      started.resolve();
      await resume.promise;
      return previous;
    });
    try {
      const pending = store.readCustomEndpoint();
      await started.promise;
      if (change === 'replace') await store.writeCustomEndpoint(replacement);
      else await store.clearCustomEndpoint();
      resume.resolve();
      await expect(pending).resolves.toEqual(change === 'replace' ? replacement : null);
    } finally {
      read.mockRestore();
    }
  });

  it('keeps the Gemini key in its own 0600 file apart from the TypeSafe key, and reads a broken file as none', async () => {
    const dir = await tempDir();
    const store = createRoutingStore({ dataDir: dir });
    expect(await store.readGeminiKey()).toBeNull();
    await store.writeToken('ts-secret');
    await store.writeGeminiKey('g-secret');
    expect(await store.readGeminiKey()).toBe('g-secret');
    expect(await store.readToken()).toBe('ts-secret');
    const file = path.join(dir, 'classifier-gemini-key.json');
    if (process.platform !== 'win32') expect((await fs.stat(file)).mode & 0o777).toBe(0o600);
    await store.writeClassifierSource('gemini');
    expect(await store.readClassifierSource()).toBe('gemini');
    await store.clearGeminiKey();
    expect(await store.readGeminiKey()).toBeNull();
    expect(await store.readToken()).toBe('ts-secret');
    await fs.writeFile(file, '{"key":');
    expect(await store.readGeminiKey()).toBeNull();
  });

  it('reads a hand-edited custom endpoint with an unsafe URL as none', async () => {
    const dir = await tempDir();
    const store = createRoutingStore({ dataDir: dir });
    await fs.writeFile(path.join(dir, 'classifier-endpoint.json'), JSON.stringify({ version: 1, endpoint: { url: 'file:///etc/hosts', model: 'jev-latest' } }));
    expect(await store.readCustomEndpoint()).toBeNull();
  });
});
