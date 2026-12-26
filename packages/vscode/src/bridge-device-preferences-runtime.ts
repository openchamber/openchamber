import { vscodeDevicePreferencesSchema, type VSCodeDevicePreferences } from '../../ui/src/lib/vscodeDevicePreferences';
import type { BridgeRequest } from './bridge';

const STORAGE_KEY = 'openchamber.devicePreferences';

type PreferenceContext = {
  globalState: {
    get: (key: string) => VSCodeDevicePreferences | undefined;
    update: (key: string, value: VSCodeDevicePreferences) => PromiseLike<void>;
  };
};

const readDevicePreferences = (context: PreferenceContext): VSCodeDevicePreferences => {
  const stored = vscodeDevicePreferencesSchema.safeParse(context.globalState.get(STORAGE_KEY));
  return stored.success ? stored.data : {};
};

export async function handleDevicePreferencesBridgeMessage(
  message: BridgeRequest,
  context: PreferenceContext | undefined,
  dependencies: { broadcast: (changes: VSCodeDevicePreferences) => PromiseLike<void> },
) {
  const { id, type } = message;
  if (type !== 'api:vscode/device-preferences:get' && type !== 'api:vscode/device-preferences:save') return null;
  if (!context) return { id, type, success: false, error: 'Extension context is unavailable' };

  if (type === 'api:vscode/device-preferences:get') {
    return { id, type, success: true, data: readDevicePreferences(context) };
  }

  const changes = vscodeDevicePreferencesSchema.safeParse(message.payload);
  if (!changes.success) return { id, type, success: false, error: 'Invalid device preferences' };

  await context.globalState.update(STORAGE_KEY, { ...readDevicePreferences(context), ...changes.data });
  await dependencies.broadcast(changes.data);
  return { id, type, success: true, data: changes.data };
}
