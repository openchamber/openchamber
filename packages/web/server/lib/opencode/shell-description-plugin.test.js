import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Schema } from 'effect';
import { afterEach, describe, expect, it } from 'vitest';

import { materializeShellDescriptionPlugin } from './shell-description-plugin.js';
import { __testing as walkthroughLanguages } from '../walkthrough/languages.js';

const temporaryDirectories = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })));
});

// The shape of OpenCode 2.6.4's shell input, in the schema library it is built with.
const shellTool = () => ({
  name: 'shell',
  input: Schema.Struct({
    command: Schema.String.annotate({ description: 'Shell command string to execute' }),
    workdir: Schema.optionalKey(Schema.String).annotate({ description: 'Working directory to execute the command in.' }),
    background: Schema.optionalKey(Schema.Boolean),
  }),
  options: { codemode: false },
  execute: () => {},
});

const loadPlugin = async (options = {}) => {
  const instanceDir = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-shell-description-'));
  temporaryDirectories.push(instanceDir);
  const directory = await materializeShellDescriptionPlugin({ fsPromises: fs, path, instanceDir, ...options });
  const { default: plugin } = await import(`${pathToFileURL(path.join(directory, 'index.js')).href}?t=${Math.random()}`);
  const transforms = [];
  const hooks = new Map();
  await plugin.setup({
    session: { hook: async (name, callback) => { hooks.set(name, callback); } },
    model: { list: async () => ({ data: [
      { providerID: 'opencode', id: 'big-pickle', cost: [{ input: 0, output: 0 }] },
      { providerID: 'opencode', id: 'paid', cost: [{ input: 0, output: 1 }] },
    ] }) },
    tool: {
      transform: async (callback) => { transforms.push(callback); },
      hook: async (name, callback) => { hooks.set(name, callback); },
    },
  });
  const transform = (...tools) => {
    const byName = new Map(tools.map((tool) => [tool.name, tool]));
    const editor = {
      get: (id) => byName.get(id),
      update: (id, update) => { if (byName.has(id)) update(byName.get(id)); },
    };
    for (const callback of transforms) callback(editor);
  };
  const beforeExecute = (tool, input) => {
    const event = { tool, input };
    hooks.get('execute.before')(event);
    return event.input;
  };
  return { transform, beforeExecute, context: hooks.get('context') };
};

describe('shell description plugin', () => {
  it('keeps the original shell input for free Zen turns and descriptions for other turns', async () => {
    const { transform, context } = await loadPlugin();
    const tool = shellTool();
    const original = Schema.toJsonSchemaDocument(tool.input).schema;
    transform(tool);
    const extended = Schema.toJsonSchemaDocument(tool.input).schema;
    const request = async (id, providerID = 'opencode', input = structuredClone(extended)) => {
      await context({ model: { providerID, id }, tools: { shell: { input } } });
      return input;
    };
    expect(await request('deepseek-v4.1-flash-free')).toEqual(original);
    expect(await request('big-pickle')).toEqual(original);
    expect(await request('paid')).toEqual(extended);
    expect(await request('other-free', 'other')).toEqual(extended);
    const foreign = { properties: { description: { type: 'string', description: 'Native field' } } };
    expect(await request('big-pickle', 'opencode', structuredClone(foreign))).toEqual(foreign);
  });

  it('names the configured UI language directly with a matching example and still strips it for free Zen turns', async () => {
    const zh = await loadPlugin({ locale: 'zh-CN' });
    const zhTool = shellTool();
    const original = Schema.toJsonSchemaDocument(zhTool.input).schema;
    zh.transform(zhTool);
    const zhExtended = Schema.toJsonSchemaDocument(zhTool.input).schema;
    const zhDescription = zhExtended.properties.description.description;
    expect(zhDescription).toContain('MUST be written in Simplified Chinese');
    expect(zhDescription).toContain('Example: "运行 web 包的测试".');
    expect(zhDescription).not.toContain('Run the web package tests');

    const input = structuredClone(zhExtended);
    await zh.context({ model: { providerID: 'opencode', id: 'big-pickle' }, tools: { shell: { input } } });
    expect(input).toEqual(original);

    for (const [locale, name] of Object.entries(walkthroughLanguages.LANGUAGE_NAMES)) {
      if (locale === 'en') continue;
      const loaded = await loadPlugin({ locale });
      const tool = shellTool();
      loaded.transform(tool);
      const description = Schema.toJsonSchemaDocument(tool.input).schema.properties.description.description;
      expect(description).toContain(`MUST be written in ${name}`);
      expect(description).not.toContain('Run the web package tests');
    }

    const en = await loadPlugin({ locale: 'en' });
    const enTool = shellTool();
    en.transform(enTool);
    expect(Schema.toJsonSchemaDocument(enTool.input).schema.properties.description.description).toContain('Write it in English.');

    const unknown = await loadPlugin({ locale: 'xx' });
    const unknownTool = shellTool();
    unknown.transform(unknownTool);
    expect(Schema.toJsonSchemaDocument(unknownTool.input).schema.properties.description.description).toContain('language the user writes in');
  });

  it('offers the model one more optional field and leaves the others as they were', async () => {
    const { transform } = await loadPlugin();
    const tool = shellTool();
    const before = Schema.toJsonSchemaDocument(tool.input).schema;
    const { execute, options } = tool;

    transform(tool);

    const { description, ...others } = Schema.toJsonSchemaDocument(tool.input).schema.properties;
    expect(others).toEqual(before.properties);
    expect(description).toMatchObject({ type: 'string' });
    expect(description.description).toContain('language the user writes in');
    expect(Schema.toJsonSchemaDocument(tool.input).schema.required).toEqual(['command']);
    expect(tool.execute).toBe(execute);
    expect(tool.options).toBe(options);
  });

  it('accepts calls with and without a description', async () => {
    const { transform } = await loadPlugin();
    const tool = shellTool();
    transform(tool);
    const decode = Schema.decodeUnknownSync(tool.input);

    expect(decode({ command: 'ls' })).toEqual({ command: 'ls' });
    expect(decode({ command: 'ls', description: 'List files' })).toEqual({ command: 'ls', description: 'List files' });
  });

  it('leaves a tool it cannot extend, and one that already has a description, alone', async () => {
    const { transform } = await loadPlugin();
    const input = { type: 'object', properties: { command: { type: 'string' } } };
    const foreign = { name: 'shell', input };
    transform(foreign);
    expect(foreign.input).toBe(input);

    const extended = shellTool();
    transform(extended);
    const once = extended.input;
    transform(extended);
    expect(extended.input).toBe(once);

    expect(() => transform({ name: 'read', input })).not.toThrow();
  });

  it('runs a shell call whose description is not text without it, and touches nothing else', async () => {
    const { beforeExecute } = await loadPlugin();
    const broken = { command: 'ls', description: null };

    expect(beforeExecute('shell', broken)).toEqual({ command: 'ls' });
    expect(broken).toEqual({ command: 'ls', description: null });
    expect(beforeExecute('bash', { command: 'ls', description: ['a'] })).toEqual({ command: 'ls' });

    const good = { command: 'ls', description: 'List files' };
    expect(beforeExecute('shell', good)).toBe(good);
    const other = { description: null };
    expect(beforeExecute('subagent', other)).toBe(other);
  });
});
