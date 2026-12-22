import { describe, expect, test } from 'bun:test';

import {
  parseRootInspection,
  parseRootProbeResult,
  parseRootfsInstallResult,
  parseChrootVerifyResult,
  parseRuntimeProvisionResult,
  parseLocalLinuxRuntimeProgress,
  parsePhoneStorageAccess,
  parsePhoneStorageRequest,
  parseLocalServerStartResult,
  parseLocalServerStatus,
} from './nativeLocalLinuxRuntime';

describe('nativeLocalLinuxRuntime', () => {

  test('parses download progress with byte counters and transfer speed', () => {
    expect(parseLocalLinuxRuntimeProgress({
      phase: 'download_node',
      artifact: 'Node.js 26.15.1',
      downloadedBytes: 12_582_912,
      totalBytes: 100_663_296,
      bytesPerSecond: 1_048_576,
    })).toEqual({
      phase: 'download_node',
      artifact: 'Node.js 26.15.1',
      downloadedBytes: 12_582_912,
      totalBytes: 100_663_296,
      bytesPerSecond: 1_048_576,
    });
  });

  test('accepts indeterminate install stages without inventing a percentage', () => {
    expect(parseLocalLinuxRuntimeProgress({
      phase: 'npm_install',
      artifact: '',
      downloadedBytes: 0,
      totalBytes: -1,
      bytesPerSecond: 0,
    })?.totalBytes).toBe(-1);
  });

  test('rejects malformed native progress events', () => {
    expect(parseLocalLinuxRuntimeProgress({
      phase: 'download_node',
      downloadedBytes: 'half',
      totalBytes: 100,
      bytesPerSecond: 0,
    })).toBeNull();
  });


  test('parses non-invasive Root availability without implying authorization', () => {
    expect(parseRootInspection({ suAvailable: true, status: 'not_requested' })).toEqual({
      suAvailable: true,
      status: 'not_requested',
    });
  });

  test('rejects an inspection response that confuses su presence with Root approval', () => {
    expect(parseRootInspection({ suAvailable: true, status: 'ready' })).toBeNull();
  });

  test('parses a fully validated Root and BusyBox capability result', () => {
    expect(parseRootProbeResult({
      status: 'ready',
      rootGranted: true,
      busyboxPath: '/data/adb/ksu/bin/busybox',
      mountNamespaceSupported: true,
      exitCode: 0,
      applets: ['unshare', 'mount', 'chroot', 'mkdir', 'tar', 'sha256sum', 'sh'],
      missingApplets: [],
    })).toMatchObject({
      status: 'ready',
      rootGranted: true,
      mountNamespaceSupported: true,
      missingApplets: [],
    });
  });

  test('rejects malformed capability results instead of treating them as Root-ready', () => {
    expect(parseRootProbeResult({
      status: 'ready',
      rootGranted: true,
      mountNamespaceSupported: true,
      exitCode: 0,
      applets: 'unshare mount chroot',
      missingApplets: [],
    })).toBeNull();
  });

  test('parses the pinned Ubuntu rootfs install result', () => {
    expect(parseRootfsInstallResult({
      status: 'installed',
      version: '24.04.5',
      rootfsPath: '/data/user/0/com.openchamber.app/files/local-linux/ubuntu-24.04.5/chroot/rootfs',
      downloadedBytes: 29936675,
    })).toMatchObject({
      status: 'installed',
      version: '24.04.5',
      downloadedBytes: 29936675,
    });
  });

  test('rejects unknown rootfs install status instead of claiming success', () => {
    expect(parseRootfsInstallResult({
      status: 'success',
      version: 'latest',
      downloadedBytes: 1,
    })).toBeNull();
  });

  test('parses a successful local server start with a loopback endpoint and password', () => {
    expect(parseLocalServerStartResult({
      status: 'running',
      url: 'http://127.0.0.1:43821',
      password: 'OC-test-local-password',
      port: 43821,
      error: null,
    })).toMatchObject({
      status: 'running',
      url: 'http://127.0.0.1:43821',
      port: 43821,
    });
  });

  test('preserves local server startup failures and never assumes they are running', () => {
    expect(parseLocalServerStartResult({
      status: 'phone_storage_permission_required',
      url: null,
      password: null,
      port: 43821,
      error: null,
    })?.status).toBe('phone_storage_permission_required');
    expect(parseLocalServerStartResult({
      status: 'ok',
      url: 'http://0.0.0.0:43821',
      password: 'x',
      port: 43821,
    })).toBeNull();
  });

  test('parses foreground service status without exposing the UI password', () => {
    expect(parseLocalServerStatus({
      status: 'running',
      error: null,
      url: 'http://127.0.0.1:43821',
      port: 43821,
    })).toMatchObject({ status: 'running', port: 43821 });
    expect(parseLocalServerStatus({
      status: 'failed',
      error: 'server_start_timeout',
      url: 'http://127.0.0.1:43821',
      port: 43821,
    })?.error).toBe('server_start_timeout');
    expect(parseLocalServerStatus({
      status: 'unhealthy',
      error: null,
      url: 'http://127.0.0.1:43821',
      port: 43821,
    })?.status).toBe('unhealthy');
  });

  test('distinguishes all-files access from a mounted storage path', () => {
    expect(parsePhoneStorageAccess({
      status: 'all_files_access_required',
      granted: false,
      storagePath: '/storage/emulated/0',
    })?.status).toBe('all_files_access_required');
    expect(parsePhoneStorageAccess({
      status: 'granted',
      granted: true,
      storagePath: '/storage/emulated/0',
    })?.granted).toBe(true);
  });

  test('parses explicit Android storage permission navigation states', () => {
    expect(parsePhoneStorageRequest({ status: 'settings_opened' })?.status).toBe('settings_opened');
    expect(parsePhoneStorageRequest({ status: 'scoped_storage_limited' })?.status).toBe('scoped_storage_limited');
    expect(parsePhoneStorageRequest({ status: 'granted' })?.status).toBe('granted');
  });

  test('parses a completed Node, Bun and OpenChamber provisioning result', () => {
    expect(parseRuntimeProvisionResult({
      status: 'installed',
      nodeVersion: '26.15.1',
      bunVersion: '1.4.5',
      openchamberVersion: '2.11.0',
      installDirectory: '/opt/openchamber',
      downloadedBytes: 88000000,
    })).toMatchObject({
      status: 'installed',
      nodeVersion: '26.15.1',
      bunVersion: '1.4.5',
      openchamberVersion: '2.11.0',
    });
  });

  test('does not treat incomplete package installation as a ready runtime', () => {
    expect(parseRuntimeProvisionResult({
      status: 'npm_failed',
      nodeVersion: '26.15.1',
      bunVersion: '1.4.5',
      openchamberVersion: '2.11.0',
      downloadedBytes: 88000000,
    })?.status).toBe('npm_failed');
    expect(parseRuntimeProvisionResult({
      status: 'success',
      nodeVersion: 'latest',
      bunVersion: 'latest',
      openchamberVersion: 'latest',
      downloadedBytes: 1,
    })).toBeNull();
  });

  test('parses a successful Ubuntu chroot and phone storage mount check', () => {
    expect(parseChrootVerifyResult({
      status: 'ready',
      exitCode: 0,
      output: 'OPENCHAMBER_CHROOT_OK\\naarch64\\n0\\n/workspace\\n',
    })).toMatchObject({
      status: 'ready',
      exitCode: 0,
    });
  });

  test('keeps phone storage mount failures visible to the caller', () => {
    expect(parseChrootVerifyResult({
      status: 'storage_mount_failed',
      exitCode: 84,
      output: 'OPENCHAMBER_MOUNT_STORAGE_FAILED',
    })?.status).toBe('storage_mount_failed');
  });

  test('rejects an unknown Chroot verification response', () => {
    expect(parseChrootVerifyResult({
      status: 'success',
      exitCode: 0,
      output: '',
    })).toBeNull();
  });

  test('keeps mount syscall failures distinct from namespace failures', () => {
    const result = parseRootProbeResult({
      status: 'mount_unavailable',
      rootGranted: true,
      busyboxPath: '/data/adb/magisk/busybox',
      mountNamespaceSupported: true,
      exitCode: 0,
      applets: ['unshare', 'mount', 'umount', 'chroot', 'mkdir', 'tar', 'sha256sum', 'sh'],
      missingApplets: [],
    });

    expect(result?.status).toBe('mount_unavailable');
    expect(result?.mountNamespaceSupported).toBe(true);
  });

  test('preserves explicit BusyBox and namespace failures', () => {
    expect(parseRootProbeResult({
      status: 'busybox_incomplete',
      rootGranted: true,
      busyboxPath: '/system/xbin/busybox',
      mountNamespaceSupported: false,
      exitCode: 0,
      applets: ['mount', 'chroot'],
      missingApplets: ['unshare', 'tar', 'sha256sum'],
    })?.status).toBe('busybox_incomplete');
  });
});
