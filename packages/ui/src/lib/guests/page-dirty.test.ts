import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import {
  cancelGuestPageLeave,
  clearGuestPageDirty,
  confirmGuestPageLeave,
  getActiveDirtyGuestPage,
  guardGuestPageLeave,
  hasActiveDirtyGuestPage,
  requestGuestPageLeave,
  resetGuestPageDirtyForRuntimeSwitch,
  setGuestPageDirty,
  useGuestPageDirtyStore,
} from './page-dirty';
import { openGuestSession } from './workspace';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';

let dom: Window;
let originalWindow: PropertyDescriptor | undefined;
let originalEvent: PropertyDescriptor | undefined;

beforeEach(() => {
  dom = new Window({ url: 'http://dirty.test' });
  originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  originalEvent = Object.getOwnPropertyDescriptor(globalThis, 'Event');
  Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: dom });
  Object.defineProperty(globalThis, 'Event', { configurable: true, writable: true, value: dom.Event });
  resetGuestPageDirtyForRuntimeSwitch();
  useUIStore.setState({
    openGuestPageId: null,
    isOverviewOpen: false,
    overviewFeatureAvailable: true,
    isArchivePageOpen: false,
    isSourceBoardOpen: false,
    isSettingsDialogOpen: false,
    runOverviewKey: null,
  });
});

afterEach(async () => {
  resetGuestPageDirtyForRuntimeSwitch();
  useUIStore.setState({
    openGuestPageId: null,
    isOverviewOpen: false,
    isArchivePageOpen: false,
    isSourceBoardOpen: false,
    isSettingsDialogOpen: false,
    runOverviewKey: null,
  });
  await dom.happyDOM.close();
  if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
  else Reflect.deleteProperty(globalThis, 'window');
  if (originalEvent) Object.defineProperty(globalThis, 'Event', originalEvent);
  else Reflect.deleteProperty(globalThis, 'Event');
});

