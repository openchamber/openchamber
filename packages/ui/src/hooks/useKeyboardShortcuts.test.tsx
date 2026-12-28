import { expect, test } from 'bun:test';
import { OpenCode } from '@opencode/client';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

import { shouldSubmitEnter } from '@/components/chat/composer/keyboardPolicy';
import { ThemeSystemProvider } from '@/contexts/ThemeSystemContext';
import { setContextActionForwarder } from '@/lib/contextWindow/routing';
import { useContextWindowStore } from '@/lib/contextWindow/store';
import { setGuestScopePaths } from '@/lib/guests/folders';
import { useGuestsStore } from '@/lib/guests/store';
import type { InstalledGuest } from '@/lib/guests/types';
import { I18nProvider } from '@/lib/i18n';
import { opencodeClient } from '@/lib/opencode/client';
import { shortcutRegistry } from '@/lib/shortcuts';
import { useConfigStore } from '@/stores/useConfigStore';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { useInlineCommentDraftStore } from '@/stores/useInlineCommentDraftStore';
import { useSourceControlAuthStore } from '@/stores/useSourceControlAuthStore';
import { useInputStore } from '@/sync/input-store';
import { useSelectionStore } from '@/sync/selection-store';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { SyncProvider } from '@/sync/sync-context';
import { useUIStore } from '@/stores/useUIStore';
import { useKeyboardShortcuts } from './useKeyboardShortcuts';
import { useSettingsKeyboardShortcuts } from './useSettingsKeyboardShortcuts';
import { useTerminalSelectionForChat } from './useTerminalSelectionForChat';

const directory = '/workspace/shortcut-test';

test('web terminal zoom handles configured shortcuts only while focused', async () => {
  const previousOverrides = useUIStore.getState().shortcutOverrides;
  try {
    useUIStore.setState({ shortcutOverrides: {} });
    await withShortcutsMounted(async () => {
      const terminal = document.createElement('div');
      terminal.dataset.terminalOwner = 'main';
      const input = document.createElement('textarea');
      terminal.append(input);
      document.body.append(terminal);
      const actions: string[] = [];
      window.addEventListener('openchamber:zoom', (event) => {
        if (event instanceof CustomEvent) actions.push(event.detail);
      });
      const press = (target: HTMLElement, key: string, code: string) => {
        const event = new KeyboardEvent('keydown', { key, code, ctrlKey: true, bubbles: true, cancelable: true });
        target.dispatchEvent(event);
        return event.defaultPrevented;
      };
      // The terminal surface encodes keyups it receives as Kitty release
      // events, so a consumed zoom press must not leak its release there.
      const releases: string[] = [];
      input.addEventListener('keyup', (event) => releases.push(event.code));
      const release = (code: string) => input.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true, cancelable: true }));
      input.focus();
      expect(press(input, '=', 'Equal')).toBe(true);
      release('Equal');
      expect(press(input, '-', 'Minus')).toBe(true);
      release('Minus');
      expect(press(input, '0', 'Digit0')).toBe(true);
      release('Digit0');
      expect(actions).toEqual(['zoom-in', 'zoom-out', 'zoom-reset']);
      expect(releases).toEqual([]);
      release('KeyA');
      expect(releases).toEqual(['KeyA']);
      useUIStore.setState({ shortcutOverrides: { zoom_in: 'mod+shift+y' } });
      expect(press(input, '=', 'Equal')).toBe(false);
      release('Equal');
      expect(releases).toEqual(['KeyA', 'Equal']);
      const rebound = new KeyboardEvent('keydown', { key: 'Y', code: 'KeyY', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true });
      input.dispatchEvent(rebound);
      expect(rebound.defaultPrevented).toBe(true);
      release('KeyY');
      expect(releases).toEqual(['KeyA', 'Equal']);
      expect(actions.at(-1)).toBe('zoom-in');
      useUIStore.setState({ shortcutOverrides: { toggle_terminal: 'mod+minus' } });
      expect(press(input, '-', 'Minus')).toBe(true);
      expect(actions).toHaveLength(4);
      useUIStore.setState({ shortcutOverrides: {} });
      const other = document.createElement('input');
      document.body.append(other);
      other.focus();
      expect(press(other, '-', 'Minus')).toBe(false);
      terminal.dataset.terminalOwner = 'surface:guest';
      input.focus();
      expect(press(input, '-', 'Minus')).toBe(false);
      terminal.dataset.terminalOwner = 'main';
      window.__OPENCHAMBER_SURFACE__ = 'mobile';
      input.focus();
      expect(press(input, '=', 'Equal')).toBe(false);
      expect(press(input, '-', 'Minus')).toBe(false);
      expect(press(input, '0', 'Digit0')).toBe(false);
      window.__OPENCHAMBER_SURFACE__ = undefined;
      Object.defineProperty(window, '__OPENCHAMBER_ELECTRON__', { configurable: true, value: { runtime: 'electron' } });
      input.focus();
      expect(press(input, '-', 'Minus')).toBe(false);
      expect(actions).toHaveLength(4);
    });
  } finally {
    useUIStore.setState({ shortcutOverrides: previousOverrides });
  }
});

