import { resolveNotifierPath } from './server-service/desktop.mjs';
import { createNativeNotifier } from './server-service/notifier.mjs';

const createPlatformNotifier = ({ packaged, resourcesPath, mainDirectory, platform, log, onClick }) => {
  if (platform !== 'linux' && !(platform === 'darwin' && packaged)) return null;
  return createNativeNotifier({
    binary: resolveNotifierPath({ packaged, resourcesPath, mainDirectory, platform }),
    appId: platform === 'linux' ? 'OpenChamber' : '',
    platform,
    log,
    onClick,
  });
};

export const createHelperNotifications = ({ packaged, resourcesPath, mainDirectory, platform = process.platform, log, onClick }) => {
  const notifier = createPlatformNotifier({ packaged, resourcesPath, mainDirectory, platform, log, onClick });
  const notifiedSessions = new Set();

  return {
    replacesElectron: platform === 'linux' || Boolean(notifier?.available),
    permissionNotifier: platform === 'darwin' ? notifier : null,
    show: (payload) => {
      notifier.show(payload);
      if (payload.sessionId) notifiedSessions.add(payload.sessionId);
    },
    trackSessions: (sessionIds) => {
      if (!notifier?.available) return;
      for (const sessionId of sessionIds) notifiedSessions.add(sessionId);
    },
    clearSession: (sessionId) => {
      if (notifiedSessions.delete(sessionId)) notifier.removeSessions([sessionId]);
    },
  };
};
