import { describe, expect, test } from 'bun:test';

import { OPENCHAMBER_SDK_API_VERSION, OPENCHAMBER_SDK_CHANNEL } from './api-version.ts';
import type { HostDevice } from './contract.ts';
import {
  clampAttachRequest,
  clampPromptRequest,
  clampStartSessionRequest,
  GUEST_ATTACH_DATA_MAX,
  GUEST_ATTACH_TITLE_MAX,
  GUEST_COMPOSE_TEXT_MAX,
  GUEST_GENERATE_PROMPT_MAX,
  GUEST_GENERATE_SYSTEM_MAX,
  GUEST_GENERATE_TIMEOUT_MS,
  GUEST_TOOL_PAYLOAD_MAX,
  isGuestAttachItem,
  readHostMessage,
  type JsonValue,
} from './contract.ts';
import { GUEST_ITEM_TOOL_MAX, isGuestLinkItem, isGuestToolItem } from './open-items.ts';
import { GUEST_POPOVER_DATA_MAX, isGuestPopoverRequest } from './popover.ts';
import { GUEST_PAGE_DIRTY_REASON_MAX, normalizePageDirtyReason, normalizePageDirtyState } from './page-dirty.ts';
import { GUEST_STATUS_SUMMARY_MAX, normalizeGuestStatusSummary } from './status-summary.ts';
import { GUEST_SERVICE_BYTES_MAX } from './service-bytes.ts';
import {
  guestMessageSchema,
  hostMessageSchema,
  parseGuestMessage,
  parseHostMessage,
} from './protocol.ts';

test('background action messages round-trip and reject invalid payloads', () => {
  const action = { channel: OPENCHAMBER_SDK_CHANNEL, v: 1, type: 'action', id: 'a1', payload: {
    kind: 'message', action: 'count', sessionId: 's1', sessionTitle: 'Session', directory: null, messageId: 'm1', role: 'assistant', text: 'Hello',
  } };
  expect(hostMessageSchema.parse(action)).toEqual(action);
  expect(readHostMessage(action)).toEqual(action);
  expect(hostMessageSchema.safeParse({ ...action, payload: { ...action.payload, kind: 'issue' } }).success).toBe(false);
  const reply = { channel: OPENCHAMBER_SDK_CHANNEL, v: 1, type: 'action-result', id: 'a1', payload: { ok: true } };
  expect(guestMessageSchema.parse(reply)).toEqual(reply);
  expect(guestMessageSchema.safeParse({ ...reply, payload: { ok: false } }).success).toBe(false);
  expect(guestMessageSchema.safeParse({ ...reply, payload: { ok: false, error: ' ' } }).success).toBe(false);
  expect(guestMessageSchema.safeParse({ ...reply, payload: { ok: false, error: 'x'.repeat(501) } }).success).toBe(false);
});

test('notify guest message and results round-trip and reject invalid payloads', () => {
  const req = { channel: OPENCHAMBER_SDK_CHANNEL, v: 1, type: 'notify', id: 'n1', payload: { title: 'Reset in 24h', body: '15% left', tag: 'codex-reset' } };
  expect(guestMessageSchema.parse(req)).toEqual(req);
  expect(guestMessageSchema.safeParse({ ...req, payload: { title: '  ' } }).success).toBe(false);
  expect(guestMessageSchema.safeParse({ ...req, payload: { title: 'Ok', extra: true } }).success).toBe(false);

  const delivered = { channel: OPENCHAMBER_SDK_CHANNEL, v: 1, type: 'result', id: 'n1', ok: true, payload: { delivered: true } };
  const disabled = { channel: OPENCHAMBER_SDK_CHANNEL, v: 1, type: 'result', id: 'n1', ok: true, payload: { delivered: false, reason: 'extension-disabled' } };
  expect(hostMessageSchema.parse(delivered)).toEqual(delivered);
  expect(hostMessageSchema.parse(disabled)).toEqual(disabled);
  expect(hostMessageSchema.safeParse({ ...disabled, payload: { delivered: false, reason: 'other' } }).success).toBe(false);
});

test('session opens keep a message anchor and ignore unusable optional values', () => {
  const open = { channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION, type: 'open-session', id: '1', payload: { sessionId: 'ses_1' } };
  expect(parseGuestMessage(open)).toEqual(open);
  expect(parseGuestMessage({ ...open, payload: { ...open.payload, messageId: 'msg_1' } }))
    .toEqual({ ...open, payload: { ...open.payload, messageId: 'msg_1' } });
  for (const messageId of [42, 'm'.repeat(129)]) {
    const parsed = parseGuestMessage({ ...open, payload: { ...open.payload, messageId } });
    if (parsed?.type !== 'open-session') throw new Error('Expected session open');
    expect(parsed.payload.messageId).toBeUndefined();
  }
});

test('round-trips a project icon request and both result kinds', () => {
  const request = { channel: OPENCHAMBER_SDK_CHANNEL, v: 1, type: 'project-icon', id: 'icon-1', payload: { projectId: 'proj-1' } };
  expect(guestMessageSchema.parse(request)).toEqual(request);
  expect(guestMessageSchema.safeParse({ ...request, payload: { projectId: '' } }).success).toBe(false);

  const symbol = { channel: OPENCHAMBER_SDK_CHANNEL, v: 1, type: 'result', id: 'icon-1', ok: true, payload: { kind: 'symbol', symbol: 'code', color: null } };
  expect(hostMessageSchema.parse(symbol)).toEqual(symbol);
  expect(hostMessageSchema.safeParse({ ...symbol, payload: { kind: 'symbol', symbol: '', color: null } }).success).toBe(false);

  const image = { ...symbol, payload: { kind: 'image', mime: 'image/png', dataUrl: 'data:image/png;base64,AA==', background: '#112233' } };
  expect(hostMessageSchema.parse(image)).toEqual(image);
  expect(hostMessageSchema.safeParse({ ...symbol, payload: { kind: 'image', mime: 'image/png', dataUrl: '', background: null } }).success).toBe(false);
});

const readyPayload = {
  theme: {
    mode: 'dark',
    tokens: {
      background: '#111',
      elevated: '#1a1a1a',
      foreground: '#eee',
      muted: '#666',
      subtle: '#222',
      border: '#333',
      hover: '#2a2a2a',
      selection: '#334',
      focus: '#4af',
      primary: '#4af',
      font: 'SF Pro Text, sans-serif',
      mutedSurface: '#f4f4f5',
      elevatedForeground: '#111111',
      active: '#e5e5e5',
      selectionForeground: '#111111',
      primaryForeground: '#ffffff',
      primaryText: '#123456',
      successText: '#224433',
      warningText: '#664422',
      errorText: '#882233',
      infoText: '#334488',
      success: '#16a34a',
      warning: '#d97706',
      error: '#dc2626',
      info: '#2563eb',
      mono: 'Menlo, monospace',
      radius: '0.5625rem',
    },
  },
  locale: 'uk',
  directory: '/repo',
  session: { id: 'ses-1', title: 'Hello', busy: false },
  surface: 'panel',
  connection: { connected: false, account: '' },
  settings: {},
  item: null,
};