async function withShortcutsMounted(
  run: (requests: string[], waitForRequest: (pathFragment: string) => Promise<void>) => Promise<void>,
  settingsOnly = false,
) {
  const dom = new Window({ url: 'http://shortcut.test' });
  const requests: string[] = [];
  const requestListeners = new Map<string, () => void>();
  const waitForRequest = (pathFragment: string) => new Promise<void>((resolve) => {
    requestListeners.set(pathFragment, resolve);
  });
  const fetchResponse = async (request: Request | URL | string) => {
    const url = new URL(request instanceof Request ? request.url : request.toString(), dom.location.href);
    const path = url.pathname;
    requests.push(path + url.search);
    for (const [fragment, resolve] of requestListeners) {
      if (path.includes(fragment)) {
        requestListeners.delete(fragment);
        resolve();
      }
    }
    if (path.endsWith('/event')) {
      return new Response(new ReadableStream(), { headers: { 'content-type': 'text/event-stream' } });
    }
    if (path === '/api/fs/home') return Response.json({ home: '/workspace' });
    if (path === '/api/session-warming') return Response.json({ revision: 0, enabled: false, minutes: 60, sessions: [] });
    const data = path.endsWith('/location')
      ? { directory, project: { id: 'project', directory, canonical: directory } }
      : path.endsWith('/vcs') ? { data: { branch: { current: 'main', default: 'main' } } }
      : path.endsWith('/session/active') ? { data: {} }
      : path.endsWith('/config') || path.endsWith('/project') ? [] : { data: [] };
    return Response.json(data);
  };
  const originals = new Map<string, PropertyDescriptor | undefined>();
  for (const [name, value] of Object.entries({
    window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage,
    Element: dom.Element, HTMLElement: dom.HTMLElement, HTMLInputElement: dom.HTMLInputElement,
    HTMLTextAreaElement: dom.HTMLTextAreaElement, Node: dom.Node, Event: dom.Event,
    KeyboardEvent: dom.KeyboardEvent, CustomEvent: dom.CustomEvent,
    IS_REACT_ACT_ENVIRONMENT: true,
    fetch: fetchResponse,
  })) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }

  opencodeClient.reconnectToRuntimeBaseUrl();
  const sdk = OpenCode.make({
    baseUrl: 'https://shortcut.test',
    fetch: fetchResponse,
  });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);

  function ShortcutOwner() {
    useKeyboardShortcuts();
    return null;
  }

  function SettingsShortcutOwner() {
    useSettingsKeyboardShortcuts();
    return null;
  }

  try {
    await act(async () => root.render(
      <ThemeSystemProvider>
        {settingsOnly ? <SettingsShortcutOwner /> : (
          <SyncProvider sdk={sdk} directory={directory}><ShortcutOwner /></SyncProvider>
        )}
      </ThemeSystemProvider>,
    ));
    await run(requests, waitForRequest);
  } finally {
    await act(async () => root.unmount());
    document.body.replaceChildren();
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
    opencodeClient.reconnectToRuntimeBaseUrl();
    await dom.happyDOM.close();
  }
}

