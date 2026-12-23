import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

import { useUIStore } from '@/stores/useUIStore';
import { DEFAULT_SELECTION_QUICK_REPLIES } from '@/lib/selectionQuickReplies';
import { useConfigStore } from '@/stores/useConfigStore';
import { installHookTestDom } from '@/components/session/sidebar/test-utils/testDom';
import {
  AUTO_SAVE_KEYS,
  DESKTOP_SHELL_KEYS,
  LOCAL_DEVICE_KEYS,
  MIRRORED_KEYS,
  SETTINGS_KEYS,
  SETTINGS_REGISTRY,
  applySettingsToStores,
  buildSettingsRegistrySnapshot,
  parseSettingsDocument,
  readAutoSaveSnapshot,
} from './registry';
import { STT_PROMPT_MAX_LENGTH, readTranscriptionPrompt, setTranscriptionPrompt } from '@/stores/useTranscriptionPromptStore';
import { DEFAULT_SESSION_COST_SETTINGS, readSessionCostSettings, useSessionCostSettingsStore } from '@/stores/useSessionCostSettingsStore';
import { renderSettingsRegistrySnapshot, SETTINGS_REGISTRY_SNAPSHOT_PATHS } from './registry-snapshot';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..');

describe('settings registry', () => {
  test('round-trips selection quick replies and migrates the old approval text', async () => {
    const options = useUIStore.persist.getOptions();
    const original = useUIStore.getState();
    let saved: Parameters<NonNullable<typeof options.storage>['setItem']>[1] = { state: original, version: options.version };
    try {
      useUIStore.persist.setOptions({ storage: { getItem: () => saved, setItem: (_name, value) => { saved = value; }, removeItem: () => undefined } });
      const lists = [
        [{ icon: 'thumb-up', prompt: '认可此方案 👍' }, { icon: 'question-mark', prompt: 'What changed?' }],
        [],
      ] as const;
      for (const replies of lists) {
        const parsed = parseSettingsDocument(JSON.parse(JSON.stringify({ selectionQuickReplies: replies })));
        expect(parsed).toEqual({ selectionQuickReplies: replies });
        if (!parsed) throw new Error('Expected valid settings');
        applySettingsToStores(parsed);
        expect(readAutoSaveSnapshot().selectionQuickReplies).toEqual(replies);
        const persisted = saved;
        useUIStore.persist.setOptions({ storage: { getItem: () => persisted, setItem: () => undefined, removeItem: () => undefined } });
        useUIStore.getState().setSelectionQuickReplies([{ icon: 'bug', prompt: 'other' }]);
        await useUIStore.persist.rehydrate();
        expect(useUIStore.getState().selectionQuickReplies).toEqual(replies);
        useUIStore.persist.setOptions({ storage: { getItem: () => saved, setItem: (_name, value) => { saved = value; }, removeItem: () => undefined } });
      }
      expect(parseSettingsDocument({ selectionApprovalText: '  Keep this  ' })?.selectionQuickReplies).toEqual([
        { icon: 'thumb-up', prompt: 'Keep this' },
      ]);
      expect(parseSettingsDocument({ selectionApprovalText: 'Keep this', selectionQuickReplies: [] })?.selectionQuickReplies).toEqual([]);
      expect(parseSettingsDocument({ selectionApprovalText: 'x'.repeat(1500) })?.selectionQuickReplies?.[0].prompt).toHaveLength(1000);
      expect(parseSettingsDocument({ selectionQuickReplies: [{ icon: 'unknown', prompt: 'x' }, { icon: 'bug', prompt: 42 }] })).toEqual({});
      expect(parseSettingsDocument({ selectionQuickReplies: 42, selectionApprovalText: '' })).toEqual({ selectionApprovalText: '' });
      expect(parseSettingsDocument({ selectionQuickReplies: 'thumb-up' })).toEqual({});

      useUIStore.persist.setOptions({
        storage: {
          getItem: () => ({ state: { selectionApprovalText: '  Keep this offline  ' }, version: 33 }),
          setItem: () => undefined,
          removeItem: () => undefined,
        },
      });
      await useUIStore.persist.rehydrate();
      expect(useUIStore.getState().selectionQuickReplies).toEqual([{ icon: 'thumb-up', prompt: 'Keep this offline' }]);
    } finally {
      useUIStore.persist.setOptions(options);
      useUIStore.setState(original, true);
    }
  });
  test('keeps mobile push suppression off until the active server sets it', () => {
    const original = useUIStore.getState();
    try {
      expect(useUIStore.getInitialState().suppressMobilePushWhileDesktopActive).toBe(false);
      expect(parseSettingsDocument({ suppressMobilePushWhileDesktopActive: 'true' })).toEqual({});
      applySettingsToStores({ suppressMobilePushWhileDesktopActive: true });
      expect(readAutoSaveSnapshot().suppressMobilePushWhileDesktopActive).toBe(true);
      expect(useUIStore.persist.getOptions().partialize?.(useUIStore.getState())).toMatchObject({ suppressMobilePushWhileDesktopActive: true });
      applySettingsToStores({});
      expect(readAutoSaveSnapshot().suppressMobilePushWhileDesktopActive).toBe(false);
    } finally {
      useUIStore.setState(original, true);
    }
  });

  test('dictation auto-send is opt-in and adopts only explicit boolean preferences', () => {
    const dom = installHookTestDom();
    window.__zustand_config_store__ = useConfigStore;
    const original = useConfigStore.getState().dictationAutoSend;
    try {
      expect(useConfigStore.getInitialState().dictationAutoSend).toBe(false);
      expect(SETTINGS_REGISTRY.dictationAutoSend.scope).toBe('profile');
      expect(MIRRORED_KEYS).toContain('dictationAutoSend');
      for (const enabled of [true, false]) {
        const parsed = parseSettingsDocument(JSON.parse(JSON.stringify({ dictationAutoSend: enabled })));
        expect(parsed).toEqual({ dictationAutoSend: enabled });
        if (!parsed) throw new Error('Expected valid settings');
        applySettingsToStores(parsed);
        expect(useConfigStore.getState().dictationAutoSend).toBe(enabled);
        const partialize = useConfigStore.persist.getOptions().partialize;
        expect(partialize).toBeTruthy();
        expect(z.object({ dictationAutoSend: z.boolean() }).parse(partialize!(useConfigStore.getState())))
          .toEqual({ dictationAutoSend: enabled });
      }
      applySettingsToStores({ dictationAutoSend: true });
      applySettingsToStores({});
      expect(useConfigStore.getState().dictationAutoSend).toBe(true);
      expect(parseSettingsDocument({ dictationAutoSend: 'true' })).toEqual({});
    } finally {
      useConfigStore.setState({ dictationAutoSend: original });
      dom.restore();
    }
  });

  test('round-trips all large text paste and office document modes through settings and local persistence', async () => {
    const options = useUIStore.persist.getOptions();
    const original = useUIStore.getState();
    let saved: Parameters<NonNullable<typeof options.storage>['setItem']>[1] = { state: original, version: options.version };
    try {
      useUIStore.persist.setOptions({ storage: { getItem: () => saved, setItem: (_name, value) => { saved = value; }, removeItem: () => undefined } });
      for (const mode of ['ask', 'attach', 'inline', 'inline-double-paste']) {
        const parsed = parseSettingsDocument(JSON.parse(JSON.stringify({ largeTextPasteBehavior: mode })));
        expect(parsed).toEqual({ largeTextPasteBehavior: mode });
        if (!parsed) throw new Error('Expected valid mode');
        applySettingsToStores(parsed);
        expect(useUIStore.getState().largeTextPasteBehavior).toBe(mode);
        expect(readAutoSaveSnapshot().largeTextPasteBehavior).toBe(mode);
        const persisted = saved;
        useUIStore.persist.setOptions({ storage: { getItem: () => persisted, setItem: () => undefined, removeItem: () => undefined } });
        useUIStore.getState().setLargeTextPasteBehavior('ask');
        await useUIStore.persist.rehydrate();
        expect(useUIStore.getState().largeTextPasteBehavior).toBe(mode);
        useUIStore.persist.setOptions({ storage: { getItem: () => saved, setItem: (_name, value) => { saved = value; }, removeItem: () => undefined } });
      }
      expect(parseSettingsDocument({ largeTextPasteBehavior: 'invalid' })).toEqual({});
      for (const mode of ['ask', 'save', 'convert']) {
        const parsed = parseSettingsDocument(JSON.parse(JSON.stringify({ documentAttachBehavior: mode })));
        expect(parsed).toEqual({ documentAttachBehavior: mode });
        if (!parsed) throw new Error('Expected valid mode');
        applySettingsToStores(parsed);
        expect(useUIStore.getState().documentAttachBehavior).toBe(mode);
        expect(readAutoSaveSnapshot().documentAttachBehavior).toBe(mode);
        const persisted = saved;
        useUIStore.persist.setOptions({ storage: { getItem: () => persisted, setItem: () => undefined, removeItem: () => undefined } });
        useUIStore.getState().setDocumentAttachBehavior('ask');
        await useUIStore.persist.rehydrate();
        expect(useUIStore.getState().documentAttachBehavior).toBe(mode);
        useUIStore.persist.setOptions({ storage: { getItem: () => saved, setItem: (_name, value) => { saved = value; }, removeItem: () => undefined } });
      }
      expect(parseSettingsDocument({ documentAttachBehavior: 'attach' })).toEqual({});
    } finally {
      useUIStore.persist.setOptions(options);
      useUIStore.setState(original, true);
    }
  });
  test('round-trips attachment save modes and migrates the pasted-image preference', async () => {
    const options = useUIStore.persist.getOptions();
    const original = useUIStore.getState();
    try {
      expect(useUIStore.getInitialState().attachmentSaveMode).toBe('none');
      expect(parseSettingsDocument({ attachmentSaveMode: true })).toEqual({});
      for (const mode of ['none', 'pasted-images', 'all'] as const) {
        expect(parseSettingsDocument({ attachmentSaveMode: mode, savePastedImagesAsFiles: true }))
          .toEqual({ attachmentSaveMode: mode });
        applySettingsToStores({ attachmentSaveMode: mode });
        expect(readAutoSaveSnapshot().attachmentSaveMode).toBe(mode);
      }
      for (const legacy of [true, false]) {
        const expected = legacy ? 'pasted-images' : 'none';
        expect(parseSettingsDocument({ savePastedImagesAsFiles: legacy })).toEqual({ attachmentSaveMode: expected });
        useUIStore.persist.setOptions({
          storage: {
            getItem: () => ({ version: 33, state: { savePastedImagesAsFiles: legacy } }),
            setItem: () => undefined,
            removeItem: () => undefined,
          },
        });
        await useUIStore.persist.rehydrate();
        expect(useUIStore.getState().attachmentSaveMode).toBe(expected);
        expect(useUIStore.getState()).not.toHaveProperty('savePastedImagesAsFiles');
      }
    } finally {
      useUIStore.persist.setOptions(options);
      useUIStore.setState(original, true);
    }
  });
  test('edge peek stays on by default and a saved false reaches a fresh client and survives a reload', async () => {
    const options = useUIStore.persist.getOptions();
    const original = useUIStore.getState();
    let saved: Parameters<NonNullable<typeof options.storage>['setItem']>[1] = { state: original, version: options.version };
    try {
      expect(useUIStore.getInitialState().sidebarEdgePeekEnabled).toBe(true);
      expect(SETTINGS_REGISTRY.sidebarEdgePeekEnabled.scope).toBe('profile');
      useUIStore.persist.setOptions({ storage: { getItem: () => saved, setItem: (_name, value) => { saved = value; }, removeItem: () => undefined } });
      for (const enabled of [false, true]) {
        const parsed = parseSettingsDocument(JSON.parse(JSON.stringify({ sidebarEdgePeekEnabled: enabled })));
        expect(parsed).toEqual({ sidebarEdgePeekEnabled: enabled });
        if (!parsed) throw new Error('Expected valid settings');
        applySettingsToStores(parsed);
        expect(useUIStore.getState().sidebarEdgePeekEnabled).toBe(enabled);
        expect(readAutoSaveSnapshot().sidebarEdgePeekEnabled).toBe(enabled);
        const persisted = saved;
        useUIStore.persist.setOptions({ storage: { getItem: () => persisted, setItem: () => undefined, removeItem: () => undefined } });
        useUIStore.getState().setSidebarEdgePeekEnabled(!enabled);
        await useUIStore.persist.rehydrate();
        expect(useUIStore.getState().sidebarEdgePeekEnabled).toBe(enabled);
        useUIStore.persist.setOptions({ storage: { getItem: () => saved, setItem: (_name, value) => { saved = value; }, removeItem: () => undefined } });
      }
      useUIStore.getState().setSidebarEdgePeekEnabled(false);
      applySettingsToStores({});
      expect(useUIStore.getState().sidebarEdgePeekEnabled).toBe(false);
      expect(parseSettingsDocument({ sidebarEdgePeekEnabled: 'false' })).toEqual({});
    } finally {
      useUIStore.persist.setOptions(options);
      useUIStore.setState(original, true);
    }
  });

  test('subagent error notifications default off, persist across reload, and stay independent of completions and agent errors', async () => {
    const options = useUIStore.persist.getOptions();
    const original = useUIStore.getState();
    let saved: Parameters<NonNullable<typeof options.storage>['setItem']>[1] = { state: original, version: options.version };
    try {
      expect(useUIStore.getInitialState().notifyOnSubagentErrors).toBe(false);
      expect(SETTINGS_REGISTRY.notifyOnSubagentErrors.scope).toBe('profile');
      expect(parseSettingsDocument({ notifyOnSubagentErrors: 'false' })).toEqual({});
      useUIStore.persist.setOptions({ storage: { getItem: () => saved, setItem: (_name, value) => { saved = value; }, removeItem: () => undefined } });

      useUIStore.getState().setNotifyOnSubagentErrors(true);
      applySettingsToStores({ notifyOnSubtasks: false });
      expect(useUIStore.getState().notifyOnSubagentErrors).toBe(true);

      const parsed = parseSettingsDocument(JSON.parse(JSON.stringify({ notifyOnSubagentErrors: false })));
      expect(parsed).toEqual({ notifyOnSubagentErrors: false });
      if (!parsed) throw new Error('Expected valid subagent error preference');
      applySettingsToStores(parsed);
      expect(useUIStore.getState().notifyOnSubagentErrors).toBe(false);
      expect(useUIStore.getState().notifyOnError).toBe(true);
      expect(useUIStore.getState().notifyOnSubtasks).toBe(false);
      expect(readAutoSaveSnapshot().notifyOnSubagentErrors).toBe(false);

      const persisted = saved;
      useUIStore.persist.setOptions({ storage: { getItem: () => persisted, setItem: () => undefined, removeItem: () => undefined } });
      useUIStore.getState().setNotifyOnSubagentErrors(true);
      await useUIStore.persist.rehydrate();
      expect(useUIStore.getState().notifyOnSubagentErrors).toBe(false);

      useUIStore.getState().setNotifyOnError(false);
      expect(useUIStore.getState().notifyOnSubagentErrors).toBe(false);
      useUIStore.getState().setNotifyOnSubagentErrors(true);
      expect(useUIStore.getState().notifyOnError).toBe(false);
    } finally {
      useUIStore.persist.setOptions(options);
      useUIStore.setState(original, true);
    }
  });

  test('round-trips the small model thinking variant', () => {
    expect(parseSettingsDocument({ smallModelVariant: 'high' })).toEqual({ smallModelVariant: 'high' });
    expect(parseSettingsDocument({ smallModelVariant: '' })).toEqual({});
    expect(parseSettingsDocument({ smallModelVariant: 3 })).toEqual({});
  });

  test('accepts only interface languages the UI ships', () => {
    expect(parseSettingsDocument({ locale: 'zh-CN' })).toEqual({ locale: 'zh-CN' });
    expect(parseSettingsDocument({ locale: 'xx' })).toEqual({});
    expect(parseSettingsDocument({ locale: 3 })).toEqual({});
  });

  test('round-trips last-used efforts with an explicit Default', () => {
    const original = useUIStore.getState().lastUsedEfforts;
    try {
      const input = { 'anthropic/claude': 'high', 'openai/gpt-5': null };
      const parsed = parseSettingsDocument({ lastUsedEfforts: input });
      expect(parsed).toEqual({ lastUsedEfforts: input });
      if (!parsed) throw new Error('Expected valid settings');
      applySettingsToStores(parsed);
      expect(useUIStore.getState().lastUsedEfforts).toEqual(input);
      expect(parseSettingsDocument({ lastUsedEfforts: { 'anthropic/claude': 3 } })).toEqual({});
      expect(parseSettingsDocument({ lastUsedEfforts: { 'anthropic/claude': '' } })).toEqual({});
    } finally {
      useUIStore.setState({ lastUsedEfforts: original });
    }
  });
  test('a saved effort-map clear replaces populated client state, malformed maps leave it alone', () => {
    const { recentEfforts, lastUsedEfforts } = useUIStore.getState();
    try {
      const populated = { recentEfforts: { 'anthropic/claude': ['high'] }, lastUsedEfforts: { 'anthropic/claude': 'high' } };
      useUIStore.setState(populated);
      expect(parseSettingsDocument({ recentEfforts: { 'anthropic/claude': [3] }, lastUsedEfforts: { 'anthropic/claude': 3 } })).toEqual({});
      const parsed = parseSettingsDocument({ recentEfforts: {}, lastUsedEfforts: {} });
      expect(parsed).toEqual({ recentEfforts: {}, lastUsedEfforts: {} });
      if (!parsed) throw new Error('Expected valid settings');
      applySettingsToStores(parsed);
      expect(useUIStore.getState().recentEfforts).toEqual({});
      expect(useUIStore.getState().lastUsedEfforts).toEqual({});
    } finally {
      useUIStore.setState({ recentEfforts, lastUsedEfforts });
    }
  });
  test('project paths retain absolute Windows roots across parsing and serialization', () => {
    const parsed = parseSettingsDocument({ projects: [
      { path: 'c:\\', label: 'Drive' },
      { path: 'c:\\Users\\Developer\\Project\\' },
      { path: 'C:/Users/Developer/Project' },
      { path: '\\\\Server\\Share\\' },
    ] });
    expect(parsed?.projects?.map((project) => project.path)).toEqual(['C:/', 'C:/Users/Developer/Project', '//Server/Share']);
    expect(parseSettingsDocument(JSON.parse(JSON.stringify(parsed)))).toEqual(parsed);
  });

  test('round-trips project label provenance and drops invalid or orphan sources', () => {
    const parsed = parseSettingsDocument({ projects: [
      { path: '/example', label: ' Example ', labelSource: 'manual' },
      { path: '/auto', label: 'auto', labelSource: 'auto' },
      { path: '/invalid', label: 'Keep me', labelSource: 'unknown' },
      { path: '/orphan', labelSource: 'manual' },
      { path: '/blank', label: '  ', labelSource: 'auto' },
      { path: '/legacy', label: 'Legacy' },
    ] });
    expect(parsed?.projects?.map(({ path, label, labelSource }) => ({ path, label, labelSource }))).toEqual([
      { path: '/example', label: 'Example', labelSource: 'manual' },
      { path: '/auto', label: 'auto', labelSource: 'auto' },
      { path: '/invalid', label: 'Keep me', labelSource: undefined },
      { path: '/orphan', label: undefined, labelSource: undefined },
      { path: '/blank', label: undefined, labelSource: undefined },
      { path: '/legacy', label: 'Legacy', labelSource: undefined },
    ]);
    expect(parseSettingsDocument(JSON.parse(JSON.stringify(parsed)))).toEqual(parsed);
  });

  test('round-trips section order without coupling it to visibility or partial snapshots', () => {
    const initial = useUIStore.getState().workStatusSectionOrder;
    const hidden = useUIStore.getState().workStatusHiddenSections;
    const explicit = useUIStore.getState().workStatusHiddenSectionsExplicit;
    try {
      useUIStore.getState().setWorkStatusSectionOrder(['mcp', 'repository', 'session']);
      const order = useUIStore.getState().workStatusSectionOrder;
      expect(order.slice(0, 3)).toEqual(['mcp', 'repository', 'session']);
      expect(AUTO_SAVE_KEYS).toContain('workStatusSectionOrder');
      expect(MIRRORED_KEYS).toContain('workStatusSectionOrder');
      const parsed = parseSettingsDocument(JSON.parse(JSON.stringify({ workStatusSectionOrder: readAutoSaveSnapshot().workStatusSectionOrder })));
      useUIStore.getState().setWorkStatusSectionOrder([]);
      if (!parsed) throw new Error('Expected valid settings');
      applySettingsToStores(parsed);
      expect(useUIStore.getState().workStatusSectionOrder).toEqual(order);
      applySettingsToStores({ workStatusHiddenSections: ['mcp'] });
      expect(useUIStore.getState().workStatusSectionOrder).toEqual(order);
      expect(parseSettingsDocument({ workStatusSectionOrder: 'bad' })).toEqual({});
      applySettingsToStores({});
      expect(useUIStore.getState().workStatusSectionOrder).toEqual(order);
    } finally {
      useUIStore.setState({ workStatusSectionOrder: initial, workStatusHiddenSections: hidden, workStatusHiddenSectionsExplicit: explicit });
    }
  });

  test('section order: a saved default moves on apply, a dragged order stays', () => {
    const original = useUIStore.getState();
    const savedDefault = ['session', 'repository', 'usage', 'telemetry', 'subagents', 'workflows', 'mcp', 'pinned', 'contextSources'];
    // Sections added after an order was saved land in it: Tasks after Subagents.
    const savedWithTasks = ['session', 'repository', 'usage', 'telemetry', 'subagents', 'tasks', 'workflows', 'mcp', 'pinned', 'contextSources'];
    try {
      applySettingsToStores(parseSettingsDocument({ workStatusSectionOrder: savedDefault }) ?? {});
      expect(useUIStore.getState().workStatusSectionOrder.slice(0, 4)).toEqual(['session', 'repository', 'usage', 'contextSources']);
      expect(useUIStore.getState().workStatusSectionOrderExplicit).toBe(false);

      useUIStore.getState().setWorkStatusSectionOrder(savedDefault);
      expect(useUIStore.getState().workStatusSectionOrder).toEqual(savedWithTasks);
      expect(useUIStore.getState().workStatusSectionOrderExplicit).toBe(true);

      applySettingsToStores(parseSettingsDocument({ workStatusSectionOrder: savedDefault, workStatusSectionOrderExplicit: true }) ?? {});
      expect(useUIStore.getState().workStatusSectionOrder).toEqual(savedWithTasks);

      useUIStore.setState({ workStatusSectionOrderExplicit: false });
      applySettingsToStores(parseSettingsDocument({ workStatusSectionOrder: savedDefault, workStatusSectionOrderExplicit: true }) ?? {});
      expect(useUIStore.getState().workStatusSectionOrderExplicit).toBe(true);
    } finally {
      useUIStore.setState(original, true);
    }
  });

  test('section order: the local store migration moves a saved default', async () => {
    const migrate = useUIStore.persist.getOptions().migrate;
    if (!migrate) throw new Error('Expected a migration');
    const savedDefault = ['session', 'repository', 'usage', 'telemetry', 'subagents', 'workflows', 'mcp', 'pinned', 'contextSources'];
    expect(await migrate({ workStatusSectionOrder: savedDefault }, 26)).toMatchObject({
      workStatusSectionOrder: ['session', 'repository', 'usage', 'contextSources', 'telemetry', 'subagents', 'tasks', 'workflows', 'mcp', 'pinned'],
    });
  });

  test('restores section order from the actual local persisted projection', async () => {
    const options = useUIStore.persist.getOptions();
    const original = useUIStore.getState();
    let saved: Parameters<NonNullable<typeof options.storage>['setItem']>[1] = { state: original, version: options.version };
    try {
      useUIStore.persist.setOptions({ storage: {
        getItem: () => saved,
        setItem: (_name, value) => { saved = value; },
        removeItem: () => undefined,
      } });
      useUIStore.getState().setWorkStatusSectionOrder(['tasks', 'mcp', 'session']);
      const chosen = useUIStore.getState().workStatusSectionOrder;
      useUIStore.persist.setOptions({ storage: { getItem: () => saved, setItem: () => undefined, removeItem: () => undefined } });
      useUIStore.getState().setWorkStatusSectionOrder([]);
      await useUIStore.persist.rehydrate();
      expect(useUIStore.getState().workStatusSectionOrder).toEqual(chosen);
    } finally {
      useUIStore.persist.setOptions(options);
      useUIStore.setState(original, true);
    }
  });

  test('every key lives in exactly one table', () => {
    const all = [...SETTINGS_KEYS, ...LOCAL_DEVICE_KEYS, ...DESKTOP_SHELL_KEYS];
    expect(new Set(all).size).toBe(all.length);
  });

  test('covers every key the ui-store persists, under its settings name', () => {
    const partialize = useUIStore.persist.getOptions().partialize;
    expect(partialize).toBeTruthy();
    // zustand types the persisted slice loosely; only its key names matter here.
    const persistedKeys = Object.keys(z.object({}).passthrough().parse(partialize!(useUIStore.getInitialState())));
    // The store's name for the shared `draftStarters` field.
    const aliases = new Map([['globalDraftStarters', 'draftStarters']]);
    const known = new Set<string>([...SETTINGS_KEYS, ...LOCAL_DEVICE_KEYS]);
    const missing = persistedKeys.map((key) => aliases.get(key) ?? key).filter((key) => !known.has(key));
    expect(missing).toEqual([]);
  });

  test('per-surface storage is a profile-only marker', () => {
    for (const key of SETTINGS_KEYS) {
      if (SETTINGS_REGISTRY[key].perSurface) {
        expect(SETTINGS_REGISTRY[key].scope).toBe('profile');
      }
    }
  });

  test('computed and secret fields never reach the mirror; computed ones are never auto-saved', () => {
    for (const key of MIRRORED_KEYS) {
      expect(SETTINGS_REGISTRY[key].secret).toBe(undefined);
      expect(SETTINGS_REGISTRY[key].computed).toBe(undefined);
      expect(SETTINGS_REGISTRY[key].scope).not.toBe('device');
    }
    for (const key of AUTO_SAVE_KEYS) {
      expect(SETTINGS_REGISTRY[key].computed).toBe(undefined);
    }
  });

  test('parses a document at the boundary: unknown keys dropped, rejected values absent, legacy keys mapped', () => {
    const parsed = parseSettingsDocument({
      fontSize: 15,
      toolJsonViewMode: 'invalid',
      queueModeEnabled: false,
      gitProviderId: 'anthropic',
      markdownDisplayMode: 'x',
      autoDeleteAfterDays: 900,
      sttProvider: 'server',
    });
    expect(parsed).toEqual({
      fontSize: 15,
      followUpBehavior: 'steer',
      queueModeEnabled: false,
      autoDeleteAfterDays: 365,
      sttProvider: 'openai-compatible',
    });
    expect(parseSettingsDocument(null)).toBeNull();
    expect(parseSettingsDocument([])).toBeNull();
  });

  test('keeps earlier replies open for a document that still says the removed Show notes mode', () => {
    expect(parseSettingsDocument({ activityRenderMode: 'text' }))
      .toEqual({ activityRenderMode: 'text', keepEarlierReplies: true });
    expect(parseSettingsDocument({ activityRenderMode: 'text', keepEarlierReplies: false }))
      .toEqual({ activityRenderMode: 'text', keepEarlierReplies: false });
    expect(parseSettingsDocument({ activityRenderMode: 'grouped' })).toEqual({ activityRenderMode: 'grouped' });
    expect(parseSettingsDocument({ chatRenderMode: 'sorted', activityRenderMode: 'text' }))
      .toEqual({ chatRenderMode: 'sorted', activityRenderMode: 'text' });
  });

  test('reads the old Wide chat layout switch as the Full chat width until a width is picked', () => {
    expect(parseSettingsDocument({ wideChatLayoutEnabled: true }))
      .toEqual({ wideChatLayoutEnabled: true, chatWidth: 'full' });
    expect(parseSettingsDocument({ wideChatLayoutEnabled: false }))
      .toEqual({ wideChatLayoutEnabled: false, chatWidth: 'default' });
    expect(parseSettingsDocument({ wideChatLayoutEnabled: true, chatWidth: 'wider' }))
      .toEqual({ wideChatLayoutEnabled: true, chatWidth: 'wider' });
    expect(parseSettingsDocument({ chatWidth: 'full' })).toEqual({ chatWidth: 'full' });
    expect(parseSettingsDocument({ chatWidth: 'wide' })).toEqual({});
  });

  test('an instance field the server omits shows the default, any other omitted field keeps its value', () => {
    // The server treats a missing tool switch as its default, so a remembered "on" would claim a tool the agent lacks.
    useUIStore.getState().setAgentMemoryToolEnabled(true);
    useUIStore.getState().setAgentKnowledgeToolEnabled(false);
    useUIStore.getState().setTerminalShell('fish');
    useUIStore.getState().setSelectionQuickReplies([{ icon: 'bug', prompt: 'Keep this' }]);
    useUIStore.getState().setShowReasoningTraces(true);
    applySettingsToStores({ showReasoningTraces: false, terminalShell: 'zsh' });
    expect(useUIStore.getState().showReasoningTraces).toBe(false);
    expect(useUIStore.getState().terminalShell).toBe('zsh');
    expect(useUIStore.getState().agentMemoryToolEnabled).toBe(false);
    expect(useUIStore.getState().agentKnowledgeToolEnabled).toBe(true);
    expect(useUIStore.getState().selectionQuickReplies).toEqual([{ icon: 'bug', prompt: 'Keep this' }]);
    useUIStore.getState().setSelectionQuickReplies([...DEFAULT_SELECTION_QUICK_REPLIES]);
  });

  test('persists archived-only retention as an opt-in boolean and enforces its delete action', () => {
    expect(useUIStore.getInitialState().sessionRetentionOnlyArchived).toBe(false);
    expect(parseSettingsDocument({ sessionRetentionOnlyArchived: true })).toEqual({ sessionRetentionOnlyArchived: true });
    expect(parseSettingsDocument({ sessionRetentionOnlyArchived: false })).toEqual({ sessionRetentionOnlyArchived: false });
    expect(parseSettingsDocument({ sessionRetentionOnlyArchived: 'true' })).toEqual({});
    expect(AUTO_SAVE_KEYS).toContain('sessionRetentionOnlyArchived');
    expect(MIRRORED_KEYS).toContain('sessionRetentionOnlyArchived');

    applySettingsToStores({ sessionRetentionOnlyArchived: false, sessionRetentionAction: 'archive' });
    useUIStore.getState().setSessionRetentionOnlyArchived(true);
    expect(useUIStore.getState().sessionRetentionAction).toBe('delete');
    useUIStore.getState().setSessionRetentionAction('archive');
    expect(useUIStore.getState().sessionRetentionAction).toBe('delete');
    expect(readAutoSaveSnapshot().sessionRetentionOnlyArchived).toBe(true);
    expect(readAutoSaveSnapshot().sessionRetentionAction).toBe('delete');

    applySettingsToStores({ sessionRetentionOnlyArchived: true, sessionRetentionAction: 'archive' });
    expect(useUIStore.getState().sessionRetentionAction).toBe('delete');
    applySettingsToStores({});
    expect(useUIStore.getState().sessionRetentionOnlyArchived).toBe(false);
    expect(useUIStore.getState().sessionRetentionAction).toBe('archive');
    applySettingsToStores({ sessionRetentionOnlyArchived: true, sessionRetentionAction: 'archive' });
    expect(useUIStore.getState().sessionRetentionOnlyArchived).toBe(true);
    applySettingsToStores({ sessionRetentionOnlyArchived: false, sessionRetentionAction: 'archive' });
    expect(useUIStore.getState().sessionRetentionOnlyArchived).toBe(false);
    expect(useUIStore.getState().sessionRetentionAction).toBe('archive');
  });

  test('applies the hidden-sections list together with its explicit marker', () => {
    applySettingsToStores({ workStatusHiddenSections: ['mcp', 'telemetry'] });
    expect(useUIStore.getState().workStatusHiddenSections).toEqual(['mcp']);
    expect(useUIStore.getState().workStatusHiddenSectionsExplicit).toBe(false);
    applySettingsToStores({ workStatusHiddenSections: ['mcp', 'telemetry'], workStatusHiddenSectionsExplicit: true });
    expect(useUIStore.getState().workStatusHiddenSections).toEqual(['mcp', 'telemetry']);
    expect(useUIStore.getState().workStatusHiddenSectionsExplicit).toBe(true);
  });

  test('the checked-in JSON snapshots match the registry (run `bun run settings-registry:generate`)', () => {
    const rendered = renderSettingsRegistrySnapshot();
    for (const relativePath of SETTINGS_REGISTRY_SNAPSHOT_PATHS) {
      expect(readFileSync(resolve(repoRoot, relativePath), 'utf8')).toBe(rendered);
    }
  });

  test('the snapshot names every key of every table', () => {
    const snapshot = buildSettingsRegistrySnapshot();
    const keys = Object.keys(snapshot.fields);
    expect(keys.length).toBe(SETTINGS_KEYS.length + LOCAL_DEVICE_KEYS.length + DESKTOP_SHELL_KEYS.length);
    for (const key of LOCAL_DEVICE_KEYS) expect(snapshot.fields[key]).toEqual({ scope: 'device', local: true });
    for (const key of DESKTOP_SHELL_KEYS) expect(snapshot.fields[key].owner).toBe('desktop-shell');
  });

  test('lead model approval resets on a fresh profile read but survives unrelated patches', () => {
    const initial = useUIStore.getState().leadModelApprovalEnabled;
    try {
      applySettingsToStores({ leadModelApprovalEnabled: false }, 'read');
      applySettingsToStores({});
      expect(useUIStore.getState().leadModelApprovalEnabled).toBe(false);
      applySettingsToStores({}, 'read');
      expect(useUIStore.getState().leadModelApprovalEnabled).toBe(true);
    } finally {
      useUIStore.setState({ leadModelApprovalEnabled: initial });
    }
  });

  test('scopes session assistance metadata to server-backed surfaces', () => {
    const snapshot = buildSettingsRegistrySnapshot();
    for (const key of ['leadModelApprovalEnabled', 'sessionRecapEnabled', 'sessionSuggestionEnabled', 'sessionReviewOfferEnabled'] as const) {
      expect(SETTINGS_REGISTRY[key].surfaces).toEqual(['web', 'desktop', 'mobile']);
      expect(snapshot.fields[key]?.surfaces).toEqual(['web', 'desktop', 'mobile']);
    }
  });
});

