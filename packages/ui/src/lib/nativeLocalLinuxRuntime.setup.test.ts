import { describe, expect, test } from 'bun:test';

import {
  prepareAndStartLocalUbuntuServer,
  type LocalUbuntuRuntimeSetupDependencies,
} from './nativeLocalLinuxRuntime';

const readyProbe = {
  status: 'ready' as const,
  rootGranted: true,
  busyboxPath: '/data/adb/ksu/bin/busybox',
  mountNamespaceSupported: true,
  exitCode: 0,
  applets: ['ash', 'unshare', 'mount', 'umount', 'chroot', 'mkdir', 'rm', 'mv', 'chmod', 'tar', 'gzip', 'sha256sum'],
  missingApplets: [],
};

const readyStorage = {
  status: 'granted' as const,
  granted: true,
  storagePath: '/storage/emulated/0',
};

const readyInstall = {
  status: 'already_ready' as const,
  version: '24.04.5',
  rootfsPath: '/data/user/0/app/files/local-linux/rootfs',
  downloadedBytes: 0,
};

const readyVerify = { status: 'ready' as const, exitCode: 0, output: 'OPENCHAMBER_CHROOT_OK' };

const readyProvision = {
  status: 'already_ready' as const,
  nodeVersion: '26.15.1',
  bunVersion: '1.4.5',
  openchamberVersion: '2.11.0',
  installDirectory: '/opt/openchamber',
  downloadedBytes: 0,
};

const readyServer = {
  status: 'running' as const,
  url: 'http://127.0.0.1:43821',
  password: 'OC-test-local-password',
  port: 43821,
  error: null,
};

const createDependencies = () => {
  const calls: string[] = [];
  return {
    calls,
    deps: {
      inspectServer: async () => { calls.push('inspectServer'); return null; },
      beginSetup: async () => { calls.push('beginSetup'); return true; },
      stopSetup: async () => { calls.push('stopSetup'); return true; },
      inspectRoot: async () => { calls.push('inspectRoot'); return { suAvailable: true, status: 'not_requested' as const }; },
      requestRoot: async () => { calls.push('requestRoot'); return readyProbe; },
      inspectStorage: async () => { calls.push('inspectStorage'); return readyStorage; },
      requestStorage: async () => { calls.push('requestStorage'); return 'settings_opened' as const; },
      installRootfs: async () => { calls.push('installRootfs'); return readyInstall; },
      verifyChroot: async () => { calls.push('verifyChroot'); return readyVerify; },
      provisionRuntime: async () => { calls.push('provisionRuntime'); return readyProvision; },
      startServer: async () => { calls.push('startServer'); return readyServer; },
      exportDiagnostics: async () => ({ location: null, error: null }),
    } as LocalUbuntuRuntimeSetupDependencies,
  };
};

