import { afterAll, afterEach, beforeAll, beforeEach, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { Window } from 'happy-dom';
import { OpenCode } from '@opencode/client';
import type { Root } from 'react-dom/client';
import type { PermissionRequest } from '@/lib/opencode/model';

const DIR = '/repo';
const permission: PermissionRequest = {
  id: 'perm-1', sessionID: 'session-1', action: 'bash', resources: [], save: ['ls *'],
};

type Reply = { reply: string; message?: string };
let replies: Reply[] = [];
let submissions = 0;
const descriptors = new Map<string, PropertyDescriptor | undefined>();
let win: Window;
let host: HTMLElement;
let root: Root | null = null;
let replySpy: ReturnType<typeof spyOn>;
let createRoot: typeof import('react-dom/client').createRoot;
let PermissionActions: typeof import('./PermissionCard').PermissionActions;
let usePermissionResponse: typeof import('./usePermissionResponse').usePermissionResponse;
let I18nProvider: typeof import('@/lib/i18n').I18nProvider;
let opencodeClient: typeof import('@/lib/opencode/client').opencodeClient;

// React reads the DOM globals when it loads, so happy-dom goes first.
beforeAll(async () => {
  win = new Window({ url: 'http://localhost/' });
  const domClasses = Object.fromEntries(Object.getOwnPropertyNames(win)
    .filter((name) => /^(?:HTML\w*|SVG\w*)Element$|^\w*Event$|^(?:Element|Node|Document|DocumentFragment|ShadowRoot|Range|Selection|Text|Comment|NodeFilter|DOMParser)$/.test(name))
    .map((name) => [name, Object.getOwnPropertyDescriptor(win, name)?.value]));
  const globals = {
    ...domClasses,
    window: win, document: win.document, navigator: win.navigator, localStorage: win.localStorage,
    MutationObserver: win.MutationObserver,
    getComputedStyle: win.getComputedStyle.bind(win),
    requestAnimationFrame: win.requestAnimationFrame.bind(win),
    cancelAnimationFrame: win.cancelAnimationFrame.bind(win),
    ResizeObserver: win.ResizeObserver, IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [key, value] of Object.entries(globals)) {
    descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  ({ createRoot } = await import('react-dom/client'));
  ({ PermissionActions } = await import('./PermissionCard'));
  ({ usePermissionResponse } = await import('./usePermissionResponse'));
  ({ I18nProvider } = await import('@/lib/i18n'));
  ({ opencodeClient } = await import('@/lib/opencode/client'));
});

afterAll(async () => {
  await win.happyDOM.close();
  for (const [key, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

beforeEach(async () => {
  replies = [];
  submissions = 0;
  const { useConfigStore } = await import('@/stores/useConfigStore');
  const { useAuthSessionStore } = await import('@/lib/runtime-auth-expiry');
  const { useConnectionRecoveryStore } = await import('@/components/connection/connectionRecovery');
  const { ChildStoreManager } = await import('@/sync/child-store');
  const { setActionRefs } = await import('@/sync/session-actions');
  const { setSyncRefs } = await import('@/sync/sync-refs');
  useConfigStore.setState({ isConnected: true, hasEverConnected: true });
  useAuthSessionStore.setState({ state: 'ok' });
  useConnectionRecoveryStore.setState({ reached: true, actionsUnavailable: false });
  const childStores = new ChildStoreManager();
  setActionRefs(childStores, () => DIR);
  setSyncRefs(OpenCode.make({ baseUrl: 'https://sync.test' }), childStores, DIR);
  childStores.ensureChild(DIR, { bootstrap: false }).setState({
    session: [{
      id: permission.sessionID,
      projectID: 'proj_1',
      directory: DIR,
      title: permission.sessionID,
      time: { created: 1, updated: 1 },
      cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    }],
    permission: { [permission.sessionID]: [permission] },
  });
  replySpy = spyOn(opencodeClient, 'replyToPermission').mockImplementation(async (_sessionID, _requestID, reply, options) => {
    replies.push({ reply, message: options?.message });
    return true;
  });
});

afterEach(async () => {
  replySpy.mockRestore();
  if (root) await act(async () => root?.unmount());
  root = null;
  host?.remove();
});

const CardActions = ({ variant, request = permission }: { variant: 'inline' | 'dock'; request?: PermissionRequest }) => {
  const { isResponding, responding, hasResponded, respond, denyReason, setDenyReason, actionsRef } = usePermissionResponse(request);
  if (hasResponded) return null;
  return (
    <PermissionActions
      actionsRef={actionsRef}
      permission={request}
      isResponding={isResponding}
      responding={responding}
      denyReason={denyReason}
      onDenyReasonChange={setDenyReason}
      onRespond={respond}
      variant={variant}
    />
  );
};

const mount = async (node: React.ReactNode) => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root?.render(
    <I18nProvider>
      <form onSubmit={(event) => { event.preventDefault(); submissions++; }}>
        {node}
        <button type="submit">Send</button>
      </form>
    </I18nProvider>,
  ));
};

const input = () => host.querySelector<HTMLInputElement>('input[aria-label="Tell the agent what to do instead (optional)"]');
const noteButton = () => host.querySelector<HTMLButtonElement>('button[aria-label="Add a note"]');
const denyButton = () => [...host.querySelectorAll('button')].find((button) => button.textContent?.startsWith('Deny'))!;
const click = (button: HTMLButtonElement) => act(async () => button.click());

const type = (value: string) => act(async () => {
  const field = input()!;
  Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value')!.set!.call(field, value);
  field.dispatchEvent(new Event('input', { bubbles: true }));
});

const press = async (target: EventTarget, key: string, modifiers: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true, ...modifiers });
  await act(async () => target.dispatchEvent(event));
  return event;
};

for (const variant of ['inline', 'dock'] as const) {
  test(`${variant}: Deny works in one click with the note closed`, async () => {
    await mount(<CardActions variant={variant} />);
    expect(noteButton()?.textContent).toBe('');
    expect(input()).toBeNull();
    expect([...host.querySelectorAll('button')].filter((button) => button.textContent !== 'Send')
      .every((button) => button.type === 'button')).toBe(true);

    await click(denyButton());
    expect(replies).toEqual([{ reply: 'reject', message: undefined }]);
    expect(input()).toBeNull();
    expect(submissions).toBe(0);
  });

  test(`${variant}: note keystrokes inside a form leave the request pending`, async () => {
    await mount(<CardActions variant={variant} />);
    await click(noteButton()!);
    const field = input()!;
    field.focus();
    expect((await press(field, 'Enter')).defaultPrevented).toBe(true);
    expect((await press(field, 'Enter', { altKey: true })).defaultPrevented).toBe(true);

    await type('Use ./docs instead');
    expect((await press(field, 'Backspace', { altKey: true })).defaultPrevented).toBe(false);
    for (const modifiers of [{}, { altKey: true }, { altKey: true, shiftKey: true }, { ctrlKey: true }]) {
      expect((await press(field, 'Enter', modifiers)).defaultPrevented).toBe(true);
    }
    expect((await press(field, 'Enter', { isComposing: true })).defaultPrevented).toBe(false);
    expect((await press(field, 'Escape', { isComposing: true })).defaultPrevented).toBe(false);
    expect(field.value).toBe('Use ./docs instead');
    expect(replies).toEqual([]);
    expect(submissions).toBe(0);

    await click(denyButton());
    expect(replies).toEqual([{ reply: 'reject', message: 'Use ./docs instead' }]);
    expect(submissions).toBe(0);
  });
}

test('Escape clears the note before the window can handle it', async () => {
  await mount(<CardActions variant="inline" />);
  await click(noteButton()!);
  await type('wrong folder');
  let exits = 0;
  const exit = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && !event.defaultPrevented) exits++;
  };
  window.addEventListener('keydown', exit);
  try {
    await press(input()!, 'Escape');
    expect(exits).toBe(0);
    expect(input()?.value).toBe('');
    expect(replies).toEqual([]);
  } finally {
    window.removeEventListener('keydown', exit);
  }
});