test('Settings shortcuts work without a chat sync owner or session requests', async () => {
  const previousUI = useUIStore.getState();
  try {
    useUIStore.setState({ isSettingsDialogOpen: true, shortcutOverrides: { open_settings: 'mod+k s' } });
    await withShortcutsMounted(async (requests) => {
      const input = document.createElement('input');
      document.body.append(input);
      input.focus();
      const press = async (key: string, code: string, ctrlKey = false) => {
        const event = new KeyboardEvent('keydown', { key, code, ctrlKey, bubbles: true, cancelable: true });
        await act(async () => { input.dispatchEvent(event); });
        return event;
      };
      expect((await press('n', 'KeyN', true)).defaultPrevented).toBe(false);
      expect((await press('k', 'KeyK', true)).defaultPrevented).toBe(true);
      expect((await press('s', 'KeyS')).defaultPrevented).toBe(true);
      expect(useUIStore.getState().isSettingsDialogOpen).toBe(false);
      expect(requests.filter((path) => path !== '/api/config/themes')).toEqual([]);
    }, true);
  } finally {
    useUIStore.setState(previousUI, true);
  }
});

test('Settings yields its default VS Code key and lets inputs and menus use Escape first', async () => {
  const previousUI = useUIStore.getState();
  try {
    useUIStore.setState({ isSettingsDialogOpen: true, shortcutOverrides: {} });
    await withShortcutsMounted(async () => {
      Object.assign(window, { __VSCODE_CONFIG__: { panelType: 'settings' } });
      const input = document.createElement('input');
      document.body.append(input);
      const press = async (key: string, options: KeyboardEventInit = {}) => {
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options });
        await act(async () => { input.dispatchEvent(event); });
        return event;
      };
      expect((await press(',', { code: 'Comma', ctrlKey: true })).defaultPrevented).toBe(false);
      expect(useUIStore.getState().isSettingsDialogOpen).toBe(true);
      await press('Escape', { isComposing: true });
      expect(useUIStore.getState().isSettingsDialogOpen).toBe(true);

      const menu = document.createElement('div');
      menu.dataset.slot = 'select-content';
      menu.dataset.open = '';
      document.body.append(menu);
      await press('Escape');
      expect(useUIStore.getState().isSettingsDialogOpen).toBe(true);
      menu.remove();

      const consume = (event: KeyboardEvent) => event.preventDefault();
      input.addEventListener('keydown', consume);
      await press('Escape');
      expect(useUIStore.getState().isSettingsDialogOpen).toBe(true);
      input.removeEventListener('keydown', consume);
      expect((await press('Escape')).defaultPrevented).toBe(true);
      expect(useUIStore.getState().isSettingsDialogOpen).toBe(false);
    }, true);
  } finally {
    useUIStore.setState(previousUI, true);
  }
});

test('Escape on a fullscreen diagram control over Settings leaves Settings open', async () => {
  const previousUI = useUIStore.getState();
  try {
    useUIStore.setState({ isSettingsDialogOpen: true, isImagePreviewOpen: true });
    await withShortcutsMounted(async () => {
      // The viewer's toolbar is portaled to the body, outside Settings' dialog.
      const zoom = document.createElement('button');
      document.body.append(zoom);
      const press = async () => {
        await act(async () => {
          zoom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        });
      };
      await press();
      expect(useUIStore.getState().isSettingsDialogOpen).toBe(true);
      useUIStore.setState({ isImagePreviewOpen: false });
      await press();
      expect(useUIStore.getState().isSettingsDialogOpen).toBe(false);
    });
  } finally {
    useUIStore.setState(previousUI, true);
  }
});

function createComposer(parent: HTMLElement) {
  const chatInput = document.createElement('div');
  chatInput.dataset.chatInput = 'true';
  const composer = document.createElement('div');
  composer.className = 'cm-content';
  composer.tabIndex = 0;
  chatInput.append(composer);
  parent.append(chatInput);
  return composer;
}

