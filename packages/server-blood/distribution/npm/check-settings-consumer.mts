import type { Application } from '@openchamber/web/server/lib/shared/http-contracts.js';
import fsPromises from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createSettingsHelpers, HIDDEN_MODELS_MAX, isMessageSearchEnabled, type SanitizedSettings, type SettingsDocument } from '@openchamber/web/server/lib/settings/settings-helpers.js';
import { createSettingsNormalizationRuntime, type SettingsProject } from '@openchamber/web/server/lib/settings/settings-normalization-runtime.js';
import { createSettingsRuntime, readPersistedLocale, type SettingsReadOptions, type SettingsWriteOptions } from '@openchamber/web/server/lib/settings/settings-runtime.js';
import { createExclusiveSettingsSave } from '@openchamber/web/server/lib/settings/settings-exclusive-save.js';
import { createExternalSettingsReconciler, createRuntimeSettingsApplier, type SettingsChangeHandlers } from '@openchamber/web/server/lib/settings/settings-reconciliation.js';
import { customProviderIcon, customProviderLogosSchema, sanitizeCustomProviderIcons } from '@openchamber/web/server/lib/settings/provider-appearance-settings.js';
import { registerModelVisibility } from '@openchamber/web/server/lib/settings/model-visibility.js';
import { normalizeOptionalPath, normalizeTunnelMode, normalizeTunnelProvider } from '@openchamber/web/server/lib/tunnels/types.js';
import { createFsSearchRuntime } from '@openchamber/web/server/lib/fs/search.js';
import { registerAppearanceRoutes } from '@openchamber/web/server/lib/appearance/routes.js';
import { injectSvgRootColor, INERT_IMAGE_CSP, registerProjectIconRoutes } from '@openchamber/web/server/lib/appearance/project-icon-routes.js';
import { PROVIDER_LOGO_MIMES, registerProviderLogoRoutes, themedLogoSvg, type ProviderLogo } from '@openchamber/web/server/lib/appearance/provider-logo-routes.js';
import { registerProviderIcons } from '@openchamber/web/server/lib/appearance/provider-icon-routes.js';
import { registerPwaManifestRoute, type PwaManifestDependencies } from '@openchamber/web/server/lib/appearance/pwa-manifest-routes.js';
import { createThemeCatalog, registerThemeCatalogRoutes, type CatalogTheme } from '@openchamber/web/server/lib/appearance/theme-catalog.js';
import { registerThemeRoutes } from '@openchamber/web/server/lib/appearance/theme-routes.js';
import { createThemeRuntime } from '@openchamber/web/server/lib/appearance/theme-runtime.js';

const normalization = createSettingsNormalizationRuntime({
  os, path, processLike: process, tunnelBootstrapTtlDefaultMs: 1, tunnelBootstrapTtlMinMs: 1, tunnelBootstrapTtlMaxMs: 2,
  tunnelSessionTtlDefaultMs: 1, tunnelSessionTtlMinMs: 1, tunnelSessionTtlMaxMs: 2,
});
const helpers = createSettingsHelpers({ ...normalization, normalizeOptionalPath, normalizeTunnelMode, normalizeTunnelProvider });
const handlers: SettingsChangeHandlers = { onProjectsChanged: async () => {} };
const runtime = createSettingsRuntime({
  ...normalization, ...helpers, ...handlers, fsPromises, path, crypto, SETTINGS_FILE_PATH: '/profile/settings.json',
  resolveDirectoryCandidate: value => value, syncManagedRemoteTunnelConfigWithPresets: async () => {}, upsertManagedRemoteTunnelToken: async () => {},
});
const options: SettingsReadOptions = { surface: 'mobile', client: 'phone' };
const write: SettingsWriteOptions = { changedKeys: new Set(['uiFont']) };
const clean: SanitizedSettings = helpers.sanitizeSettingsUpdate({ uiFont: 'Inter' });
const home: string = normalization.normalizeDirectoryPath('~');
const count: number = normalization.normalizeDirectoryPath(5);
const projects: SettingsProject[] | undefined = normalization.sanitizeProjects([]);
const logo: ProviderLogo = { mime: PROVIDER_LOGO_MIMES[0] ?? '', updatedAt: 1 };
declare const app: Application;
declare const manifest: PwaManifestDependencies;
declare const reconciler: Parameters<typeof createExternalSettingsReconciler>[0];
declare const logger: Pick<Console, 'warn'>;

export async function run(): Promise<CatalogTheme[]> {

  const saved = await runtime.persistSettings({ uiFont: 'Inter' }, options);
  const scope: 'session' | 'global' = saved.inputHistoryScope;
  await runtime.writeSettingsToDisk({}, write);
  const dependencies = { ...runtime, ...normalization, fsPromises, path, crypto, openchamberDataDir: '/profile', createFsSearchRuntime, resolveGitBinaryForSpawn: () => 'git' };
  registerAppearanceRoutes(app, dependencies);
  registerProjectIconRoutes(app, dependencies);
  registerProviderLogoRoutes(app, dependencies);
  registerProviderIcons(app, runtime);
  registerModelVisibility(app, runtime);
  registerPwaManifestRoute(app, manifest);
  registerThemeRoutes(app, createThemeRuntime({ fsPromises, path, themesDir: '/themes', maxThemeJsonBytes: 1, logger }));
  const catalog = createThemeCatalog({ fetchImpl: fetch });
  registerThemeCatalogRoutes(app, catalog);
  const exclusive = createExclusiveSettingsSave(reconciler);
  await exclusive.exclusiveSave(async attempt => attempt.toFixed());
  const locale: string | undefined = await readPersistedLocale(runtime);
  console.log(scope, locale, clean, home, count, projects, logo, INERT_IMAGE_CSP, injectSvgRootColor('<svg/>', '#fff'), themedLogoSvg(Buffer.from(''), 'dark'),
    HIDDEN_MODELS_MAX, isMessageSearchEnabled(null), createRuntimeSettingsApplier, customProviderIcon.parse('ai'), customProviderLogosSchema, sanitizeCustomProviderIcons({} satisfies SettingsDocument));
  return catalog.readPackage({ namespace: 'a', name: 'b', version: '1.0.0' });
}
