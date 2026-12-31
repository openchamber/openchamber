import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { binding } from '../../native.js';
import { webPackagePaths } from '../web-package-paths.js';
import { SpaceError } from './errors.js';
import { requiredFailureProperty as field } from './failure.js';
import { hasProperties } from '../shared/object-guards.js';
import { FILLER_PROGRAM, type ToolsFile } from './tools-filler.js';
import type * as Tools from '../../../contracts/lib/spaces/tools.js';
export type { ToolsSource } from '../../../contracts/lib/spaces/tools.js';

export const TOOLS_STAGING_PATH = '/tmp/openchamber-fill';
const digest = (content: string | Buffer) => createHash('sha256').update(content).digest('hex');
const identity = new WeakSet<Tools.ToolsSource>();
const version = binding<<T>(value: T, name: string, error: typeof SpaceError) => T>('isolated.toolsVersion');
const source = binding<{
  (archives: { name: string; sha256: string }[], cli: unknown, revision: string, error: typeof SpaceError,
    files: ReturnType<typeof Tools.createPackedToolsSource>['files']): ReturnType<typeof Tools.createPackedToolsSource>;
  (web: unknown, cli: unknown, revision: string, error: typeof SpaceError, files: ToolsFile[]): ReturnType<typeof Tools.createRegistryToolsSource>;
}>('isolated.toolsSource');
const cliVersion = (value: unknown) => version(value, 'OpenCode', SpaceError);
const webVersion = (value: unknown) => version(value, '@openchamber/web', SpaceError);
function bundledClientVersion(path: string) {
  try {
    const manifest: unknown = JSON.parse(readFileSync(join(dirname(path), 'build/node_modules/@opencode/client/package.json'), 'utf8'));
    return hasProperties(manifest) ? manifest.version : undefined;
  } catch { return undefined; }
}
export function readHostToolVersions(path = webPackagePaths.packageJson) {
  let manifest: unknown;
  try { manifest = JSON.parse(readFileSync(path, 'utf8')); }
  catch (error) { throw new SpaceError('tools_versions_unreadable',
    `Could not read the package.json of the OpenChamber server: ${field(error, 'message')}`); }
  if (manifest == null) throw new TypeError(`Cannot read properties of ${manifest} (reading 'version')`);
  let client = hasProperties(manifest) && hasProperties(manifest.dependencies) ? manifest.dependencies['@opencode/client'] : undefined;
  // The published package carries its client under build instead of declaring it.
  if (client === undefined) client = bundledClientVersion(path);
  return {
    webVersion: webVersion(hasProperties(manifest) ? manifest.version : undefined),
    openCodeVersion: cliVersion(client),
  };
}
export const createRegistryToolsSource: typeof Tools.createRegistryToolsSource = options => {
  const value = source(webVersion(options.webVersion), cliVersion(options.openCodeVersion), options.revision ?? '', SpaceError, []);
  identity.add(value);
  return value;
};
export const createPackedToolsSource: typeof Tools.createPackedToolsSource = options => {
  function archive(path: string, kind: string) {
    try { return { name: `openchamber-${kind}.tgz`, bytes: readFileSync(path) }; }
    catch (error) { throw new SpaceError('tools_tarball_unreadable',
      `Could not read the packed ${kind} package at ${path}: ${field(error, 'message')}`); }
  }
  const files = [archive(options.webTarballPath, 'web'), archive(options.sdkTarballPath, 'sdk')];
  const hashes = files.map(({ name, bytes }) => ({ name, sha256: digest(bytes) }));
  const value = source(hashes, cliVersion(options.openCodeVersion), options.revision ?? '', SpaceError, files);
  identity.add(value);
  return value;
};
export const requireToolsSource: typeof Tools.requireToolsSource = value => {
  if (!identity.has(value)) throw new SpaceError('invalid_tools_source',
    'The Docker place needs a tools source from createRegistryToolsSource or createPackedToolsSource');
  return value;
};
export const toolsContentKey: typeof Tools.toolsContentKey = (value, image) =>
  digest(JSON.stringify({ source: requireToolsSource(value).canonical, image, filler: digest(FILLER_PROGRAM) })).slice(0, 16);
