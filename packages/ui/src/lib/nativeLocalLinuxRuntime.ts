import { Capacitor, registerPlugin } from '@capacitor/core';
import { z } from 'zod';

import { getClientPlatform } from '@/lib/platform';

const ROOT_PROBE_STATUSES = [
  'ready',
  'su_unavailable',
  'root_denied',
  'timeout',
  'busybox_missing',
  'busybox_incomplete',
  'mount_namespace_unavailable',
  'mount_unavailable',
  'error',
] as const;

const rootProbeResultSchema = z.object({
  status: z.enum(ROOT_PROBE_STATUSES),
  rootGranted: z.boolean(),
  busyboxPath: z.string().nullable().optional(),
  mountNamespaceSupported: z.boolean(),
  exitCode: z.number(),
  applets: z.array(z.string()),
  missingApplets: z.array(z.string()),
});

const rootInspectionSchema = z.object({
  suAvailable: z.boolean(),
  status: z.enum(['not_requested', 'su_unavailable']),
});

const ROOTFS_INSTALL_STATUSES = [
  'installed',
  'already_ready',
  'unsupported_abi',
  'insufficient_storage',
  'workspace_unavailable',
  'su_unavailable',
  'root_denied',
  'busybox_missing',
  'download_failed',
  'checksum_failed',
  'timeout',
  'install_failed',
] as const;

const rootfsInstallResultSchema = z.object({
  status: z.enum(ROOTFS_INSTALL_STATUSES),
  version: z.string(),
  rootfsPath: z.string().nullable().optional(),
  downloadedBytes: z.number(),
});

const RUNTIME_PROVISION_STATUSES = [
  'installed',
  'already_ready',
  'unsupported_abi',
  'rootfs_not_ready',
  'dns_unavailable',
  'insufficient_storage',
  'su_unavailable',
  'root_denied',
  'busybox_missing',
  'download_failed',
  'checksum_failed',
  'apt_failed',
  'npm_failed',
  'timeout',
  'install_failed',
] as const;

const runtimeProvisionResultSchema = z.object({
  status: z.enum(RUNTIME_PROVISION_STATUSES),
  nodeVersion: z.string(),
  bunVersion: z.string(),
  openchamberVersion: z.string(),
  installDirectory: z.string().nullable().optional(),
  downloadedBytes: z.number(),
});

const CHROOT_VERIFY_STATUSES = [
  'ready',
  'root_denied',
  'busybox_missing',
  'rootfs_not_ready',
  'shared_storage_unavailable',
  'workspace_unavailable',
  'proc_mount_failed',
  'dev_mount_failed',
  'storage_mount_failed',
  'sdcard_mount_failed',
  'workspace_mount_failed',
  'timeout',
  'failed',
] as const;

const chrootVerifyResultSchema = z.object({
  status: z.enum(CHROOT_VERIFY_STATUSES),
  exitCode: z.number(),
  output: z.string(),
});

export type RootProbeStatus = (typeof ROOT_PROBE_STATUSES)[number];
export type RootProbeResult = z.infer<typeof rootProbeResultSchema>;
export type RootInspection = z.infer<typeof rootInspectionSchema>;
export type RootfsInstallStatus = (typeof ROOTFS_INSTALL_STATUSES)[number];
export type RootfsInstallResult = z.infer<typeof rootfsInstallResultSchema>;
export type RuntimeProvisionStatus = (typeof RUNTIME_PROVISION_STATUSES)[number];
export type RuntimeProvisionResult = z.infer<typeof runtimeProvisionResultSchema>;
export type ChrootVerifyStatus = (typeof CHROOT_VERIFY_STATUSES)[number];
export type ChrootVerifyResult = z.infer<typeof chrootVerifyResultSchema>;

interface LocalLinuxRuntimePlugin {
  inspectRoot(): Promise<unknown>;
  requestRootCapabilities(): Promise<unknown>;
  installUbuntuRootfs(): Promise<unknown>;
  verifyUbuntuRootfs(): Promise<unknown>;
  provisionUbuntuRuntime(): Promise<unknown>;
}

const LocalLinuxRuntime = registerPlugin<LocalLinuxRuntimePlugin>('LocalLinuxRuntime');

