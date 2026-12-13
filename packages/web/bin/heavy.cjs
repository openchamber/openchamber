const { existsSync, accessSync, constants } = require('node:fs');
const { join, delimiter, resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { spawn } = require('node:child_process');
const { constants: osConstants } = require('node:os');

async function main(args) {
  const loader = join(__dirname, '../scripts/register-server-sources.mjs');
  if (existsSync(loader)) await import(pathToFileURL(loader).href);
  const { openHeavyRuns } = await import('../server/lib/heavy-runs/queue.js');
  const [action, label, separator, ...command] = args;
  const status = action === 'status' && (args.length === 1 || (args.length === 2 && ['--json', '--quiet'].includes(label)));
  const limit = action === 'limit' && args.length <= 2 && (!label || label === 'auto' || /^[1-9]\d?$/.test(label));
  const wait = action === 'wait' && args.length === 2;
  const run = (action === 'run' || action === 'claim') && separator === '--' && command.length > 0;
  if (!status && !limit && (!(run || wait) || !label?.trim() || label.length > 120 || /[\x00-\x1f\x7f]/.test(label))) {
    throw new Error('Usage: openchamber-heavy status [--json] | limit [1-99|auto] | wait LABEL | run LABEL -- COMMAND [ARGS] | claim TICKET -- COMMAND [ARGS]');
  }
  const queue = openHeavyRuns();
  try {
    if (limit) {
      console.log(label ? queue.setCapacity(label === 'auto' ? null : Number(label)) : queue.capacity());
      return;
    }
    if (status) {
      const rows = queue.list();
      if (label === '--json') console.log(JSON.stringify(rows));
      else console.log(rows.map(row => `#${row.id} ${row.state}  ${row.label}  ${row.session || `pid ${row.pid}`}`).join('\n') || 'No heavy runs.');
      return;
    }
    let ticket;
    if (action === 'claim') {
      if (!queue.claim(label)) throw new Error('Reservation expired or belongs to another session.');
      ticket = label;
    } else {
      ticket = await queue.acquire(label, wait, line => console.error(line));
    }
    if (wait) {
      console.log(`Slot ready. Start within 2 minutes: openchamber-heavy claim ${ticket} -- COMMAND [ARGS]`);
      return;
    }
    try {
      const [file, ...argv] = command;
      const env = { ...process.env, OPENCHAMBER_HEAVY_RUN_TICKET: ticket };
      if (process.versions.electron) delete env.ELECTRON_RUN_AS_NODE;
      if (process.platform !== 'win32' && process.execve) {
        const candidates = file.includes('/') ? [resolve(file)] : (env.PATH || '').split(delimiter).map(dir => resolve(dir, file));
        const executable = candidates.find(name => { try { accessSync(name, constants.X_OK); return true; } catch { return false; } });
        if (!executable) throw new Error(`Executable not found: ${file}`);
        process.execve(executable, command, env);
      }
      const child = spawn(file, argv, { env, stdio: 'inherit', windowsHide: Boolean(process.versions.electron) });
      if (child.pid) queue.transfer(ticket, child.pid);
      const stop = () => child.kill();
      process.once('SIGTERM', stop);
      process.once('SIGINT', stop);
      process.exitCode = await new Promise((done, fail) => {
        child.once('error', fail);
        child.once('exit', (code, signal) => done(code ?? 128 + (osConstants.signals[signal] ?? 1)));
      });
    } finally { queue.release(ticket); }
  } finally { queue.close(); }
}

main(process.argv.slice(2)).catch(error => {
  if (process.argv.includes('--json')) console.log(JSON.stringify({ error: error.message }));
  else console.error(error.message);
  process.exitCode = 1;
});