test('Ctrl+L adds a selection outside chat and yields to a sequence without one', async () => {
  const previousOverrides = useUIStore.getState().shortcutOverrides;
  await withShortcutsMounted(async () => {
    const textarea = document.createElement('textarea');
    textarea.value = 'alpha beta gamma';
    document.body.append(textarea);
    const composer = createComposer(document.body);

    try {
      textarea.focus();
      textarea.setSelectionRange(6, 10);
      const selectedKey = new KeyboardEvent('keydown', {
        key: 'l', code: 'KeyL', ctrlKey: true, bubbles: true, cancelable: true,
      });
      await act(async () => { textarea.dispatchEvent(selectedKey); await Promise.resolve(); });

      expect(selectedKey.defaultPrevented).toBe(true);
      expect(useInputStore.getState()).toMatchObject({
        pendingInputText: '```md\nbeta\n```', pendingInputMode: 'append',
      });
      expect(document.activeElement).toBe(composer);
      expect(textarea.selectionStart).toBe(textarea.selectionEnd);

      useInputStore.getState().setPendingInputText(null);
      useUIStore.setState({ shortcutOverrides: { ...previousOverrides, focus_input: 'mod+l i' } });
      textarea.focus();
      const leader = new KeyboardEvent('keydown', {
        key: 'l', code: 'KeyL', ctrlKey: true, bubbles: true, cancelable: true,
      });
      await act(async () => { textarea.dispatchEvent(leader); await Promise.resolve(); });

      expect(leader.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(textarea);
      expect(useInputStore.getState().pendingInputText).toBeNull();

      const completion = new KeyboardEvent('keydown', { key: 'i', code: 'KeyI', bubbles: true, cancelable: true });
      await act(async () => { textarea.dispatchEvent(completion); });
      expect(completion.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(composer);
    } finally {
      useUIStore.setState({ shortcutOverrides: previousOverrides });
      useInputStore.getState().setPendingInputText(null);
    }
  });
});

test('Ctrl+L attaches the focused terminal selection and leaves the key to the shell without one', async () => {
  const previousOverrides = useUIStore.getState().shortcutOverrides;
  const previousAddress = useInputStore.getState().composerAddress;
  const draftTarget = { directory, sessionKey: 'terminal-shortcut' };
  const drafts = () => useInlineCommentDraftStore.getState().getDrafts(draftTarget);
  await withShortcutsMounted(async () => {
    const terminal = document.createElement('div');
    terminal.dataset.terminalOwner = 'main';
    const input = document.createElement('textarea');
    terminal.append(input);
    document.body.append(terminal);
    const composer = createComposer(document.body);
    const registrationHost = document.createElement('div');
    terminal.append(registrationHost);
    const root = createRoot(registrationHost);
    const selection = { text: 'echo hello', startLine: 2, endLine: 2 };
    let selected: typeof selection | null = selection;
    function TerminalSelectionOwner() {
      useTerminalSelectionForChat({
        rootRef: { current: terminal },
        controllerRef: { current: { getSelection: () => selected } },
        contextDirectory: directory,
        activeTab: { label: 'Terminal 1', id: 'tab', terminalSessionId: 'pty' },
      });
      return null;
    }

    const dispatch = async (target: HTMLElement, event: KeyboardEvent) => {
      await act(async () => { target.dispatchEvent(event); });
      return event.defaultPrevented;
    };
    const press = (key = 'l', code = 'KeyL', options: KeyboardEventInit = { ctrlKey: true }) => dispatch(
      input, new KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true, ...options }),
    );

    try {
      useInputStore.getState().setComposerAddress({ inline: draftTarget, attachments: null });
      useUIStore.setState({ shortcutOverrides: {} });
      await act(async () => root.render(<I18nProvider><TerminalSelectionOwner /></I18nProvider>));
      input.focus();
      expect(await press()).toBe(true);
      expect(drafts()).toMatchObject([{
        source: 'terminal', terminalId: 'pty', fileLabel: 'Terminal 1',
        code: selection.text, startLine: 2, endLine: 2,
      }]);
      expect(document.activeElement).toBe(composer);
      input.focus();
      useInlineCommentDraftStore.getState().clearDrafts(draftTarget);
      selected = null;
      expect(await press()).toBe(false);
      expect(drafts()).toHaveLength(0);

      const leader = () => press('y', 'KeyY');
      const complete = () => press('j', 'KeyJ', {});
      useUIStore.setState({ shortcutOverrides: { add_selection_to_chat: 'mod+y j', focus_input: 'mod+y f' } });
      expect(await leader()).toBe(false);
      selected = selection;
      expect(await press()).toBe(false);
      expect(await leader()).toBe(true);
      expect(drafts()).toHaveLength(0);
      expect(await complete()).toBe(true);
      expect(drafts()).toHaveLength(1);
      input.focus();
      useInlineCommentDraftStore.getState().clearDrafts(draftTarget);

      expect(await leader()).toBe(true);
      shortcutRegistry.suspend()();
      expect(await complete()).toBe(false);
      const resume = shortcutRegistry.suspend();
      try {
        expect(await leader()).toBe(false);
      } finally {
        resume();
      }
      expect(await leader()).toBe(true);
      expect(await press('f', 'KeyF', {})).toBe(false);
      expect(await leader()).toBe(true);
      composer.focus();
      input.focus();
      expect(await complete()).toBe(false);
      expect(await leader()).toBe(true);
      selected = null;
      expect(await complete()).toBe(false);
      selected = selection;
      terminal.dataset.terminalOwner = 'surface:guest';
      expect(await leader()).toBe(false);
      expect(await complete()).toBe(false);
      expect(drafts()).toHaveLength(0);

      terminal.dataset.terminalOwner = 'main';
      useUIStore.setState({ shortcutOverrides: { add_selection_to_chat: 'ctrl+enter' } });
      let submits = 0;
      composer.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && shouldSubmitEnter({
          isMobile: false, isDesktopExpanded: false, enterToSend: false, enterToSendConfigured: true,
          shiftKey: event.shiftKey, ctrlKey: event.ctrlKey, metaKey: event.metaKey, altKey: event.altKey,
        })) submits += 1;
      });
      expect(await press('Enter', 'Enter')).toBe(true);
      expect(document.activeElement).toBe(composer);
      expect(drafts()).toHaveLength(1);
      const ctrlEnter = { key: 'Enter', code: 'Enter', ctrlKey: true, bubbles: true, cancelable: true };
      expect(await dispatch(composer, new KeyboardEvent('keydown', { ...ctrlEnter, repeat: true }))).toBe(true);
      expect(submits).toBe(0);
      await dispatch(composer, new KeyboardEvent('keyup', ctrlEnter));
      await dispatch(composer, new KeyboardEvent('keydown', ctrlEnter));
      expect(submits).toBe(1);
      useInlineCommentDraftStore.getState().clearDrafts(draftTarget);
      input.focus();

      const altGr = () => {
        const event = new KeyboardEvent('keydown', {
          key: '€', code: 'KeyE', ctrlKey: true, altKey: true, bubbles: true, cancelable: true,
        });
        Object.defineProperty(event, 'getModifierState', { value: (key: string) => key === 'AltGraph' });
        return dispatch(input, event);
      };
      useUIStore.setState({ shortcutOverrides: { add_selection_to_chat: 'ctrl+alt+e' } });
      expect(await altGr()).toBe(false);
      useUIStore.setState({ shortcutOverrides: { add_selection_to_chat: 'ctrl+alt+e j' } });
      expect(await altGr()).toBe(false);
      expect(await complete()).toBe(false);
      useUIStore.setState({ shortcutOverrides: { add_selection_to_chat: 'mod+y ctrl+alt+e' } });
      expect(await leader()).toBe(true);
      expect(await altGr()).toBe(false);
      expect(drafts()).toHaveLength(0);
      expect(document.activeElement).toBe(input);

      useUIStore.setState({ shortcutOverrides: {} });
      selected = { ...selection, text: 'x'.repeat(1024 * 1024) };
      expect(await press()).toBe(true);
      expect(drafts()).toHaveLength(0);
      expect(document.activeElement).toBe(input);
    } finally {
      await act(async () => root.unmount());
      useInlineCommentDraftStore.getState().clearDrafts(draftTarget);
      useInputStore.getState().setComposerAddress(previousAddress);
      useUIStore.setState({ shortcutOverrides: previousOverrides });
    }
  });
});