describe('custom stt endpoint path setting', () => {
  test('is an instance setting that trims and caps the path', () => {
    expect(SETTINGS_REGISTRY.sttEndpointPath.scope).toBe('instance');
    expect(parseSettingsDocument({ sttEndpointPath: ' /speech_to_text ' })).toEqual({ sttEndpointPath: '/speech_to_text' });
    expect(parseSettingsDocument({ sttEndpointPath: `/${'a'.repeat(1024)}` })).toEqual({});
  });
});

describe('stt key provider setting', () => {
  test('is an instance setting that keeps none as an empty choice and caps the id', () => {
    expect(SETTINGS_REGISTRY.sttKeyProvider.scope).toBe('instance');
    expect(parseSettingsDocument({ sttProvider: 'opencode', sttOpencodeModel: ' openai/whisper-1 ' })).toEqual({ sttProvider: 'opencode', sttOpencodeModel: 'openai/whisper-1' });
    expect(parseSettingsDocument({ sttKeyProvider: ' gateway ' })).toEqual({ sttKeyProvider: 'gateway' });
    expect(parseSettingsDocument({ sttKeyProvider: '' })).toEqual({ sttKeyProvider: '' });
    expect(parseSettingsDocument({ sttKeyProvider: 'a'.repeat(257) })).toEqual({});
    expect(parseSettingsDocument({ sttKeyProvider: 7 })).toEqual({});
  });
});

