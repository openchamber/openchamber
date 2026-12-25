import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const FIRST_RUN_MS = 10 * 60 * 1000;
const INTERVAL_MS = 60 * 60 * 1000;

/** Packs quiet sessions from a low-priority child, so neither its memory nor its work stays in the server. */
export const schedulePacking = (database) => {
  const script = fileURLToPath(new URL('./history-compact.mjs', import.meta.url));
  let child;
  const run = () => {
    if (child) return;
    // The server drops ELECTRON_RUN_AS_NODE from its environment, and Electron's executable needs it to run a script.
    const env = process.versions.electron ? { ...process.env, ELECTRON_RUN_AS_NODE: '1' } : process.env;
    child = spawn(process.execPath, [script, 'pack', database], { stdio: ['ignore', 'ignore', 'pipe'], env, windowsHide: true });
    let failure = '';
    child.stderr.on('data', (chunk) => { failure = `${failure}${chunk}`.slice(-2_000); });
    child.once('error', (error) => { console.error('[history-pack] could not start:', error.message); child = undefined; });
    child.once('exit', (code) => {
      if (code) console.error('[history-pack] failed:', failure.trim());
      child = undefined;
    });
  };
  const first = setTimeout(run, FIRST_RUN_MS);
  const repeat = setInterval(run, INTERVAL_MS);
  first.unref();
  repeat.unref();
  return () => {
    clearTimeout(first);
    clearInterval(repeat);
    child?.kill();
  };
};