describe('guest generate timeout invariant', () => {
  test('exceeds the Small Model deadline for the largest guest-shaped request', () => {
    // The server derives its deadline from prompt size (issue #5017): 60 s base
    // plus 40 ms per estimated token (~4 chars/token), capped at 900 s —
    // `generationBudgetMs` in packages/web/server/lib/small-model/index.js.
    // The arithmetic is inlined here rather than importing that module: the SDK
    // tests must not pull in the web server's dependency tree.
    const guestPromptChars = GUEST_GENERATE_PROMPT_MAX + GUEST_GENERATE_SYSTEM_MAX;
    const serverBudgetMs = Math.min(900_000, 60_000 + Math.ceil(guestPromptChars / 4) * 40);
    // 72 000 chars ≈ 18 000 tokens → 780 s. A shorter SDK wait would time out
    // first and orphan the model's remaining work.
    expect(serverBudgetMs).toBe(780_000);
    expect(GUEST_GENERATE_TIMEOUT_MS).toBeGreaterThan(serverBudgetMs);
  });
});

describe('parseHostMessage', () => {
  test('accepts bounded popover messages and refuses unsafe guest payloads', () => {
    const open = {
      channel: OPENCHAMBER_SDK_CHANNEL, v: 1, type: 'popover-open', id: 'call-1', payload: {
        id: 'preview-1', anchor: { x: 10, y: 20, width: 30, height: 40 }, width: 320, height: 160, data: { sha: 'abc' },
      },
    };
    expect(guestMessageSchema.safeParse(open).success).toBe(true);
    expect(isGuestPopoverRequest(open.payload)).toBe(true);
    expect(guestMessageSchema.safeParse({ ...open, payload: { ...open.payload, anchor: { ...open.payload.anchor, x: Number.NaN } } }).success).toBe(false);
    expect(guestMessageSchema.safeParse({ ...open, payload: { ...open.payload, data: 'x'.repeat(GUEST_POPOVER_DATA_MAX + 1) } }).success).toBe(false);
    expect(isGuestPopoverRequest({ ...open.payload, data: [[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[null]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]] })).toBe(false);
  });

  test('reads popover close pushes only when their bounded shape is valid', () => {
    const closed = { channel: OPENCHAMBER_SDK_CHANNEL, v: 1, type: 'popover-closed', payload: { id: 'preview-1', reason: 'escape' } };
    expect(parseHostMessage(closed)).toEqual(closed);
    expect(parseHostMessage({ ...closed, payload: { ...closed.payload, reason: 'late' } })).toBeNull();
  });

  test('requires computed theme text colors and rejects malformed values', () => {
    const tokens = { ...readyPayload.theme.tokens, primaryText: '#112233', successText: '#224433', warningText: '#664422', errorText: '#882233', infoText: '#334488' };
    const envelope = { channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION, type: 'ready', payload: { ...readyPayload, theme: { ...readyPayload.theme, tokens } } };
    const message = hostMessageSchema.parse(envelope);
    expect(message?.type).toBe('ready');
    if (message?.type !== 'ready') throw new Error('Expected ready snapshot');
    expect(message.payload.theme.tokens).toEqual(tokens);
    for (const key of ['primaryText', 'successText', 'warningText', 'errorText', 'infoText']) {
      const missing = Object.fromEntries(Object.entries(tokens).filter(([name]) => name !== key));
      expect(hostMessageSchema.safeParse({ ...envelope, payload: { ...envelope.payload, theme: { ...envelope.payload.theme, tokens: missing } } }).success).toBe(false);
    }
    expect(hostMessageSchema.safeParse({ ...envelope, payload: { ...envelope.payload, theme: { ...envelope.payload.theme, tokens: { ...tokens, primaryText: '' } } } }).success).toBe(false);
  });
  test('accepts ready', () => {
    const message = parseHostMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: OPENCHAMBER_SDK_API_VERSION,
      type: 'ready',
      payload: readyPayload,
    });
    expect(message).toEqual({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'ready',
      payload: readyPayload,
    });
  });

  test('keeps known ready features while dropping a future feature', () => {
    const message = parseHostMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: OPENCHAMBER_SDK_API_VERSION,
      type: 'ready',
      payload: { ...readyPayload, features: { statusControls: true, openSessionAnchor: true, futureCapability: true } },
    });
    expect(message?.type).toBe('ready');
    if (message?.type !== 'ready') throw new Error('Expected ready snapshot');
    expect(message.payload.features).toEqual({ statusControls: true, openSessionAnchor: true });
  });

  test('keeps the device a ready describes and strips keys it does not know', () => {
    const device: HostDevice = { formFactor: 'phone', pointer: 'coarse', insets: { top: 47, right: 0, bottom: 34, left: 0 }, keyboard: 291 };
    const message = parseHostMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: OPENCHAMBER_SDK_API_VERSION,
      type: 'ready',
      payload: { ...readyPayload, device: { ...device, notch: true }, futureField: 1 },
    });
    if (message?.type !== 'ready') throw new Error('Expected ready snapshot');
    expect(message.payload.device).toEqual(device);
    expect('futureField' in message.payload).toBe(false);
    // A host before the field sends none, and the ready still parses.
    const older = parseHostMessage({ channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION, type: 'ready', payload: readyPayload });
    if (older?.type !== 'ready') throw new Error('Expected ready snapshot');
    expect(older.payload.device).toBeUndefined();
  });

  test('passes context and token totals to guests on ready and session updates', () => {
    const session = { id: 'ses-1', title: 'Hello', busy: false,
      context: { tokens: 12_000, limit: 200_000 },
      tokens: { prompt: 120_000, output: 5_000, reasoning: 800, cacheRead: 90_000, cacheWrite: 10_000, cacheHitPercent: 75 },
    };
    const ready = parseHostMessage({ channel: OPENCHAMBER_SDK_CHANNEL, v: 1,
      type: 'ready', payload: { ...readyPayload, session } });
    const push = parseHostMessage({ channel: OPENCHAMBER_SDK_CHANNEL, v: 1,
      type: 'session', payload: { session } });
    expect(ready?.type === 'ready' ? ready.payload.session : null).toEqual(session);
    expect(push?.type === 'session' ? push.payload.session : null).toEqual(session);
    const unknown = { ...session, context: null, tokens: null };
    expect(parseHostMessage({ channel: OPENCHAMBER_SDK_CHANNEL, v: 1,
      type: 'session', payload: { session: unknown } })).toMatchObject({ payload: { session: unknown } });
    const invalid = { ...session, tokens: { ...session.tokens, prompt: -1 } };
    expect(hostMessageSchema.safeParse({ channel: OPENCHAMBER_SDK_CHANNEL, v: 1,
      type: 'session', payload: { session: invalid } }).success).toBe(false);
  });

  test('accepts a null directory', () => {
    const message = parseHostMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'directory',
      payload: { directory: null },
    });
    expect(message?.type).toBe('directory');
    if (message?.type === 'directory') {
      expect(message.payload.directory).toBeNull();
    }
  });

  test('drops a message from another channel or version', () => {
    expect(hostMessageSchema.safeParse({
      channel: 'other',
      v: 1,
      type: 'ready',
      payload: readyPayload,
    }).success).toBe(false);
    expect(hostMessageSchema.safeParse({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 2,
      type: 'ready',
      payload: readyPayload,
    }).success).toBe(false);
  });

  test('accepts a null session push', () => {
    const message = parseHostMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'session',
      payload: { session: null },
    });
    expect(message?.type).toBe('session');
    if (message?.type === 'session') {
      expect(message.payload.session).toBeNull();
    }
  });

  test('accepts an attach dialog surface', () => {
    const message = parseHostMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'ready',
      payload: { ...readyPayload, surface: 'dialog' },
    });
    expect(message?.type).toBe('ready');
    if (message?.type === 'ready') {
      expect(message.payload.surface).toBe('dialog');
    }
  });

  test('accepts ready with an attached item and an item push', () => {
    const item = {
      providerId: 'tasks-demo',
      id: 'DEMO-1',
      title: 'Fix the login redirect loop',
      url: 'https://example.com/tasks/DEMO-1',
      kind: 'issue' as const,
    };
    const message = parseHostMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'ready',
      payload: { ...readyPayload, item },
    });
    expect(message?.type).toBe('ready');
    if (message?.type === 'ready') {
      expect(message.payload.item).toEqual(item);
    }
    const push = parseHostMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'item',
      payload: { item: null },
    });
    expect(push).toEqual({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'item',
      payload: { item: null },
    });
  });

  test('keeps attach data within the limit and refuses it over the limit', () => {
    const data = { status: 'open', comments: [{ author: 'mara', text: 'hi' }], n: 1, ok: true, none: null };
    const base = {
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'attach' as const,
      id: 'oc-1',
    };
    const payload = { providerId: 'tasks-demo', id: 'DEMO-1', title: 'T', url: 'https://x.test/1' };
    const parsed = guestMessageSchema.safeParse({ ...base, payload: { ...payload, data } });
    expect(parsed.success).toBe(true);
    if (parsed.success && parsed.data.type === 'attach') {
      expect(parsed.data.payload.data).toEqual(data);
    }
    expect(guestMessageSchema.safeParse({
      ...base,
      payload: { ...payload, data: 'x'.repeat(GUEST_ATTACH_DATA_MAX) },
    }).success).toBe(false);
    expect(parseHostMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'item',
      payload: { item: { ...payload, data } },
    })).toMatchObject({ type: 'item', payload: { item: { data } } });
  });

  test('drops ready without any one of its required fields', () => {
    for (const missing of ['session', 'surface', 'connection', 'settings', 'item']) {
      const payload = Object.fromEntries(Object.entries(readyPayload).filter(([key]) => key !== missing));
      expect(hostMessageSchema.safeParse({ channel: OPENCHAMBER_SDK_CHANNEL, v: 1, type: 'ready', payload }).success, missing).toBe(false);
    }
  });

  test('resolves a failed result code and falls back to HOST_REJECTED', () => {
    expect(parseHostMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'result',
      id: 'oc-1',
      ok: false,
      error: 'Not connected.',
      code: 'DISCONNECTED',
    })).toMatchObject({
      type: 'result',
      ok: false,
      error: 'Not connected.',
      code: 'DISCONNECTED',
    });
    expect(parseHostMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'result',
      id: 'oc-1',
      ok: false,
      error: 'Request failed.',
    })).toMatchObject({
      type: 'result',
      ok: false,
      code: 'HOST_REJECTED',
    });
    expect(parseHostMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'result',
      id: 'oc-1',
      ok: false,
      error: 'Nope',
      code: 'NOT_A_CODE',
    })).toMatchObject({
      type: 'result',
      ok: false,
      code: 'HOST_REJECTED',
    });
  });

  test('defaults missing session busy to false and keeps model and agent', () => {
    const message = parseHostMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'session',
      payload: {
        session: {
          id: 'ses-1',
          title: 'Hello',
          model: 'anthropic/claude',
          agent: 'build',
        },
      },
    });
    expect(message).toMatchObject({
      type: 'session',
      payload: {
        session: {
          id: 'ses-1',
          title: 'Hello',
          busy: false,
          model: 'anthropic/claude',
          agent: 'build',
        },
      },
    });
  });

  test('accepts a session-lifecycle push', () => {
    const message = parseHostMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'session-lifecycle',
      payload: { sessionId: 'ses-1', phase: 'started' },
    });
    expect(message).toEqual({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'session-lifecycle',
      payload: { sessionId: 'ses-1', phase: 'started' },
    });
  });

  test('accepts a start-session result payload', () => {
    const message = parseHostMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'result',
      id: 'oc-1',
      ok: true,
      payload: { sessionId: 'ses-9', sent: 'no-model' },
    });
    expect(message).toMatchObject({
      type: 'result',
      ok: true,
      payload: { sessionId: 'ses-9', sent: 'no-model' },
    });
  });

  test('accepts a prompt result payload', () => {
    const message = parseHostMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'result',
      id: 'oc-1',
      ok: true,
      payload: { sent: 'sent' },
    });
    expect(message).toMatchObject({
      type: 'result',
      ok: true,
      payload: { sent: 'sent' },
    });
  });

  test('accepts a request result payload', () => {
    const message = parseHostMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'result',
      id: 'oc-1',
      ok: true,
      payload: { status: 200, body: '{"ok":true}' },
    });
    expect(message).toMatchObject({
      type: 'result',
      ok: true,
      payload: { status: 200, body: '{"ok":true}' },
    });
  });

  test('accepts the four file result payloads', () => {
    const result = (payload: unknown) => parseHostMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'result',
      id: 'oc-1',
      ok: true,
      // Untrusted wire value on purpose.
      payload: payload as { status: number; body: string },
    });
    expect(result({ content: 'hello' })).toMatchObject({ ok: true, payload: { content: 'hello' } });
    expect(result({ written: true })).toMatchObject({ ok: true, payload: { written: true } });
    expect(result({ entries: [{ name: 'a', kind: 'file' }, { name: 'b', kind: 'directory' }] })).toMatchObject({
      ok: true,
      payload: { entries: [{ name: 'a', kind: 'file' }, { name: 'b', kind: 'directory' }] },
    });
    expect(result({ kind: 'missing', size: 0, mtime: 0 })).toMatchObject({ ok: true, payload: { kind: 'missing', size: 0, mtime: 0 } });
    expect(result({ written: false })).toBeNull();
    expect(result({ entries: [{ name: 'a', kind: 'symlink' }] })).toBeNull();
  });

  test('carries a model choice both ways and nothing beside it', () => {
    const ask = (payload: { current?: Record<string, string>; filter?: string }) => guestMessageSchema.safeParse({ channel: OPENCHAMBER_SDK_CHANNEL, v: 1, type: 'pick-model', id: 'oc-1', payload });
    expect(ask({}).success).toBe(true);
    expect(ask({ current: { providerID: 'anthropic', modelID: 'claude-sonnet' } }).success).toBe(true);
    expect(ask({ current: { providerID: 'anthropic', modelID: '' } }).success).toBe(false);
    expect(ask({ current: { providerID: 'anthropic', modelID: 'claude-sonnet', apiKey: 'secret' } }).success).toBe(false);
    expect(ask({ filter: 'local' }).success).toBe(false);

    const answer = (payload: { model: Record<string, string> | null }) => hostMessageSchema.safeParse({ channel: OPENCHAMBER_SDK_CHANNEL, v: 1, type: 'result', id: 'oc-1', ok: true, payload });
    expect(answer({ model: { providerID: 'openrouter', modelID: 'meta/llama-3' } }).data)
      .toMatchObject({ ok: true, payload: { model: { providerID: 'openrouter', modelID: 'meta/llama-3' } } });
    expect(answer({ model: null }).data).toMatchObject({ ok: true, payload: { model: null } });
    expect(answer({ model: { providerID: 'openrouter', modelID: 'meta/llama-3', apiKey: 'secret' } }).success).toBe(false);
  });

  test('drops a result without an id', () => {
    expect(hostMessageSchema.safeParse({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'result',
      ok: true,
    }).success).toBe(false);
  });
});