test('the server\'s message search value replaces whatever the client remembered', async () => {
  const { useUIStore } = await import('@/stores/useUIStore');
  const { applySettingsToStores } = await import('./registry');
  const before = useUIStore.getState().messageSearchEnabled;
  try {
    // A client that remembered the old default (off) follows a server that resolved it to on.
    useUIStore.setState({ messageSearchEnabled: false });
    applySettingsToStores({ messageSearchEnabled: true });
    expect(useUIStore.getState().messageSearchEnabled).toBe(true);
    // A settings payload without the key (VS Code has no message search) shows the default, off.
    useUIStore.setState({ messageSearchEnabled: true });
    applySettingsToStores({});
    expect(useUIStore.getState().messageSearchEnabled).toBe(false);
  } finally {
    useUIStore.setState({ messageSearchEnabled: before });
  }
});

describe('transcription prompt setting', () => {
  test('is a profile setting that keeps multiline Unicode text as typed and treats a missing key as unset', () => {
    expect(SETTINGS_REGISTRY.sttPrompt.scope).toBe('profile');
    const typed = 'Español e inglés.\nTérminos: 東京, OpenChamber\n';
    expect(parseSettingsDocument({ sttPrompt: typed })).toEqual({ sttPrompt: typed });
    expect(parseSettingsDocument({ sttPrompt: 'x'.repeat(STT_PROMPT_MAX_LENGTH + 1) })).toEqual({});
    expect(parseSettingsDocument({ sttLanguage: 'es' })).toEqual({ sttLanguage: 'es' });
  });

  test('applies a synced prompt to the store the dictation reads', () => {
    applySettingsToStores({ sttPrompt: 'Español e inglés.\n' });
    expect(readTranscriptionPrompt()).toBe('Español e inglés.\n');
    applySettingsToStores({});
    expect(readTranscriptionPrompt()).toBe('Español e inglés.\n');
    setTranscriptionPrompt('');
  });
});

