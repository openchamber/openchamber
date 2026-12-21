import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { createSettingsHelpers } from '../../settings/settings-helpers.js';
import { createSettingsNormalizationRuntime } from '../../settings/settings-normalization-runtime.js';
import { createSettingsRuntime } from '../../settings/settings-runtime.js';
import { normalizeOptionalPath, normalizeTunnelMode, normalizeTunnelProvider } from '../../tunnels/types.js';
import { libraryAdapterTests } from '../test-support/library-tests.js';
import { createSkillCatalogsAdapter } from './skill-catalogs.js';

libraryAdapterTests('skill-catalogs', 'fixture-catalog', (dataDir) => {
  const file = path.join(dataDir, 'settings.json');
  const normalizers = createSettingsNormalizationRuntime({
    os, path, processLike: process,
    tunnelBootstrapTtlDefaultMs: 120_000, tunnelBootstrapTtlMinMs: 10_000, tunnelBootstrapTtlMaxMs: 180_000,
    tunnelSessionTtlDefaultMs: 120_000, tunnelSessionTtlMinMs: 10_000, tunnelSessionTtlMaxMs: 180_000,
  });
  const helpers = createSettingsHelpers({ ...normalizers, normalizeOptionalPath, normalizeTunnelMode, normalizeTunnelProvider });
  const settingsRuntime = createSettingsRuntime({
    fsPromises: fs, path, crypto, SETTINGS_FILE_PATH: file,
    ...normalizers, ...helpers,
    resolveDirectoryCandidate: (value) => value,
    syncManagedRemoteTunnelConfigWithPresets: async () => {},
    upsertManagedRemoteTunnelToken: async () => {},
  });
  return {
    adapter: createSkillCatalogsAdapter({ dataDir, settingsRuntime }),
    write: async (label) => {
      await settingsRuntime.updateSettingsFromDisk((current) => ({
        ...current, skillCatalogs: [{ id: 'fixture-catalog', label, source: 'example/library', subpath: ' team ', gitIdentityId: `${path.basename(dataDir)}-local-identity` }],
      }));
    },
    remove: async () => { await settingsRuntime.updateSettingsFromDisk((current) => ({ ...current, skillCatalogs: [] })); },
    failRead: () => fs.writeFile(file, '{broken'),
  };
});
