import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const HELPER_TIMEOUT_MS = 2000;
export const NO_WINDOW_BLUR = Object.freeze({ supported: false, active: false });

export const linuxTransparencyPreference = (userDataDir) => {
  const enabledFile = path.join(userDataDir, 'window-transparency-enabled');
  return {
    read: () => fs.existsSync(enabledFile),
    turnOff: () => fs.rmSync(enabledFile, { force: true }),
    write: async (enabled) => {
      if (enabled) await fs.promises.writeFile(enabledFile, '');
      else await fs.promises.rm(enabledFile, { force: true });
    },
  };
};

export const resolveWindowBlurHelper = ({ packaged, resourcesPath, mainDirectory }) => path.join(
  packaged ? resourcesPath : path.join(mainDirectory, 'resources'),
  'window-blur',
  'openchamber-window-blur',
);

const openHelperLog = (logFile) => {
  if (!logFile) return null;
  try {
    fs.mkdirSync(path.dirname(logFile), { recursive: true });
    return fs.openSync(logFile, 'a');
  } catch {
    return null;
  }
};

const askHelper = (helper, mode, { env, timeoutMs, logFile }) => new Promise((resolve) => {
  const logDescriptor = openHelperLog(logFile);
  const child = spawn(helper, [mode], { env, stdio: ['pipe', 'pipe', logDescriptor ?? 'inherit'] });
  if (logDescriptor !== null) fs.closeSync(logDescriptor);
  let output = '';
  const finish = (result) => {
    clearTimeout(timer);
    child.stdout.destroy();
    if (!('line' in result)) child.kill('SIGKILL');
    child.stdin.unref();
    child.unref();
    resolve({ child, ...result });
  };
  const timer = setTimeout(() => finish({ failure: `no answer within ${timeoutMs} ms` }), timeoutMs);
  child.stdin.on('error', () => {});
  child.once('error', (error) => finish({ failure: error.message }));
  child.once('close', (code, signal) => finish({ failure: signal ?? `exit code ${code}`, declined: code === 1 }));
  child.stdout.setEncoding('utf8').on('data', (chunk) => {
    output += chunk;
    const end = output.indexOf('\n');
    if (end > 0) finish({ line: output.slice(0, end) });
  });
});

const hasEnded = (child) => child.exitCode !== null || child.signalCode !== null;

export const connectWindowBlur = async ({ helper, enabled, env = process.env, timeoutMs = HELPER_TIMEOUT_MS, logFile, report = () => {} }) => {
  const display = env.WAYLAND_DISPLAY;
  const solid = (supported) => ({ supported, active: false, restore: () => {} });
  if (!display) return solid(false);

  const launched = await askHelper(helper, enabled ? 'serve' : 'probe', { env, timeoutMs, logFile });
  if (!launched.line) {
    if (!launched.declined) report('error', 'the helper did not start', { reason: launched.failure });
    else if (enabled) report('warn', 'the helper found no window blur here; windows stay solid', {});
    return solid(false);
  }
  if (!enabled) return solid(true);

  const carried = await askHelper(helper, 'probe', { env: { ...env, WAYLAND_DISPLAY: launched.line }, timeoutMs, logFile });
  if (!carried.line || hasEnded(launched.child)) {
    launched.child.kill('SIGKILL');
    report('error', 'the helper started but does not carry a connection; windows stay solid', { reason: carried.failure ?? 'it stopped' });
    return solid(true);
  }
  launched.child.once('exit', (code, signal) => report('error', 'the helper stopped, and the app closes with it', { code, signal }));
  env.WAYLAND_DISPLAY = launched.line;
  return { supported: true, active: true, restore: () => { env.WAYLAND_DISPLAY = display; } };
};
