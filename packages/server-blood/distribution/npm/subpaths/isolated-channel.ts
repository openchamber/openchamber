import { setTimeout as pause } from 'node:timers/promises';
import { binding } from './native.js';
import type { SpaceExec } from './lib/spaces/command-contracts.js';
import { SpaceError, spaceErrorProperty } from './lib/spaces/errors.js';
import { requiredFailureProperty as field } from './lib/spaces/failure.js';
import { buildCurlArgs, buildCurlConfig, EXEC_FAILED_CODES, EXEC_INTERRUPTED_CODES, isFromCurl, parseResponse, tail } from './lib/spaces/exec-http.js';
import { GATEKEEPER_CONTROL_HOST, GATEKEEPER_CONTROL_PORT, SPACE_SERVER_HOST, SPACE_SERVER_PORT } from './lib/spaces/layout.js';
import type { SpaceServerRequest } from './lib/spaces/space-server.js';

const ready = binding<(status: number, body: string, control: boolean) => boolean>('isolated.ready');

export function execChannel(exec: SpaceExec, control: boolean, wait: (ms: number) => Promise<void> = pause, now = Date.now) {
  const prefix = control ? 'gatekeeper' : 'space_server';
  const name = control ? 'The gatekeeper of the space' : 'The server inside the space';
  const endpoint = control ? `${GATEKEEPER_CONTROL_HOST}:${GATEKEEPER_CONTROL_PORT}` : `${SPACE_SERVER_HOST}:${SPACE_SERVER_PORT}`;
  const unreadable = (why: string) => new SpaceError(`${prefix}_answer_unreadable`,
    `${control ? 'The network filter of the space' : name} ${why}`);
  const request = async (id: string, { method = 'GET', path, body = null, headers = {}, timeoutSeconds = 20 }: SpaceServerRequest) => {
    const config = buildCurlConfig({ method, url: `http://${endpoint}${path}`, headers, body });
    let response;
    try {
      response = await exec(id, buildCurlArgs(timeoutSeconds), { stdin: `${config}\n`, timeoutMs: (timeoutSeconds + 10) * 1000 });
    } catch (error) {
      const code = field(error, 'code');
      if (code === 'command_output_too_large') throw unreadable('answered with more data than the host accepts');
      if (!EXEC_INTERRUPTED_CODES.some(value => value === code)) throw error;
      const target = control ? 'network filter' : 'server inside the space';
      throw new SpaceError(`${prefix}_unreachable`, `The request to the ${target} did not finish in time: ${field(error, 'message')}`,
        { curlExitCode: null, execFailed: false });
    }
    const { code, stderr, stdout } = response;
    if (code !== 0) throw new SpaceError(`${prefix}_unreachable`,
      `${name} did not answer: ${tail(stderr) || `curl exit code ${code}`}`,
      { curlExitCode: code, execFailed: EXEC_FAILED_CODES.includes(code) && !isFromCurl(stderr) });
    return parseResponse(stdout, unreadable);
  };
  const waitUntilReady = async (id: string) => {
    const start = now();
    const timeout = control ? 60000 : 120000;
    let last = 'no answer yet';
    for (let attempts = 0; attempts < 1000 && now() - start < timeout; attempts++) {
      try {
        const { status, body } = await request(id, { path: '/health', timeoutSeconds: 3 });
        if (ready(status, body, control)) return;
        last = control ? `the control channel answered ${status}` : 'the answer does not report OpenCode ready';
      } catch (error) {
        const code = field(error, 'code');
        if (code !== `${prefix}_answer_unreadable` &&
            (code !== `${prefix}_unreachable` || spaceErrorProperty(field(error, 'details'), 'execFailed') === true)) throw error;
        last = String(field(error, 'message'));
      }
      await wait(control ? 250 : 500);
    }
    const hint = control ? 'its container.' : 'the space container, and check that the space has enough memory.';
    throw new SpaceError(`${prefix}_not_ready`,
      `${name} did not become ready within ${Math.round((now() - start) / 1000)} seconds (${last}). Look at the output of ${hint}`);
  };
  return { request, waitUntilReady, unreadable };
}
