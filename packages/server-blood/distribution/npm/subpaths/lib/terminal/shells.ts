import { execFile } from 'node:child_process';
import { statSync } from 'node:fs';
import { binding } from '../../native.js';
import type * as Shell from '../../../contracts/lib/terminal/shells.js';

type Options = Shell.TerminalShellResolverOptions;
type Candidate = string | undefined;
const normalize = binding<(value: string | null | undefined, fromPath: boolean) => Shell.TerminalShellPreference | null>('spaces.shellNormalize');
const loginArgs = binding<typeof Shell.getTerminalShellLoginArgs>('spaces.shellLogin');
const launch = binding<(file: string, mode: string, command: string | null, login: boolean, platform: NodeJS.Platform) =>
  ReturnType<typeof Shell.buildTerminalShellLaunch>>('spaces.shellLaunch');
const candidates = binding<(env: NodeJS.ProcessEnv, platform: NodeJS.Platform, path: Options['path'], configured?: string[]) =>
  Candidate[]>('spaces.shellCandidates');
const choice = binding<(id: string, executable: string | null, platform: NodeJS.Platform) => Shell.TerminalShellChoice>('spaces.shellChoice');

export const normalizeTerminalShell: typeof Shell.normalizeTerminalShell = value => normalize(value, false);
export const getTerminalShellLoginArgs: typeof Shell.getTerminalShellLoginArgs =
  (file, platform = process.platform) => loginArgs(file, platform);
export const buildTerminalShellLaunch: typeof Shell.buildTerminalShellLaunch = (file, {
  mode = 'interactive', command = null, loginShell = false, platform = process.platform,
} = {}) => launch(file, mode, command, loginShell, platform);

export const terminalShellLaunches: typeof Shell.terminalShellLaunches = async function* (resolution, loginShell, platform = process.platform) {
  for await (const executable of resolution.executables) {
    yield { executable, loginShell: loginShell && (resolution.id !== 'auto' || !!loginArgs(executable, platform)) };
  }
};

function probe(file: string) {
  return new Promise<boolean>(resolve => {
    execFile(file, ['-NoProfile', '-Command', 'exit 0'], { timeout: 3000, windowsHide: true }, error => resolve(!error));
  });
}

export const createTerminalShellResolver: typeof Shell.createTerminalShellResolver = ({
  fs, path, searchPathFor, isExecutable, probePowerShell = probe, buildAugmentedPath = () => env.PATH || '',
  platform = process.platform, env = process.env,
}) => {
  const windows = platform === 'win32';
  const defaults = () => candidates(env, platform, path);
  async function configured() {
    let rows: string[] = [];
    if (!windows) {
      try { rows = (await fs.promises.readFile('/etc/shells', 'utf8')).split(/\r?\n/); } catch { rows = []; }
    }
    return candidates(env, platform, path, rows);
  }
  async function checkAlias(file: string) {
    if (!/[\\/]WindowsApps[\\/](?:[^\\/]+[\\/])?[^\\/]+$/i.test(file)) return false;
    try { (fs.statSync ?? statSync)(file); } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'EACCES') return probePowerShell(file);
    }
    return false;
  }
  function search() {
    const aliases = new Map<string, Promise<boolean>>();
    const found = new Map<string, Promise<string | null>>();
    function alias(file: string) {
      const key = file.toLowerCase();
      if (!aliases.has(key)) aliases.set(key, checkAlias(file));
      return aliases.get(key);
    }
    async function lookup(name: string) {
      if (windows && /^pwsh(?:\.exe)?$/i.test(name)) {
        for (const dir of buildAugmentedPath().split(';').filter(Boolean)) {
          const hit = searchPathFor(name, dir);
          if (hit && isExecutable(hit)) return hit;
          const file = path.join(dir, 'pwsh.exe');
          if (await alias(file)) return file;
        }
      } else {
        const hit = /[\\/]/.test(name) ? name : searchPathFor(name, buildAugmentedPath());
        if (hit && isExecutable(hit)) return hit;
        if (windows && hit && normalize(hit, true) === 'pwsh' && await alias(hit)) return hit;
      }
      return isExecutable(name) ? name : null;
    }
    return async function* (names: Candidate[]) {
      const seen = new Set<string>();
      for (const name of names) {
        if (!name) continue;
        if (!found.has(name)) found.set(name, lookup(name));
        const file = await found.get(name);
        if (file && !seen.has(file)) {
          seen.add(file);
          yield file;
        }
      }
    };
  }
  async function list() {
    const names = await configured();
    const locate = search();
    let first: string | null = null;
    for await (const file of locate(defaults())) { first = file; break; }
    const choices = new Map([['auto', choice('auto', first, platform)]]);
    for await (const file of locate(names)) {
      const id = normalize(file, true);
      if (id && !choices.has(id)) choices.set(id, choice(id, file, platform));
    }
    return [...choices.values()];
  }
  async function* auto(login: boolean) {
    const names = defaults();
    const preferred = login ? names.filter(name => name && loginArgs(name, platform)) : [];
    yield* search()([...preferred, ...names]);
  }
  const resolve: ReturnType<typeof Shell.createTerminalShellResolver>['resolve'] = async (preference, { loginShell = false } = {}) => {
    const id = normalizeTerminalShell(preference ?? 'auto');
    if (!id) throw new Error('Invalid terminal shell');
    if (id === 'auto') return { id, executables: auto(loginShell) };
    const names = (await configured()).filter(name => name && normalize(name, true) === id);
    for await (const file of search()(names)) {
      if (normalize(file, true) === id) return { id, executables: [file] };
    }
    throw new Error(`Terminal shell "${id}" is not available`);
  };
  return { list, resolve };
};