describe('parseGuestMessage', () => {
  test('accepts hello without an id', () => {
    expect(parseGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'hello',
    })).toEqual({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'hello',
    });
  });

  test('accepts toast', () => {
    const message = parseGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'toast',
      id: 'oc-1',
      payload: { kind: 'info', message: 'Hello' },
    });
    expect(message).toMatchObject({ type: 'toast', id: 'oc-1' });
  });

  test('toast buttons round-trip and copy text is bounded without trimming it', () => {
    const envelope = { channel: OPENCHAMBER_SDK_CHANNEL, v: 1, type: 'toast', id: 'toast-buttons' };
    for (const copy of [true, false, { text: '  source\n' }, { text: 'x'.repeat(32_000) }]) {
      const payload = { kind: 'info', message: 'Summary', copy, dismiss: true, persistent: true };
      expect(guestMessageSchema.parse({ ...envelope, payload })).toEqual({ ...envelope, payload });
    }
    for (const copy of ['', 'text', { text: '' }, { text: 'x'.repeat(32_001) }, { text: 42 }, { callback: 'copy' }]) {
      expect(guestMessageSchema.safeParse({ ...envelope, payload: { kind: 'info', message: 'Summary', copy } }).success).toBe(false);
    }
    for (const option of [{ persistent: 'yes' }, { dismiss: 'yes' }]) {
      expect(guestMessageSchema.safeParse({ ...envelope, payload: { kind: 'info', message: 'Summary', ...option } }).success).toBe(false);
    }
  });

  test('drops toast with an empty message', () => {
    expect(guestMessageSchema.safeParse({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'toast',
      id: 'oc-1',
      payload: { kind: 'info', message: '   ' },
    }).success).toBe(false);
  });

  test('accepts clipboard-write and compose', () => {
    expect(parseGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'clipboard-write',
      id: 'oc-2',
      payload: { text: '/repo' },
    })?.type).toBe('clipboard-write');
    expect(parseGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'compose',
      id: 'oc-3',
      payload: { text: 'Ask about the diff', mode: 'append' },
    })?.type).toBe('compose');
  });

  test('accepts attach and close', () => {
    expect(parseGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'attach',
      id: 'oc-7',
      payload: {
        providerId: 'hello',
        id: 'HELLO-1',
        title: 'Sample ticket',
        url: 'https://example.com/HELLO-1',
      },
    })?.type).toBe('attach');
    expect(parseGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'close',
      id: 'oc-8',
    })?.type).toBe('close');
  });

  test('clamps an attach title the host schema would drop', () => {
    const title = 'x'.repeat(GUEST_ATTACH_TITLE_MAX + 40);
    expect(parseGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'attach',
      id: 'oc-7',
      payload: {
        providerId: 'clickup',
        id: 'abc',
        title,
        url: 'https://app.clickup.com/t/abc',
      },
    })).toBeNull();
    expect(parseGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'attach',
      id: 'oc-7',
      payload: clampAttachRequest({
        providerId: 'clickup',
        id: 'abc',
        title,
        url: 'https://app.clickup.com/t/abc',
      }),
    })?.type).toBe('attach');
  });

  test('keeps attach data within the limit and drops it over the limit', () => {
    const base = { providerId: 'tasks-demo', id: 'DEMO-1', title: 'T', url: 'https://x.test/1' };
    const data = { status: 'open', comments: [{ author: 'mara', text: 'hi' }] };
    expect(clampAttachRequest({ ...base, data })).toEqual({ ...base, kind: 'issue', data });
    expect(clampAttachRequest({ ...base, data: 'x'.repeat(GUEST_ATTACH_DATA_MAX) })).toEqual({ ...base, kind: 'issue' });
    expect(clampStartSessionRequest({ ...base, data: null, worktree: true })).toEqual({ ...base, kind: 'issue', data: null, worktree: true });
  });

  test('keeps pull author and branches and drops branches on an issue', () => {
    expect(clampAttachRequest({
      providerId: 'gitlab',
      id: '!12',
      title: 'Fix login',
      url: 'https://gitlab.com/acme/app/-/merge_requests/12',
      kind: 'pull',
      author: 'ada',
      branches: { head: 'feature', base: 'main' },
    })).toEqual({
      providerId: 'gitlab',
      id: '!12',
      title: 'Fix login',
      url: 'https://gitlab.com/acme/app/-/merge_requests/12',
      kind: 'pull',
      author: 'ada',
      branches: { head: 'feature', base: 'main' },
    });
    expect(clampAttachRequest({
      providerId: 'gitlab',
      id: '12',
      title: 'Login is broken',
      url: 'https://gitlab.com/acme/app/-/issues/12',
      kind: 'issue',
      author: 'ada',
      branches: { head: 'feature', base: 'main' },
    })).toEqual({
      providerId: 'gitlab',
      id: '12',
      title: 'Login is broken',
      url: 'https://gitlab.com/acme/app/-/issues/12',
      kind: 'issue',
      author: 'ada',
    });
    expect(parseGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'attach',
      id: 'oc-7',
      payload: {
        providerId: 'gitlab',
        id: '!12',
        title: 'Fix login',
        url: 'https://gitlab.com/acme/app/-/merge_requests/12',
        kind: 'pull',
        author: 'ada',
        branches: { head: 'feature', base: 'main' },
      },
    })?.type).toBe('attach');
  });

  test('accepts start-session and keeps worktree only when asked', () => {
    expect(parseGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'start-session',
      id: 'oc-12',
      payload: {
        providerId: 'gitlab',
        id: '!12',
        title: 'Fix login',
        url: 'https://gitlab.com/acme/app/-/merge_requests/12',
        kind: 'pull',
        worktree: true,
      },
    })?.type).toBe('start-session');
    expect(clampStartSessionRequest({
      providerId: 'gitlab',
      id: '!12',
      title: 'Fix login',
      url: 'https://gitlab.com/acme/app/-/merge_requests/12',
      kind: 'pull',
      worktree: true,
    }).worktree).toBe(true);
    expect(clampStartSessionRequest({
      providerId: 'gitlab',
      id: '12',
      title: 'Login',
      url: 'https://gitlab.com/acme/app/-/issues/12',
      worktree: false,
    }).worktree).toBeUndefined();
  });

  test('accepts prompt and session-link', () => {
    expect(parseGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'prompt',
      id: 'oc-20',
      payload: { text: 'Fix the login', send: true },
    })?.type).toBe('prompt');
    expect(parseGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'session-link',
      id: 'oc-21',
      payload: {
        providerId: 'gitlab',
        id: '!12',
        title: 'Fix login',
        url: 'https://gitlab.com/acme/app/-/merge_requests/12',
      },
    })?.type).toBe('session-link');
    expect(clampPromptRequest({
      text: `  ${'x'.repeat(GUEST_COMPOSE_TEXT_MAX + 20)}  `,
      send: false,
    })).toEqual({
      text: 'x'.repeat(GUEST_COMPOSE_TEXT_MAX),
    });
    expect(clampPromptRequest({ text: 'Send this', send: true }).send).toBe(true);
  });

  test('drops attach without an http url shape the host will accept later', () => {
    expect(parseGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'attach',
      id: 'oc-7',
      payload: {
        providerId: 'Hello',
        id: 'HELLO-1',
        title: 'Sample ticket',
        url: 'https://example.com/HELLO-1',
      },
    })).toBeNull();
  });

  test('accepts oauth-start, oauth-disconnect, and request', () => {
    expect(parseGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'oauth-start',
      id: 'oc-10',
    })?.type).toBe('oauth-start');
    expect(parseGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'oauth-disconnect',
      id: 'oc-11',
    })?.type).toBe('oauth-disconnect');
    expect(parseGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'request',
      id: 'oc-12',
      payload: { method: 'GET', path: '/api/v2/user' },
    })?.type).toBe('request');
  });

  test('accepts generate messages and drops an empty prompt or oversized output ask', () => {
    const base = { channel: OPENCHAMBER_SDK_CHANNEL, v: 1 as const, id: 'oc-30' };
    expect(parseGuestMessage({ ...base, type: 'generate', payload: { prompt: 'Summarize' } })?.type).toBe('generate');
    expect(parseGuestMessage({ ...base, type: 'generate', payload: { prompt: 'Summarize', system: 'Be brief', maxOutputTokens: 200 } })).toMatchObject({
      payload: { prompt: 'Summarize', system: 'Be brief', maxOutputTokens: 200 },
    });
    expect(parseGuestMessage({ ...base, type: 'generate', payload: { prompt: '   ' } })).toBeNull();
    expect(parseGuestMessage({ ...base, type: 'generate', payload: { prompt: 'x', maxOutputTokens: 0 } })).toBeNull();
    expect(parseGuestMessage({ ...base, type: 'generate', payload: { prompt: 'x', maxOutputTokens: 4_001 } })).toBeNull();
    expect(parseGuestMessage({ ...base, type: 'generate', payload: {} })).toBeNull();
  });

  test('accepts the late generate listen notice and a late answer, and drops a malformed one', () => {
    const envelope = { channel: OPENCHAMBER_SDK_CHANNEL, v: 1 as const };
    expect(parseGuestMessage({ ...envelope, type: 'generate-late-listen' })?.type).toBe('generate-late-listen');
    const answered = { ...envelope, type: 'generate-late' as const, payload: { request: { prompt: 'Summarize' }, ok: true as const, result: { text: 'Short.' } } };
    expect(parseHostMessage(answered)).toEqual(answered);
    const failed = { ...envelope, type: 'generate-late' as const, payload: { request: { prompt: 'Summarize', system: 'Be brief' }, ok: false as const, code: 'MODEL_FAILED' as const, error: 'Failed.' } };
    expect(parseHostMessage(failed)).toEqual(failed);
    expect(parseHostMessage({ ...answered, payload: { request: { prompt: '' }, ok: true, result: { text: 'x' } } })).toBeNull();
    expect(parseHostMessage({ ...failed, payload: { ...failed.payload, code: 'NOPE' } })).toBeNull();
  });

  test('accepts file messages and drops an empty or backslash path', () => {
    const base = { channel: OPENCHAMBER_SDK_CHANNEL, v: 1 as const, id: 'oc-20' };
    expect(parseGuestMessage({ ...base, type: 'file-read', payload: { path: 'README.md' } })?.type).toBe('file-read');
    expect(parseGuestMessage({ ...base, type: 'file-write', payload: { path: '~/.config/x.json', content: '{}' } })?.type).toBe('file-write');
    expect(parseGuestMessage({ ...base, type: 'file-list', payload: { path: '.' } })?.type).toBe('file-list');
    expect(parseGuestMessage({ ...base, type: 'file-stat', payload: { path: '/tmp/x' } })?.type).toBe('file-stat');
    expect(parseGuestMessage({ ...base, type: 'file-read', payload: { path: '' } })).toBeNull();
    expect(parseGuestMessage({ ...base, type: 'file-read', payload: { path: 'a\\b' } })).toBeNull();
    expect(parseGuestMessage({ ...base, type: 'file-write', payload: { path: 'a' } })).toBeNull();
  });

  test('drops a request path that escapes the api origin', () => {
    expect(parseGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'request',
      id: 'oc-12',
      payload: { method: 'GET', path: '/api/../secret' },
    })).toBeNull();
    expect(parseGuestMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'request',
      id: 'oc-12',
      payload: { method: 'GET', path: 'https://evil.example/x' },
    })).toBeNull();
  });

  test('drops empty compose text', () => {
    expect(guestMessageSchema.safeParse({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'compose',
      id: 'oc-3',
      payload: { text: '   ' },
    }).success).toBe(false);
  });

  test('drops compose text over the cap', () => {
    expect(guestMessageSchema.safeParse({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: 1,
      type: 'compose',
      id: 'oc-3',
      payload: { text: 'x'.repeat(GUEST_COMPOSE_TEXT_MAX + 1) },
    }).success).toBe(false);
  });
});

