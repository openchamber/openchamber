import { expect, test } from 'bun:test';
import { createHelperNotifications } from './helper-notifications.mjs';

const create = (options) => {
  const warnings = [];
  const notifications = createHelperNotifications({
    resourcesPath: '/missing-resources',
    mainDirectory: '/missing-main',
    log: { warn: (line) => warnings.push(line) },
    onClick: () => {},
    ...options,
  });
  return { notifications, warnings };
};

test('Linux never falls back to Electron notifications, even without the helper', () => {
  for (const packaged of [true, false]) {
    const { notifications, warnings } = create({ platform: 'linux', packaged });
    expect(notifications.replacesElectron).toBe(true);
    expect(notifications.permissionNotifier).toBeNull();
    notifications.show({ title: 'Done', sessionId: 'ses_1', id: 'one' });
    notifications.show({ title: 'Done', sessionId: 'ses_1', id: 'two' });
    notifications.clearSession('ses_1');
    expect(warnings).toHaveLength(1);
  }
});

test('macOS and Windows keep Electron notifications when main has no helper', () => {
  for (const options of [
    { platform: 'darwin', packaged: false },
    { platform: 'darwin', packaged: true },
    { platform: 'win32', packaged: true },
  ]) {
    const { notifications } = create(options);
    expect(notifications.replacesElectron).toBe(false);
    notifications.trackSessions(['ses_1']);
    notifications.clearSession('ses_1');
  }
});
