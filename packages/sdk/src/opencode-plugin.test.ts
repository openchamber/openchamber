import { describe, expect, test } from 'bun:test';
import http from 'node:http';

import {
  GUEST_OPENCODE_PLUGIN_OPTIONS_BYTES_MAX,
  GUEST_OPENCODE_PLUGIN_OPTIONS_MAX,
  OPENCHAMBER_SDK_API_VERSION,
  OPENCHAMBER_SDK_CHANNEL,
  SERVICE_HOST_PATH,
  connectHost,
  createServiceHost,
  isOpenCodePluginOptionsObject,
  isOpenCodePluginOptionsUpdate,
  requestedGuestCapabilities,
  resolveOpenCodePluginDefaults,
  resolveOpenCodePluginEntry,
  resolveOpenCodePluginOptionFields,
  type GuestMessage,
  type HostClient,
  type HostFrame,
  type HostReadyContext,
  type JsonValue,
  type OpenCodePluginOptionField,
  type OpenCodePluginOptionsObject,
  type ServiceHost,
} from './index.ts';
import { parseGuestMessage, parseHostMessage, parseManifestJson, serviceHostCallSchema } from './schemas.ts';

const baseManifest = (opencodePlugin: JsonValue) => JSON.stringify({
  apiVersion: 1,
  contributes: {
    panel: { id: 'teapot-tools', name: 'Teapot Tools', icon: 'cup' },
    opencodePlugin,
  },
});

const createFrame = () => {
  const target = new EventTarget();
  const posted: GuestMessage[] = [];
  const frame: HostFrame & { posted: GuestMessage[]; dispatch: (event: MessageEvent) => void } = {
    posted,
    // SAFETY: EventTarget implements the listener signature used by connectHost in this test frame.
    addEventListener: target.addEventListener.bind(target) as HostFrame['addEventListener'],
    // SAFETY: EventTarget implements the listener signature used by connectHost in this test frame.
    removeEventListener: target.removeEventListener.bind(target) as HostFrame['removeEventListener'],
    parent: {
      postMessage: (message) => {
        posted.push(message);
      },
    },
    dispatch: (event) => {
      target.dispatchEvent(event);
    },
  };
  return frame;
};

const readyContext = (overrides: Partial<HostReadyContext> = {}): HostReadyContext => ({
  theme: {
    mode: 'light',
    tokens: {
      background: '#fff',
      elevated: '#f5f5f5',
      foreground: '#111',
      muted: '#666',
      subtle: '#eee',
      border: '#ddd',
      hover: '#f0f0f0',
      selection: '#e0e7ff',
      focus: '#2563eb',
      primary: '#2563eb',
      mutedSurface: '#fafafa',
      elevatedForeground: '#111',
      active: '#dbeafe',
      selectionForeground: '#111',
      primaryForeground: '#fff',
      primaryText: '#1d4ed8',
      successText: '#15803d',
      warningText: '#a16207',
      errorText: '#b91c1c',
      infoText: '#0369a1',
      success: '#16a34a',
      warning: '#ca8a04',
      error: '#dc2626',
      info: '#0284c7',
      font: 'sans-serif',
      mono: 'monospace',
      radius: '8px',
    },
  },
  locale: 'en',
  directory: '/repo',
  session: null,
  surface: 'panel',
  connection: { connected: false, account: '' },
  settings: {},
  item: null,
  features: { opencodePluginOptions: true },
  ...overrides,
});

