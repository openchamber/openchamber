import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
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
  'bundled_asset_missing',
  'bundled_asset_invalid',
  'timeout',
  'install_failed',
] as const;

const rootfsInstallResultSchema = z.object({
  status: z.enum(ROOTFS_INSTALL_STATUSES),
  version: z.string(),
  rootfsPath: z.string().nullable().optional(),
  downloadedBytes: z.number(),
  error: z.string().nullable().optional(),
});

const LOCAL_SERVER_STATES = ['preparing', 'starting', 'running', 'unhealthy', 'stopping', 'stopped', 'failed'] as const;

const runtimeProgressSchema = z.object({
  phase: z.string().min(1),
  artifact: z.string().default(''),
  downloadedBytes: z.number(),
  totalBytes: z.number(),
  bytesPerSecond: z.number(),
});

const localServerResultSchema = z.object({
  status: z.enum(['running', 'root_capability_not_verified', 'runtime_not_ready', 'phone_storage_permission_required', 'local_password_unavailable', 'service_start_failed', 'failed', 'cancelled', 'start_timeout']),
  url: z.string().nullable().optional(),
  password: z.string().nullable().optional(),
  port: z.number().optional(),
  error: z.string().nullable().optional(),
});

const localServerStatusSchema = z.object({
  status: z.enum(LOCAL_SERVER_STATES),
  error: z.string().nullable().optional(),
  url: z.string(),
  port: z.number(),
});

const PHONE_STORAGE_STATUSES = [
  'granted',
  'all_files_access_required',
  'legacy_storage_permission_required',
  'scoped_storage_limited',
  'unavailable',
] as const;

const phoneStorageAccessSchema = z.object({
  status: z.enum(PHONE_STORAGE_STATUSES),
  granted: z.boolean(),
  storagePath: z.string(),
});

const PHONE_STORAGE_REQUEST_STATUSES = [
  'settings_opened',
  'permission_prompted',
  'granted',
  'settings_unavailable',
  'scoped_storage_limited',
  'unavailable',
] as const;

const phoneStorageRequestSchema = z.object({
  status: z.enum(PHONE_STORAGE_REQUEST_STATUSES),
});

