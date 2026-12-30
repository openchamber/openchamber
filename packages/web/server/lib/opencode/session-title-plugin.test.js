import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

import { materializeSessionTitlePlugin } from './session-title-plugin.js';

const temporaryDirectories = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })));
});

const free = [{ input: 0, output: 0, cache: { read: 0, write: 0 } }];
// OpenCode's catalog as plugins read it: free Zen models are priced at zero,
// and not all of them carry a -free suffix.
const catalog = [
  { providerID: 'opencode', id: 'glm-5.3-flash-free', cost: free },
  { providerID: 'opencode', id: 'big-pickle', cost: free },
  { providerID: 'opencode', id: 'paid-model', cost: [{ input: 3, output: 15, cache: { read: 0.3, write: 3.75 } }] },
  // Free up to a context size, paid above it: not free.
  { providerID: 'opencode', id: 'tiered-model', cost: [...free, { tier: { type: 'context', size: 200000 }, input: 3, output: 15, cache: { read: 0.3, write: 3.75 } }] },
  { providerID: 'other', id: 'glm-5.3-flash-free', cost: free },
];
const modelCatalog = { list: async () => ({ location: { directory: '/repo' }, data: catalog }) };

/** Load the written plugin and register it against a fake plugin context. */
const loadPlugin = async (sessionContext = async () => [], model = modelCatalog) => {
  const instanceDir = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-session-title-'));
  temporaryDirectories.push(instanceDir);
  const directory = await materializeSessionTitlePlugin({ fsPromises: fs, path, instanceDir });
  const { default: plugin } = await import(pathToFileURL(path.join(directory, 'index.js')).href);
  const transforms = [];
  const hooks = new Map();
  await plugin.setup({
    model,
    tool: { transform: async () => {} },
    agent: { transform: async (callback) => { transforms.push(callback); } },
    session: {
      hook: async (name, callback) => { hooks.set(name, callback); },
      context: sessionContext,
    },
  });
  return { directory, plugin, transforms, hooks };
};

/** Load the written plugin and run its agent transform over the given agents. */
const runTransform = async (agents, model) => {
  const { directory, plugin, transforms, hooks } = await loadPlugin(undefined, model);
  const editor = {
    get: (id) => agents.get(id),
    update: (id, update) => {
      if (!agents.has(id)) agents.set(id, { id });
      update(agents.get(id));
    },
  };
  for (const transform of transforms) transform(editor);
  return { directory, plugin, hooks };
};

