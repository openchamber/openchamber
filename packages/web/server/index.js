import * as nodeModule from 'node:module';
import { existsSync, readFileSync } from 'node:fs';

if (!import.meta.url.includes('.asar/')) nodeModule.setSourceMapsSupport?.(true, { nodeModules: true });

const sourceLoader = new URL('../scripts/register-server-sources.mjs', import.meta.url);
if (!process.versions.bun && existsSync(sourceLoader)) await import(sourceLoader.href);

if (!process.versions.bun && !process.versions.electron && !existsSync(sourceLoader)) {
  const [{ enableServerCompileCache }, { webPackagePaths }] = await Promise.all([import('./lib/compile-cache.js'), import('./lib/web-package-paths.js')]);
  enableServerCompileCache({ version: JSON.parse(readFileSync(webPackagePaths.packageJson, 'utf8')).version });
}

const { widenThreadPool } = await import('./lib/directory-reachability/thread-pool.js');
widenThreadPool();

const runtime = await import('./runtime.js');

export const {
  gracefulShutdown,
  setupProxy,
  restartOpenCode,
  startWebUiServer,
  parseArgs,
} = runtime;