test('double Escape stops a running chat only from its composer', async () => {
  await withShortcutsMounted(async (requests, waitForRequest) => {
    const column = document.createElement('div');
    column.dataset.chatColumn = 'pinned';
    column.dataset.chatSessionId = 'ses_pinned';
    column.dataset.chatWorking = 'true';
    document.body.append(column);
    const composer = createComposer(column);
    // A button in the same chat, standing in for a panel or toolbar control.
    const panelButton = document.createElement('button');
    column.append(panelButton);
    // An Escape the composer spends on itself, such as closing a picker.
    let composerConsumesEscape = false;
    composer.addEventListener('keydown', (event) => {
      if (composerConsumesEscape) event.preventDefault();
    });

    const pressEscape = async (target: HTMLElement) => {
      const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      await act(async () => { target.dispatchEvent(event); await Promise.resolve(); });
      return event;
    };
    const aborts = () => requests.filter((path) => path.includes('ses_pinned')).length;

    await pressEscape(panelButton);
    await pressEscape(panelButton);
    expect(aborts()).toBe(0);

    await pressEscape(composer);
    await pressEscape(panelButton);
    await pressEscape(composer);
    expect(aborts()).toBe(0);

    composerConsumesEscape = true;
    await pressEscape(composer);
    composerConsumesEscape = false;
    expect((await pressEscape(composer)).defaultPrevented).toBe(true);
    expect(aborts()).toBe(0);

    const interrupted = waitForRequest('ses_pinned');
    expect((await pressEscape(composer)).defaultPrevented).toBe(true);
    await act(async () => { await interrupted; });
    expect(aborts()).toBe(1);
    // The user's Stop lets OpenCode deliver a steered message that waited behind the stopped step.
    expect(requests.find((path) => path.includes('ses_pinned'))).toBe('/api/session/ses_pinned/interrupt?resume=true');
  });
});