describe('session title plugin', () => {
  it('is a loadable plugin directory', async () => {
    const { directory, plugin } = await runTransform(new Map());

    const manifest = JSON.parse(await fs.readFile(path.join(directory, 'package.json'), 'utf8'));
    expect(manifest.exports).toEqual({ '.': './index.js' });
    expect(plugin.id).toBe('openchamber-session-title');
  });

  it('replaces the title agent prompt and leaves other agents alone', async () => {
    const title = { id: 'title', system: 'OpenCode title prompt' };
    const build = { id: 'build', system: 'Build prompt' };

    await runTransform(new Map([['title', title], ['build', build]]));

    expect(title.system).toContain('labels a folder');
    expect(title.system).toContain('Most titles are two or three words');
    expect(title.system).toContain('Leave out the name of the project');
    expect(build.system).toBe('Build prompt');
  });

  it('keeps every title example within the four-word limit', async () => {
    const title = { id: 'title', system: 'OpenCode title prompt' };

    await runTransform(new Map([['title', title]]));

    // A weak model copies the example shape, so every example must stay inside
    // the limit the prompt asks for.
    const examples = title.system.split('\n').find((line) => line.startsWith('Examples: ')).slice('Examples: '.length);
    for (const example of examples.split('; ')) {
      const output = example.split(' → ')[1];
      expect(output.split(/\s+/).length).toBeLessThanOrEqual(4);
    }
  });

  it('pins the title language to the user message despite English-dominated examples', async () => {
    const title = { id: 'title', system: 'OpenCode title prompt' };

    await runTransform(new Map([['title', title]]));

    expect(title.system).toContain('Only the user\'s message decides the language');
    // The examples are mostly English (one Ukrainian); a weak model imitates the
    // example language and drifts on a Chinese first message, so the prompt pins
    // the output language and carries an example in another language.
    expect(title.system).toContain('检查项目的 git 记录和未完成的计划 → 项目进度检查');
    // An English first message of one word and a path took the language of
    // that Chinese example, so the prompt says when a path's words count.
    expect(title.system).toContain('Words inside a path or file name count only when the message has no other words');
  });

  it('can register the private reviewer without a title agent', async () => {
    const agents = new Map();

    await runTransform(agents);

    expect(agents.has('title')).toBe(false);
    expect(agents.get('openchamber-private-review')).toMatchObject({ hidden: true, mode: 'primary' });
  });
  it('exposes only private read and submission tools and strips unrelated instructions from reviews', async () => {
    const { hooks } = await loadPlugin();
    const tools = { execute: {}, shell: {}, other_mcp: {}, review_read: {}, review_submit: {} };
    const draft = {
      agent: 'openchamber-private-review', tools: { ...tools }, system: [{ text: 'project notes' }], options: {},
      messages: ['foreign', 'PRIVATE_REVIEW\nGoal'].map((text) => ({ role: 'user', content: [{ type: 'text', text }] })),
    };
    await hooks.get('context')(draft);
    expect(Object.keys(draft.tools)).toEqual(['review_read', 'review_submit']);
    expect(draft.system[0].text).toContain('whether the cost of checking fits the cost of a mistake');
    expect(draft.system[0].text).toContain('one snapshot does not show a trend');
    expect(draft.messages).toHaveLength(1);
    expect(JSON.stringify(draft)).not.toMatch(/foreign|project notes/);
    const ordinary = { agent: 'build', tools };
    await hooks.get('context')(ordinary);
    expect(Object.keys(ordinary.tools)).toEqual(['execute', 'shell', 'other_mcp']);
  });

  it('keeps review tools out of ordinary requests on every model request hook', async () => {
    const { hooks } = await loadPlugin();
    const tools = { execute: {}, shell: {}, review_read: {}, review_submit: {} };
    for (const hookName of ['context', 'compaction', 'generate']) {
      const ordinary = { agent: 'build', tools: { ...tools } };
      await hooks.get(hookName)(ordinary);
      expect(Object.keys(ordinary.tools)).toEqual(['execute', 'shell']);

      const reviewing = {
        agent: 'openchamber-private-review', tools: { ...tools }, system: [{ text: 'project notes' }], options: {},
        messages: [{ role: 'user', content: [{ type: 'text', text: 'PRIVATE_REVIEW\nGoal' }] }],
      };
      await hooks.get(hookName)(reviewing);
      expect(Object.keys(reviewing.tools)).toEqual(['review_read', 'review_submit']);
      if (hookName === 'context') {
        expect(reviewing.system).not.toEqual([{ text: 'project notes' }]);
        expect(reviewing.options.maxTokens).toBe(2400);
      } else {
        expect(reviewing.system).toEqual([{ text: 'project notes' }]);
        expect(reviewing.options.maxTokens).toBeUndefined();
      }
    }
  });

  it('leaves the forced answer tool of a private-review generate request callable', async () => {
    const { hooks } = await loadPlugin();
    // OpenCode offers only `respond` here and requires the model to call it.
    const draft = { agent: 'openchamber-private-review', tools: { respond: {} }, system: [], options: {}, messages: [] };
    await hooks.get('generate')(draft);
    expect(Object.keys(draft.tools)).toEqual(['respond']);

    const regular = { ...draft, tools: { respond: {}, review_read: {} } };
    await hooks.get('context')(regular);
    expect(Object.keys(regular.tools)).toEqual(['review_read']);
  });

  describe('title hook', () => {
    const titleDraft = (text) => ({
      sessionID: 'ses_1',
      system: [],
      messages: [{ role: 'user', content: [{ type: 'text', text: `<message>\n${text}\n</message>` }] }],
      options: {},
    });
    const runHook = async (messages, text) => {
      const { hooks } = await loadPlugin(async ({ sessionID }) => {
        expect(sessionID).toBe('ses_1');
        return messages;
      });
      const draft = titleDraft(text);
      await hooks.get('title')(draft);
      return draft;
    };
    const comment = { type: 'synthetic', text: 'Comment on src/relay.ts:12\nThe reconnect backoff never resets' };

    it('keeps OpenCode free-model titles working while retaining the title style', async () => {
      const title = { id: 'title', system: 'OpenCode title prompt' };
      const { hooks } = await runTransform(new Map([['title', title]]));
      // The gateway answers no title to a replaced prompt on any free Zen model,
      // big-pickle included, which has no -free suffix.
      for (const id of ['glm-5.3-flash-free', 'big-pickle']) {
        const draft = titleDraft('Explain what an API endpoint is.');
        draft.model = { providerID: 'opencode', id, variant: 'default' };
        draft.system = [{ type: 'text', text: title.system }];

        await hooks.get('title')(draft);

        expect(draft.system[0].text).toBe('OpenCode title prompt');
        expect(draft.messages[0].content[1].text).toContain('labels a folder');
      }
    });

    it('goes by the -free suffix when the catalog has no price for the model', async () => {
      const offline = { list: async () => { throw new Error('offline'); } };
      // A response with no body, as a client gives when the read returns nothing.
      const missing = { list: async () => null };
      for (const [catalogSource, id, swapped] of [
        [offline, 'big-pickle', false],
        [offline, 'deepseek-v4.1-flash-free', true],
        [missing, 'big-pickle', false],
        [missing, 'deepseek-v4.1-flash-free', true],
        [modelCatalog, 'unlisted-free', true],
        [modelCatalog, 'unlisted-model', false],
      ]) {
        const title = { id: 'title', system: 'OpenCode title prompt' };
        const { hooks } = await runTransform(new Map([['title', title]]), catalogSource);
        const draft = titleDraft('Explain what an API endpoint is.');
        draft.model = { providerID: 'opencode', id };
        draft.system = [{ type: 'text', text: title.system }];

        await hooks.get('title')(draft);

        expect(draft.system[0].text).toBe(swapped ? 'OpenCode title prompt' : title.system);
        expect(draft.messages[0].content).toHaveLength(swapped ? 2 : 1);
      }
    });

    it('keeps user title overrides and other models unchanged', async () => {
      const title = { id: 'title', system: 'OpenCode title prompt' };
      const { hooks } = await runTransform(new Map([['title', title]]));
      for (const [model, system] of [
        [{ providerID: 'opencode', id: 'glm-5.3-flash-free' }, 'user title prompt'],
        [{ providerID: 'opencode', id: 'paid-model' }, title.system],
        [{ providerID: 'opencode', id: 'tiered-model' }, title.system],
        [{ providerID: 'other', id: 'glm-5.3-flash-free' }, title.system],
      ]) {
        const draft = titleDraft('Explain what an API endpoint is.');
        draft.model = model;
        draft.system = [{ type: 'text', text: system }];
        await hooks.get('title')(draft);
        expect(draft.system[0].text).toBe(system);
        expect(draft.messages[0].content).toHaveLength(1);
      }
    });

    it('keeps attached context on a short free-model prompt', async () => {
      const { transforms, hooks } = await loadPlugin(async () => [comment, { type: 'user', text: 'fix this' }]);
      const title = { id: 'title', system: 'OpenCode title prompt' };
      for (const transform of transforms) transform({ get: () => title, update: (id, update) => update(id === 'title' ? title : { id }) });
      const draft = titleDraft('fix this');
      draft.model = { providerID: 'opencode', id: 'glm-5.3-flash-free' };
      draft.system = [{ type: 'text', text: title.system }];

      await hooks.get('title')(draft);

      expect(draft.system[0].text).toBe('OpenCode title prompt');
      expect(draft.messages[0].content[1].text).toContain('labels a folder');
      expect(draft.messages[0].content[2].text).toContain('The reconnect backoff never resets');
    });

    it('keeps the original prompt scoped to each plugin setup', async () => {
      const { plugin } = await loadPlugin();
      const setup = async (original) => {
        let titleHook;
        const title = { id: 'title', system: original };
        await plugin.setup({
          model: modelCatalog,
          tool: { transform: async () => {} },
          agent: { transform: async (transform) => transform({ get: () => title, update: (id, update) => update(id === 'title' ? title : { id }) }) },
          session: { hook: async (name, hook) => { if (name === 'title') titleHook = hook; }, context: async () => [] },
        });
        return { title, titleHook };
      };
      const a = await setup('original A');
      const b = await setup('original B');
      for (const [instance, expected] of [[a, 'original A'], [b, 'original B']]) {
        const draft = titleDraft('Explain what an API endpoint is.');
        draft.model = { providerID: 'opencode', id: 'glm-5.3-flash-free' };
        draft.system = [{ type: 'text', text: instance.title.system }];
        await instance.titleHook(draft);
        expect(draft.system[0].text).toBe(expected);
      }
    });

    it('adds the context attached to an empty first message', async () => {
      const draft = await runHook([comment, { type: 'user', text: '' }], '');

      expect(draft.messages).toHaveLength(1);
      expect(draft.messages[0].role).toBe('user');
      expect(draft.messages[0].content[0].text).toBe('<message>\n\n</message>');
      expect(draft.messages[0].content[1].text).toContain('The reconnect backoff never resets');
      expect(draft.result).toBeUndefined();
    });

    it('adds the context attached to a very short first message', async () => {
      const draft = await runHook([comment, { type: 'user', text: 'fix this' }], 'fix this');

      expect(draft.messages[0].content[1].text).toContain('The reconnect backoff never resets');
    });

    it('keeps diagnostics from a rejected prompt out of the title of a short retry', async () => {
      const source = 'openchamber-hooks';
      const draft = await runHook([
        { type: 'synthetic', text: 'Hook blocked: UserPromptSubmit', metadata: { source, hookNotice: { status: 'blocked' } } },
        { type: 'synthetic', text: 'private diagnostic', metadata: { source } },
        { type: 'synthetic', text: 'startup policy', metadata: { source, hook_event: 'SessionStart' } },
        comment, { type: 'user', text: 'retry' },
      ], 'retry');
      expect(JSON.stringify(draft.messages)).not.toMatch(/Hook blocked|private diagnostic/);
      expect(draft.messages[0].content[1].text).toContain('startup policy');
      expect(draft.messages[0].content[1].text).toContain('The reconnect backoff never resets');
    });

    it('leaves a first message that names the topic alone', async () => {
      const text = 'Why does the relay reconnect so slowly after sleep?';
      const draft = await runHook([comment, { type: 'user', text }], text);

      expect(draft.messages[0].content).toHaveLength(1);
    });

    it('ignores context sent with later messages', async () => {
      const draft = await runHook([{ type: 'user', text: '' }, comment, { type: 'user', text: '' }], '');

      expect(draft.messages[0].content).toHaveLength(1);
    });

    it('bounds the attached context', async () => {
      const draft = await runHook([{ type: 'synthetic', text: 'x'.repeat(10_000) }, { type: 'user', text: '' }], '');

      expect(draft.messages[0].content[1].text.length).toBeLessThan(2_200);
    });

    it('keeps the message-only title when the session context cannot be read', async () => {
      const { hooks } = await loadPlugin(async () => { throw new Error('offline'); });
      const draft = titleDraft('');

      await hooks.get('title')(draft);

      expect(draft.messages[0].content).toHaveLength(1);
    });
  });
});
