import { afterAll, afterEach, beforeEach, describe, expect, jest, test } from 'bun:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createSettingsRuntime } from '../../../web/server/lib/settings/settings-runtime.js';
import { createSettingsHelpers } from '../../../web/server/lib/settings/settings-helpers.js';
import { createProjectIdFromPath } from '@/lib/projectId';
import { useProjectsStore } from './useProjectsStore';
import { useDirectoryStore } from './useDirectoryStore';
import { opencodeClient } from '@/lib/opencode/client';
import { updateDesktopSettings } from '@/lib/persistence';
import { switchRuntimeEndpoint } from '@/lib/runtime-switch';

const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
const originalFetch = globalThis.fetch;
const originalProjects = useProjectsStore.getState();
const originalDirectory = useDirectoryStore.getState();
const originalSDKDirectory = opencodeClient.getDirectory();
const events = new EventTarget();
Object.defineProperty(globalThis, 'window', { configurable: true, value: {
  addEventListener: events.addEventListener.bind(events),
  removeEventListener: events.removeEventListener.bind(events),
  dispatchEvent: events.dispatchEvent.bind(events),
  setTimeout: (...args) => setTimeout(...args), clearTimeout: (timer) => clearTimeout(timer),
} });
let root;
let runtime;
let settingsFilePath;
let automatic;
let manual;
let holdManual;
let releaseManual;
let manualStarted;
let manualFinished;
let markManualStarted;
let markManualFinished;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-session-project-race-'));
  settingsFilePath = path.join(root, 'settings.json');
  automatic = { id: createProjectIdFromPath(path.join(root, 'A')), path: path.join(root, 'A') };
  manual = path.join(root, 'B');
  await fs.mkdir(automatic.path);
  await fs.mkdir(manual);
  await fs.writeFile(settingsFilePath, '{"projects":[]}');
  runtime = createSettingsRuntime({
    fsPromises: fs, path, crypto, SETTINGS_FILE_PATH: settingsFilePath,
    sanitizeProjects: (projects) => Array.isArray(projects) ? projects : [],
    sanitizeSettingsUpdate: (settings) => settings,
    mergePersistedSettings: (current, changes) => ({ ...current, ...changes }),
    normalizeSettingsPaths: (settings) => ({ settings, changed: false }),
    normalizeStringArray: (values) => Array.isArray(values) ? values : [],
    formatSettingsResponse: (settings) => settings,
    resolveDirectoryCandidate: (value) => value,
    normalizeManagedRemoteTunnelHostname: (value) => value,
    normalizeManagedRemoteTunnelPresets: (value) => value,
    normalizeManagedRemoteTunnelPresetTokens: (value) => value,
    syncManagedRemoteTunnelConfigWithPresets: async () => {},
    upsertManagedRemoteTunnelToken: async () => {},
  });
  holdManual = false;
  const gate = new Promise((resolve) => { releaseManual = resolve; });
  manualStarted = new Promise((resolve) => { markManualStarted = resolve; });
  manualFinished = new Promise((resolve) => { markManualFinished = resolve; });
  switchRuntimeEndpoint({ apiBaseUrl: 'https://project-race.test', runtimeKey: root });
  useProjectsStore.setState({ projects: [], activeProjectId: null, discoverProjectIcon: async () => ({ ok: true }) });
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.pathname === '/api/projects/session-directory') {
      const project = await runtime.registerSessionProject((projects) => projects.find((entry) => entry.id === automatic.id) ?? automatic);
      return Response.json({ project });
    }
    if (url.pathname === '/api/config/settings' && init?.method === 'PUT') {
      const changes = JSON.parse(String(init.body));
      const staleManualWrite = changes.projects?.length === 1 && changes.projects[0].path === manual;
      if (holdManual && staleManualWrite) { markManualStarted(); await gate; }
      const updated = await runtime.persistSettings(changes);
      if (holdManual && staleManualWrite) markManualFinished();
      return Response.json(updated);
    }
    return new Response(null, { status: 503 });
  };
  jest.useFakeTimers();
});
afterEach(async () => {
  releaseManual();
  jest.useRealTimers();
  globalThis.fetch = originalFetch;
  useProjectsStore.setState(originalProjects, true);
  useDirectoryStore.setState(originalDirectory, true);
  opencodeClient.setDirectory(originalSDKDirectory);
  await fs.rm(root, { recursive: true, force: true });
});
afterAll(() => {
  if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
  else Reflect.deleteProperty(globalThis, 'window');
});

