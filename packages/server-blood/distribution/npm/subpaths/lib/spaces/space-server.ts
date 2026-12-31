import { randomBytes } from 'node:crypto';
import { binding } from '../../native.js';
import { execChannel } from '../../isolated-channel.js';
import { SpaceError } from './errors.js';
import { requiredFailureProperty } from './failure.js';
import { EXEC_INTERRUPTED_CODES, tail } from './exec-http.js';
import * as paths from './layout.js';
import type { SpaceExec } from './command-contracts.js';
import type { IdleStopSetting } from '../../../contracts/lib/spaces/idle-stop.js';
import type { permissionDefaultOf } from './space-permission-default.js';

export interface SpaceServerRequest {
  path: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string | null;
  timeoutSeconds?: number;
}
export const createSpaceToken = () => randomBytes(32).toString('base64url');
const checkedToken = binding<(raw: string) => string | null>('isolated.token');
const directory = paths.SPACE_TOKEN_DIRECTORY;
const plugin = `${paths.IMAGE_ONLY_PATH} mkdir -p "$1/node_modules/@opencode" && ln -sfn "$2" "$1/node_modules/@opencode/plugin"`;

export function createSpaceServerChannel({ exec, wait, now }: {
  exec: SpaceExec; wait?: (milliseconds: number) => Promise<void>; now?: () => number;
}) {
  const { request, waitUntilReady } = execChannel(exec, false, wait, now);
  async function run(id: string, argv: string[], stdin: string, action: string, timeout?: number) {
    const result = await exec(id, argv, timeout ? { stdin, timeoutMs: timeout } : { stdin });
    if (result.code !== 0) throw new SpaceError('space_setup_failed',
      `Could not ${action} inside the space: ${tail(result.stderr) || `exit code ${result.code}`}`);
    return result.stdout;
  }
  function write(id: string, file: string, value: string, item: string) {
    const script = `${paths.IMAGE_ONLY_PATH} umask 077; mkdir -p ${directory} && chmod 700 ${directory} && cat > ${file}.new && mv ${file}.new ${file}`;
    return run(id, [paths.IMAGE_SH, '-c', script], value, `store the ${item}`);
  }
  async function readToken(id: string) {
    const invalid = (why: string) => new SpaceError('space_token_unreadable',
      `The token file of the server inside the space ${why}. Something inside the space changed it.`);
    let raw;
    try { raw = await run(id, [paths.IMAGE_CAT, paths.SPACE_TOKEN_PATH], '', 'read the server token', 10000); }
    catch (error) {
      const code = requiredFailureProperty(error, 'code');
      if (code === 'command_output_too_large') throw invalid('is far too large');
      if (EXEC_INTERRUPTED_CODES.some(value => value === code)) throw invalid('could not be read in time');
      throw error;
    }
    const token = checkedToken(raw);
    if (!token) throw invalid(token === '' ? 'is empty' : 'does not hold a token');
    return token;
  }
  return {
    writeToken: (id: string, token: string) => write(id, paths.SPACE_TOKEN_PATH, token, 'server token'),
    writeIdleStop: (id: string, setting: IdleStopSetting) => write(id, paths.SPACE_IDLE_STOP_PATH, JSON.stringify(setting), 'idle stop setting'),
    writePermissionDefault: (id: string, setting: ReturnType<typeof permissionDefaultOf>) =>
      write(id, paths.SPACE_PERMISSION_DEFAULT_PATH, JSON.stringify(setting), 'default permission mode'),
    writeUserTaskTitle: (id: string, setting: { title: string }) =>
      write(id, paths.SPACE_USER_TASK_TITLE_PATH, JSON.stringify(setting), 'user task title'),
    readToken,
    linkPlugin: (id: string) => run(id, [paths.IMAGE_SH, '-c', plugin, 'sh', paths.spaceWorkPath(id), paths.TOOLS_PLUGIN_PATH], '', 'link the OpenCode plugin'),
    request, waitUntilReady,
  };
}
