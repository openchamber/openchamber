import { describe, expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import { ensureChatsRootDirectory } from '@/lib/chatDirectories';
import { opencodeClient } from '@/lib/opencode/client';
import type { I18nKey, I18nParams } from '@/lib/i18n/store';
import { acmeTrackerDescriptor, linearLikeTrackerDescriptor } from '@/lib/trackers/descriptor.fixture';
import { acmeDescriptor, githubLikeDescriptor, gitlabLikeDescriptor } from '@/lib/source-control/providers/descriptor.fixture';
import { buildSettingsSearchResults, SETTINGS_ANCHOR_PAGES } from './search';
import { findSettingsSearchAnchor } from './search-notifications';
import type { SettingsRuntimeContext } from './metadata';
import { useConfigStore } from '@/stores/useConfigStore';
import { dict as enDict } from '@/lib/i18n/messages/en';
import { dict as ukDict } from '@/lib/i18n/messages/uk';

const trackers = [linearLikeTrackerDescriptor()];
const sourceControlProviders = [githubLikeDescriptor(), gitlabLikeDescriptor()];

const t = (key: I18nKey, params?: I18nParams): string => (params ? `${key} ${JSON.stringify(params)}` : key);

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

describe('settings search', () => {
  test('finds the desktop activity switch on every Notifications page that has it', () => {
    for (const [context, expected] of [
      [runtimeCtx, true],
      [{ ...runtimeCtx, isDesktop: true }, true],
      [{ ...runtimeCtx, isMobile: true }, true],
      [{ ...runtimeCtx, isVSCode: true, isWeb: false }, false],
    ] as const) {
      const results = buildSettingsSearchResults({ query: 'desktop idle', runtimeCtx: context, t, getPageTitle: (page) => page });
      expect(results.some((result) => result.id === 'notifications.desktop-active' && result.page === 'notifications')).toBe(expected);
    }
  });

  test('finds the shortcut of a panel tab once, under the name of the tab', () => {
    const panelTabs = [
      { action: { id: 'toggle_terminal' }, label: 'Terminal' },
      { action: { id: 'panel_tab:plugin:incidents' }, label: 'Incidents' },
    ];
    const found = (query: string, context = runtimeCtx) => buildSettingsSearchResults({
      query, runtimeCtx: context, t: (key) => enDict[key], getPageTitle: (page) => page, panelTabs,
    }).filter((result) => result.id.startsWith('shortcuts.action.')).map((result) => [result.id, result.title]);
    expect(found('incidents')).toEqual([['shortcuts.action.panel_tab:plugin:incidents', 'Incidents']]);
    expect(found('toggle terminal')).toEqual([['shortcuts.action.toggle_terminal', 'Terminal']]);
    expect(found('incidents', { ...runtimeCtx, isVSCode: true })).toEqual([]);
  });

  test('finds line blame only where the Git page shows it', () => {
    for (const [context, expected] of [
      [runtimeCtx, true],
      [{ ...runtimeCtx, isDesktop: true }, true],
      [{ ...runtimeCtx, isTablet: true }, false],
      [{ ...runtimeCtx, isMobile: true }, false],
      [{ ...runtimeCtx, isVSCode: true, isWeb: false }, false],
    ] as const) {
      const results = buildSettingsSearchResults({ query: 'blame', runtimeCtx: context, t, getPageTitle: (page) => page });
      expect(results.some((result) => result.id === 'git.line-blame')).toBe(expected);
    }
  });

  test('finds subagent error notifications on every Settings surface', () => {
    for (const context of [runtimeCtx, { ...runtimeCtx, isDesktop: true }, { ...runtimeCtx, isVSCode: true, isWeb: false }, { ...runtimeCtx, isMobile: true }]) {
      const results = buildSettingsSearchResults({ query: 'subagent errors', runtimeCtx: context, t, getPageTitle: (page) => page });
      expect(results.find((result) => result.id === 'notifications.subagentErrors')?.page).toBe('notifications');
    }
  });

  test('a subagent errors result highlights its row, or Notification delivery while the row is hidden', () => {
    const dom = new Window();
    const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
    Object.defineProperty(globalThis, 'document', { configurable: true, writable: true, value: dom.document });
    try {
      const container = document.createElement('div');
      container.innerHTML = '<div data-settings-item="notifications.delivery"></div><div data-settings-item="notifications.subagentErrors"></div>';
      const highlighted = () => findSettingsSearchAnchor(container, 'notifications.subagentErrors')?.dataset.settingsItem;
      expect(highlighted()).toBe('notifications.subagentErrors');
      container.lastElementChild?.remove();
      expect(highlighted()).toBe('notifications.delivery');
    } finally {
      if (original) Object.defineProperty(globalThis, 'document', original);
      else Reflect.deleteProperty(globalThis, 'document');
      dom.close();
    }
  });

  test('finds the Machines list only where the policy allows other machines, the desktop included', () => {
    for (const context of [
      runtimeCtx,
      { ...runtimeCtx, isMobile: true },
      { ...runtimeCtx, isDesktop: true, remoteMachines: true },
      { ...runtimeCtx, remoteMachines: false },
      { ...runtimeCtx, isDesktop: true, remoteMachines: false },
      { ...runtimeCtx, isVSCode: true, remoteMachines: true },
    ]) {
      const hubAvailable = !context.isVSCode && (!('remoteMachines' in context) || context.remoteMachines);
      const listAvailable = hubAvailable;
      for (const [query, id, available] of [
        ['machines', 'machines.list', listAvailable],
        ['ssh', 'machines.list', listAvailable],
        ['instance', 'machines.list', listAvailable],
        ['add machine', 'machines.add', listAvailable],
        ['agent slots', 'machines.local-slots', hubAvailable],
      ] as const) {
        const results = buildSettingsSearchResults({ query, runtimeCtx: context, t, getPageTitle: (page) => page });
        expect(results.some((result) => result.id === id && result.page === 'remote-instances')).toBe(available);
      }
    }
  });

  test('finds no Machines entry while the policy is still unknown, so nothing a policy would allow flickers away and nothing claims a policy', () => {
    const found = buildSettingsSearchResults({ query: 'machines', runtimeCtx: { ...runtimeCtx, policyKnown: false, remoteMachines: false }, t, getPageTitle: (page) => page })
      .filter((result) => result.page === 'remote-instances').map((result) => result.id);
    expect(found).toEqual([]);
  });

  test('finds phone pairing only while the policy leaves devices a way in, and the Machines page only while it has something to show', () => {
    const found = (query: string, context: Partial<SettingsRuntimeContext>) => buildSettingsSearchResults({ query, runtimeCtx: { ...runtimeCtx, ...context }, t, getPageTitle: (page) => page })
      .filter((result) => result.page === 'remote-instances').map((result) => result.id);
    expect(found('pairing', { remoteMachines: false })).toContain('remote-instances.client-auth');
    expect(found('pairing', { remoteMachines: false, devicesBlocked: true })).toEqual([]);
    expect(found('machines', { remoteMachines: false, devicesBlocked: true })).toEqual([]);
    expect(found('machines', { isDesktop: true, remoteMachines: false, devicesBlocked: true })).toEqual([]);
    expect(found('pairing', { remoteMachines: true, devicesBlocked: true })).not.toContain('remote-instances.client-auth');
  });

  test('finds the Chats defaults outside VS Code once the Chats root is known', async () => {
    const homeInfo = spyOn(opencodeClient, 'getFilesystemHomeInfo').mockResolvedValue({ home: '/home/me', chatsRoot: '/home/me/.config/openchamber/chats' });
    try {
      await ensureChatsRootDirectory();
      const ids = (query: string, ctx: typeof runtimeCtx) => buildSettingsSearchResults({ query, runtimeCtx: ctx, t, getPageTitle: (page) => page })
        .map((result) => result.id);
      expect(ids('chats model', runtimeCtx)).toContain('sessions.chats-default-model');
      expect(ids('chats agent', runtimeCtx)).toContain('sessions.chats-default-agent');
      expect(ids('chats model', { ...runtimeCtx, isVSCode: true })).not.toContain('sessions.chats-default-model');
      expect(ids('default model', runtimeCtx)).toContain('sessions.default-model');
    } finally {
      homeInfo.mockRestore();
    }
  });

  test('finds the custom endpoint API format by its localized label wherever the editable endpoint shows', () => {
    const label = ukDict['settings.classification.custom.format.label'];
    const found = (ctx: typeof runtimeCtx) => buildSettingsSearchResults({ query: label, runtimeCtx: ctx, t: (key) => ukDict[key], getPageTitle: (page) => page })
      .some((result) => result.id === 'providers.classification.format' && result.page === 'providers');
    expect(found({ ...runtimeCtx, routingAvailable: true })).toBe(true);
    expect(found(runtimeCtx)).toBe(false);
    expect(found({ ...runtimeCtx, routingAvailable: true, enterpriseMode: true })).toBe(false);
    expect(found({ ...runtimeCtx, routingAvailable: true, isVSCode: true })).toBe(false);
  });

  test('indexes the Gemini model picker only on servers that offer it', () => {
    const ctx = { ...runtimeCtx, geminiModelAvailable: true };
    const found = (runtimeCtx: typeof ctx) => buildSettingsSearchResults({
      query: 'gemini decision 2', runtimeCtx, t: (key) => ukDict[key], getPageTitle: (page) => page,
    }).some((result) => result.id === 'providers.classification.geminiModel');
    expect(found(ctx)).toBe(true);
    expect(found({ ...ctx, geminiModelAvailable: false })).toBe(false);
    expect(found({ ...ctx, enterpriseMode: true })).toBe(false);
  });

  test('uses the subscribed voice settings snapshot when one is supplied', () => {
    const voiceSettings = {
      showMessageTTSButtons: true,
      autoReadAloudEnabled: false,
      voiceProvider: 'openai-compatible' as const,
      dictationEnabled: true,
      sttProvider: 'openai-compatible' as const,
    };
    const endpointIds = (enabled: boolean) => buildSettingsSearchResults({
      query: 'endpoint path',
      runtimeCtx: { ...runtimeCtx, voiceSettings: {
        ...voiceSettings, showMessageTTSButtons: enabled, dictationEnabled: enabled,
      } },
      t,
      getPageTitle: (page) => page,
    }).map((result) => result.id);
    expect(endpointIds(true)).toContain('voice.tts-endpoint-path');
    expect(endpointIds(true)).toContain('voice.stt-endpoint-path');
    expect(endpointIds(false)).toContain('voice.tts-endpoint-path');
    expect(endpointIds(false)).toContain('voice.stt-endpoint-path');
    for (const voiceProvider of ['local', 'say', 'browser'] as const) {
      const results = buildSettingsSearchResults({
        query: 'add language', runtimeCtx: { ...runtimeCtx, voiceSettings: { ...voiceSettings, voiceProvider } },
        t, getPageTitle: (page) => page,
      });
      expect(results.some(item => item.id === 'voice.languages')).toBe(voiceProvider !== 'browser');
      expect(results.some(item => item.id === 'voice.preferences')).toBe(false);
    }
  });

  test('indexes the retention target under its current label and existing anchor', () => {
    const results = buildSettingsSearchResults({ query: 'retention', runtimeCtx, t, getPageTitle: (page) => page });
    const target = results.find((result) => result.id === 'sessions.retention-only-archived');
    expect(target?.page).toBe('sessions');
    expect(target?.title).toBe('settings.layout.sessions.retention.target');
    expect(target?.description).toBeNull();
  });

  test('finds localized endpoint fields only while their controls are visible', () => {
    const initial = useConfigStore.getState();
    try {
      for (const context of [runtimeCtx, { ...runtimeCtx, isDesktop: true }, { ...runtimeCtx, isMobile: true }, { ...runtimeCtx, isVSCode: true }]) {
        for (const enabled of [false, true]) {
          for (const custom of [false, true]) {
            useConfigStore.setState({
              voiceProvider: custom ? 'openai-compatible' : 'local',
              sttProvider: custom ? 'openai-compatible' : 'local',
              showMessageTTSButtons: enabled,
              autoReadAloudEnabled: false,
              dictationEnabled: enabled,
            });
            for (const query of ['endpoint path', 'custom endpoint', 'resource path', ukDict['settings.voice.page.field.endpointPath']]) {
              const results = buildSettingsSearchResults({ query, runtimeCtx: context, t: (key) => ukDict[key], getPageTitle: (page) => page });
              const ids = results.map((result) => result.id);
              expect(ids.includes('voice.tts-endpoint-path')).toBe(custom && !context.isVSCode);
              expect(ids.includes('voice.stt-endpoint-path')).toBe(custom && !context.isVSCode);
            }
          }
        }
      }
      useConfigStore.setState({ voiceProvider: 'openai-compatible', showMessageTTSButtons: false, autoReadAloudEnabled: true });
      expect(buildSettingsSearchResults({ query: 'endpoint path', runtimeCtx, t, getPageTitle: (page) => page })
        .some((result) => result.id === 'voice.tts-endpoint-path')).toBe(true);
    } finally {
      useConfigStore.setState(initial);
    }
  });
  test('finds double-paste on every shared Settings surface', () => {
    for (const query of ['double paste', 'ctrl v', 'cmd v']) {
      for (const context of [runtimeCtx, { ...runtimeCtx, isDesktop: true }, { ...runtimeCtx, isVSCode: true }, { ...runtimeCtx, isMobile: true }]) {
        const results = buildSettingsSearchResults({ query, runtimeCtx: context, t, getPageTitle: (page) => page });
        expect(results.find((result) => result.id === 'chat.large-text-paste')?.page).toBe('chat');
      }
    }
  });
  test('Enter-to-send is searchable only outside mobile', () => {
    for (const isMobile of [false, true]) {
      const results = buildSettingsSearchResults({
        query: 'shift enter',
        runtimeCtx: { ...runtimeCtx, isMobile },
        t,
        getPageTitle: (page) => page,
      });

      expect(results.some((result) => result.id === 'chat.enter-to-send')).toBe(!isMobile);
    }
  });

  test('finds the Overview shortcut only when the server enables Overview', () => {
    for (const overviewFeatureAvailable of [false, true]) {
      const results = buildSettingsSearchResults({
        query: 'overview',
        runtimeCtx: { ...runtimeCtx, overviewFeatureAvailable },
        t,
        getPageTitle: (page) => page,
      });

      expect(results.some((result) => result.id === 'shortcuts.action.open_overview'))
        .toBe(overviewFeatureAvailable);
    }
  });

  test('finds the scrollbar preference on every surface', () => {
    for (const context of [runtimeCtx, { ...runtimeCtx, isDesktop: true }, { ...runtimeCtx, isVSCode: true }, { ...runtimeCtx, isMobile: true }]) {
      const results = buildSettingsSearchResults({
        query: 'scrollbar',
        runtimeCtx: context,
        t,
        getPageTitle: (page) => page,
      });
      // General's Panels section holds it; VS Code has no such section and keeps it on Appearance.
      const expected = context.isVSCode
        ? { id: 'appearance.scrollbars-vscode', page: 'appearance' }
        : { id: 'appearance.scrollbars', page: 'general' };
      expect(results.find((result) => result.id === expected.id)?.page).toBe(expected.page);
    }
  });

  test('finds the provider logo wherever it can be uploaded', () => {
    for (const context of [runtimeCtx, { ...runtimeCtx, isDesktop: true }, { ...runtimeCtx, isMobile: true }, { ...runtimeCtx, isVSCode: true }]) {
      const results = buildSettingsSearchResults({
        query: 'logo',
        runtimeCtx: context,
        t,
        getPageTitle: (page) => page,
      });
      expect(results.find((result) => result.id === 'providers.logo')?.page).toBe(context.isVSCode ? undefined : 'providers');
    }
  });

  test('finds Linear connect on the integrations page when the server serves Linear', () => {
    const results = buildSettingsSearchResults({
      query: 'linear',
      runtimeCtx,
      t,
      getPageTitle: (page) => page,
      trackers,
    });

    expect(results.some((result) => result.id === 'integrations.linear')).toBe(true);
    expect(results.some((result) => result.id === 'integrations.linear.add-workspace')).toBe(true);
    expect(results.some((result) => result.id === 'integrations.linear.mapping')).toBe(true);

    const withoutLinear = buildSettingsSearchResults({ query: 'linear', runtimeCtx, t, getPageTitle: (page) => page, trackers: [] });
    expect(withoutLinear.some((result) => result.id.startsWith('integrations.linear'))).toBe(false);
  });

  test('offers only what a tracker\'s capabilities have, and nothing for a tracker without words of its own', () => {
    const single = linearLikeTrackerDescriptor({
      capabilities: { ...linearLikeTrackerDescriptor().capabilities, multipleAccounts: false, projectMapping: false },
    });
    const results = buildSettingsSearchResults({ query: 'linear', runtimeCtx, t, getPageTitle: (page) => page, trackers: [single, acmeTrackerDescriptor()] });
    expect(results.filter((result) => result.id.startsWith('integrations.linear')).map((result) => result.id)).toEqual(['integrations.linear']);
    const acme = buildSettingsSearchResults({ query: 'acme', runtimeCtx, t, getPageTitle: (page) => page, trackers: [acmeTrackerDescriptor()] });
    expect(acme.some((result) => result.id.startsWith('integrations.acme'))).toBe(false);
  });

  test('finds the session title model setting by title and naming keywords', () => {
    for (const query of ['session title model', 'title agent', 'rename model']) {
      const results = buildSettingsSearchResults({
        query,
        runtimeCtx,
        t,
        getPageTitle: (page) => page,
      });
      expect(results.some((result) => result.id === 'sessions.title-model')).toBe(true);
    }
  });

  test('finds the small model effort setting by thinking and reasoning keywords', () => {
    for (const query of ['small model effort', 'small model thinking', 'small model variant']) {
      const results = buildSettingsSearchResults({
        query,
        runtimeCtx,
        t,
        getPageTitle: (page) => page,
      });
      expect(results.some((result) => result.id === 'sessions.small-model')).toBe(true);
    }
  });

  test('finds the chat input history scope setting', () => {
    const results = buildSettingsSearchResults({
      query: 'input history scope',
      runtimeCtx,
      t,
      getPageTitle: (page) => page,
    });

    expect(results.some((result) => result.id === 'chat.input-history-scope')).toBe(true);
  });

  test('finds the chat input history limit setting by recall keywords', () => {
    const results = buildSettingsSearchResults({
      query: 'remember prompts',
      runtimeCtx,
      t,
      getPageTitle: (page) => page,
    });

    expect(results.some((result) => result.id === 'chat.input-history-limit')).toBe(true);
  });

  test('hides Linear connect in VS Code', () => {
    const results = buildSettingsSearchResults({
      query: 'linear',
      runtimeCtx: { ...runtimeCtx, isVSCode: true },
      t,
      getPageTitle: (page) => page,
      trackers,
    });

    expect(results.some((result) => result.id === 'integrations.linear')).toBe(false);
    expect(results.some((result) => result.id === 'integrations.linear.add-workspace')).toBe(false);
    expect(results.some((result) => result.id === 'integrations.linear.mapping')).toBe(false);
  });

  test('keeps repository controls out of Settings search and indexes account connection controls', () => {
    const results = buildSettingsSearchResults({
      query: 'source control account',
      runtimeCtx,
      t,
      getPageTitle: (page) => page,
    });

    expect(results.some((result) => result.id === 'git.source-control-account')).toBe(false);
    expect(results.some((result) => result.id.includes('github.com#'))).toBe(false);

    const connectResults = buildSettingsSearchResults({
      query: 'connect account',
      runtimeCtx,
      t,
      getPageTitle: (page) => page,
      sourceControlProviders,
    });
    expect(connectResults.some((result) => result.id === 'integrations.source-control.github.connect')).toBe(true);
    expect(connectResults.some((result) => result.id === 'integrations.source-control.gitlab.connect')).toBe(true);
  });

  test('builds a card and a connect entry for every served source-control provider, named by its label', () => {
    const results = buildSettingsSearchResults({
      query: 'acme',
      runtimeCtx,
      t,
      getPageTitle: (page) => page,
      sourceControlProviders: [...sourceControlProviders, acmeDescriptor()],
    });
    expect(results.map((result) => result.id)).toEqual([
      'integrations.source-control.acme',
      'integrations.source-control.acme.connect',
    ]);
    expect(results[0]?.title).toBe('Acme Forge');
    expect(results[0]?.description).toContain('"provider":"Acme Forge"');
    expect(results[1]?.title).toContain('"provider":"Acme Forge"');

    const byNoun = buildSettingsSearchResults({ query: 'merge request', runtimeCtx, t, getPageTitle: (page) => page, sourceControlProviders });
    expect(byNoun.some((result) => result.id === 'integrations.source-control.gitlab')).toBe(true);
    expect(byNoun.some((result) => result.id === 'integrations.source-control.github')).toBe(false);

    const unserved = buildSettingsSearchResults({ query: 'gitlab', runtimeCtx, t, getPageTitle: (page) => page });
    expect(unserved.some((result) => result.id.startsWith('integrations.source-control.'))).toBe(false);
  });

  test('server-served integration entries never enter the new-badge anchor map', () => {
    const providerResults = buildSettingsSearchResults({
      query: 'acme',
      runtimeCtx,
      t,
      getPageTitle: (page) => page,
      sourceControlProviders: [...sourceControlProviders, acmeDescriptor()],
    });
    const providerIds = providerResults.map((result) => result.id);
    expect(providerIds).toEqual([
      'integrations.source-control.acme',
      'integrations.source-control.acme.connect',
    ]);

    const trackerResults = buildSettingsSearchResults({
      query: 'linear',
      runtimeCtx,
      t,
      getPageTitle: (page) => page,
      trackers,
    });
    const trackerIds = trackerResults.map((result) => result.id)
      .filter((id) => id.startsWith('integrations.linear'));
    expect(trackerIds.length).toBeGreaterThan(0);

    for (const id of [...providerIds, ...trackerIds]) {
      expect(SETTINGS_ANCHOR_PAGES.has(id)).toBe(false);
    }
  });

  test('keeps repository transport and provider controls out of VS Code Settings search', () => {
    const vscodeCtx = { ...runtimeCtx, isVSCode: true, isWeb: false };
    const transportResults = buildSettingsSearchResults({
      query: 'transport',
      runtimeCtx: vscodeCtx,
      t,
      getPageTitle: (page) => page,
    });
    const accountResults = buildSettingsSearchResults({
      query: 'account',
      runtimeCtx: vscodeCtx,
      t,
      getPageTitle: (page) => page,
      sourceControlProviders,
    });

    expect(transportResults.some((result) => result.id === 'git.repository-transport')).toBe(false);
    expect(accountResults.some((result) => result.id.startsWith('integrations.source-control.'))).toBe(false);
  });

  test('finds guest extension panels on the integrations page', () => {
    const results = buildSettingsSearchResults({
      query: 'gitlab',
      runtimeCtx,
      t,
      getPageTitle: (page) => page,
    });
    expect(results.some((result) => result.id === 'integrations.guests')).toBe(true);
  });

  test('hides guest extension panels in VS Code', () => {
    const results = buildSettingsSearchResults({
      query: 'clickup',
      runtimeCtx: { ...runtimeCtx, isVSCode: true },
      t,
      getPageTitle: (page) => page,
    });
    expect(results.some((result) => result.id === 'integrations.guests')).toBe(false);
  });

  test('finds session recap and next-message suggestion outside VS Code while keeping new-session starters on every surface', () => {
    for (const [context, assistAvailable] of [
      [runtimeCtx, true],
      [{ ...runtimeCtx, isDesktop: true }, true],
      [{ ...runtimeCtx, isMobile: true }, true],
      [{ ...runtimeCtx, isVSCode: true, isWeb: false }, false],
    ] as const) {
      const recapIds = buildSettingsSearchResults({ query: 'recap', runtimeCtx: context, t, getPageTitle: (page) => page })
        .filter((result) => result.page === 'chat')
        .map((result) => result.id);
      const suggestionIds = buildSettingsSearchResults({ query: 'follow up', runtimeCtx: context, t, getPageTitle: (page) => page })
        .filter((result) => result.page === 'chat')
        .map((result) => result.id);
      const starterIds = buildSettingsSearchResults({ query: 'starters', runtimeCtx: context, t, getPageTitle: (page) => page })
        .map((result) => result.id);

      expect(recapIds.includes('chat.session-recap')).toBe(assistAvailable);
      expect(suggestionIds.includes('chat.session-suggestion')).toBe(assistAvailable);
      expect(starterIds.includes('chat.draft-starters-visible')).toBe(true);
    }
  });

  test('finds the Session assistance section by recap and suggestion only where those controls exist', () => {
    for (const [context, assistAvailable] of [
      [runtimeCtx, true],
      [{ ...runtimeCtx, isDesktop: true }, true],
      [{ ...runtimeCtx, isMobile: true }, true],
      [{ ...runtimeCtx, isVSCode: true, isWeb: false }, false],
    ] as const) {
      const ids = (query: string) => buildSettingsSearchResults({ query, runtimeCtx: context, t: (key) => enDict[key], getPageTitle: (page) => page })
        .map((result) => result.id);

      expect(ids('assistance')).toContain('chat.session-assistance');
      for (const query of ['assistance recap', 'assistance suggestion']) {
        expect(ids(query).includes('chat.session-assistance')).toBe(assistAvailable);
      }
      for (const id of ['chat.session-recap', 'chat.session-suggestion']) {
        expect([...ids('recap'), ...ids('suggestion')].includes(id)).toBe(assistAvailable);
      }
    }
  });
});
