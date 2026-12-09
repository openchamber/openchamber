import { describe, expect, test, beforeEach } from 'bun:test';

import { toggleSessionGoal } from './paletteCommands';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useSessionGoalArmStore } from '@/stores/useSessionGoalArmStore';
import { useSmallModelStore } from '@/stores/useSmallModelStore';
import { useRoutingStore } from '@/stores/useRoutingStore';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import type { Session } from '@/lib/opencode/model';
import type { SessionGoalStatus } from '@/lib/sessionGoalMetadata';

const DIRECTORY = '/work/project';

const sessionWithGoal = (status: SessionGoalStatus): Session => ({
  id: 'ses_goal',
  projectID: 'proj',
  directory: DIRECTORY,
  title: 'Ship it',
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 0, updated: 0 },
  metadata: { openchamber: { goal: { id: 'goal-1', objective: 'Ship it', status } } },
});

const setAvailability = (availability: 'available' | 'unavailable') => {
  useSmallModelStore.setState({
    byKey: { [`${getRuntimeKey()}::${DIRECTORY}`]: { availability, fetchedAt: Date.now() } },
  });
};

beforeEach(() => {
  useSessionGoalArmStore.setState({ armed: false, objectiveOverride: null });
  useUIStore.setState({ sessionGoalEnabled: true, sessionGoalChecker: 'small-model', settingsJumpRequest: null, isSettingsDialogOpen: false });
  useSessionUIStore.setState({ currentSessionId: null, currentSessionDirectory: null });
  useGlobalSessionsStore.setState({ entityById: new Map() });
  useRoutingStore.setState({ available: false, jevAvailable: false });
  useDirectoryStore.setState({ currentDirectory: DIRECTORY });
  useSmallModelStore.setState({ byKey: {} });
});

describe('toggleSessionGoal shortcut', () => {
  test('an unarmed draft arms', () => {
    setAvailability('available');

    toggleSessionGoal();

    expect(useSessionGoalArmStore.getState().armed).toBe(true);
  });

  test('a second press disarms', () => {
    setAvailability('available');
    toggleSessionGoal();

    toggleSessionGoal();

    expect(useSessionGoalArmStore.getState().armed).toBe(false);
  });

  test('it does nothing while Goal Mode is off in settings', () => {
    setAvailability('available');
    useUIStore.setState({ sessionGoalEnabled: false });

    expect(toggleSessionGoal()).toBe(false);
    expect(useSessionGoalArmStore.getState().armed).toBe(false);
  });

  test('it refuses to arm while the session goal is running, so the next send cannot replace it', () => {
    setAvailability('available');
    useSessionUIStore.setState({ currentSessionId: 'ses_goal', currentSessionDirectory: DIRECTORY });
    useGlobalSessionsStore.setState({ entityById: new Map([['ses_goal', sessionWithGoal('active')]]) });

    expect(toggleSessionGoal()).toBe(false);
    expect(useSessionGoalArmStore.getState().armed).toBe(false);
  });

  test('a finished goal leaves the session free to arm again', () => {
    setAvailability('available');
    useSessionUIStore.setState({ currentSessionId: 'ses_goal', currentSessionDirectory: DIRECTORY });
    useGlobalSessionsStore.setState({ entityById: new Map([['ses_goal', sessionWithGoal('complete')]]) });

    toggleSessionGoal();

    expect(useSessionGoalArmStore.getState().armed).toBe(true);
  });

  test('without a usable checker it opens Settings at the Small model field instead of arming', () => {
    setAvailability('unavailable');

    expect(toggleSessionGoal()).toBe(false);
    expect(useSessionGoalArmStore.getState().armed).toBe(false);
    expect(useUIStore.getState().settingsJumpRequest).toEqual({ page: 'sessions', itemId: 'sessions.small-model' });
  });
});