test('the Deny shortcut outside the field sends the current trimmed note', async () => {
  await mount(<CardActions variant="dock" />);
  await click(noteButton()!);
  await type('old note');
  await type('  Use ./docs  instead.  ');
  denyButton().focus();
  await press(denyButton(), 'Backspace', { altKey: true });
  expect(replies).toEqual([{ reply: 'reject', message: 'Use ./docs  instead.' }]);
});

test('the focused dock answers with its note when a second card shows the same request', async () => {
  await mount(<><CardActions variant="dock" /><CardActions variant="inline" /></>);
  await click(noteButton()!);
  await type('  Use the public notes instead  ');
  const dockDeny = denyButton();
  dockDeny.focus();
  await press(dockDeny, 'Backspace', { altKey: true });
  expect(replies).toEqual([{ reply: 'reject', message: 'Use the public notes instead' }]);
});

test('focusing an older card does not change shortcut priority for a different request', async () => {
  const newer = { ...permission, id: 'perm-2' };
  await mount(<><CardActions variant="dock" /><CardActions variant="inline" request={newer} /></>);
  await click(noteButton()!);
  await type('Only for the older request');
  const dockDeny = denyButton();
  dockDeny.focus();
  await press(dockDeny, 'Backspace', { altKey: true });
  expect(replySpy.mock.calls).toEqual([[permission.sessionID, newer.id, 'reject', { directory: DIR, message: undefined }]]);
  expect(replies).toEqual([{ reply: 'reject', message: undefined }]);
});