describe('readHostMessage', () => {
  test('accepts a host push and a result on the envelope alone', () => {
    const ready = parseHostMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: OPENCHAMBER_SDK_API_VERSION,
      type: 'directory',
      payload: { directory: '/repo' },
    });
    expect(readHostMessage(ready)).toEqual(ready);
    const failed = readHostMessage({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: OPENCHAMBER_SDK_API_VERSION,
      type: 'result',
      id: 'oc-1',
      ok: false,
      error: 'nope',
      code: 'made-up',
    });
    expect(failed).toEqual({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: OPENCHAMBER_SDK_API_VERSION,
      type: 'result',
      id: 'oc-1',
      ok: false,
      error: 'nope',
      code: 'HOST_REJECTED',
    });
  });

  test('drops junk, wrong channels, and results without an id or error', () => {
    expect(readHostMessage(null)).toBeNull();
    expect(readHostMessage('hello')).toBeNull();
    expect(readHostMessage({ channel: 'other', v: 1, type: 'directory', payload: {} })).toBeNull();
    expect(readHostMessage({ channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION, type: 'nope', payload: {} })).toBeNull();
    expect(readHostMessage({ channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION, type: 'result', ok: true })).toBeNull();
    expect(readHostMessage({ channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION, type: 'result', id: 'x', ok: false })).toBeNull();
  });
});

