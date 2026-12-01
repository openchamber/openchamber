import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const gpgconfCandidates = ['gpgconf', '/opt/homebrew/bin/gpgconf', '/usr/local/bin/gpgconf'];
const GPGCONF_TIMEOUT_MS = 5_000;
const gpgAgentLaunchesWithoutSocket = new Set<string>();
const gpgAgentLaunchesInFlight = new Map<string, Promise<string | null>>();

type GpgconfResult = { status: 'ok'; stdout: string } | { status: 'failed' } | { status: 'timed-out' };

const isSocketPath = async (candidate: string) => {
  if (!candidate) {
    return false;
  }
  try {
    const stat = await fs.promises.stat(candidate);
    return stat.isSocket();
  } catch {
    return false;
  }
};

const killProcessGroup = (pid: number | undefined) => {
  if (!pid) {
    return;
  }
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    return;
  }
};

const runGpgconfCandidate = (command: string, args: string[], env: NodeJS.ProcessEnv) => new Promise<GpgconfResult>((resolve) => {
  let settled = false;
  let stdout = '';
  let child: ReturnType<typeof spawn>;
  try {
    child = spawn(command, args, { detached: true, env, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    resolve({ status: 'failed' });
    return;
  }
  const settle = (result: GpgconfResult) => {
    if (settled) {
      return;
    }
    settled = true;
    clearTimeout(deadline);
    resolve(result);
  };
  const deadline = setTimeout(() => {
    killProcessGroup(child.pid);
    child.stdout?.destroy();
    settle({ status: 'timed-out' });
  }, GPGCONF_TIMEOUT_MS);
  child.stdout?.setEncoding('utf8');
  child.stdout?.on('data', (chunk: string) => {
    stdout += chunk;
  });
  child.once('error', () => settle({ status: 'failed' }));
  child.once('close', (code) => settle(code === 0 ? { status: 'ok', stdout } : { status: 'failed' }));
});

const runGpgconfUntilAnswered = async (args: string[], env: NodeJS.ProcessEnv): Promise<{ stdout: string; answered: boolean }> => {
  for (const candidate of gpgconfCandidates) {
    const result = await runGpgconfCandidate(candidate, args, env);
    if (result.status === 'ok') {
      return { stdout: result.stdout, answered: true };
    }
    if (result.status === 'timed-out') {
      return { stdout: '', answered: false };
    }
  }
  return { stdout: '', answered: true };
};

const runGpgconf = async (args: string[], env: NodeJS.ProcessEnv) => (await runGpgconfUntilAnswered(args, env)).stdout;

const listedAgentSockets = new Map<string, Promise<string>>();
type GpgEnvironment = { env: NodeJS.ProcessEnv; key: string };

const currentGpgEnvironment = (): GpgEnvironment => {
  const env = { ...process.env };
  return { env, key: [os.homedir(), env.GNUPGHOME ?? '', env.PATH ?? ''].join('\0') };
};

const listAgentSocket = ({ env, key }: GpgEnvironment) => {
  let listed = listedAgentSockets.get(key);
  if (!listed) {
    const listing = runGpgconfUntilAnswered(['--list-dirs', 'agent-ssh-socket'], env);
    listed = listing.then(({ stdout }) => stdout.trim());
    listedAgentSockets.set(key, listed);
    void listing.then(({ answered }) => {
      if (!answered && listedAgentSockets.get(key) === listed) listedAgentSockets.delete(key);
    });
  }
  return listed;
};

const launchGpgAgent = async (environment: GpgEnvironment, launchKey: string) => {
  await runGpgconf(['--launch', 'gpg-agent'], environment.env);
  listedAgentSockets.delete(environment.key);
  const retried = await listAgentSocket(environment);
  if (retried && await isSocketPath(retried)) {
    return retried;
  }
  gpgAgentLaunchesWithoutSocket.add(launchKey);
  return null;
};

export const resolveSshAuthSock = async () => {
  const existing = (process.env.SSH_AUTH_SOCK || '').trim();
  if (existing) {
    return existing;
  }

  if (process.platform === 'win32') {
    return null;
  }

  const gpgSock = path.join(os.homedir(), '.gnupg', 'S.gpg-agent.ssh');
  if (await isSocketPath(gpgSock)) {
    return gpgSock;
  }

  const environment = currentGpgEnvironment();
  const candidate = await listAgentSocket(environment);
  if (candidate && await isSocketPath(candidate)) {
    return candidate;
  }

  const launchKey = `${environment.key}\0${candidate}`;
  if (!candidate || gpgAgentLaunchesWithoutSocket.has(launchKey)) {
    return null;
  }

  let launch = gpgAgentLaunchesInFlight.get(launchKey);
  if (!launch) {
    launch = launchGpgAgent(environment, launchKey).finally(() => gpgAgentLaunchesInFlight.delete(launchKey));
    gpgAgentLaunchesInFlight.set(launchKey, launch);
  }
  return launch;
};
