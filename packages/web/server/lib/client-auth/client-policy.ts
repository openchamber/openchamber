import { areDevicesBlocked, areRemoteMachinesBlocked } from '../enterprise-mode.js';

export const isMachineClientKind = (kind: string) => kind === 'hub' || kind === 'desktop';

export const isDeviceClientKind = (kind: string) => kind === 'mobile' || kind === 'browser' || kind === 'desktop';

export const refusesClientKindByPolicy = (kind: string) =>
  (isMachineClientKind(kind) && areRemoteMachinesBlocked()) || (isDeviceClientKind(kind) && areDevicesBlocked());

export const CLIENT_POLICY_REFUSAL = {
  error: "Your organization's policy doesn't let this device or computer connect to this one.",
  code: 'enterprise_mode',
} as const;