describe('actions, commands, and badge wire shapes', () => {
  const envelope = { channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION };
  const messageItem = {
    kind: 'message',
    action: 'create-task',
    sessionId: 'ses-1',
    sessionTitle: 'Hello',
    directory: '/repo',
    messageId: 'msg-1',
    role: 'assistant',
    text: 'Do the thing.',
  } as const;
  const sessionItem = {
    kind: 'session',
    action: 'summarize',
    sessionId: 'ses-1',
    sessionTitle: 'Hello',
    directory: '/repo',
    messages: [{ id: 'msg-1', role: 'user', text: 'Hi', createdAt: 1 }],
    truncated: false,
  } as const;

  test('accepts message and session items on ready and item pushes', () => {
    for (const item of [messageItem, sessionItem]) {
      expect(parseHostMessage({ ...envelope, type: 'ready', payload: { ...readyPayload, item } })).toMatchObject({ type: 'ready', payload: { item } });
      expect(parseHostMessage({ ...envelope, type: 'item', payload: { item } })).toMatchObject({ payload: { item } });
    }
    expect(parseHostMessage({ ...envelope, type: 'item', payload: { item: { ...sessionItem, messages: undefined } } })).not.toBeNull();
  });

  test('drops a message item over the text cap and an item with an unknown kind', () => {
    expect(parseHostMessage({ ...envelope, type: 'item', payload: { item: { ...messageItem, text: 'x'.repeat(200_001) } } })).toBeNull();
    // Junk on purpose: a kind the contract does not know.
    expect(parseHostMessage({ ...envelope, type: 'item', payload: { item: { ...messageItem, kind: 'thread' } as unknown as typeof messageItem } })).toBeNull();
    expect(parseHostMessage({ ...envelope, type: 'item', payload: { item: { ...messageItem, role: 'system' } as unknown as typeof messageItem } })).toBeNull();
  });

  test('accepts resolve and both resolve-result shapes', () => {
    expect(parseHostMessage({ ...envelope, type: 'resolve', id: 'r-1', payload: { command: 'task', args: '' } }))
      .toEqual({ ...envelope, type: 'resolve', id: 'r-1', payload: { command: 'task', args: '' } });
    expect(readHostMessage({ ...envelope, type: 'resolve', id: 'r-1', payload: { command: 'task', args: 'x' } }))
      .toMatchObject({ type: 'resolve', id: 'r-1' });
    expect(parseGuestMessage({ ...envelope, type: 'resolve-result', id: 'r-1', payload: { item: null } }))
      .toEqual({ ...envelope, type: 'resolve-result', id: 'r-1', payload: { item: null } });
    expect(parseGuestMessage({
      ...envelope,
      type: 'resolve-result',
      id: 'r-1',
      payload: { item: { providerId: 'tasks-demo', id: 'DEMO-1', title: 'T', url: 'https://example.com/1' } },
    })).toMatchObject({ payload: { item: { id: 'DEMO-1' } } });
    expect(parseGuestMessage({ ...envelope, type: 'resolve-result', id: 'r-1', payload: { error: 'nope' } }))
      .toMatchObject({ payload: { error: 'nope' } });
    expect(parseGuestMessage({ ...envelope, type: 'resolve-result', id: 'r-1', payload: { error: '' } })).toBeNull();
  });

  test('accepts open-commit only with a hex commit id', () => {
    expect(parseGuestMessage({ ...envelope, type: 'open-commit', id: 'c-1', payload: { sha: 'abc1234' } })).toMatchObject({ payload: { sha: 'abc1234' } });
    for (const sha of ['abc12', 'HEAD', '--output=x', 'abc1234 ', 'g'.repeat(40), 'a'.repeat(65)]) {
      expect(parseGuestMessage({ ...envelope, type: 'open-commit', id: 'c-1', payload: { sha } })).toBeNull();
    }
  });

  test('accepts open-walkthrough with a bounded base and drops the rest', () => {
    expect(parseGuestMessage({ ...envelope, type: 'open-walkthrough', id: 'w-1', payload: { base: ' main ' } })).toMatchObject({ payload: { base: 'main' } });
    for (const base of ['', '   ', 'x'.repeat(256)]) {
      expect(parseGuestMessage({ ...envelope, type: 'open-walkthrough', id: 'w-1', payload: { base } })).toBeNull();
    }
    expect(parseGuestMessage({ ...envelope, type: 'open-walkthrough', id: 'w-1', payload: {} })).toBeNull();
  });

  test('open-surface accepts a long manifest ID including its plugin prefix', () => {
    const message = {
      ...envelope, type: 'open-surface' as const, id: 's-1',
      payload: {
        surfaceId: `plugin:${'long-id-'.repeat(10)}panel`,
        options: { item: { kind: 'link' as const, identifier: 'DEMO-1' } },
      },
    };
    expect(parseGuestMessage(message)).toEqual(message);
  });

  test('open-surface distinguishes invalid options from an omitted destination', () => {
    const message = { ...envelope, type: 'open-surface', id: 's-2', payload: { surfaceId: 'notes' } };
    expect(parseGuestMessage(message)).toEqual(message);
    expect(parseGuestMessage({
      ...message, payload: { surfaceId: 'notes', options: { tab: 'plans', item: { kind: 'link', identifier: 'DEMO-1' } } },
    })).toMatchObject({ payload: { surfaceId: 'notes', options: null } });
  });

  test('accepts resize heights in range and drops the rest', () => {
    expect(parseGuestMessage({ ...envelope, type: 'resize', id: 'h-1', payload: { height: 180 } })).toMatchObject({ payload: { height: 180 } });
    expect(parseGuestMessage({ ...envelope, type: 'resize', id: 'h-1', payload: { height: -1 } })).toBeNull();
    expect(parseGuestMessage({ ...envelope, type: 'resize', id: 'h-1', payload: { height: 10_001 } })).toBeNull();
    expect(parseGuestMessage({ ...envelope, type: 'resize', id: 'h-1', payload: { height: 1.5 } })).toBeNull();
  });

  test('accepts badge counts in range and drops the rest', () => {
    expect(parseGuestMessage({ ...envelope, type: 'badge', id: 'b-1', payload: { count: 4 } })).toMatchObject({ payload: { count: 4 } });
    expect(parseGuestMessage({ ...envelope, type: 'badge', id: 'b-1', payload: { count: null } })).toMatchObject({ payload: { count: null } });
    expect(parseGuestMessage({ ...envelope, type: 'badge', id: 'b-1', payload: { count: 1000 } })).toBeNull();
    expect(parseGuestMessage({ ...envelope, type: 'badge', id: 'b-1', payload: { count: -1 } })).toBeNull();
    expect(parseGuestMessage({ ...envelope, type: 'badge', id: 'b-1', payload: { count: 1.5 } })).toBeNull();
  });

  test('shells messages parse, including every scope, and refuse out-of-range bounds', () => {
    const envelope = { channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION };
    expect(parseGuestMessage({ ...envelope, type: 'shells-subscribe', id: 'c1', payload: { subscriptionId: 's1', scope: { kind: 'session', sessionId: 'ses_1' } } })?.type).toBe('shells-subscribe');
    expect(parseGuestMessage({ ...envelope, type: 'shells-subscribe', id: 'c1p', payload: { subscriptionId: 's1', scope: { kind: 'project', projectId: 'p1' } } })?.type).toBe('shells-subscribe');
    expect(parseGuestMessage({ ...envelope, type: 'shells-subscribe', id: 'c1g', payload: { subscriptionId: 's1', scope: { kind: 'global' } } })?.type).toBe('shells-subscribe');
    expect(parseGuestMessage({ ...envelope, type: 'shells-subscribe', id: 'c1x', payload: { subscriptionId: 's1', scope: { kind: 'nope' } } })).toBeNull();
    expect(parseGuestMessage({ ...envelope, type: 'shells-unsubscribe', id: 'c2', payload: { subscriptionId: 's1' } })?.type).toBe('shells-unsubscribe');
    expect(parseGuestMessage({ ...envelope, type: 'shell-output', id: 'c3', payload: { shellId: 'sh_1', cursor: 0, tailBytes: 65536 } })?.type).toBe('shell-output');
    expect(parseGuestMessage({ ...envelope, type: 'shell-output', id: 'c4', payload: { shellId: 'sh_1', tailBytes: 65537 } })).toBeNull();
    expect(parseGuestMessage({ ...envelope, type: 'shell-output', id: 'c5', payload: { shellId: 'sh_1', cursor: -1 } })).toBeNull();
    expect(parseGuestMessage({ ...envelope, type: 'shell-stop', id: 'c6', payload: { shellId: 'sh_1' } })?.type).toBe('shell-stop');
    expect(parseHostMessage({ ...envelope, type: 'shells', payload: { subscriptionId: 's1', snapshot: { kind: 'shells', scope: { kind: 'global' }, shells: [{ id: 'sh_1', sessionID: 'ses_1', command: 'sleep 1', startedAt: 1, background: true }], ended: [] } } })?.type).toBe('shells');
    expect(parseHostMessage({ ...envelope, type: 'shells', payload: { subscriptionId: 's1', snapshot: { kind: 'shells', scope: { kind: 'session', sessionId: 'ses_1' }, shells: [], ended: [] } } })?.type).toBe('shells');
  });

  test('accepts ended shells with a known status and refuses anything else', () => {
    const snapshot = (ended: unknown[]) => ({ ...envelope, type: 'shells', payload: { subscriptionId: 's1', snapshot: { kind: 'shells', scope: { kind: 'global' }, shells: [], ended } } });
    const done = { id: 'sh_1', sessionID: 'ses_1', command: 'make', startedAt: 1, background: true, endedAt: 2 };
    expect(parseHostMessage(snapshot([{ ...done, status: 'exited', exit: 0 }, { ...done, id: 'sh_2', status: 'stopped' }]))?.type).toBe('shells');
    expect(parseHostMessage(snapshot([{ ...done, status: 'crashed' }]))).toBeNull();
    expect(parseHostMessage(snapshot([{ ...done, status: 'exited', exit: 1.5 }]))).toBeNull();
    expect(parseHostMessage({ ...envelope, type: 'shells', payload: { subscriptionId: 's1', snapshot: { kind: 'shells', scope: { kind: 'global' }, shells: [] } } })).toBeNull();
  });

  test('accepts shell output and shell stop result payloads', () => {
    expect(parseHostMessage({ ...envelope, type: 'result', id: 'c1', ok: true, payload: { output: 'tick', cursor: 14, skipped: false } }))
      .toMatchObject({ type: 'result', ok: true, payload: { output: 'tick', cursor: 14, skipped: false } });
    expect(parseHostMessage({ ...envelope, type: 'result', id: 'c2', ok: true, payload: { stopped: true } }))
      .toMatchObject({ type: 'result', ok: true, payload: { stopped: true } });
  });
});

