import { describe, expect, it } from 'vitest';

import {
  CRISPASR_VERSION,
  crispRuntimeKey,
  getCrispRuntimeAsset,
  getCrispRuntimeDir,
  getCrispRuntimeExecutable,
} from './crisp-runtime.js';

describe('CrispASR runtime catalog', () => {
  it('pins an archive for every supported desktop target', () => {
    for (const [platform, arch] of [
      ['win32', 'x64'],
      ['linux', 'x64'],
      ['linux', 'arm64'],
      ['darwin', 'x64'],
      ['darwin', 'arm64'],
    ]) {
      const asset = getCrispRuntimeAsset(platform, arch);
      expect(asset, `${platform}-${arch}`).toBeDefined();
      expect(asset.url).toContain(`v${CRISPASR_VERSION}`);
      expect(asset.sha256).toMatch(/^[a-f0-9]{64}$/);
      expect(asset.bytes).toBeGreaterThan(0);
    }
  });

  it('has no archive for an unsupported target', () => {
    expect(getCrispRuntimeAsset('freebsd', 'x64')).toBeNull();
  });

  it('names the executable and directory for the platform', () => {
    expect(getCrispRuntimeExecutable('/models', 'win32', 'x64')).toMatch(/crispasr\.exe$/);
    expect(getCrispRuntimeExecutable('/models', 'linux', 'x64')).toMatch(/crispasr$/);
    expect(getCrispRuntimeDir('/models', 'linux', 'arm64')).toContain(crispRuntimeKey('linux', 'arm64'));
  });
});
