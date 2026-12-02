import { readEnterprisePolicy } from '@openchamber/web/server/lib/enterprise-mode.js';

const KEEP_RUNNING_SETTING = 'desktopKeepServerRunning';

export const backgroundServerBlockedReason = ({ serviceEnabled, env = process.env, policy = readEnterprisePolicy }) => {
  if (!serviceEnabled) return 'unsupported';
  if (env.APPIMAGE) return 'appimage';
  if (!policy().desktopBackgroundServer) return 'policy';
  return null;
};

export const createBackgroundServer = ({ isServiceEnabled, readSettingsRoot, mutateSettingsRoot, env = process.env }) => {
  const blockedReason = () => backgroundServerBlockedReason({ serviceEnabled: isServiceEnabled(), env });
  const keepsRunning = () => blockedReason() === null && readSettingsRoot()[KEEP_RUNNING_SETTING] !== false;
  return {
    blockedReason,
    keepsRunning,
    setKeepsRunning: (enabled) => mutateSettingsRoot((root) => {
      root[KEEP_RUNNING_SETTING] = enabled === true;
    }),
  };
};

export const createServerServiceCommands = ({ background, getHandle, quitAndStopServer, onKeepRunningChanged = () => {} }) => async (command, args) => {
  switch (command) {
    case 'desktop_server_service_status': {
      const handle = getHandle();
      const status = handle?.getServiceStatus ? await handle.getServiceStatus().catch(() => null) : null;
      return {
        supported: background.blockedReason() !== 'unsupported',
        keepRunning: background.keepsRunning(),
        blockedReason: background.blockedReason(),
        running: Boolean(status),
        startedAt: status?.startedAt ?? null,
        memoryBytes: status?.memoryBytes ?? null,
      };
    }
    case 'desktop_server_set_keep_running':
      await background.setKeepsRunning(args?.enabled === true);
      onKeepRunningChanged();
      return { keepRunning: background.keepsRunning() };
    case 'desktop_server_restart': {
      const handle = getHandle();
      return handle?.restart ? handle.restart() : false;
    }
    case 'desktop_server_quit_and_stop':
      quitAndStopServer();
      return true;
    default:
      throw new Error(`Unknown server command: ${command}`);
  }
};
