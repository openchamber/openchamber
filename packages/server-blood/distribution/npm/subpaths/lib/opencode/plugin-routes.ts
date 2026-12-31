import fs from 'node:fs';
import os from 'node:os';
import { binding } from '../../native.js';
import { getNpmInfo } from '../npm/npm-registry.js';
import { isHubRequest } from '../upstreams/own-origin.js';
import { isExactSemver, isPortablePluginRef, parseNpmSpec, parsePathSpec, parsedKindForSpec } from './plugin-spec.js';
import type { registerPluginRoutes as Register } from '../../../contracts/lib/opencode/plugin-routes.js';
import type { Request, Response } from '../shared/http-contracts.js';
export type * from '../../../contracts/lib/opencode/plugin-routes.js';

type Dependencies = Parameters<typeof Register>[1];
type Info = Awaited<ReturnType<typeof getNpmInfo>>;
interface Change { message: string; result: ReturnType<Dependencies['setPluginEntryEnabled']> }
interface Row { spec: string; kind: string; parsed?: ReturnType<typeof parseNpmSpec> }
interface Result { kind: string; spec: string }
type Ports = ReturnType<typeof ports>;
type Directory = string | null | undefined;
const run = binding<(api: Ports, action: string, req: Request, res: Response, directory: Directory) => Change | undefined>('core.pluginRoute');
const source = binding<(api: Ports, req: Request, res: Response) => boolean>('core.pluginSource');
const switched = binding<(res: Response, change: Change, restart: boolean) => void>('core.pluginSwitched');
const failure = binding<<E>(action: string, res: Response, error: E) => void>('core.pluginFailure');
const readSpecs = binding<(exact: Request['query'][string], listed: string, decode: (value: string) => string) => string[]>('core.pluginSpecs');
const lookup = binding<(api: Ports, specs: string[]) => { rows: Row[]; names: string[] }>('core.pluginLookup');
const registry = binding<(api: Ports, directory: Directory, rows: Row[], info: Map<string, Info>) => Result[]>('core.pluginRegistry');

function decode(value: string) {
  try { return decodeURIComponent(value); } catch { return value; }
}
function probe(path: string) {
  try { fs.statSync(path); } catch { return 'path-missing'; }
  try { fs.accessSync(path, fs.constants.R_OK); } catch { return 'path-unreadable'; }
  return 'path-ok';
}
function ports(dependencies: Dependencies) {
  const { pluginSwitchStore = null, isPluginSwitchAvailable = () => true, refreshPluginSwitches = async () => ({ updated: true }),
    getNpmInfo: npm = getNpmInfo, parseNpmSpec: parse = parseNpmSpec, parsePathSpec: path = parsePathSpec,
    isExactSemver: exact = isExactSemver, parsedKindForSpec: kind = parsedKindForSpec } = dependencies;
  return { ...dependencies, pluginSwitchStore, isPluginSwitchAvailable, refreshPluginSwitches, getNpmInfo: npm, parseNpmSpec: parse,
    parsePathSpec: path, isExactSemver: exact, parsedKindForSpec: kind, isHubRequest, isPortablePluginRef, homedir: () => os.homedir(), probe };
}

export const registerPluginRoutes: typeof Register = (app, dependencies) => {
  const api = ports(dependencies);
  const { resolveOptionalProjectDirectory: resolveDirectory, refreshPluginSwitches: refresh } = api;
  async function finish(res: Response, change: Change) {
    let restart = true;
    try {
      const outcome = await refresh();
      restart = outcome?.updated === false;
    } catch (error) {
      console.warn('[API] Failed to rewrite the managed OpenCode config for a plugin switch:', error);
    }
    return switched(res, change, restart);
  }
  const handler = (action: string) => async (req: Request, res: Response) => {
    let change;
    try {
      if (action === 'readFile' && source(api, req, res)) return;
      const { directory, error } = await resolveDirectory(req);
      if (error) return res.status(400).json({ error });
      change = run(api, action, req, res, directory || null);
    } catch (error) {
      return failure(action, res, error);
    }
    if (change) return finish(res, change);
  };
  const plugins = '/api/config/plugins';
  const machine = '/api/config/machine-plugins';
  app.get([plugins, machine], handler('list'));
  app.get(`${plugins}/registry`, async (req, res) => {
    try {
      const { directory, error } = await resolveDirectory(req);
      if (error) return res.status(400).json({ error });
      const specs = readSpecs(req.query.spec, (req.query.specs || '').toString(), decode);
      if (specs.length > 100) return res.status(400).json({ error: 'too many specs' });
      const forceRefresh = req.query.refresh === 'true';
      const { rows, names } = lookup(api, specs);
      const { getNpmInfo: read } = api;
      const info = new Map(await Promise.all(names.map(async name => [name, await read(name, { forceRefresh })] as const)));
      return res.json({ results: registry(api, directory, rows, info) });
    } catch (error) {
      return failure('registry', res, error);
    }
  });
  app.get([`${plugins}/entry/:id`, `${machine}/entry/:id`], handler('getEntry'));
  app.post(`${plugins}/entry`, handler('createEntry'));
  app.patch(`${plugins}/entry/:id`, handler('updateEntry'));
  app.delete(`${plugins}/entry/:id`, handler('deleteEntry'));
  app.put(`${plugins}/entry/:id/enabled`, handler('switchEntry'));
  app.put(`${plugins}/file/:id/enabled`, handler('switchFile'));
  app.get([`${plugins}/file/:id`, `${machine}/file/:id`], handler('readFile'));
  app.post(`${plugins}/file`, handler('createFile'));
  app.put(`${plugins}/file/:id`, handler('updateFile'));
  app.delete(`${plugins}/file/:id`, handler('deleteFile'));
};
