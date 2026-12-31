import { spawn } from 'node:child_process';
import { stat } from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';

const sockets = new Map<string, Promise<string>>();
const launches = new Map<string, Promise<string | null>>();
const absent = new Set<string>();
const socket = async (path: string) => Boolean(path) && stat(path).then(info => info.isSocket(), () => false);

async function gpg(args: string[], env: NodeJS.ProcessEnv) {
  for (const command of ['gpgconf', '/opt/homebrew/bin/gpgconf', '/usr/local/bin/gpgconf']) {
    const answer = await new Promise<string | null | undefined>(resolve => {
      let output = '';
      const child = spawn(command, args, { env, detached: true, stdio: ['ignore', 'pipe', 'ignore'] });
      const deadline = setTimeout(() => {
        if (child.pid) {
          try { process.kill(-child.pid, 'SIGKILL'); } catch { void 0; }
        }
        child.stdout.destroy();
        resolve(undefined);
      }, 5000);
      child.stdout.setEncoding('utf8').on('data', chunk => { output += chunk; });
      child.once('error', () => { clearTimeout(deadline); resolve(null); });
      child.once('close', code => { clearTimeout(deadline); resolve(code === 0 ? output.trim() : null); });
    }).catch(() => null);
    if (answer !== null) return answer;
  }
  return '';
}

export async function resolveSshAuthSock() {
  const inherited = process.env.SSH_AUTH_SOCK?.trim();
  if (inherited) return inherited;
  if (process.platform === 'win32') return null;
  const home = os.homedir();
  const fallback = join(home, '.gnupg', 'S.gpg-agent.ssh');
  if (await socket(fallback)) return fallback;
  const env = { ...process.env };
  const key = [home, env.GNUPGHOME, env.PATH].join('\0');
  function lookup() {
    const current = sockets.get(key);
    if (current) return current;
    const path = gpg(['--list-dirs', 'agent-ssh-socket'], env).then(value => {
      if (value === undefined && sockets.get(key) === path) sockets.delete(key);
      return value ?? '';
    });
    sockets.set(key, path);
    return path;
  }
  const candidate = await lookup();
  if (!candidate) return null;
  if (await socket(candidate)) return candidate;
  const launch = `${key}\0${candidate}`;
  if (absent.has(launch)) return null;
  const running = launches.get(launch);
  if (running) return running;
  const pending = gpg(['--launch', 'gpg-agent'], env).then(async () => {
    sockets.delete(key);
    const path = await lookup();
    if (await socket(path)) return path;
    absent.add(launch);
    return null;
  }).finally(() => launches.delete(launch));
  launches.set(launch, pending);
  return pending;
}