for (const reply of ['once', 'always'] as const) {
  test(`the ${reply} shortcut outside the field approves without the note`, async () => {
    await mount(<CardActions variant="dock" />);
    await click(noteButton()!);
    await type('Do not include this in an approval');
    denyButton().focus();
    await press(denyButton(), 'Enter', { altKey: true, shiftKey: reply === 'always' });
    expect(replies).toEqual([{ reply, message: undefined }]);
  });
}

test('the shortcuts send nothing while Overview is open, and work again once it closes', async () => {
  const { useUIStore } = await import('@/stores/useUIStore');
  const shortcuts = [['Enter', { altKey: true }], ['Enter', { altKey: true, shiftKey: true }], ['Backspace', { altKey: true }]] as const;
  await mount(<CardActions variant="dock" />);
  useUIStore.setState({ isOverviewOpen: true });
  try {
    for (const [key, modifiers] of shortcuts) {
      expect((await press(window, key, modifiers)).defaultPrevented).toBe(false);
    }
    expect(replies).toEqual([]);
  } finally {
    useUIStore.setState({ isOverviewOpen: false });
  }
  await press(window, 'Enter', { altKey: true });
  expect(replies).toEqual([{ reply: 'once', message: undefined }]);
});

test('a failed denial leaves the note available for retry', async () => {
  replySpy.mockRejectedValueOnce(new Error('reply failed'));
  await mount(<CardActions variant="dock" />);
  await click(noteButton()!);
  await type('  Use ./docs instead  ');
  await click(denyButton());
  expect(input()?.value).toBe('  Use ./docs instead  ');
  expect(denyButton().disabled).toBe(false);

  await click(denyButton());
  expect(replySpy).toHaveBeenCalledTimes(2);
  expect(replies).toEqual([{ reply: 'reject', message: 'Use ./docs instead' }]);
  expect(input()).toBeNull();
  expect(submissions).toBe(0);
});

test('the shortcuts send nothing while the phone shows the Overview page', async () => {
  await mount(<CardActions variant="dock" />);
  const page = document.createElement('div');
  page.setAttribute('data-overview-page', '');
  document.body.append(page);
  try {
    expect((await press(window, 'Enter', { altKey: true })).defaultPrevented).toBe(false);
    expect(replies).toEqual([]);
  } finally {
    page.remove();
  }
  await press(window, 'Enter', { altKey: true });
  expect(replies).toEqual([{ reply: 'once', message: undefined }]);
});

test('the inline card without the note props shows no note field', async () => {
  await mount(<PermissionActions permission={permission} isResponding={false} onRespond={() => undefined} variant="inline" />);
  expect(input()).toBeNull();
  expect(noteButton()).toBeNull();
});

test('only the button that gave the answer shows the wait, and every label stays in place', async () => {
  let finish = () => {};
  spyOn(opencodeClient, 'replyToPermission').mockImplementationOnce(() => new Promise<boolean>((resolve) => { finish = () => resolve(true); }));
  await mount(<CardActions variant="dock" />);
  const answers = () => [...host.querySelectorAll<HTMLButtonElement>('button')].filter((button) => button.textContent !== 'Send');
  const labels = answers().map((button) => button.textContent);
  await act(async () => denyButton().click());
  expect(answers().filter((button) => button.getAttribute('aria-busy') === 'true')).toEqual([denyButton()]);
  expect(answers().map((button) => button.textContent)).toEqual(labels);
  expect(answers().every((button) => button.disabled)).toBe(true);
  await act(async () => finish());
});