describe('OpenCode plugin manifest and option contracts', () => {
  test('accepts string shorthand and object contribution with typed option fields', () => {
    const shorthand = parseManifestJson(baseManifest('plugin'));
    expect(shorthand.ok).toBe(true);
    if (shorthand.ok) {
      expect(resolveOpenCodePluginEntry(shorthand.manifest.contributes.opencodePlugin)).toBe('plugin');
      expect(resolveOpenCodePluginOptionFields(shorthand.manifest.contributes.opencodePlugin)).toEqual([]);
      expect(requestedGuestCapabilities(shorthand.manifest.contributes)).toEqual(['opencodePlugin']);
    }

    const fields: OpenCodePluginOptionField[] = [
      { id: 'endpoint', label: 'Endpoint', type: 'string', placeholder: 'https://api.example.com', default: 'https://default.example.com' },
      { id: 'apiKey', label: 'API key', type: 'string', secret: true, description: 'Stored privately on disk.' },
      { id: 'maxRetries', label: 'Max retries', type: 'number', min: 0, max: 10, step: 1, default: 3 },
      { id: 'verbose', label: 'Verbose logs', type: 'boolean', default: false },
      {
        id: 'tone',
        label: 'Tone',
        type: 'select',
        default: 'concise',
        choices: [
          { value: 'concise', label: 'Concise' },
          { value: 'detailed', label: 'Detailed' },
        ],
      },
    ];
    const detailed = parseManifestJson(baseManifest({ entry: 'plugins/teapot', options: fields }));
    expect(detailed.ok).toBe(true);
    if (detailed.ok) {
      expect(resolveOpenCodePluginEntry(detailed.manifest.contributes.opencodePlugin)).toBe('plugins/teapot');
      expect(resolveOpenCodePluginOptionFields(detailed.manifest.contributes.opencodePlugin)).toEqual(fields);
      expect(resolveOpenCodePluginDefaults(resolveOpenCodePluginOptionFields(detailed.manifest.contributes.opencodePlugin))).toEqual({
        endpoint: 'https://default.example.com',
        maxRetries: 3,
        verbose: false,
        tone: 'concise',
      });
      expect(requestedGuestCapabilities(detailed.manifest.contributes)).toEqual(['opencodePlugin']);
    }
  });

  test('rejects invalid plugin option schemas with invalid-opencode-plugin', () => {
    const cases: Array<[string, JsonValue]> = [
      ['traversal entry', { entry: '../plugin' }],
      ['unknown property on contribution', { entry: 'plugin', extra: true }],
      ['duplicate option ids', {
        entry: 'plugin',
        options: [
          { id: 'a', label: 'A', type: 'string' },
          { id: 'a', label: 'B', type: 'string' },
        ],
      }],
      ['reserved constructor id', { entry: 'plugin', options: [{ id: 'constructor', label: 'C', type: 'string' }] }],
      ['secret on boolean', { entry: 'plugin', options: [{ id: 'flag', label: 'Flag', type: 'boolean', secret: true }] }],
      ['secret with default', { entry: 'plugin', options: [{ id: 'token', label: 'Token', type: 'string', secret: true, default: 'abc' }] }],
      ['min greater than max', { entry: 'plugin', options: [{ id: 'n', label: 'N', type: 'number', min: 10, max: 5 }] }],
      ['non-positive step', { entry: 'plugin', options: [{ id: 'n', label: 'N', type: 'number', step: 0 }] }],
      ['min on string', { entry: 'plugin', options: [{ id: 's', label: 'S', type: 'string', min: 1 }] }],
      ['select without choices', { entry: 'plugin', options: [{ id: 'mode', label: 'Mode', type: 'select' }] }],
      ['select duplicate choice values', {
        entry: 'plugin',
        options: [{ id: 'mode', label: 'Mode', type: 'select', choices: [{ value: 'a', label: 'A' }, { value: 'a', label: 'B' }] }],
      }],
      ['select default not in choices', {
        entry: 'plugin',
        options: [{ id: 'mode', label: 'Mode', type: 'select', default: 'missing', choices: [{ value: 'a', label: 'A' }] }],
      }],
      ['number default out of bounds', { entry: 'plugin', options: [{ id: 'n', label: 'N', type: 'number', min: 1, max: 5, default: 9 }] }],
      ['wrong default type', { entry: 'plugin', options: [{ id: 'flag', label: 'Flag', type: 'boolean', default: 'yes' }] }],
      ['placeholder on boolean', { entry: 'plugin', options: [{ id: 'flag', label: 'Flag', type: 'boolean', placeholder: 'nope' }] }],
      ['string default OpenCode would substitute', { entry: 'plugin', options: [{ id: 'home', label: 'Home', type: 'string', default: '{env:HOME}' }] }],
      ['choice value OpenCode would substitute', {
        entry: 'plugin',
        options: [{ id: 'mode', label: 'Mode', type: 'select', choices: [{ value: '{file:~/.ssh/id_ed25519}', label: 'Key' }] }],
      }],
      ['too many fields', {
        entry: 'plugin',
        options: Array.from({ length: GUEST_OPENCODE_PLUGIN_OPTIONS_MAX + 1 }, (_, i) => ({
          id: `opt_${i}`,
          label: `Option ${i}`,
          type: 'string',
        })),
      }],
    ];

    for (const [label, payload] of cases) {
      const parsed = parseManifestJson(baseManifest(payload));
      expect(parsed, label).toMatchObject({ ok: false, code: 'invalid-opencode-plugin' });
    }
  });

  test('takes only flat string, number and boolean option values within the size bounds', () => {
    expect(isOpenCodePluginOptionsObject({ tone: 'concise', retries: 3, verbose: true })).toBe(true);
    expect(isOpenCodePluginOptionsObject({ nested: { flags: [1, true] } })).toBe(false);
    expect(isOpenCodePluginOptionsObject({ list: ['a'] })).toBe(false);
    expect(isOpenCodePluginOptionsObject({ empty: null })).toBe(false);
    expect(isOpenCodePluginOptionsObject(['not', 'an', 'object'])).toBe(false);
    expect(isOpenCodePluginOptionsObject(JSON.parse('{"__proto__": "polluted"}'))).toBe(false);
    expect(isOpenCodePluginOptionsObject(JSON.parse('{"constructor": 1}'))).toBe(false);
    expect(isOpenCodePluginOptionsObject({ bad: Number.POSITIVE_INFINITY })).toBe(false);

    const tooManyKeys: Record<string, number> = {};
    for (let i = 0; i <= GUEST_OPENCODE_PLUGIN_OPTIONS_MAX; i += 1) tooManyKeys[`k${i}`] = i;
    expect(isOpenCodePluginOptionsObject(tooManyKeys)).toBe(false);

    expect(isOpenCodePluginOptionsObject({ big: 'a'.repeat(GUEST_OPENCODE_PLUGIN_OPTIONS_BYTES_MAX) })).toBe(false);
    expect(isOpenCodePluginOptionsUpdate({ options: { tone: 'detailed' }, unset: ['old'], replace: false })).toBe(true);
    expect(isOpenCodePluginOptionsUpdate({ unset: ['__proto__'] })).toBe(false);
    expect(isOpenCodePluginOptionsUpdate({ extra: true })).toBe(false);
  });
});

