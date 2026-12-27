import { trustDesktopLocalClientToken } from '../client-auth/desktop-local-token.js';
import { mintOutsideFileGrant } from '../fs/outside-file-grants.js';
import type { createNotificationEmitterRuntime } from '../notifications/emitter-runtime.js';
import type { createNotificationTriggerRuntime } from '../notifications/runtime.js';
import type { attachRealtimeProxy } from '../realtime-proxy.js';
import type { DesktopUpdater } from '../../index.js';
import type { DesktopUpdateIdle } from '../desktop-update-idle.js';
import { isString } from '../shared/object-guards.js';

type NotificationEmitter = Pick<ReturnType<typeof createNotificationEmitterRuntime>, 'setOnDesktopNotification'>;
type NotificationTrigger = Pick<ReturnType<typeof createNotificationTriggerRuntime>, 'setGetIsWindowFocused'>;

export interface DesktopHostOptions {
  desktopClientToken?: string | undefined;
  onDesktopNotification?: Parameters<NotificationEmitter['setOnDesktopNotification']>[0] | undefined;
  getIsWindowFocused?: Parameters<NotificationTrigger['setGetIsWindowFocused']>[0] | undefined;
  getDesktopRuntimeConfig?: Parameters<typeof attachRealtimeProxy>[0]['getDesktopRuntimeConfig'] | undefined;
  desktopUpdater?: DesktopUpdater | undefined;
  desktopSshForward?: ((hostId: string) => Promise<number | null>) | undefined;
}

const isCallback = <Callback extends (...args: never[]) => void>(value: Callback | null | undefined): value is Callback => typeof value === 'function';

export const applyDesktopHostOptions = (
  options: DesktopHostOptions,
  { notificationEmitter, notificationTrigger }: { notificationEmitter: NotificationEmitter; notificationTrigger: NotificationTrigger },
) => {
  if (isString(options.desktopClientToken)) trustDesktopLocalClientToken(options.desktopClientToken);
  if (isCallback(options.onDesktopNotification)) notificationEmitter.setOnDesktopNotification(options.onDesktopNotification);
  if (isCallback(options.getIsWindowFocused)) notificationTrigger.setGetIsWindowFocused(options.getIsWindowFocused);
  const updater = options.desktopUpdater;
  return {
    getDesktopRuntimeConfig: isCallback(options.getDesktopRuntimeConfig) ? options.getDesktopRuntimeConfig : null,
    desktopUpdater: updater && isCallback(updater.check) && isCallback(updater.install) && isCallback(updater.restart) ? updater : null,
    desktopSshForward: isCallback(options.desktopSshForward) ? options.desktopSshForward : null,
  };
};

export const createDesktopHostControls = <ScheduledTasksStatus>({ isTunnelActive, getScheduledTasksStatus, collectUpdateIdle, countWorkingSessions }: {
  isTunnelActive: () => boolean;
  getScheduledTasksStatus: () => ScheduledTasksStatus;
  collectUpdateIdle: () => Promise<DesktopUpdateIdle>;
  countWorkingSessions: () => Promise<number | null>;
}) => ({
  getQuitRiskStatus: () => ({ tunnel: { active: isTunnelActive() }, scheduledTasks: getScheduledTasksStatus() }),
  getUpdateIdleStatus: collectUpdateIdle,
  getWorkingSessions: countWorkingSessions,
  trustDesktopClientToken: (token: string) => trustDesktopLocalClientToken(token),
  mintOutsideFileGrant: (filePath: string, scopes: string[]) => mintOutsideFileGrant(filePath, { scopes }),
});
