import { connectVSCodeDevicePreferences } from '@openchamber/ui/apps/vscodeDevicePreferences';
import { getVSCodeBootstrapConfig } from '@openchamber/ui/lib/vscodeBootstrap';
import { vscodeDevicePreferencesSchema } from '@openchamber/ui/lib/vscodeDevicePreferences';
import { usePermissionStore } from '@openchamber/ui/stores/permissionStore';
import { permissionPolicyWireSchema, policySnapshotFromWire } from '@openchamber/ui/stores/utils/permissionAutoAccept';
import { onCommand, sendBridgeMessage } from './api/bridge';

onCommand('settingsSynced', () => {
  import('@openchamber/ui/lib/persistence').then(({ invalidateSettingsCache, syncDesktopSettings }) => {
    invalidateSettingsCache();
    void syncDesktopSettings({ adoptTheme: false });
  });
});

onCommand('permissionAutoAcceptSynced', (payload) => {
  const snapshot = permissionPolicyWireSchema.safeParse(payload);
  if (!snapshot.success) return;
  usePermissionStore.getState().applySnapshot(policySnapshotFromWire(snapshot.data));
});

connectVSCodeDevicePreferences({
  read: async () => vscodeDevicePreferencesSchema.parse(await sendBridgeMessage('api:vscode/device-preferences:get')),
  save: async (changes) => { await sendBridgeMessage('api:vscode/device-preferences:save', changes); },
  onChange: (listener) => onCommand('devicePreferencesSynced', (payload) => {
    const changes = vscodeDevicePreferencesSchema.safeParse(payload);
    if (changes.success) listener(changes.data);
  }),
}, {
  isSettingsView: getVSCodeBootstrapConfig()?.panelType === 'settings',
  onFailure: (error) => {
    console.warn('[OpenChamber] Device preferences sync failed:', error);
  },
});