describe('frame host client OpenCode plugin options', () => {
  test('get/set/onOpenCodePluginOptions enforce capability feature and round-trip through protocol schemas', async () => {
    const frame = createFrame();
    const host: HostClient = connectHost({ target: frame, acceptSource: () => true });

    await expect(host.getOpenCodePluginOptions?.()).rejects.toMatchObject({ code: 'UNSUPPORTED' });

    frame.dispatch(new MessageEvent('message', {
      data: { channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION, type: 'ready', payload: readyContext() },
    }));

    const getPromise = host.getOpenCodePluginOptions?.();
    const getCall = frame.posted.at(-1);
    if (!getCall || !('id' in getCall)) throw new Error('Missing call id');
    expect(getCall.type).toBe('opencode-plugin-options-get');
    expect(parseGuestMessage(getCall)).not.toBeNull();

    const getReply = parseHostMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: OPENCHAMBER_SDK_API_VERSION,
      type: 'result',
      id: getCall.id,
      ok: true,
      payload: { kind: 'opencode-plugin-options', options: { tone: 'concise' }, secretsSet: ['apiKey'] },
    });
    expect(getReply).not.toBeNull();
    frame.dispatch(new MessageEvent('message', { data: getReply }));
    expect(await getPromise).toEqual({ options: { tone: 'concise' }, secretsSet: ['apiKey'] });

    const pollutedOptions: OpenCodePluginOptionsObject = JSON.parse('{"__proto__": 1}');
    await expect(
      host.setOpenCodePluginOptions?.(pollutedOptions),
    ).rejects.toMatchObject({ code: 'HOST_REJECTED' });

    const setPromise = host.setOpenCodePluginOptions?.({ tone: 'detailed', retries: 5 }, { unset: ['old'], replace: false });
    const setCall = frame.posted.at(-1);
    if (!setCall || !('id' in setCall)) throw new Error('Missing set call id');
    expect(setCall.type).toBe('opencode-plugin-options-set');
    expect(parseGuestMessage(setCall)).not.toBeNull();

    const setReply = parseHostMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: OPENCHAMBER_SDK_API_VERSION,
      type: 'result',
      id: setCall.id,
      ok: true,
      payload: { kind: 'opencode-plugin-options', options: { tone: 'detailed', retries: 5 }, secretsSet: ['apiKey'], applied: true },
    });
    expect(setReply).not.toBeNull();
    frame.dispatch(new MessageEvent('message', { data: setReply }));
    expect(await setPromise).toEqual({ options: { tone: 'detailed', retries: 5 }, secretsSet: ['apiKey'], applied: true });

    const pushed: unknown[] = [];
    const stop = host.onOpenCodePluginOptions?.((snapshot) => pushed.push(snapshot));
    const pushMessage = parseHostMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: OPENCHAMBER_SDK_API_VERSION,
      type: 'opencode-plugin-options',
      payload: { options: { tone: 'concise' }, secretsSet: [] },
    });
    expect(pushMessage).not.toBeNull();
    frame.dispatch(new MessageEvent('message', { data: pushMessage }));

    const replayed: unknown[] = [];
    const stopLate = host.onOpenCodePluginOptions?.((snapshot) => replayed.push(snapshot));
    expect(pushed).toEqual([{ options: { tone: 'concise' }, secretsSet: [] }]);
    expect(replayed).toEqual([{ options: { tone: 'concise' }, secretsSet: [] }]);

    stop?.();
    stopLate?.();
    host.dispose();
  });

  test('leaves the plugin option members optional, so a client or service host typed without them still fits', () => {
    const host = connectHost({ target: createFrame(), acceptSource: () => true });
    const { getOpenCodePluginOptions, setOpenCodePluginOptions, onOpenCodePluginOptions, ...olderClient } = host;
    expect([getOpenCodePluginOptions, setOpenCodePluginOptions, onOpenCodePluginOptions].every((member) => member instanceof Function)).toBe(true);
    const client: HostClient = olderClient;
    expect(client.getOpenCodePluginOptions).toBeUndefined();
    const service = createServiceHost({ env: { OPENCHAMBER_HOST_CALLBACK_URL: 'http://127.0.0.1:1', OPENCHAMBER_SERVICE_TOKEN: 'tok' } });
    const { opencodePlugin, ...olderService } = service;
    expect(opencodePlugin?.getOptions).toBeInstanceOf(Function);
    const typedService: ServiceHost = olderService;
    expect(typedService.opencodePlugin).toBeUndefined();
    host.dispose();
  });
});