test('a chord started in a field that is gone completes unless another field is pressed', async () => {
  const previous = useUIStore.getState().shortcutOverrides;
  try {
    useUIStore.setState({ shortcutOverrides: {}, isHelpDialogOpen: false });
    await withShortcutsMounted(async () => {
      const composer = document.createElement('textarea');
      document.body.append(composer);
      const startInPalette = () => {
        const palette = document.createElement('input');
        document.body.append(palette);
        palette.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', ctrlKey: true, bubbles: true, cancelable: true }));
        palette.remove();
      };
      const typeH = async () => {
        await act(async () => {
          composer.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', code: 'KeyH', bubbles: true, cancelable: true }));
        });
        return useUIStore.getState().isHelpDialogOpen;
      };
      startInPalette();
      composer.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      expect(await typeH()).toBe(false);
      startInPalette();
      expect(await typeH()).toBe(true);
    });
  } finally {
    useUIStore.setState({ shortcutOverrides: previous, isHelpDialogOpen: false });
  }
});

test('the favorite-model shortcut replaces the model a session returns to', async () => {
  const favorites = [{ providerID: 'provider', modelID: 'model-a' }, { providerID: 'provider', modelID: 'model-b' }];
  const previousUI = useUIStore.getState();
  const previousConfig = useConfigStore.getState();
  const previousSessionId = useSessionUIStore.getState().currentSessionId;
  const providers = [{
    id: 'provider', name: 'Provider', activation: 'enabled' as const, package: 'provider',
    models: favorites.map(({ providerID, modelID }) => ({
      id: `${providerID}/${modelID}`, providerID, modelID, name: modelID, enabled: true, status: 'active' as const,
      capabilities: { tools: true, input: ['text'], output: ['text'] },
      variants: [], time: { released: 0 }, cost: [], limit: { context: 1, output: 1 },
    })),
  }];
  try {
    useUIStore.setState({ favoriteModels: favorites, hiddenModels: [], isSettingsDialogOpen: false });
    useConfigStore.setState({ providers, currentProviderId: 'provider', currentModelId: 'model-b', currentAgentName: 'build' });
    useSessionUIStore.setState({ currentSessionId: 'ses_cycle' });
    const selection = useSelectionStore.getState();
    selection.saveSessionModelSelection('ses_cycle', 'provider', 'model-b');
    selection.saveAgentModelForSession('ses_cycle', 'build', 'provider', 'model-b');
    selection.saveSessionAgentSelection('ses_cycle', 'plan');
    selection.saveAgentModelForSession('ses_cycle', 'plan', 'provider', 'model-b');
    await withShortcutsMounted(async () => {
      await act(async () => { shortcutRegistry.get('cycle_favorite_model_backward')?.(new KeyboardEvent('keydown')); });
    });
    const after = useSelectionStore.getState();
    expect(after.getSessionModelSelection('ses_cycle')).toEqual({ providerId: 'provider', modelId: 'model-a' });
    expect(after.getAgentModelForSession('ses_cycle', 'plan')).toEqual({ providerId: 'provider', modelId: 'model-a' });
    expect(after.getSessionModelPick('ses_cycle')).toEqual({ providerId: 'provider', modelId: 'model-a' });
  } finally {
    useUIStore.setState(previousUI, true);
    useConfigStore.setState(previousConfig, true);
    useSessionUIStore.setState({ currentSessionId: previousSessionId });
  }
});

