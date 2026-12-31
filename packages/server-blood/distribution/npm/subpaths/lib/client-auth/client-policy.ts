import { binding } from '../../native.js';
import { areDevicesBlocked, areRemoteMachinesBlocked } from '../enterprise-mode.js';

type CheckKind = (kind: string) => boolean;
export const isMachineClientKind = binding<CheckKind>('account.machineKind');
export const isDeviceClientKind = binding<CheckKind>('account.deviceKind');
const refuses = binding<(kind: string, machines: () => boolean, devices: () => boolean) => boolean>('account.refusesClientKind');
export const refusesClientKindByPolicy: CheckKind = kind => refuses(kind, areRemoteMachinesBlocked, areDevicesBlocked);
export const CLIENT_POLICY_REFUSAL = {
  error: "Your organization's policy doesn't let this device or computer connect to this one.",
  code: 'enterprise_mode',
} as const;