describe('icon discovery for an added project', () => {
  const savedPaths = async () => JSON.parse(await fs.readFile(settingsFilePath, 'utf8')).projects.map((entry) => entry.path);

  test('starts once the server has the project, one project at a time', async () => {
    const asked = [];
    let finish;
    const finished = new Promise((resolve) => { finish = resolve; });
    useProjectsStore.setState({
      discoverProjectIcon: async (id) => {
        asked.push({ id, saved: await savedPaths() });
        if (asked.length === 2) finish();
        return { ok: true };
      },
    });
    const added = await useProjectsStore.getState().addProjects([automatic.path, manual]);
    expect(asked).toEqual([]);
    jest.advanceTimersByTime(200);
    await finished;
    expect(asked).toEqual(added.map((entry) => ({ id: entry.id, saved: [automatic.path, manual] })));
  });

  test('takes only the icon from the answer and writes it over an older queued list', async () => {
    const iconImage = { mime: 'image/svg+xml', updatedAt: 5, source: 'auto' };
    await useProjectsStore.getState().addProject(automatic.path);
    const [first] = useProjectsStore.getState().projects;
    const answer = { project: { ...first, iconImage }, settings: { projects: [] } };
    const previousFetch = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      return url.pathname.endsWith('/icon/discover') ? Response.json(answer) : previousFetch(input, init);
    };
    // Added while the first project's search runs; its full-list write is still queued.
    await useProjectsStore.getState().addProject(manual);
    await originalProjects.discoverProjectIcon(first.id);
    const { projects, activeProjectId } = useProjectsStore.getState();
    expect(projects.map((entry) => entry.path)).toEqual([automatic.path, manual]);
    expect(projects[0].iconImage).toEqual(iconImage);
    expect(activeProjectId).toBe(projects[1].id);
    const flushed = updateDesktopSettings({ lightThemeId: root });
    jest.advanceTimersByTime(200);
    expect(await flushed).toEqual({ ok: true });
    const persisted = JSON.parse(await fs.readFile(settingsFilePath, 'utf8'));
    expect(persisted.projects.map((entry) => entry.path)).toEqual([automatic.path, manual]);
    expect(persisted.projects[0].iconImage).toEqual(iconImage);
  });

  test('drops an icon answered after the server was switched', async () => {
    const first = { id: automatic.id, path: automatic.path };
    const iconImage = { mime: 'image/svg+xml', updatedAt: 5, source: 'auto' };
    useProjectsStore.setState({ projects: [first] });
    globalThis.fetch = async (input) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (!url.pathname.endsWith('/icon/discover')) return new Response(null, { status: 503 });
      switchRuntimeEndpoint({ apiBaseUrl: 'https://other-server.test', runtimeKey: `${root}-other` });
      // The other server lists the same folder, so only the switch can tell them apart.
      useProjectsStore.setState({ projects: [first] });
      return Response.json({ project: { ...first, iconImage } });
    };
    await originalProjects.discoverProjectIcon(first.id);
    expect(useProjectsStore.getState().projects[0].iconImage).toBeUndefined();
  });

  test('does not start when saving the project failed', async () => {
    let asked = false;
    useProjectsStore.setState({ discoverProjectIcon: async () => { asked = true; return { ok: true }; } });
    globalThis.fetch = async () => new Response(null, { status: 503 });
    await useProjectsStore.getState().addProject(manual);
    const flushed = updateDesktopSettings({ lightThemeId: root });
    jest.advanceTimersByTime(200);
    expect(await flushed).toEqual({ ok: false });
    expect(asked).toBe(false);
  });
});

describe('manual and automatic project registration', () => {
  for (const inFlight of [false, true]) {
    test(`keeps both disk entries when the older manual snapshot is ${inFlight ? 'in flight' : 'debounced'}`, async () => {
      holdManual = inFlight;
      await useProjectsStore.getState().addProject(manual);
      if (inFlight) {
        jest.advanceTimersByTime(200);
        await manualStarted;
      }
      expect(await useProjectsStore.getState().adoptSessionProject('automatic', automatic.path, () => true)).toBe(automatic.path);
      expect(JSON.parse(await fs.readFile(settingsFilePath, 'utf8')).projects.map((entry) => entry.path)).toEqual([automatic.path]);
      if (inFlight) { releaseManual(); await manualFinished; }
      // Join the existing flush with an unrelated field. This must not repair
      // the registry on the test's behalf by writing projects itself.
      const flushed = updateDesktopSettings({ lightThemeId: root });
      jest.advanceTimersByTime(200);
      expect(await flushed).toEqual({ ok: true });
      const persisted = JSON.parse(await fs.readFile(settingsFilePath, 'utf8'));
      expect(persisted.projects.map((entry) => entry.path).sort()).toEqual([automatic.path, manual].sort());
    });
  }
});