test('a panel tab key follows its tab through rail changes and lets the key pass while the tab is unavailable', async () => {
  const previousUI = useUIStore.getState();
  const previousGuests = useGuestsStore.getState();
  const previousDirectory = useDirectoryStore.getState();
  const incidents: InstalledGuest = {
    id: 'incidents', name: 'Incidents', icon: 'apps', entry: 'panel/index.html', capabilities: { requested: [], granted: [] },
  };
  const shortcutOverrides = { 'panel_tab:editor': 'f8', 'panel_tab:plugin:incidents': 'mod+y i', open_git_panel: 'f9' };
  try {
    useDirectoryStore.setState({ currentDirectory: directory });
    useGuestsStore.setState({ guests: [incidents] });
    setGuestScopePaths([directory]);
    useUIStore.setState({
      isMobile: false, shortcutOverrides, contextPanelByDirectory: {}, contextRailHiddenSurfaces: [], contextRailOrder: ['editor', 'git'],
    });
    await withShortcutsMounted(async () => {
      const press = async (init: KeyboardEventInit) => {
        const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
        await act(async () => { document.body.dispatchEvent(event); });
        return event.defaultPrevented;
      };
      const shown = () => {
        const panel = useUIStore.getState().contextPanelByDirectory[directory];
        return panel?.isOpen ? panel.tabs.find((tab) => tab.id === panel.activeTabId)?.mode : null;
      };
      const pressIncidents = async () => {
        await press({ key: 'y', code: 'KeyY', ctrlKey: true });
        return press({ key: 'i', code: 'KeyI' });
      };

      expect(await press({ key: 'F8', code: 'F8' })).toBe(true);
      expect(shown()).toBe('file');
      await act(async () => useUIStore.setState({ contextRailOrder: ['git', 'editor'], contextRailHiddenSurfaces: ['editor'] }));
      await press({ key: 'F8', code: 'F8' });
      expect(shown()).toBeNull();
      await press({ key: 'F8', code: 'F8' });
      expect(shown()).toBe('file');

      expect(await pressIncidents()).toBe(true);
      expect(shown()).toBe('plugin:incidents');
      expect(await press({ key: 'F9', code: 'F9' })).toBe(true);
      expect(shown()).toBe('git');

      await act(async () => useGuestsStore.setState({ guests: [] }));
      expect(await press({ key: 'y', code: 'KeyY', ctrlKey: true })).toBe(false);
      expect(await press({ key: 'i', code: 'KeyI' })).toBe(false);
      expect(shown()).toBe('git');
      expect(useUIStore.getState().shortcutOverrides).toEqual(shortcutOverrides);
      await act(async () => useGuestsStore.setState({ guests: [incidents] }));
      await pressIncidents();
      expect(shown()).toBe('plugin:incidents');

      await act(async () => useUIStore.setState({ shortcutOverrides: {} }));
      expect(await press({ key: 'F8', code: 'F8' })).toBe(false);
    });
  } finally {
    useUIStore.setState(previousUI, true);
    useGuestsStore.setState(previousGuests, true);
    useDirectoryStore.setState(previousDirectory, true);
    setGuestScopePaths([]);
  }
});

test('with the panel in its own window, side chat and Tracker keys are forwarded instead of checked against tabs here', async () => {
  const previousUI = useUIStore.getState();
  const previousDirectory = useDirectoryStore.getState();
  const forwarded: unknown[][] = [];
  try {
    useDirectoryStore.setState({ currentDirectory: directory });
    useUIStore.setState({
      isMobile: false, contextPanelByDirectory: {}, shortcutOverrides: { 'panel_tab:chat': 'f8', 'panel_tab:pr': 'f9' },
    });
    await withShortcutsMounted(async () => {
      const press = async (key: string) => {
        const event = new KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true });
        await act(async () => { document.body.dispatchEvent(event); });
        return event.defaultPrevented;
      };
      expect(await press('F8')).toBe(false);
      expect(await press('F9')).toBe(false);

      useContextWindowStore.setState({ detached: true });
      setContextActionForwarder((action, args) => {
        forwarded.push([action, ...args]);
        return true;
      });
      expect(await press('F8')).toBe(true);
      expect(await press('F9')).toBe(true);
      expect(forwarded).toEqual([['openContextSurface', directory, 'chat'], ['openContextSurface', directory, 'pr']]);
    });
  } finally {
    setContextActionForwarder(null);
    useContextWindowStore.setState({ detached: false });
    useUIStore.setState(previousUI, true);
    useDirectoryStore.setState(previousDirectory, true);
  }
});