const RUNTIME_PROVISION_STATUSES = [
  'installed',
  'already_ready',
  'unsupported_abi',
  'rootfs_not_ready',
  'app_identity_unavailable',
  'dns_unavailable',
  'shared_storage_permission_required',
  'insufficient_storage',
  'su_unavailable',
  'root_denied',
  'busybox_missing',
  'download_failed',
  'checksum_failed',
  'apt_failed',
  'npm_failed',
  'offline_bundle_required',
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
  diagnosticLocation: z.string().nullable().optional(),
  diagnosticExportError: z.string().nullable().optional(),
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
export type LocalServerStartResult = z.infer<typeof localServerResultSchema>;
export type LocalServerState = (typeof LOCAL_SERVER_STATES)[number];
export type LocalServerStatus = z.infer<typeof localServerStatusSchema>;
export type PhoneStorageAccess = z.infer<typeof phoneStorageAccessSchema>;
export type PhoneStorageRequestStatus = (typeof PHONE_STORAGE_REQUEST_STATUSES)[number];
export type RuntimeProvisionStatus = (typeof RUNTIME_PROVISION_STATUSES)[number];
export type RuntimeProvisionResult = z.infer<typeof runtimeProvisionResultSchema>;
export type ChrootVerifyStatus = (typeof CHROOT_VERIFY_STATUSES)[number];
export type ChrootVerifyResult = z.infer<typeof chrootVerifyResultSchema>;

export type LocalLinuxRuntimeProgress = z.infer<typeof runtimeProgressSchema>;
export type LocalLinuxRuntimeProgressSubscription = Pick<PluginListenerHandle, 'remove'>;

export const parseLocalLinuxRuntimeProgress = (value: unknown): LocalLinuxRuntimeProgress | null => {
  const parsed = runtimeProgressSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
};

export type LocalLinuxRuntimeDiagnosticRequest = {
  component: string;
  status: string;
  exitCode?: number;
  timedOut?: boolean;
  output?: string;
};

interface LocalLinuxRuntimePlugin {
  inspectRoot(): Promise<unknown>;
  requestRootCapabilities(): Promise<unknown>;
  installUbuntuRootfs(): Promise<unknown>;
  verifyUbuntuRootfs(): Promise<unknown>;
  provisionUbuntuRuntime(): Promise<unknown>;
  exportFailureDiagnostics(request: LocalLinuxRuntimeDiagnosticRequest): Promise<unknown>;
  addListener(
    eventName: 'runtimeProgress',
    listenerFunc: (event: unknown) => void,
  ): Promise<PluginListenerHandle>;
  inspectPhoneStorageAccess(): Promise<unknown>;
  requestPhoneStorageAccess(): Promise<unknown>;
  startLocalServer(): Promise<unknown>;
  getLocalServerStatus(): Promise<unknown>;
  stopLocalServer(): Promise<unknown>;
  beginLocalSetup(): Promise<unknown>;
  stopLocalSetup(): Promise<unknown>;
}

const LocalLinuxRuntime = registerPlugin<LocalLinuxRuntimePlugin>('LocalLinuxRuntime');

const pluginAvailable = (): boolean => (
  getClientPlatform() === 'android' && Capacitor.isPluginAvailable('LocalLinuxRuntime')
);

/** True only when the native Android runtime plugin is registered in this app. */
export const isLocalLinuxRuntimeAvailable = (): boolean => pluginAvailable();

/** Subscribes to native progress events emitted while the bundled offline runtime is validated and extracted. */
export const listenForLocalLinuxRuntimeProgress = async (
  listener: (progress: LocalLinuxRuntimeProgress) => void,
): Promise<LocalLinuxRuntimeProgressSubscription | null> => {
  if (!pluginAvailable()) return null;
  try {
    return await LocalLinuxRuntime.addListener('runtimeProgress', (event) => {
      const parsed = parseLocalLinuxRuntimeProgress(event);
      if (parsed) listener(parsed);
    });
  } catch {
    return null;
  }
};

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

export const parsePhoneStorageAccess = (value: unknown): PhoneStorageAccess | null => {
  const parsed = phoneStorageAccessSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
};

export const parsePhoneStorageRequest = (value: unknown): { status: PhoneStorageRequestStatus } | null => {
  const parsed = phoneStorageRequestSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
};

export const parseLocalServerStartResult = (value: unknown): LocalServerStartResult | null => {
  const parsed = localServerResultSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
};

export const parseLocalServerStatus = (value: unknown): LocalServerStatus | null => {
  const parsed = localServerStatusSchema.safeParse(value);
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
 * Installs the APK-embedded Ubuntu 24.04 ARM64 rootfs without network access. Call only after the user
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

/** Verifies the Node, Bun and OpenChamber server runtime preinstalled in the APK-embedded RootFS. */
export const exportLocalLinuxRuntimeDiagnostics = async (
  request: LocalLinuxRuntimeDiagnosticRequest,
): Promise<{ location: string | null; error: string | null }> => {
  if (!pluginAvailable()) return { location: null, error: 'native_plugin_unavailable' };
  try {
    const value = await LocalLinuxRuntime.exportFailureDiagnostics(request) as {
      location?: unknown;
      error?: unknown;
    } | null;
    return {
      location: typeof value?.location === 'string' && value.location.length > 0
        ? value.location
        : null,
      error: typeof value?.error === 'string' && value.error.length > 0
        ? value.error
        : null,
    };
  } catch (failure) {
    return {
      location: null,
      error: failure instanceof Error ? failure.message : 'diagnostic_export_failed',
    };
  }
};

/** Verifies the Node, Bun and OpenChamber runtime preinstalled in the bundled Ubuntu image. */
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

/** Checks actual Android shared-storage permission; this does not request access. */
export const inspectLocalPhoneStorageAccess = async (): Promise<PhoneStorageAccess> => {
  const fallback: PhoneStorageAccess = {
    status: 'unavailable',
    granted: false,
    storagePath: '/storage/emulated/0',
  };
  if (!pluginAvailable()) return fallback;
  try {
    return parsePhoneStorageAccess(await LocalLinuxRuntime.inspectPhoneStorageAccess()) ?? fallback;
  } catch {
    return fallback;
  }
};

/** Opens Android's explicit permission surface after a user action. */
export const requestLocalPhoneStorageAccess = async (): Promise<PhoneStorageRequestStatus> => {
  if (!pluginAvailable()) return 'unavailable';
  try {
    return parsePhoneStorageRequest(await LocalLinuxRuntime.requestPhoneStorageAccess())?.status ?? 'unavailable';
  } catch {
    return 'unavailable';
  }
};

/** Starts the local loopback server in the Ubuntu Root Chroot and obtains its login password. */
export const startLocalUbuntuServer = async (): Promise<LocalServerStartResult> => {
  const fallback: LocalServerStartResult = {
    status: 'service_start_failed',
    url: null,
    password: null,
    port: 43821,
    error: null,
  };
  if (!pluginAvailable()) return fallback;
  try {
    return parseLocalServerStartResult(await LocalLinuxRuntime.startLocalServer()) ?? fallback;
  } catch {
    return fallback;
  }
};

/** Reads the Android foreground service state without starting Root or changing lifecycle. */
export const getLocalUbuntuServerStatus = async (): Promise<LocalServerStatus | null> => {
  if (!pluginAvailable()) return null;
  try {
    return parseLocalServerStatus(await LocalLinuxRuntime.getLocalServerStatus());
  } catch {
    return null;
  }
};

/** Stops the local foreground service and its Chroot process. */
export const stopLocalUbuntuServer = async (): Promise<boolean> => {
  if (!pluginAvailable()) return false;
  try {
    const value = await LocalLinuxRuntime.stopLocalServer() as { status?: unknown };
    return value?.status === 'stopping';
  } catch {
    return false;
  }
};

/** Starts the foreground service while the embedded runtime is copied and extracted. */
export const beginLocalUbuntuSetup = async (): Promise<boolean> => {
  if (!pluginAvailable()) return false;
  try {
    const value = await LocalLinuxRuntime.beginLocalSetup() as { status?: unknown };
    return value?.status === 'preparing';
  } catch {
    return false;
  }
};

/** Releases the setup foreground service if initialization did not reach the running server state. */
export const stopLocalUbuntuSetup = async (): Promise<boolean> => {
  if (!pluginAvailable()) return false;
  try {
    const value = await LocalLinuxRuntime.stopLocalSetup() as { status?: unknown };
    return value?.status === 'stopping';
  } catch {
    return false;
  }
};

export type LocalUbuntuSetupStage =
  | 'checking_root'
  | 'checking_storage'
  | 'requesting_storage'
  | 'installing_ubuntu'
  | 'verifying_chroot'
  | 'installing_runtime'
  | 'starting_server';

export type LocalUbuntuRuntimeSetupDependencies = {
  inspectServer: typeof getLocalUbuntuServerStatus;
  beginSetup: typeof beginLocalUbuntuSetup;
  stopSetup: typeof stopLocalUbuntuSetup;
  inspectRoot: typeof inspectLocalLinuxRoot;
  requestRoot: typeof requestLocalLinuxRootCapabilities;
  inspectStorage: typeof inspectLocalPhoneStorageAccess;
  requestStorage: typeof requestLocalPhoneStorageAccess;
  installRootfs: typeof installLocalUbuntuRootfs;
  verifyChroot: typeof verifyLocalUbuntuRootfs;
  provisionRuntime: typeof provisionLocalUbuntuRuntime;
  startServer: typeof startLocalUbuntuServer;
  exportDiagnostics: typeof exportLocalLinuxRuntimeDiagnostics;
};

/**
 * Runs the first-use setup in strict order. This must only be called from a user gesture:
 * requestRoot may show a Root manager prompt and requestStorage may open Android Settings.
 * If Settings must be visited, setup pauses and the user presses the action again after granting.
 */
const hasPrivateDiagnosticsReference = (message: string) =>
  message.includes('; diagnostics saved privately: app-private/runtime-diagnostics/')
  || message.includes(' (logs: app-private/runtime-diagnostics/');

export const prepareAndStartLocalUbuntuServer = async (
  overrides: Partial<LocalUbuntuRuntimeSetupDependencies> = {},
  onStage?: (stage: LocalUbuntuSetupStage) => void,
): Promise<LocalServerStartResult> => {
  const fallback: LocalServerStartResult = {
    status: 'failed',
    url: null,
    password: null,
    port: 43821,
    error: 'local_runtime_unavailable',
  };
  // Injected dependencies are used by unit tests; the production path requires the native Android plugin.
  if (!pluginAvailable() && Object.keys(overrides).length === 0) return fallback;

  const dependencies: LocalUbuntuRuntimeSetupDependencies = {
    inspectServer: getLocalUbuntuServerStatus,
    beginSetup: beginLocalUbuntuSetup,
    stopSetup: stopLocalUbuntuSetup,
    inspectRoot: inspectLocalLinuxRoot,
    requestRoot: requestLocalLinuxRootCapabilities,
    inspectStorage: inspectLocalPhoneStorageAccess,
    requestStorage: requestLocalPhoneStorageAccess,
    installRootfs: installLocalUbuntuRootfs,
    verifyChroot: verifyLocalUbuntuRootfs,
    provisionRuntime: provisionLocalUbuntuRuntime,
    startServer: startLocalUbuntuServer,
    exportDiagnostics: exportLocalLinuxRuntimeDiagnostics,
    ...overrides,
  };

  const failWithDiagnostics = async (
    error: string,
    component: string,
    status: string,
    exitCode?: number,
    output?: string,
  ): Promise<LocalServerStartResult> => {
    const diagnostics = await dependencies.exportDiagnostics({
      component,
      status,
      exitCode,
      output,
    });
    const suffix = diagnostics.location
      ? '; diagnostics saved privately: ' + diagnostics.location
      : diagnostics.error
        ? '; log export failed: ' + diagnostics.error
        : '';
    return { ...fallback, error: error + suffix };
  };

  let setupServiceStarted = false;
  let serverReachedRunning = false;
  try {
    const existingServer = await dependencies.inspectServer();
    if (existingServer?.status === 'running') {
      onStage?.('starting_server');
      const reused = await dependencies.startServer();
      serverReachedRunning = reused.status === 'running';
      if (!serverReachedRunning) {
        const error = reused.error || 'local_server:' + reused.status;
        if (hasPrivateDiagnosticsReference(error)) return reused;
        const diagnostics = await dependencies.exportDiagnostics({
          component: 'local_server',
          status: reused.status,
          output: error,
        });
        const suffix = diagnostics.location
          ? '; diagnostics saved privately: ' + diagnostics.location
          : diagnostics.error
            ? '; log export failed: ' + diagnostics.error
            : '';
        return { ...reused, error: error + suffix };
      }
      return reused;
    }

    setupServiceStarted = await dependencies.beginSetup();
    if (!setupServiceStarted) {
      return failWithDiagnostics(
        'setup_foreground_service_unavailable',
        'setup_service',
        'start_failed',
      );
    }
    onStage?.('checking_root');
    const rootInspection = await dependencies.inspectRoot();
    if (!rootInspection.suAvailable) {
      return failWithDiagnostics(
        rootInspection.status,
        'root_inspection',
        rootInspection.status,
      );
    }

    const root = await dependencies.requestRoot();
    if (root.status !== 'ready' || !root.rootGranted || !root.busyboxPath) {
      const missing = root.missingApplets.length > 0
        ? ':' + root.missingApplets.join(',')
        : '';
      return failWithDiagnostics(
        'root_probe:' + root.status + missing,
        'root_probe',
        root.status,
        root.exitCode,
      );
    }

    onStage?.('checking_storage');
    const storage = await dependencies.inspectStorage();
    if (!storage.granted) {
      onStage?.('requesting_storage');
      const requestStatus = await dependencies.requestStorage();
      return {
        ...fallback,
        status: 'phone_storage_permission_required',
        error: storage.status === 'scoped_storage_limited'
          ? 'android_10_unsupported'
          : requestStatus === 'settings_opened' || requestStatus === 'permission_prompted'
            ? 'grant_phone_storage_and_tap_again'
            : storage.status + ':' + requestStatus,
      };
    }

    onStage?.('installing_ubuntu');
    const rootfs = await dependencies.installRootfs();
    if (rootfs.status !== 'installed' && rootfs.status !== 'already_ready') {
      return failWithDiagnostics(
        'ubuntu_rootfs:' + rootfs.status,
        'ubuntu_rootfs',
        rootfs.status,
        undefined,
        rootfs.error ?? undefined,
      );
    }

    onStage?.('verifying_chroot');
    const chroot = await dependencies.verifyChroot();
    if (chroot.status !== 'ready') {
      return failWithDiagnostics(
        'ubuntu_chroot:' + chroot.status,
        'chroot_verification',
        chroot.status,
        chroot.exitCode,
        chroot.output,
      );
    }

    onStage?.('installing_runtime');
    const runtime = await dependencies.provisionRuntime();
    if (runtime.status !== 'installed' && runtime.status !== 'already_ready') {
      if (runtime.diagnosticLocation) {
        return { ...fallback, error: 'runtime_provision:' + runtime.status + '; diagnostics saved privately: ' + runtime.diagnosticLocation };
      }
      if (runtime.diagnosticExportError) {
        return {
          ...fallback,
          error: 'runtime_provision:' + runtime.status + '; log export failed: ' + runtime.diagnosticExportError,
        };
      }
      return failWithDiagnostics(
        'runtime_provision:' + runtime.status,
        'runtime_provision',
        runtime.status,
      );
    }

    onStage?.('starting_server');
    const started = await dependencies.startServer();
    serverReachedRunning = started.status === 'running';
    if (!serverReachedRunning) {
      const error = started.error || 'local_server:' + started.status;
      if (hasPrivateDiagnosticsReference(error)) return started;
      const diagnostics = await dependencies.exportDiagnostics({
        component: 'local_server',
        status: started.status,
        output: error,
      });
      const suffix = diagnostics.location
        ? '; diagnostics saved privately: ' + diagnostics.location
        : diagnostics.error
          ? '; log export failed: ' + diagnostics.error
          : '';
      return { ...started, error: error + suffix };
    }
    return started;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'local_runtime_setup_failed';
    return failWithDiagnostics(message, 'setup_exception', 'exception', undefined, message);
  } finally {
    if (setupServiceStarted && !serverReachedRunning) await dependencies.stopSetup();
  }
};
