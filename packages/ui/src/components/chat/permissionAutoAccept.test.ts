import { describe, expect, test } from 'bun:test';
import { handleLockedPermissionModeClick } from './permissionAutoAccept';
import type { PermissionModesLock } from '@/stores/usePermissionHookStore';

describe('clicking a locked composer permission shield', () => {
  test('reports the refreshed lock reason when modes stay locked', async () => {
    const refreshed: string[] = [];
    const shown: PermissionModesLock[] = [];
    let unlocked = 0;

    await handleLockedPermissionModeClick({
      lock: 'pluginMissing',
      effectiveDirectory: '/repo',
      refreshLock: async (directory) => {
        refreshed.push(directory);
        return 'pluginMissing';
      },
      onStillLocked: (lock) => shown.push(lock),
      onUnlocked: () => { unlocked += 1; },
    });

    expect(refreshed).toEqual(['/repo']);
    expect(shown).toEqual(['pluginMissing']);
    expect(unlocked).toBe(0);
  });

  test('cycles immediately when the refresh clears the lock', async () => {
    const shown: PermissionModesLock[] = [];
    let unlocked = 0;

    await handleLockedPermissionModeClick({
      lock: 'pluginMissing',
      effectiveDirectory: '/repo',
      refreshLock: async () => 'unlocked',
      onStillLocked: (lock) => shown.push(lock),
      onUnlocked: () => { unlocked += 1; },
    });

    expect(shown).toEqual([]);
    expect(unlocked).toBe(1);
  });

  test('does nothing when the refresh completes after a runtime switch', async () => {
    const shown: PermissionModesLock[] = [];
    let unlocked = 0;

    await handleLockedPermissionModeClick({
      lock: 'pluginMissing',
      effectiveDirectory: '/repo',
      refreshLock: async () => 'stale',
      onStillLocked: (lock) => shown.push(lock),
      onUnlocked: () => { unlocked += 1; },
    });

    expect(shown).toEqual([]);
    expect(unlocked).toBe(0);
  });

  test('reports the lock reason without refreshing when there is no directory', async () => {
    const shown: PermissionModesLock[] = [];
    let refreshed = 0;
    let unlocked = 0;

    await handleLockedPermissionModeClick({
      lock: 'remoteOpenCode',
      effectiveDirectory: null,
      refreshLock: async () => {
        refreshed += 1;
        return 'unlocked';
      },
      onStillLocked: (lock) => shown.push(lock),
      onUnlocked: () => { unlocked += 1; },
    });

    expect(refreshed).toBe(0);
    expect(shown).toEqual(['remoteOpenCode']);
    expect(unlocked).toBe(0);
  });
});
