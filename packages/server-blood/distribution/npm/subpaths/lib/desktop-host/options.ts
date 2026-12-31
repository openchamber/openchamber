import { trustDesktopLocalClientToken } from '../client-auth/desktop-local-token.js';
import { mintOutsideFileGrant } from '../fs/outside-file-grants.js';
import { isString } from '../shared/object-guards.js';
import type * as API from '../../../contracts/lib/desktop-host/options.js';
export type { DesktopHostOptions } from '../../../contracts/lib/desktop-host/options.js';

const callback = <T>(value: T) => value instanceof Function ? value : null;
export const applyDesktopHostOptions: typeof API.applyDesktopHostOptions = (options, { notificationEmitter, notificationTrigger }) => {
  const { desktopClientToken: token, onDesktopNotification, getIsWindowFocused, getDesktopRuntimeConfig, desktopUpdater: updater, desktopSshForward } = options;
  if (isString(token)) trustDesktopLocalClientToken(token);
  if (onDesktopNotification instanceof Function) notificationEmitter.setOnDesktopNotification(onDesktopNotification);
  if (getIsWindowFocused instanceof Function) notificationTrigger.setGetIsWindowFocused(getIsWindowFocused);
  const complete = updater && [updater.check, updater.install, updater.restart].every(callback);
  return {
    getDesktopRuntimeConfig: callback(getDesktopRuntimeConfig) ?? null, desktopUpdater: complete ? updater : null,
    desktopSshForward: callback(desktopSshForward) ?? null,
  };
};
export const createDesktopHostControls: typeof API.createDesktopHostControls = ({
  isTunnelActive, getScheduledTasksStatus, collectUpdateIdle, countWorkingSessions,
}) => ({
  getQuitRiskStatus: () => ({ tunnel: { active: isTunnelActive() }, scheduledTasks: getScheduledTasksStatus() }),
  getUpdateIdleStatus: collectUpdateIdle, getWorkingSessions: countWorkingSessions,
  trustDesktopClientToken: token => trustDesktopLocalClientToken(token), mintOutsideFileGrant: file => mintOutsideFileGrant(file),
});
