import { describe, expect, it } from 'vitest';

import { parseRootInspection, parseRootProbeResult } from './nativeLocalLinuxRuntime';

describe('nativeLocalLinuxRuntime', () => {
  it('parses non-invasive Root availability without implying authorization', () => {
    expect(parseRootInspection({ suAvailable: true, status: 'not_requested' })).toEqual({
      suAvailable: true,
      status: 'not_requested',
    });
  });

  it('rejects an inspection response that confuses su presence with Root approval', () => {
    expect(parseRootInspection({ suAvailable: true, status: 'ready' })).toBeNull();
  });

  it('parses a fully validated Root and BusyBox capability result', () => {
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

  it('rejects malformed capability results instead of treating them as Root-ready', () => {
    expect(parseRootProbeResult({
      status: 'ready',
      rootGranted: true,
      mountNamespaceSupported: true,
      exitCode: 0,
      applets: 'unshare mount chroot',
      missingApplets: [],
    })).toBeNull();
  });

  it('preserves explicit BusyBox and namespace failures', () => {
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