describe('the link item', () => {
  const push = (item: JsonValue) => parseHostMessage({ channel: OPENCHAMBER_SDK_CHANNEL, v: 1, type: 'item', payload: { item } });

  test('reaches the guest as a link, never as a composer chip', () => {
    const item = { kind: 'link', identifier: 'DEMO-12', url: 'https://tasks.example.com/tasks/DEMO-12' };
    const message = push(item);
    expect(message?.type === 'item' && message.payload.item).toEqual(item);
    if (message?.type === 'item') {
      expect(isGuestLinkItem(message.payload.item)).toBe(true);
      expect(isGuestAttachItem(message.payload.item)).toBe(false);
    }
    expect(push({ kind: 'link', identifier: 'DEMO-12' })?.type).toBe('item');
  });

  test('refuses a link item with extra or empty fields', () => {
    expect(push({ kind: 'link', identifier: '' })).toBeNull();
    expect(push({ kind: 'link', identifier: 'DEMO-12', title: 'x' })).toBeNull();
    expect(push({ kind: 'link', identifier: 'D'.repeat(129) })).toBeNull();
  });
});

describe('the tool item', () => {
  const push = (item: JsonValue) => parseHostMessage({ channel: OPENCHAMBER_SDK_CHANNEL, v: 1, type: 'item', payload: { item } });

  test('reaches the guest as the tool and the value its card resolved', () => {
    const item = { kind: 'tool', tool: 'tasks_get', value: 'DEMO-1' };
    const message = push(item);
    expect(message?.type === 'item' && message.payload.item).toEqual(item);
    if (message?.type === 'item') {
      expect(isGuestToolItem(message.payload.item)).toBe(true);
      expect(isGuestLinkItem(message.payload.item)).toBe(false);
      expect(isGuestAttachItem(message.payload.item)).toBe(false);
    }
    expect(push({ ...item, value: 'v'.repeat(GUEST_ITEM_TOOL_MAX) })?.type).toBe('item');
  });

  test('refuses a tool item with extra, empty or oversized fields', () => {
    expect(push({ kind: 'tool', tool: 'tasks_get', value: '' })).toBeNull();
    expect(push({ kind: 'tool', tool: '', value: 'DEMO-1' })).toBeNull();
    expect(push({ kind: 'tool', tool: 'tasks_get', value: 'DEMO-1', url: 'https://example.com' })).toBeNull();
    expect(push({ kind: 'tool', tool: 'tasks_get', value: 'v'.repeat(GUEST_ITEM_TOOL_MAX + 1) })).toBeNull();
  });
});