const pluginAvailable = (): boolean => (
  getClientPlatform() === 'android' && Capacitor.isPluginAvailable('LocalLinuxRuntime')
);

export const parseRootProbeResult = (value: unknown): RootProbeResult | null => {
  const parsed = rootProbeResultSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
};

export const parseRootInspection = (value: unknown): RootInspection | null => {
  const parsed = rootInspectionSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
};

export const parseRootfsInstallResult = (value: unknown): RootfsInstallResult | null => {
  const parsed = rootfsInstallResultSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
};

export const parseChrootVerifyResult = (value: unknown): ChrootVerifyResult | null => {
  const parsed = chrootVerifyResultSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
};

export const parseRuntimeProvisionResult = (value: unknown): RuntimeProvisionResult | null => {
  const parsed = runtimeProvisionResultSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
};

/** Checks for a su executable without invoking it or showing a Root permission prompt. */
export const inspectLocalLinuxRoot = async (): Promise<RootInspection> => {
  if (!pluginAvailable()) return { suAvailable: false, status: 'su_unavailable' };
  try {
    const result = parseRootInspection(await LocalLinuxRuntime.inspectRoot());
    return result ?? { suAvailable: false, status: 'su_unavailable' };
  } catch {
    return { suAvailable: false, status: 'su_unavailable' };
  }
};

/**
 * Starts the su capability probe. Call this only in response to an explicit user action;
 * the Root manager may display its authorization dialog.
 */
export const requestLocalLinuxRootCapabilities = async (): Promise<RootProbeResult> => {
  if (!pluginAvailable()) {
    return {
      status: 'su_unavailable',
      rootGranted: false,
      busyboxPath: null,
      mountNamespaceSupported: false,
      exitCode: -1,
      applets: [],
      missingApplets: [],
    };
  }
  try {
    const result = parseRootProbeResult(await LocalLinuxRuntime.requestRootCapabilities());
    return result ?? {
      status: 'error',
      rootGranted: false,
      busyboxPath: null,
      mountNamespaceSupported: false,
      exitCode: -1,
      applets: [],
      missingApplets: [],
    };
  } catch {
    return {
      status: 'error',
      rootGranted: false,
      busyboxPath: null,
      mountNamespaceSupported: false,
      exitCode: -1,
      applets: [],
      missingApplets: [],
    };
  }
};

/**
 * Downloads and installs the pinned Ubuntu 24.04 ARM64 rootfs. Call only after the user
 * explicitly requested Root and the capability probe returned a usable BusyBox.
 */
export const installLocalUbuntuRootfs = async (): Promise<RootfsInstallResult> => {
  const fallback: RootfsInstallResult = {
    status: 'install_failed',
    version: '24.04.5',
    rootfsPath: null,
    downloadedBytes: 0,
  };
  if (!pluginAvailable()) {
    return { ...fallback, status: 'su_unavailable' };
  }
  try {
    return parseRootfsInstallResult(
      await LocalLinuxRuntime.installUbuntuRootfs(),
    ) ?? fallback;
  } catch {
    return fallback;
  }
};

/** Executes a non-interactive smoke check inside Ubuntu and verifies phone storage mounts. */
export const verifyLocalUbuntuRootfs = async (): Promise<ChrootVerifyResult> => {
  const fallback: ChrootVerifyResult = { status: 'failed', exitCode: -1, output: '' };
  if (!pluginAvailable()) return fallback;
  try {
    return parseChrootVerifyResult(await LocalLinuxRuntime.verifyUbuntuRootfs()) ?? fallback;
  } catch {
    return fallback;
  }
};

/** Installs Node, Bun and the published OpenChamber server inside Ubuntu after RootFS setup. */
export const provisionLocalUbuntuRuntime = async (): Promise<RuntimeProvisionResult> => {
  const fallback: RuntimeProvisionResult = {
    status: 'install_failed',
    nodeVersion: '26.15.1',
    bunVersion: '1.4.5',
    openchamberVersion: '2.11.0',
    installDirectory: null,
    downloadedBytes: 0,
  };
  if (!pluginAvailable()) return { ...fallback, status: 'su_unavailable' };
  try {
    return parseRuntimeProvisionResult(
      await LocalLinuxRuntime.provisionUbuntuRuntime(),
    ) ?? fallback;
  } catch {
    return fallback;
  }
};