describe('session cost settings', () => {
  const pair = (settings: ReturnType<typeof readSessionCostSettings>) => [
    settings.sessionCostAlertsEnabled, settings.sessionCostWarnThreshold, settings.sessionCostCriticalThreshold,
  ];

  test('takes an amount only while yellow stays below red, defaults filling a missing side', () => {
    expect(parseSettingsDocument({ sessionCostWarnThreshold: 30, sessionCostCriticalThreshold: 60 }))
      .toEqual({ sessionCostWarnThreshold: 30, sessionCostCriticalThreshold: 60 });
    expect(parseSettingsDocument({ sessionCostWarnThreshold: 30, sessionCostCriticalThreshold: 30 })).toEqual({});
    expect(parseSettingsDocument({ sessionCostWarnThreshold: 25 })).toEqual({});
    expect(parseSettingsDocument({ sessionCostCriticalThreshold: 40 })).toEqual({ sessionCostCriticalThreshold: 40 });
  });

  test('belong to the host they were read from, so a host without saved values stays off', () => {
    expect(AUTO_SAVE_KEYS).not.toContain('sessionCostAlertsEnabled');
    const hostA = { sessionCostAlertsEnabled: true, sessionCostWarnThreshold: 30, sessionCostCriticalThreshold: 60 };
    applySettingsToStores(hostA);
    expect(pair(readSessionCostSettings())).toEqual([true, 30, 60]);

    // The live copy now belongs to another host than the one this client talks to.
    useSessionCostSettingsStore.setState({ runtimeKey: 'host-a' });
    applySettingsToStores(parseSettingsDocument({}) ?? {});
    expect(pair(readSessionCostSettings())).toEqual([false, 5, 20]);
    applySettingsToStores({ sessionCostCriticalThreshold: 40 });
    expect(pair(readSessionCostSettings())).toEqual([false, 5, 40]);

    applySettingsToStores(hostA);
    expect(pair(readSessionCostSettings())).toEqual([true, 30, 60]);
    useSessionCostSettingsStore.setState({ ...DEFAULT_SESSION_COST_SETTINGS, runtimeKey: null });
  });
});