describe('microphone wire', () => {
  const envelope = { channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION } as const;

  test('the host takes an open at a real audio rate and a close', () => {
    expect(parseGuestMessage({ ...envelope, type: 'microphone-open', id: 'oc-1', payload: { sampleRate: 48_000 } })).not.toBeNull();
    expect(parseGuestMessage({ ...envelope, type: 'microphone-close', id: 'oc-2' })).not.toBeNull();
    expect(parseGuestMessage({ ...envelope, type: 'microphone-open', id: 'oc-3', payload: { sampleRate: 100 } })).toBeNull();
    expect(parseGuestMessage({ ...envelope, type: 'microphone-open', id: 'oc-4', payload: { sampleRate: 44_100.5 } })).toBeNull();
  });

  test('audio is a bounded Float32Array and an end names its reason', () => {
    const audio = { ...envelope, type: 'microphone-audio', payload: { samples: new Float32Array(1024) } } as const;
    expect(parseHostMessage(audio)).not.toBeNull();
    expect(parseHostMessage({ ...audio, payload: { samples: new Float32Array(16_385) } })).toBeNull();
    expect(readHostMessage(audio)).toEqual(audio);
    expect(parseHostMessage({ ...envelope, type: 'microphone-ended', payload: { reason: 'device-lost' } })).not.toBeNull();
  });
});

describe('bytes between a panel and its service', () => {
  const envelope = { channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION } as const;
  const call = { ...envelope, type: 'service-request', id: 'oc-1' } as const;

  test('a request carries bytes or a text body, never both, and never on GET', () => {
    const bytes = new Uint8Array([0, 255, 128]);
    const upload = parseGuestMessage({ ...call, payload: { method: 'PUT', path: '/import', bytes, responseType: 'bytes' } });
    expect(upload?.type === 'service-request' && upload.payload.bytes).toBe(bytes);
    expect(parseGuestMessage({ ...call, payload: { method: 'PUT', path: '/import', bytes: new Uint8Array(GUEST_SERVICE_BYTES_MAX) } })).not.toBeNull();
    expect(parseGuestMessage({ ...call, payload: { method: 'PUT', path: '/import', bytes: new Uint8Array(GUEST_SERVICE_BYTES_MAX + 1) } })).toBeNull();
    expect(parseGuestMessage({ ...call, payload: { method: 'PUT', path: '/import', bytes, body: 'x' } })).toBeNull();
    expect(parseGuestMessage({ ...call, payload: { method: 'GET', path: '/import', bytes } })).toBeNull();
    expect(parseGuestMessage({ ...call, payload: { method: 'GET', path: '/export', responseType: 'blob' } })).toBeNull();
  });

  test('an answer keeps its bytes', () => {
    const result = { ...envelope, type: 'result', id: 'oc-1', ok: true, payload: { status: 200, bytes: new Uint8Array([1, 2, 3]) } } as const;
    expect(parseHostMessage(result)).toEqual(result);
    expect(readHostMessage(result)).toEqual(result);
  });
});