describe('guest page dirty guard', () => {
  test('guards surface exits, preserves state on Stay, and executes once on Leave', async () => {
    const token = Symbol('doc-1');
    const runtimeKey = getRuntimeKey();
    useUIStore.getState().setOpenGuestPage('cfg-editor');
    setGuestPageDirty(token, { guestId: 'cfg-editor', runtimeKey, dirty: true, reason: '  Unsaved\u202e edits  ' });

    expect(hasActiveDirtyGuestPage()).toBe(true);
    expect(getActiveDirtyGuestPage()?.reason).toBe('Unsaved edits');

    // Settings overlays without unmounting; re-selecting the same page is a no-op.
    useUIStore.getState().setSettingsDialogOpen(true);
    useUIStore.getState().setOpenGuestPage('cfg-editor');
    expect(useGuestPageDirtyStore.getState().pendingLeave).toBeNull();
    expect(useUIStore.getState().isSettingsDialogOpen).toBe(true);
    expect(useUIStore.getState().openGuestPageId).toBe('cfg-editor');

    // Switching to another main surface opens the confirmation prompt and blocks the switch.
    useUIStore.getState().setArchivePageOpen(true);
    expect(useUIStore.getState().openGuestPageId).toBe('cfg-editor');
    expect(useUIStore.getState().isArchivePageOpen).toBe(false);
    expect(useGuestPageDirtyStore.getState().pendingLeave?.guestId).toBe('cfg-editor');

    // A competing guarded request while a prompt is open settles immediately without replacing the first prompt.
    const competing = await requestGuestPageLeave();
    expect(competing.allowed).toBe(false);
    expect(useGuestPageDirtyStore.getState().pendingLeave?.guestId).toBe('cfg-editor');

    // Stay keeps the page open and dirty.
    cancelGuestPageLeave();
    await Promise.resolve();
    expect(useUIStore.getState().openGuestPageId).toBe('cfg-editor');
    expect(useUIStore.getState().isArchivePageOpen).toBe(false);
    expect(hasActiveDirtyGuestPage()).toBe(true);

    // Switching to another guest page prompts, and Leave performs the transition.
    useUIStore.getState().setOpenGuestPage('other-page');
    expect(useUIStore.getState().openGuestPageId).toBe('cfg-editor');
    confirmGuestPageLeave();
    await Promise.resolve();
    expect(useUIStore.getState().openGuestPageId).toBe('other-page');
    expect(hasActiveDirtyGuestPage()).toBe(false);
  });

  test('scoped approval keeps dirty guard intact if transition fails to close the page', async () => {
    const token = Symbol('doc-1');
    const runtimeKey = getRuntimeKey();
    useUIStore.getState().setOpenGuestPage('cfg-editor');
    setGuestPageDirty(token, { guestId: 'cfg-editor', runtimeKey, dirty: true });

    let ran = 0;
    expect(guardGuestPageLeave(() => {
      ran += 1;
      // Transition does not close the page.
    })).toBe(false);
    confirmGuestPageLeave();
    await Promise.resolve();
    expect(ran).toBe(1);
    expect(useUIStore.getState().openGuestPageId).toBe('cfg-editor');
    expect(hasActiveDirtyGuestPage()).toBe(true);

    // Subsequent close attempt is still protected.
    useUIStore.getState().closeMainSurfaces();
    expect(useUIStore.getState().openGuestPageId).toBe('cfg-editor');
    expect(useGuestPageDirtyStore.getState().pendingLeave).not.toBeNull();
    cancelGuestPageLeave();
  });

  test('clearing dirty state while prompt is open dismisses the stale dialog and settles awaiting callers', async () => {
    const token = Symbol('doc-1');
    const runtimeKey = getRuntimeKey();
    useUIStore.getState().setOpenGuestPage('cfg-editor');
    setGuestPageDirty(token, { guestId: 'cfg-editor', runtimeKey, dirty: true });

    const decisionPromise = requestGuestPageLeave();
    expect(useGuestPageDirtyStore.getState().pendingLeave).not.toBeNull();

    setGuestPageDirty(token, { guestId: 'cfg-editor', runtimeKey, dirty: false });
    expect(useGuestPageDirtyStore.getState().pendingLeave).toBeNull();
    expect(await decisionPromise).toEqual({ allowed: false });
  });

  test('multi-token isolation and identity-checked forceCloseGuestPage', () => {
    const runtimeKey = getRuntimeKey();
    const tokenA = Symbol('a');
    const tokenB = Symbol('b');
    useUIStore.getState().setOpenGuestPage('page-b');
    setGuestPageDirty(tokenA, { guestId: 'page-a', runtimeKey, dirty: true });
    setGuestPageDirty(tokenB, { guestId: 'page-b', runtimeKey, dirty: true });

    clearGuestPageDirty(tokenA);
    expect(hasActiveDirtyGuestPage()).toBe(true);

    // Stale forceClose for page-a does not close page-b.
    useUIStore.getState().forceCloseGuestPage('page-a');
    expect(useUIStore.getState().openGuestPageId).toBe('page-b');
    expect(hasActiveDirtyGuestPage()).toBe(true);

    // Matching forceClose closes immediately without prompting.
    useUIStore.getState().forceCloseGuestPage('page-b');
    expect(useUIStore.getState().openGuestPageId).toBeNull();
    expect(useGuestPageDirtyStore.getState().pendingLeave).toBeNull();
  });

  test('attaches beforeunload only while dirty and detaches immediately when clean', () => {
    const token = Symbol('doc-1');
    const runtimeKey = getRuntimeKey();
    useUIStore.getState().setOpenGuestPage('cfg-editor');

  const fireBeforeUnload = () => {
    const event = new Event('beforeunload', { cancelable: true });
    let returnValue: string | undefined;
    Object.defineProperty(event, 'returnValue', {
      configurable: true,
      get: () => returnValue,
      set: (value: string) => { returnValue = value; },
    });
    window.dispatchEvent(event);
    return { defaultPrevented: event.defaultPrevented, returnValue };
  };

    expect(fireBeforeUnload().defaultPrevented).toBe(false);

    setGuestPageDirty(token, { guestId: 'cfg-editor', runtimeKey, dirty: true });
    const dirtyEvent = fireBeforeUnload();
    expect(dirtyEvent.defaultPrevented).toBe(true);
    expect(dirtyEvent.returnValue).toBe('');

    setGuestPageDirty(token, { guestId: 'cfg-editor', runtimeKey, dirty: false });
    expect(fireBeforeUnload().defaultPrevented).toBe(false);
  });

  test('openGuestSession rejects with HOST_REJECTED on Stay without switching sessions, and switches on Leave', async () => {
    const token = Symbol('doc-1');
    const runtimeKey = getRuntimeKey();
    const prevEntityById = useGlobalSessionsStore.getState().entityById;
    const prevSessionId = useSessionUIStore.getState().currentSessionId;
    const prevSetCurrent = useSessionUIStore.getState().setCurrentSession;
    const selected: Array<{ id: string | null; dir: string | null | undefined }> = [];

    const targetSession: import('@/lib/opencode/model').Session = {
      id: 'ses-target',
      projectID: 'proj-1',
      directory: '/repo',
      title: 'Target',
      cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      time: { created: 1, updated: 1 },
    };
    useGlobalSessionsStore.setState({
      entityById: new Map([['ses-target', targetSession]]),
    });
    useSessionUIStore.setState({
      currentSessionId: 'ses-current',
      setCurrentSession: (id: string | null, dir?: string | null) => {
        selected.push({ id, dir });
        useSessionUIStore.setState({ currentSessionId: id });
      },
    });

    try {
      useUIStore.getState().setOpenGuestPage('cfg-editor');
      setGuestPageDirty(token, { guestId: 'cfg-editor', runtimeKey, dirty: true });

      const stayed = openGuestSession('ses-target').catch((error) => error);
      expect(useGuestPageDirtyStore.getState().pendingLeave?.guestId).toBe('cfg-editor');
      cancelGuestPageLeave();
      expect(await stayed).toMatchObject({ code: 'HOST_REJECTED' });
      expect(selected).toEqual([]);
      expect(useUIStore.getState().openGuestPageId).toBe('cfg-editor');

      const left = openGuestSession('ses-target');
      expect(useGuestPageDirtyStore.getState().pendingLeave?.guestId).toBe('cfg-editor');
      confirmGuestPageLeave();
      await left;
      expect(selected).toEqual([{ id: 'ses-target', dir: '/repo' }]);
      expect(useUIStore.getState().openGuestPageId).toBeNull();
    } finally {
      useGlobalSessionsStore.setState({ entityById: prevEntityById });
      useSessionUIStore.setState({ currentSessionId: prevSessionId, setCurrentSession: prevSetCurrent });
    }
  });
});