test('Terminal and expand act on the panel of a chat draft without a project', async () => {
  const previousUI = useUIStore.getState();
  const previousDirectory = useDirectoryStore.getState();
  const previousSession = useSessionUIStore.getState();
  const expanded: unknown[] = [];
  try {
    useDirectoryStore.setState({ currentDirectory: directory });
    useSessionUIStore.setState({
      currentSessionId: null,
      newSessionDraft: { ...previousSession.newSessionDraft, open: true, target: 'chat', preparedChatDirectory: '/chats/draft' },
    });
    useUIStore.setState({
      isMobile: false, shortcutOverrides: {}, contextPanelByDirectory: {}, expandedContextZone: null,
      toggleContextPanelExpanded: (key) => { expanded.push(key); },
    });
    await withShortcutsMounted(async () => {
      await act(async () => { shortcutRegistry.invoke('toggle_terminal'); });
      await act(async () => { shortcutRegistry.invoke('toggle_context_panel_expanded'); });
      const panels = useUIStore.getState().contextPanelByDirectory;
      expect(Object.keys(panels)).toEqual(['/chats/draft']);
      expect(panels['/chats/draft']?.tabs.map((tab) => tab.mode)).toEqual(['terminal']);
      expect(expanded).toEqual(['/chats/draft']);
    });
  } finally {
    useSessionUIStore.setState(previousSession, true);
    useUIStore.setState(previousUI, true);
    useDirectoryStore.setState(previousDirectory, true);
  }
});

test('the panel number skips an extension limited to another folder and a Tracker for another machine', async () => {
  const previousUI = useUIStore.getState();
  const previousGuests = useGuestsStore.getState();
  const previousDirectory = useDirectoryStore.getState();
  const guest = (id: string, folders?: string[]): InstalledGuest => ({
    id, name: id, icon: 'apps', entry: 'panel/index.html', capabilities: { requested: [], granted: [] }, folders,
  });
  const account = { provider: 'github', instance: 'github.com' };
  try {
    useDirectoryStore.setState({ currentDirectory: directory });
    useGuestsStore.setState({ guests: [guest('elsewhere', ['/workspace/other']), guest('here')] });
    setGuestScopePaths([directory]);
    await useSourceControlAuthStore.getState().refreshStatus({
      authStatus: async () => ({ ...account, status: 'connected', connected: true, user: { ...account, id: '1', username: 'user' }, accounts: [] }),
    }, { ...account, directory: '/nodes/a1b2c3d4e5f6/repo' });
    useUIStore.setState({
      isMobile: false, shortcutOverrides: {}, contextPanelByDirectory: {},
      contextRailHiddenSurfaces: [], contextRailOrder: ['pr', 'git', 'walkthrough', 'plugin:elsewhere', 'plugin:here'],
    });
    await withShortcutsMounted(async () => {
      const opened = async (digit: string) => {
        await act(async () => {
          document.body.dispatchEvent(new KeyboardEvent('keydown', {
            key: digit, code: `Digit${digit}`, ctrlKey: true, altKey: true, bubbles: true, cancelable: true,
          }));
        });
        const panel = useUIStore.getState().contextPanelByDirectory[directory];
        return panel?.tabs.find((tab) => tab.id === panel.activeTabId)?.mode;
      };
      expect(await opened('1')).toBe('git');
      expect(await opened('2')).toBe('walkthrough');
      expect(await opened('3')).toBe('plugin:here');
    });
  } finally {
    useUIStore.setState(previousUI, true);
    useGuestsStore.setState(previousGuests, true);
    useDirectoryStore.setState(previousDirectory, true);
    setGuestScopePaths([]);
    useSourceControlAuthStore.getState().resetForRuntimeSwitch();
  }
});
