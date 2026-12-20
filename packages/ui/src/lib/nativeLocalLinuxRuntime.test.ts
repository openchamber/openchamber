import { describe, expect, test } from 'bun:test';

import { parseRootInspection, parseRootProbeResult } from './nativeLocalLinuxRuntime';

describe('nativeLocalLinuxRuntime', () => {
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
