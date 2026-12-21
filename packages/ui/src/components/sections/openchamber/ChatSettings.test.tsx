import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { z } from 'zod';

import { I18nProvider, useI18nStore } from '@/lib/i18n';
import type { I18nKey } from '@/lib/i18n/store';
import { buildSettingsSearchResults } from '@/lib/settings/search';
import { useUIStore } from '@/stores/useUIStore';

import { ChatSettings } from './ChatSettings';
import { chatSettingsTabForSearchTarget, useChatSettingsTabStore } from './chatSettingsTabs';

const runtimeCtx = {
  isVSCode: false,
  isWeb: true,
  isDesktop: false,
  isMobile: false,
  isDesktopLocalOrigin: false,
  isMac: false,
  isWindows: false,
  isLinux: false,
  routingAvailable: false,
  enterpriseMode: false,
  jevBlockedByEnterprise: false, accountsAvailable: false,
};

describe('ChatSettings', () => {
  let windowInstance: Window;
  let host: HTMLDivElement;
  let root: Root;
  let initialLargeTextPasteBehavior: ReturnType<typeof useUIStore.getState>['largeTextPasteBehavior'];
  let initialSelectionQuickReplies: ReturnType<typeof useUIStore.getState>['selectionQuickReplies'];
  let globalDescriptors: Map<string, PropertyDescriptor | undefined>;

  // The tab strip measures itself, so it needs ResizeObserver too.
  const globalNames = ['window', 'document', 'HTMLElement', 'Element', 'Node', 'Event', 'ResizeObserver', 'localStorage', 'sessionStorage', 'IS_REACT_ACT_ENVIRONMENT'];

  beforeEach(async () => {
    windowInstance = new Window();
    initialLargeTextPasteBehavior = useUIStore.getState().largeTextPasteBehavior;
    initialSelectionQuickReplies = useUIStore.getState().selectionQuickReplies;
    globalDescriptors = new Map(globalNames.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
    Object.assign(globalThis, {
      window: windowInstance,
      document: windowInstance.document,
      HTMLElement: windowInstance.HTMLElement,
      Element: windowInstance.Element,
      Node: windowInstance.Node,
      Event: windowInstance.Event,
      ResizeObserver: windowInstance.ResizeObserver,
      localStorage: windowInstance.localStorage,
      sessionStorage: windowInstance.sessionStorage,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    host = document.createElement('div');
    document.body.append(host);
    const { createRoot } = await import('react-dom/client');
    root = createRoot(host);
  });

  afterEach(async () => {
    try {
      await act(async () => root.unmount());
    } finally {
      useUIStore.setState({ largeTextPasteBehavior: initialLargeTextPasteBehavior, selectionQuickReplies: initialSelectionQuickReplies });
      useChatSettingsTabStore.setState({ tab: 'messages' });
      windowInstance.close();
      for (const [name, descriptor] of globalDescriptors) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else Reflect.deleteProperty(globalThis, name);
      }
    }
  });

  test('message search groups index counts in the current language', async () => {
    const { messageSearchEnabled } = useUIStore.getState();
    const initialI18n = useI18nStore.getState();
    const backfill = { state: 'running', done: 1200, total: 3610 };
    const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (!url.endsWith('/api/openchamber/message-search/status')) return new Response(null, { status: 404 });
      return Response.json({
        state: 'on', sizeBytes: 129_000_000,
        index: { backfill, sessions: backfill.done, messages: 60362 },
      });
    });
    try {
      useUIStore.setState({ messageSearchEnabled: true });
      await act(async () => root.render(<I18nProvider><ChatSettings /></I18nProvider>));
      expect(host.textContent).toContain('1,200 of 3,610. 129 MB');

      backfill.state = 'done';
      backfill.done = backfill.total;
      await act(async () => root.render(<I18nProvider><ChatSettings key="done" /></I18nProvider>));
      expect(host.textContent).toContain('3,610, messages: 60,362. 129 MB');
      await act(async () => { await useI18nStore.getState().setLocale('de'); });
      expect(host.textContent).toContain('3.610, Nachrichten: 60.362.');
    } finally {
      fetchSpy.mockRestore();
      await act(async () => root.render(null));
      useUIStore.setState({ messageSearchEnabled });
      useI18nStore.setState(initialI18n);
    }
  });

  test('the large-paste radios on the Composer tab select the fourth persisted choice', async () => {
    useChatSettingsTabStore.setState({ tab: 'composer' });
    await act(async () => root.render(
      <I18nProvider>
        <ChatSettings />
      </I18nProvider>,
    ));
    const group = host.querySelector('[data-settings-item="chat.large-text-paste"]');
    expect(group).not.toBeNull();
    const radios = group?.querySelectorAll<HTMLElement>('[role="radio"]');
    expect(radios?.length).toBe(4);
    const fourth = radios?.[3];
    if (!fourth) throw new Error('Missing fourth paste choice');
    expect(fourth.getAttribute('aria-label')).toBe('Large text paste: Paste inline, double-paste to attach');
    await act(async () => fourth.click());
    expect(useUIStore.getState().largeTextPasteBehavior).toBe('inline-double-paste');
    expect(fourth.getAttribute('aria-checked')).toBe('true');
  });

  test('the office document radios start on Ask each time and keep the chosen one', async () => {
    useChatSettingsTabStore.setState({ tab: 'composer' });
    useUIStore.getState().setDocumentAttachBehavior('ask');
    try {
      await act(async () => root.render(<I18nProvider><ChatSettings /></I18nProvider>));
      const group = host.querySelector('[data-settings-item="chat.document-attach"]');
      const radios = [...(group?.querySelectorAll<HTMLElement>('[role="radio"]') ?? [])];
      expect(radios.map((radio) => radio.getAttribute('aria-label'))).toEqual([
        'Office documents: Ask each time',
        'Office documents: Attach as is',
        'Office documents: Convert to text',
      ]);
      expect(radios[0]?.getAttribute('aria-checked')).toBe('true');
      await act(async () => radios[1]?.click());
      expect(useUIStore.getState().documentAttachBehavior).toBe('save');
      const partialize = useUIStore.persist.getOptions().partialize;
      if (!partialize) throw new Error('Missing persisted slice');
      expect(z.object({ documentAttachBehavior: z.string() }).parse(partialize(useUIStore.getState())).documentAttachBehavior).toBe('save');
    } finally {
      useUIStore.getState().setDocumentAttachBehavior('ask');
    }
  });

  test('the Questions chips on the Composer tab switch questions into the chat and the choice persists', async () => {
    useChatSettingsTabStore.setState({ tab: 'composer' });
    useUIStore.setState({ questionsInChat: false });
    try {
      await act(async () => root.render(<I18nProvider><ChatSettings /></I18nProvider>));
      const row = host.querySelector('[data-settings-item="chat.questions-placement"]');
      if (!row) throw new Error('Missing questions row');
      const chip = (label: string) => [...row.querySelectorAll<HTMLElement>('button, [role="radio"]')].find((item) => item.textContent?.trim() === label);
      const inChat = chip('In the chat');
      if (!inChat) throw new Error('Missing "In the chat" chip');
      await act(async () => inChat.click());
      expect(useUIStore.getState().questionsInChat).toBe(true);
      const partialize = useUIStore.persist.getOptions().partialize;
      if (!partialize) throw new Error('Missing persisted slice');
      expect(z.object({ questionsInChat: z.boolean() }).parse(partialize(useUIStore.getState())).questionsInChat).toBe(true);
      const popup = chip('Pop-up');
      if (!popup) throw new Error('Missing "Pop-up" chip');
      await act(async () => popup.click());
      expect(useUIStore.getState().questionsInChat).toBe(false);
    } finally {
      useUIStore.setState({ questionsInChat: false });
    }
  });

  test('search reaches the quick reply list and it grows from one default to at most five', async () => {
    const t = (key: I18nKey): string => key;
    const result = buildSettingsSearchResults({ query: 'quick replies', runtimeCtx, t, getPageTitle: (page) => `${page}-page` })
      .find((item) => item.id === 'chat.selection-quick-replies');
    expect(result?.page).toBe('chat');
    expect(chatSettingsTabForSearchTarget('chat.selection-quick-replies')).toBe('composer');
    useChatSettingsTabStore.setState({ tab: 'composer' });
    useUIStore.setState({ selectionQuickReplies: useUIStore.getInitialState().selectionQuickReplies });
    await act(async () => root.render(<I18nProvider><ChatSettings /></I18nProvider>));

    const field = host.querySelector<HTMLInputElement>('[data-settings-item="chat.selection-quick-replies"] input[placeholder="Reply to insert"]');
    if (!field) throw new Error('Missing selection quick reply field');
    expect(field.value).toBe('Sounds good');
    expect(field.placeholder).toBe('Reply to insert');
    const setValue = Object.getOwnPropertyDescriptor(windowInstance.HTMLInputElement.prototype, 'value')?.set;
    if (!setValue) throw new Error('Missing input value setter');
    await act(async () => {
      setValue.call(field, 'Ship this');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(useUIStore.getState().selectionQuickReplies).toEqual([{ icon: 'thumb-up', prompt: 'Ship this' }]);

    const add = [...host.querySelectorAll<HTMLButtonElement>('[data-settings-item="chat.selection-quick-replies"] button')]
      .find((button) => button.textContent?.includes('Add quick reply'));
    if (!add) throw new Error('Missing add quick reply action');
    await act(async () => add.click());
    expect(useUIStore.getState().selectionQuickReplies).toHaveLength(2);
    await act(async () => add.click());
    expect(useUIStore.getState().selectionQuickReplies).toHaveLength(2);

    const fieldSelector = '[data-settings-item="chat.selection-quick-replies"] input[placeholder="Reply to insert"]';
    for (let count = 2; count < 5; count += 1) {
      const fields = host.querySelectorAll<HTMLInputElement>(fieldSelector);
      const lastField = fields[count - 1];
      if (!lastField) throw new Error('Missing added quick reply field');
      await act(async () => {
        setValue.call(lastField, `Reply ${count}`);
        lastField.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => add.click());
      expect(host.querySelectorAll(fieldSelector)).toHaveLength(count + 1);
    }
    expect(add.disabled).toBe(true);

    const remove = host.querySelector<HTMLButtonElement>('[data-settings-item="chat.selection-quick-replies"] button[aria-label="Remove quick reply 1"]');
    if (!remove) throw new Error('Missing remove quick reply action');
    await act(async () => remove.click());
    expect(useUIStore.getState().selectionQuickReplies.map((reply) => reply.prompt)).toEqual(['Reply 2', 'Reply 3', 'Reply 4', '']);
    expect(add.disabled).toBe(false);
  });

  test('the Assistance tab exposes recap and next-message suggestion toggles on server surfaces and hides them in VS Code', async () => {
    const initialRecap = useUIStore.getState().sessionRecapEnabled;
    const initialSuggestion = useUIStore.getState().sessionSuggestionEnabled;
    useChatSettingsTabStore.setState({ tab: 'assistance' });
    useUIStore.setState({ sessionRecapEnabled: true, sessionSuggestionEnabled: true });
    try {
      await act(async () => root.render(<I18nProvider><ChatSettings /></I18nProvider>));
      expect(Boolean(host.querySelector('[data-settings-item="chat.session-assistance"]'))).toBe(true);
      expect(Boolean(host.querySelector('[data-settings-item="chat.draft-starters-visible"]'))).toBe(true);
      expect(Boolean(host.querySelector('[data-settings-item="chat.session-review-offer"]'))).toBe(true);
      expect(Boolean(host.querySelector('[data-settings-item="chat.session-goal"]'))).toBe(true);

      const recapCheckbox = host.querySelector<HTMLElement>('[data-settings-item="chat.session-recap"] [role="checkbox"]');
      const suggestionCheckbox = host.querySelector<HTMLElement>('[data-settings-item="chat.session-suggestion"] [role="checkbox"]');
      if (!recapCheckbox || !suggestionCheckbox) throw new Error('Missing session assist checkboxes on web');
      await act(async () => recapCheckbox.click());
      expect(useUIStore.getState().sessionRecapEnabled).toBe(false);
      await act(async () => suggestionCheckbox.click());
      expect(useUIStore.getState().sessionSuggestionEnabled).toBe(false);

      Object.assign(windowInstance, { __VSCODE_CONFIG__: { panelType: 'settings', viewMode: 'editor' } });
      await act(async () => root.render(<I18nProvider><ChatSettings key="vscode" /></I18nProvider>));
      expect(Boolean(host.querySelector('[data-settings-item="chat.session-assistance"]'))).toBe(true);
      expect(Boolean(host.querySelector('[data-settings-item="chat.draft-starters-visible"]'))).toBe(true);
      expect(Boolean(host.querySelector('[data-settings-item="chat.session-recap"]'))).toBe(false);
      expect(Boolean(host.querySelector('[data-settings-item="chat.session-suggestion"]'))).toBe(false);
      expect(Boolean(host.querySelector('[data-settings-item="chat.session-review-offer"]'))).toBe(false);
      expect(Boolean(host.querySelector('[data-settings-item="chat.session-goal"]'))).toBe(false);
    } finally {
      Reflect.deleteProperty(windowInstance, '__VSCODE_CONFIG__');
      useUIStore.setState({ sessionRecapEnabled: initialRecap, sessionSuggestionEnabled: initialSuggestion });
    }
  });
});