describe('stale client project registry writes', () => {
  test('stale rename, reorder, and explicit removal preserve projects added by another client and reconcile the store', async () => {
    const thirdPath = path.join(root, 'C');
    await fs.mkdir(thirdPath);
    const first = { id: automatic.id, path: automatic.path, label: 'A' };
    const second = { id: createProjectIdFromPath(manual), path: manual, label: 'B' };
    const third = { id: createProjectIdFromPath(thirdPath), path: thirdPath, label: 'C' };

    const helpers = createSettingsHelpers({
      normalizePathForPersistence: (value) => value,
      normalizeDirectoryPath: (value) => value,
      normalizeTunnelBootstrapTtlMs: (value) => value,
      normalizeTunnelSessionTtlMs: (value) => value,
      normalizeTunnelProvider: (value) => value,
      normalizeTunnelMode: (value) => value,
      normalizeOptionalPath: (value) => value,
      normalizeManagedRemoteTunnelHostname: (value) => value,
      normalizeManagedRemoteTunnelPresets: () => undefined,
      normalizeManagedRemoteTunnelPresetTokens: () => undefined,
      normalizeStringArray: (input) => (Array.isArray(input) ? input : []),
      sanitizeModelRefs: () => undefined,
      sanitizeSkillCatalogs: () => undefined,
      sanitizeProjects: (projects) => (Array.isArray(projects) ? projects : undefined),
    });
    const realRuntime = createSettingsRuntime({
      fsPromises: fs, path, crypto, SETTINGS_FILE_PATH: settingsFilePath,
      sanitizeProjects: (projects) => (Array.isArray(projects) ? projects : undefined),
      sanitizeSettingsUpdate: helpers.sanitizeSettingsUpdate,
      mergePersistedSettings: helpers.mergePersistedSettings,
      normalizeSettingsPaths: (settings) => ({ settings, changed: false }),
      normalizeStringArray: (values) => (Array.isArray(values) ? values : []),
      formatSettingsResponse: helpers.formatSettingsResponse,
      resolveDirectoryCandidate: (value) => value,
      normalizeManagedRemoteTunnelHostname: (value) => value,
      normalizeManagedRemoteTunnelPresets: (value) => value,
      normalizeManagedRemoteTunnelPresetTokens: (value) => value,
      syncManagedRemoteTunnelConfigWithPresets: async () => {},
      upsertManagedRemoteTunnelToken: async () => {},
    });

    const sentBodies = [];
    const synced = [];
    const onSynced = (event) => {
      const detail = event.detail;
      if (detail?.settings) {
        synced.push(detail.settings);
        useProjectsStore.getState().synchronizeFromSettings(detail.settings, { adoptActiveProject: detail.bootstrap });
      }
    };
    window.addEventListener('openchamber:settings-synced', onSynced);
    globalThis.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.pathname === '/api/config/settings' && init?.method === 'PUT') {
        const body = JSON.parse(String(init.body));
        sentBodies.push(body);
        return Response.json(await realRuntime.persistSettings(body));
      }
      if (url.pathname === '/api/config/settings' && init?.method === 'GET') {
        return Response.json(await realRuntime.persistSettings({}));
      }
      return new Response(null, { status: 503 });
    };

    try {
      // Another client added `third` on the server while this client still holds only [first, second].
      await realRuntime.persistSettings({ projects: [first, second, third], activeProjectId: first.id });
      useProjectsStore.setState({ projects: [first, second], activeProjectId: first.id, manualProjectOrder: [first.id, second.id] });

      // Ordinary write from the stale client sends no removedProjectIds and keeps `third`.
      useProjectsStore.getState().renameProject(first.id, 'Alpha');
      useProjectsStore.getState().reorderProjects(0, 1);
      const renameFlush = updateDesktopSettings({ lightThemeId: 'flush-1' });
      jest.advanceTimersByTime(200);
      expect(await renameFlush).toEqual({ ok: true });

      expect(sentBodies.at(-1)).not.toHaveProperty('removedProjectIds');
      const diskAfterReorder = JSON.parse(await fs.readFile(settingsFilePath, 'utf8'));
      expect(diskAfterReorder.projects.map((entry) => entry.id)).toEqual([second.id, first.id, third.id]);
      expect(diskAfterReorder.projects.find((entry) => entry.id === first.id)?.label).toBe('Alpha');
      // The stale client receives `third` back from the server's merged response.
      expect(synced.at(-1)?.projects?.map((entry) => entry.id)).toEqual([second.id, first.id, third.id]);
      expect(useProjectsStore.getState().projects.map((entry) => entry.id)).toEqual([second.id, first.id, third.id]);

      // Now simulate the client going stale again before explicitly removing `first`.
      useProjectsStore.setState({ projects: [second, first], activeProjectId: first.id, manualProjectOrder: [second.id, first.id] });
      useProjectsStore.getState().removeProject(first.id);
      const removeFlush = updateDesktopSettings({ lightThemeId: 'flush-2' });
      jest.advanceTimersByTime(200);
      expect(await removeFlush).toEqual({ ok: true });

      expect(sentBodies.at(-1)?.removedProjectIds).toEqual([first.id]);
      const diskAfterRemove = JSON.parse(await fs.readFile(settingsFilePath, 'utf8'));
      expect(diskAfterRemove.projects.map((entry) => entry.id)).toEqual([second.id, third.id]);
      expect(diskAfterRemove).not.toHaveProperty('removedProjectIds');
      expect(useProjectsStore.getState().projects.map((entry) => entry.id)).toEqual([second.id, third.id]);

      const delayedRemoval = sentBodies.at(-1);
      await useProjectsStore.getState().addProject(first.path);
      const reopenFlush = updateDesktopSettings({ lightThemeId: 'flush-reopen' });
      jest.advanceTimersByTime(200);
      expect(await reopenFlush).toEqual({ ok: true });
      const version = synced.at(-1).projects.find((project) => project.id === first.id).membershipVersion;
      expect(version).toBeGreaterThan(0);
      const stale = await realRuntime.persistSettings(delayedRemoval);
      expect(stale.projects.find((project) => project.id === first.id)?.membershipVersion).toBe(version);
      useProjectsStore.getState().synchronizeFromSettings(stale);
      expect(useProjectsStore.getState().projects.find((project) => project.id === first.id)?.membershipVersion).toBe(version);

      useProjectsStore.getState().removeProject(first.id);
      const closeAgain = updateDesktopSettings({ lightThemeId: 'flush-close-again' });
      jest.advanceTimersByTime(200);
      expect(await closeAgain).toEqual({ ok: true });
      expect(sentBodies.at(-1).projectRemovals[first.id]).toBe(version);
      expect(synced.at(-1).projects.some((project) => project.id === first.id)).toBe(false);

      // A canonical-id stored project removed by a legacy id from the client stays absent after flush and on disk.
      const fourthPath = path.join(root, 'D');
      await fs.mkdir(fourthPath);
      const fourthCanonicalId = createProjectIdFromPath(fourthPath);
      await realRuntime.persistSettings({
        projects: [second, third, { id: fourthCanonicalId, path: fourthPath, label: 'D' }],
        activeProjectId: second.id,
      });
      useProjectsStore.setState({
        projects: [second, third, { id: 'legacy-fourth', path: fourthPath, label: 'D' }],
        activeProjectId: second.id,
        manualProjectOrder: [second.id, third.id, 'legacy-fourth'],
      });
      useProjectsStore.getState().removeProject('legacy-fourth');
      const legacyRemoveFlush = updateDesktopSettings({ lightThemeId: 'flush-3' });
      jest.advanceTimersByTime(200);
      expect(await legacyRemoveFlush).toEqual({ ok: true });

      expect(sentBodies.at(-1)?.removedProjectIds).toEqual(['legacy-fourth', fourthCanonicalId]);
      const diskAfterLegacyRemove = JSON.parse(await fs.readFile(settingsFilePath, 'utf8'));
      expect(diskAfterLegacyRemove.projects.map((entry) => entry.id)).toEqual([second.id, third.id]);
      expect(diskAfterLegacyRemove).not.toHaveProperty('removedProjectIds');
      expect(useProjectsStore.getState().projects.map((entry) => entry.id)).toEqual([second.id, third.id]);
    } finally {
      window.removeEventListener('openchamber:settings-synced', onSynced);
    }
  });
});
