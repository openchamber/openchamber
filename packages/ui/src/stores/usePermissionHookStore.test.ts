import { describe, expect, test } from 'bun:test';
import { permissionModesLockLabelKey, permissionModesLockOf, selectPermissionModesLock } from './usePermissionHookStore';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { routingI18n } from '@/lib/i18n/messages/routing.i18n';

describe('whether OpenCode applies the permission modes', () => {
  test('an OpenCode OpenChamber starts always has the hook', () => {
    for (const delivery of ['file', 'restart'] as const) {
      expect(permissionModesLockOf({ delivery, inGlobalConfig: false, bridgeActive: false })).toBeNull();
    }
  });

  test('an OpenCode the user started on this computer has it only with the OpenChamber plugin loaded', () => {
    expect(permissionModesLockOf({ delivery: 'none', inGlobalConfig: false, bridgeActive: true })).toBe('pluginMissing');
    expect(permissionModesLockOf({ delivery: 'none', inGlobalConfig: false, bridgeActive: false, loadedInDirectory: null })).toBe('pluginMissing');
    expect(permissionModesLockOf({ delivery: 'none', inGlobalConfig: true, bridgeActive: true, loadedInDirectory: false })).toBe('pluginMissing');
    expect(permissionModesLockOf({ delivery: 'none', inGlobalConfig: false, bridgeActive: true, loadedInDirectory: true })).toBeNull();
    expect(permissionModesLockOf({ delivery: 'none', inGlobalConfig: true, bridgeActive: true, loadedInDirectory: null })).toBeNull();
    expect(permissionModesLockOf({ delivery: 'none', inGlobalConfig: true, bridgeActive: false, loadedInDirectory: null })).toBeNull();
  });

  test('an OpenCode on another machine never applies them, whatever its plugin list says', () => {
    expect(permissionModesLockOf({ delivery: 'remote', inGlobalConfig: true, bridgeActive: true, loadedInDirectory: true })).toBe('remoteOpenCode');
    expect(permissionModesLockOf({ delivery: 'remote', inGlobalConfig: false, bridgeActive: false })).toBe('remoteOpenCode');
  });

  test('a chat in an isolated space is never locked by what the host knows of its own OpenCode', () => {
    const at = { lock: 'remoteOpenCode' as const, at: 1, runtimeKey: getRuntimeKey() };
    const state = { present: { [`${getRuntimeKey()}\n/project`]: at, [`${getRuntimeKey()}\n/spaces/0123456789ab/project`]: at }, refresh: async () => {} };
    expect(selectPermissionModesLock('/project')(state)).toBe('remoteOpenCode');
    expect(selectPermissionModesLock('/spaces/0123456789ab/project')(state)).toBeNull();
  });

  test('the locked shield names what the user can do in each case', () => {
    expect(routingI18n.en[permissionModesLockLabelKey('pluginMissing')]).toBe('Permissions: ask every time. Safety net and Accept everything need the OpenChamber plugin: Settings → General → OpenCode Server.');
    expect(routingI18n.en[permissionModesLockLabelKey('remoteOpenCode')]).toBe('Permissions: ask every time. Safety net and Accept everything need OpenCode on this computer.');
  });
});
