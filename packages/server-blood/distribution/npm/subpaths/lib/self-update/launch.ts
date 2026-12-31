import { binding } from '../../native.js';
import { isString } from '../shared/object-guards.js';
import type { JsonValue } from '../shared/json-values.js';
import type { OpenChamberRouteDependencies } from '../../../contracts/lib/self-update/openchamber-routes.js';

type Environment = NodeJS.ProcessEnv;
type StoredOptions = {
  port?: JsonValue; host?: JsonValue; apiOnly?: JsonValue; uiPassword?: JsonValue; launchMode?: JsonValue;
};
type Supervisor = { query: string[]; restart: string };
type Restartable = {
  launchMode: 'foreground' | 'daemon'; systemdServiceUnit: string | null;
  supervisorRestartCommand: string | null; isLaunchdService: boolean;
};
export type LaunchState = Restartable & { storedOptions: StoredOptions; launchdPlistPath: string | null };
export type InstallBlock = 'container' | 'manual-install' | 'service-manager';

const QUERY_LIMIT_MS = 5000;
const LAUNCHD_SERVICE = 'dev.openchamber.web';
const supervisorOf = binding<(env: Environment) => Supervisor | null>('selfUpdate.supervisor');
const launchMode = binding<(stored: StoredOptions, recorded: boolean, env: Environment) => Restartable['launchMode']>('selfUpdate.launchMode');
const blockOf = binding<(container: boolean, launch: Restartable | null) => InstallBlock | null>('selfUpdate.block');
export const systemdUnit = binding<(env: Environment) => string | null>('selfUpdate.unit');

const hasOptions = (value: JsonValue): value is StoredOptions => value !== null;

export function createLaunchReader({ fs, os, path, process, server, openchamberDataDir }: OpenChamberRouteDependencies) {
  const isContainer = () =>
    fs.existsSync('/.dockerenv') || Boolean(process.env.CONTAINER) || process.env.container === 'docker';
  const canQueueSystemdUpdate = () => Boolean(process.env.MANAGERPID) || process.getuid?.() === 0;

  async function managesThisProcess(command: string, args: string[]) {
    const { execFile } = await import('child_process');
    const pid = await new Promise<string>(resolve => {
      execFile(command, args, { encoding: 'utf8', env: process.env, timeout: QUERY_LIMIT_MS },
        (error, stdout) => resolve(error ? '' : stdout.trim()));
    });
    return Boolean(process.pid) && pid === String(process.pid);
  }

  async function containerUnit(unit: string | null) {
    if (!unit || !canQueueSystemdUpdate()) return null;
    const flags = process.env.MANAGERPID ? ['--user'] : [];
    return await managesThisProcess('systemctl', [...flags, 'show', '--property=MainPID', '--value', '--', unit]) ? unit : null;
  }

  async function supervisorRestart() {
    const control = process.platform === 'win32' ? null : supervisorOf(process.env);
    return control && await managesThisProcess('supervisorctl', control.query) ? control.restart : null;
  }

  async function readStoredOptions(port: number) {
    try {
      const file = path.join(openchamberDataDir, 'run', `openchamber-${port}.json`);
      const stored: JsonValue = JSON.parse(await fs.promises.readFile(file, 'utf8'));
      return { stored, recorded: true };
    } catch {
      return { stored: { port, daemon: true }, recorded: false };
    }
  }

  async function read(): Promise<LaunchState> {
    const address = server.address();
    const { stored, recorded } = await readStoredOptions((address && !isString(address) ? address.port : undefined) || 3000);
    if (!hasOptions(stored)) throw new TypeError("Cannot read properties of null (reading 'launchMode')");
    const mode = launchMode(stored, recorded, process.env);
    const foreground = mode === 'foreground';
    const darwin = process.platform === 'darwin';
    const supervisorRestartCommand = foreground ? await supervisorRestart() : null;
    const unit = foreground && !darwin ? systemdUnit(process.env) : null;
    const systemdServiceUnit = isContainer() ? await containerUnit(unit) : unit;
    const { homedir } = os || await import('os');
    const launchdPlistPath = darwin ? path.join(homedir(), 'Library', 'LaunchAgents', `${LAUNCHD_SERVICE}.plist`) : null;
    const isLaunchdService = foreground && launchdPlistPath !== null
      && process.env.XPC_SERVICE_NAME === LAUNCHD_SERVICE && fs.existsSync(launchdPlistPath);
    return { storedOptions: stored, launchMode: mode, systemdServiceUnit, supervisorRestartCommand, isLaunchdService, launchdPlistPath };
  }

  return { read, canQueueSystemdUpdate, installBlock: (launch: LaunchState | null) => blockOf(isContainer(), launch) };
}