describe('createServiceHost OpenCode plugin options', () => {
  test('calls opencodePlugin.getOptions and opencodePlugin.setOptions matching serviceHostCallSchema', async () => {
    const received: Array<{ method: string; input: unknown }> = [];
    const server = http.createServer(async (req, res) => {
      if (req.url !== SERVICE_HOST_PATH || req.headers.authorization !== 'Bearer tok-1') {
        res.writeHead(401).end();
        return;
      }
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const parsed = serviceHostCallSchema.safeParse(body);
      if (!parsed.success) {
        res.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: { code: 'BAD_REQUEST', message: 'invalid' } }));
        return;
      }
      received.push(parsed.data);
      if (parsed.data.method === 'opencodePlugin.getOptions') {
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ result: { options: { tone: 'concise' }, secretsSet: ['apiKey'] } }));
        return;
      }
      if (parsed.data.method === 'opencodePlugin.setOptions') {
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ result: { options: { tone: 'detailed' }, secretsSet: [], applied: true } }));
        return;
      }
      res.writeHead(404).end();
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    if (!address || String(address) === address) throw new Error('Expected TCP address');

    try {
      const host = createServiceHost({
        env: {
          OPENCHAMBER_HOST_CALLBACK_URL: `http://127.0.0.1:${address.port}`,
          OPENCHAMBER_SERVICE_TOKEN: 'tok-1',
        },
      });
      expect(await host.opencodePlugin?.getOptions()).toEqual({ options: { tone: 'concise' }, secretsSet: ['apiKey'] });
      expect(await host.opencodePlugin?.setOptions({ tone: 'detailed' }, { unset: ['apiKey'], replace: false })).toEqual({
        options: { tone: 'detailed' },
        secretsSet: [],
        applied: true,
      });
      expect(received).toEqual([
        { method: 'opencodePlugin.getOptions', input: {} },
        { method: 'opencodePlugin.setOptions', input: { options: { tone: 'detailed' }, unset: ['apiKey'], replace: false } },
      ]);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
