import { spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export function launchGitSsh(entry: string) {
  if (!process.argv[1]) return;
  try {
    if (realpathSync(process.argv[1]) !== fileURLToPath(entry)) return;
  } catch {
    return;
  }
  const { OPENCHAMBER_GIT_SSH_KEY: key, OPENCHAMBER_GIT_SSH_EXECUTABLE: executable,
    OPENCHAMBER_GIT_SSH_PASSPHRASE: interactive } = process.env;
  if (!key || /[\0\r\n]/.test(key)) process.exit(1);
  const policy = [
    'IdentitiesOnly=yes', 'IdentityAgent=none', interactive ? 'BatchMode=no' : 'BatchMode=yes',
    'PasswordAuthentication=no', 'PreferredAuthentications=publickey', 'StrictHostKeyChecking=yes',
  ];
  const ssh = spawn(executable || 'ssh', [
    '-F', 'none', '-o', 'IdentityFile=none', '-i', key,
    ...policy.flatMap(option => ['-o', option]), ...process.argv.slice(2),
  ], { stdio: 'inherit', shell: false, windowsHide: true });

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      try { ssh.kill(signal); } catch { void 0; }
    });
  }
  ssh.once('error', () => process.exit(1));
  ssh.once('close', (code, signal) => {
    if (!signal) process.exit(code ?? 1);
    process.removeAllListeners(signal);
    process.kill(process.pid, signal);
  });
}