describe('pageDirtyGuard protocol', () => {
  const envelope = { channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION } as const;

  test('ready advertises pageDirtyGuard as optional literal true', () => {
    expect(parseHostMessage({
      ...envelope,
      type: 'ready',
      payload: { ...readyPayload, surface: 'page', features: { pageDirtyGuard: true } },
    })).toMatchObject({ type: 'ready', payload: { features: { pageDirtyGuard: true } } });
    expect(parseHostMessage({
      ...envelope,
      type: 'ready',
      payload: { ...readyPayload, surface: 'page', features: {} },
    })).not.toBeNull();
    expect(hostMessageSchema.safeParse({
      ...envelope,
      type: 'ready',
      payload: { ...readyPayload, surface: 'page', features: { pageDirtyGuard: false } },
    }).success).toBe(false);
  });

  test('page-dirty accepts valid payloads and drops invalid or oversized ones', () => {
    expect(parseGuestMessage({ ...envelope, type: 'page-dirty', payload: { dirty: true } })).toEqual({
      ...envelope,
      type: 'page-dirty',
      payload: { dirty: true },
    });
    expect(parseGuestMessage({
      ...envelope,
      type: 'page-dirty',
      payload: { dirty: true, reason: '  Unsaved config changes  ' },
    })).toEqual({
      ...envelope,
      type: 'page-dirty',
      payload: { dirty: true, reason: 'Unsaved config changes' },
    });
    expect(parseGuestMessage({ ...envelope, type: 'page-dirty', payload: { dirty: false } })).toEqual({
      ...envelope,
      type: 'page-dirty',
      payload: { dirty: false },
    });
    expect(guestMessageSchema.safeParse({
      ...envelope,
      type: 'page-dirty',
      payload: { dirty: true, reason: '   ' },
    }).success).toBe(false);
    expect(guestMessageSchema.safeParse({
      ...envelope,
      type: 'page-dirty',
      payload: { dirty: true, reason: 'x'.repeat(GUEST_PAGE_DIRTY_REASON_MAX + 1) },
    }).success).toBe(false);
    expect(guestMessageSchema.safeParse({
      ...envelope,
      type: 'page-dirty',
      payload: { dirty: true, extra: 1 },
    }).success).toBe(false);
    expect(guestMessageSchema.safeParse({
      ...envelope,
      type: 'page-dirty',
      payload: { dirty: 'yes' },
    }).success).toBe(false);
  });

  test('normalizePageDirtyReason strips control and bidi chars and clamps length', () => {
    expect(normalizePageDirtyReason('  hello\u0007\n\tworld\u202e!  ')).toBe('hello world !');
    expect(normalizePageDirtyReason('\u200f   \u0000  ')).toBeUndefined();
    expect(normalizePageDirtyReason('a'.repeat(GUEST_PAGE_DIRTY_REASON_MAX + 25))?.length).toBe(GUEST_PAGE_DIRTY_REASON_MAX);
    expect(normalizePageDirtyState({ dirty: false, reason: 'ignored' })).toEqual({ dirty: false });
    expect(normalizePageDirtyState({ dirty: true, reason: '   ' })).toEqual({ dirty: true });
  });
});

describe('statusSummary protocol', () => {
  const envelope = { channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION } as const;

  test('ready advertises statusSummary as optional literal true', () => {
    expect(parseHostMessage({
      ...envelope,
      type: 'ready',
      payload: { ...readyPayload, surface: 'status', features: { statusSummary: true }, statusScope: 2 },
    })).toMatchObject({ type: 'ready', payload: { features: { statusSummary: true }, statusScope: 2 } });
    expect(hostMessageSchema.safeParse({
      ...envelope,
      type: 'ready',
      payload: { ...readyPayload, surface: 'status', features: { statusSummary: false } },
    }).success).toBe(false);
  });

  test('status-summary accepts trimmed bounded text and null, and drops malformed payloads', () => {
    const longest = 's'.repeat(GUEST_STATUS_SUMMARY_MAX);
    expect(parseGuestMessage({ ...envelope, type: 'status-summary', id: 's-1', payload: { summary: '  UTC 10:15  ', scope: 1 } })).toEqual({
      ...envelope,
      type: 'status-summary',
      id: 's-1',
      payload: { summary: 'UTC 10:15', scope: 1 },
    });
    expect(parseGuestMessage({ ...envelope, type: 'status-summary', id: 's-2', payload: { summary: longest, scope: 1 } })).toEqual({
      ...envelope,
      type: 'status-summary',
      id: 's-2',
      payload: { summary: longest, scope: 1 },
    });
    expect(parseGuestMessage({ ...envelope, type: 'status-summary', id: 's-3', payload: { summary: null, scope: 1 } })).toEqual({
      ...envelope,
      type: 'status-summary',
      id: 's-3',
      payload: { summary: null, scope: 1 },
    });
    for (const payload of [
      { summary: '', scope: 1 },
      { summary: '   ', scope: 1 },
      { summary: 's'.repeat(GUEST_STATUS_SUMMARY_MAX + 1), scope: 1 },
      { summary: 42, scope: 1 },
      { summary: true, scope: 1 },
      { scope: 1 },
      { summary: 'UTC 10:15' },
      { summary: 'UTC 10:15', scope: 1, extra: true },
    ]) {
      expect(guestMessageSchema.safeParse({ ...envelope, type: 'status-summary', id: 's-bad', payload }).success).toBe(false);
    }
  });

  test('normalizeGuestStatusSummary trims valid text, maps null/undefined/blank to null, and refuses oversized values', () => {
    expect(normalizeGuestStatusSummary('  UTC 10:15  ')).toEqual({ ok: true, summary: 'UTC 10:15' });
    expect(normalizeGuestStatusSummary('s'.repeat(GUEST_STATUS_SUMMARY_MAX))).toEqual({ ok: true, summary: 's'.repeat(GUEST_STATUS_SUMMARY_MAX) });
    for (const empty of [null, undefined, '', '   ']) {
      expect(normalizeGuestStatusSummary(empty)).toEqual({ ok: true, summary: null });
    }
    expect(normalizeGuestStatusSummary('s'.repeat(GUEST_STATUS_SUMMARY_MAX + 1)).ok).toBe(false);
  });
});

describe('tool surface protocol', () => {
  const envelope = { channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION } as const;

  test('ready accepts surface "tool" with completed and error tool call payloads', () => {
    const completed = {
      callId: 'call-1',
      tool: 'metrics_query',
      status: 'completed' as const,
      input: { metric: 'latency_p95', window: '1h' },
      output: '{"series":[12,18,15]}',
      metadata: { durationMs: 42 },
      error: null,
    };
    const completedReady = {
      ...envelope,
      type: 'ready' as const,
      payload: { ...readyPayload, surface: 'tool' as const, tool: completed },
    };
    expect(parseHostMessage(completedReady)).toEqual(completedReady);
    expect(readHostMessage(completedReady)).toEqual(completedReady);

    const errored = {
      callId: 'call-2',
      tool: 'metrics_query',
      status: 'error' as const,
      input: null,
      output: null,
      metadata: null,
      error: 'Query timed out after 5s',
    };
    const erroredReady = {
      ...envelope,
      type: 'ready' as const,
      payload: { ...readyPayload, surface: 'tool' as const, tool: errored },
    };
    expect(parseHostMessage(erroredReady)).toEqual(erroredReady);
    expect(readHostMessage(erroredReady)).toEqual(erroredReady);

    const withoutTool = {
      ...envelope,
      type: 'ready' as const,
      payload: { ...readyPayload, surface: 'tool' as const },
    };
    expect(parseHostMessage(withoutTool)).toEqual(withoutTool);
  });

  test('ready rejects malformed, non-terminal, unknown-key, and oversize tool payloads', () => {
    const base = {
      callId: 'call-1',
      tool: 'metrics_query',
      status: 'completed',
      input: { query: 'cpu' },
      output: 'ok',
      metadata: null,
      error: null,
    };
    for (const tool of [
      { ...base, status: 'pending' },
      { ...base, status: 'running' },
      { ...base, callId: '' },
      { ...base, tool: '' },
      { ...base, output: 123 },
      { ...base, error: 404 },
      { ...base, truncated: false },
      { ...base, output: 'a'.repeat(GUEST_TOOL_PAYLOAD_MAX) },
      { ...base, output: '\u20ac'.repeat(Math.ceil(GUEST_TOOL_PAYLOAD_MAX / 3)) },
    ]) {
      expect(hostMessageSchema.safeParse({
        ...envelope,
        type: 'ready',
        payload: { ...readyPayload, surface: 'tool', tool },
      }).success).toBe(false);
    }
  });
});