describe('prepareAndStartLocalUbuntuServer', () => {
  test('runs every setup stage in order and starts the local server only after verification', async () => {
    const { calls, deps } = createDependencies();
    const result = await prepareAndStartLocalUbuntuServer(deps);

    expect(result).toMatchObject({
      status: 'running',
      url: 'http://127.0.0.1:43821',
      password: 'OC-test-local-password',
    });
    expect(calls).toEqual([
      'inspectServer',
      'beginSetup',
      'inspectRoot',
      'requestRoot',
      'inspectStorage',
      'installRootfs',
      'verifyChroot',
      'provisionRuntime',
      'startServer',
    ]);
  });

  test('publishes an ordered setup stage for the onboarding progress indicator', async () => {
    const { deps } = createDependencies();
    const stages: string[] = [];

    await prepareAndStartLocalUbuntuServer(deps, (stage) => stages.push(stage));

    expect(stages).toEqual([
      'checking_root',
      'checking_storage',
      'installing_ubuntu',
      'verifying_chroot',
      'installing_runtime',
      'starting_server',
    ]);
  });

  test('does not export a second diagnostic archive for a native failure that already references a private archive', async () => {
    const { calls, deps } = createDependencies();
    deps.inspectServer = async () => {
      calls.push('inspectServer');
      return {
        status: 'running' as const,
        error: null,
        url: 'http://127.0.0.1:43821',
        port: 43821,
      };
    };
    deps.startServer = async () => {
      calls.push('startServer');
      return {
        status: 'failed',
        url: null,
        password: null,
        port: 43821,
        error: 'server_start_timeout (logs: app-private/runtime-diagnostics/already-exported.zip)',
      };
    };
    deps.exportDiagnostics = async () => {
      calls.push('exportDiagnostics');
      return { location: 'app-private/runtime-diagnostics/duplicate.zip', error: null };
    };

    const result = await prepareAndStartLocalUbuntuServer(deps);
    expect(result.status).toBe('failed');
    expect(result.error).toContain('already-exported.zip');
    expect(calls).toEqual(['inspectServer', 'startServer']);
  });

  test('reuses an already running local server without probing or reinstalling RootFS', async () => {
    const { calls, deps } = createDependencies();
    deps.inspectServer = async () => {
      calls.push('inspectServer');
      return {
        status: 'running' as const,
        error: null,
        url: 'http://127.0.0.1:43821',
        port: 43821,
      };
    };

    const result = await prepareAndStartLocalUbuntuServer(deps);
    expect(result.status).toBe('running');
    expect(calls).toEqual(['inspectServer', 'startServer']);
  });

  test('starts the foreground setup service before any Root probe', async () => {
    const { calls, deps } = createDependencies();
    await prepareAndStartLocalUbuntuServer(deps);
    expect(calls).toEqual(['inspectServer', 'beginSetup', 'inspectRoot', 'requestRoot', 'inspectStorage', 'installRootfs', 'verifyChroot', 'provisionRuntime', 'startServer']);
    expect(calls[calls.length - 1]).toBe('startServer');
    expect(calls).not.toContain('stopSetup');
  });

  test('does not continue setup when the foreground service cannot start', async () => {
    const { calls, deps } = createDependencies();
    deps.beginSetup = async () => { calls.push('beginSetup'); return false; };
    const result = await prepareAndStartLocalUbuntuServer(deps);
    expect(result.status).toBe('failed');
    expect(result.error).toBe('setup_foreground_service_unavailable');
    expect(calls).toEqual(['inspectServer', 'beginSetup']);
  });
  test('does not request Root when su is not available', async () => {
    const { calls, deps } = createDependencies();
    deps.inspectRoot = async () => {
      calls.push('inspectRoot');
      return { suAvailable: false, status: 'su_unavailable' as const };
    };

    const result = await prepareAndStartLocalUbuntuServer(deps);
    expect(result.status).toBe('failed');
    expect(result.error).toBe('su_unavailable');
    expect(calls).toEqual(['inspectServer', 'beginSetup', 'inspectRoot', 'stopSetup']);
  });

  test('does not install Ubuntu when Root capability checks fail', async () => {
    const { calls, deps } = createDependencies();
    deps.requestRoot = async () => {
      calls.push('requestRoot');
      return { ...readyProbe, status: 'mount_unavailable' as const, mountNamespaceSupported: true };
    };

    const result = await prepareAndStartLocalUbuntuServer(deps);
    expect(result.status).toBe('failed');
    expect(result.error).toBe('root_probe:mount_unavailable');
    expect(calls).toEqual(['inspectServer', 'beginSetup', 'inspectRoot', 'requestRoot', 'stopSetup']);
  });

  test('opens Android storage settings and pauses initialization until permission is granted', async () => {
    const { calls, deps } = createDependencies();
    deps.inspectStorage = async () => {
      calls.push('inspectStorage');
      return { status: 'all_files_access_required' as const, granted: false, storagePath: '/storage/emulated/0' };
    };
    deps.requestStorage = async () => {
      calls.push('requestStorage');
      return 'settings_opened' as const;
    };

    const result = await prepareAndStartLocalUbuntuServer(deps);
    expect(result.status).toBe('phone_storage_permission_required');
    expect(result.error).toBe('grant_phone_storage_and_tap_again');
    expect(calls).toEqual(['inspectServer', 'beginSetup', 'inspectRoot', 'requestRoot', 'inspectStorage', 'requestStorage', 'stopSetup']);
  });

  test('does not provision or start when the phone storage grant is still missing', async () => {
    const { calls, deps } = createDependencies();
    deps.inspectStorage = async () => {
      calls.push('inspectStorage');
      return { status: 'scoped_storage_limited' as const, granted: false, storagePath: '/storage/emulated/0' };
    };

    const result = await prepareAndStartLocalUbuntuServer(deps);
    expect(result.status).toBe('phone_storage_permission_required');
    expect(result.error).toBe('android_10_unsupported');
    expect(calls).toEqual(['inspectServer', 'beginSetup', 'inspectRoot', 'requestRoot', 'inspectStorage', 'requestStorage', 'stopSetup']);
  });


  test('includes the Ubuntu rootfs download error in the diagnostic bundle', async () => {
    const { deps, calls } = createDependencies();
    deps.installRootfs = async () => ({
      ...readyInstall,
      status: 'download_failed' as const,
      error: 'HTTP 503: service unavailable',
    });
    deps.exportDiagnostics = async ({ component, status, output }) => {
      calls.push(`exportDiagnostics:${component}:${status}:${output}`);
      return {
        location: 'app-private/runtime-diagnostics/ubuntu-download.zip',
        error: null,
      };
    };

    const result = await prepareAndStartLocalUbuntuServer(deps);
    expect(result.status).toBe('failed');
    expect(result.error).toBe('ubuntu_rootfs:download_failed; diagnostics saved privately: app-private/runtime-diagnostics/ubuntu-download.zip');
    expect(calls).toContain('exportDiagnostics:ubuntu_rootfs:download_failed:HTTP 503: service unavailable');
  });

  test('stops before provisioning when the Chroot storage mount check fails', async () => {
    const { calls, deps } = createDependencies();
    deps.verifyChroot = async () => {
      calls.push('verifyChroot');
      return { status: 'storage_mount_failed' as const, exitCode: 84, output: '' };
    };

    const result = await prepareAndStartLocalUbuntuServer(deps);
    expect(result.status).toBe('failed');
    expect(result.error).toBe('ubuntu_chroot:storage_mount_failed');
    expect(calls).toEqual([
      'inspectServer', 'beginSetup', 'inspectRoot', 'requestRoot', 'inspectStorage', 'installRootfs', 'verifyChroot', 'stopSetup',
    ]);
  });

  test('includes the automatically exported diagnostics location when runtime provisioning fails', async () => {
    const { deps } = createDependencies();
    deps.provisionRuntime = async () => ({
      ...readyProvision,
      status: 'apt_failed' as const,
      diagnosticLocation: 'app-private/runtime-diagnostics/openchamber-runtime-diagnostics-20261221-130000-000.zip',
    });

    const result = await prepareAndStartLocalUbuntuServer(deps);
    expect(result.status).toBe('failed');
    expect(result.error).toBe(
      'runtime_provision:apt_failed; diagnostics saved privately: app-private/runtime-diagnostics/openchamber-runtime-diagnostics-20261221-130000-000.zip',
    );
  });


  test('reports why the native diagnostic ZIP could not be created', async () => {
    const { deps } = createDependencies();
    deps.provisionRuntime = async () => ({
      ...readyProvision,
      status: 'apt_failed' as const,
      diagnosticExportError: 'private_archive_failed: Permission denied',
    });

    const result = await prepareAndStartLocalUbuntuServer(deps);
    expect(result.status).toBe('failed');
    expect(result.error).toBe(
      'runtime_provision:apt_failed; log export failed: private_archive_failed: Permission denied',
    );
  });

  test('exports a diagnostic bundle when Chroot verification fails', async () => {
    const { deps, calls } = createDependencies();
    deps.verifyChroot = async () => ({
      status: 'storage_mount_failed' as const,
      exitCode: 84,
      output: 'mount: permission denied',
    });
    deps.exportDiagnostics = async ({ component, status, exitCode, output }) => {
      calls.push(`exportDiagnostics:${component}:${status}:${exitCode}:${output}`);
      return {
        location: 'app-private/runtime-diagnostics/openchamber-runtime-diagnostics-chroot.zip',
        error: null,
      };
    };

    const result = await prepareAndStartLocalUbuntuServer(deps);
    expect(result.status).toBe('failed');
    expect(result.error).toBe(
      'ubuntu_chroot:storage_mount_failed; diagnostics saved privately: app-private/runtime-diagnostics/openchamber-runtime-diagnostics-chroot.zip',
    );
    expect(calls).toContain(
      'exportDiagnostics:chroot_verification:storage_mount_failed:84:mount: permission denied',
    );
  });

  test('does not start the server when Node/Bun/OpenChamber provisioning fails', async () => {
    const { calls, deps } = createDependencies();
    deps.provisionRuntime = async () => {
      calls.push('provisionRuntime');
      return { ...readyProvision, status: 'npm_failed' as const };
    };

    const result = await prepareAndStartLocalUbuntuServer(deps);
    expect(result.status).toBe('failed');
    expect(result.error).toBe('runtime_provision:npm_failed');
    expect(calls[calls.length - 1]).toBe('stopSetup');
    expect(calls).not.toContain('startServer');
  });
});
