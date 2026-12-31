import { binding } from '../../native.js';

type Options = { execPath?: string; versions?: Record<string, string | undefined> };
const quote = binding<(arg: string) => string>('git.quote');
export function helperShellCommand(scriptPath: string, args: string[] = [],
  { execPath = process.execPath, versions = process.versions }: Options = {}) {
  const command = [execPath, scriptPath, ...args].map(arg => quote(String(arg))).join(' ');
  return versions?.electron ? `ELECTRON_RUN_AS_NODE=1 ${command}` : command;
}
export function helperSpawnEnv(base: NodeJS.ProcessEnv = process.env, { versions = process.versions }: Options = {}) {
  return versions?.electron ? { ...base, ELECTRON_RUN_AS_NODE: '1' } : { ...base };
}
