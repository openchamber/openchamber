import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Schema } from 'effect';
import { afterEach, describe, expect, it } from 'vitest';

import { materializeShellDescriptionPlugin } from './shell-description-plugin.js';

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

const loadPlugin = async () => {
  const instanceDir = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-shell-description-'));
  temporaryDirectories.push(instanceDir);
  const directory = await materializeShellDescriptionPlugin({ fsPromises: fs, path, instanceDir });
  const { default: plugin } = await import(pathToFileURL(path.join(directory, 'index.js')).href);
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
  return { transform, beforeExecute, modelRequestHook: (name) => hooks.get(name) };
};

describe('shell description plugin', () => {
  it.each(['context', 'compaction', 'generate'])('keeps the original shell input for free Zen %s requests and descriptions for other requests', async (hookName) => {
    const { transform, modelRequestHook } = await loadPlugin();
    const tool = shellTool();
    const original = Schema.toJsonSchemaDocument(tool.input).schema;
    transform(tool);
    const extended = Schema.toJsonSchemaDocument(tool.input).schema;
    const request = async (id, providerID = 'opencode', input = structuredClone(extended)) => {
      await modelRequestHook(hookName)({ model: { providerID, id }, tools: { shell: { input } } });
      return input;
    };
    expect(await request('deepseek-v4.1-flash-free')).toEqual(original);
    expect(await request('big-pickle')).toEqual(original);
    expect(await request('paid')).toEqual(extended);
    expect(await request('other-free', 'other')).toEqual(extended);
    const foreign = { properties: { description: { type: 'string', description: 'Native field' } } };
    expect(await request('big-pickle', 'opencode', structuredClone(foreign))).toEqual(foreign);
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
    expect(description.description).toContain('why');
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
