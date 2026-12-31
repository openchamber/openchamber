import { binding } from '../../../native.js';
import { hasProperties } from '../../shared/object-guards.js';
import { SpaceError } from '../errors.js';
import type { CommandResult } from '../command-contracts.js';
import { parseInspectOutput, type DockerResourceKind } from './docker-wire.js';
import type * as Engine from '../../../../contracts/lib/spaces/places/docker-engine.js';
export type { DockerEngine, DockerEngineOptions, DockerRemovalFailure } from '../../../../contracts/lib/spaces/places/docker-engine.js';

export const CHANGE_TIMEOUT_MS = 120_000;
export const ROLLBACK_SETTLE_MS = 2_000;
const queryMs = 30_000;
const command = binding<(action: 'inspect' | 'list' | 'remove' | 'stopped', kind: string, values: string[]) =>
  string[]>('spaces.dockerArgs');
const missing = binding<(result: CommandResult, removing: boolean) => boolean>('spaces.dockerMissing');
export const isInterrupted = binding<typeof Engine.isInterrupted>('spaces.dockerInterrupted');
export const entryLabels: typeof Engine.entryLabels = (kind, entry) => kind === 'container' ? entry.Config?.Labels : entry.Labels;
export const entryName: typeof Engine.entryName = entry => String(entry.Name ?? '').replace(/^\//, '');
export const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
export const failureField: typeof Engine.failureField = (error, key) => {
  if (error == null) throw new TypeError(`Cannot read properties of ${error} (reading '${key}')`);
  const boxed: unknown = Object(error);
  return hasProperties(boxed) ? boxed[key] : undefined;
};

export const createDockerEngine: typeof Engine.createDockerEngine = ({
  runCommand, dockerPath, dockerHost = null, connections = null,
}) => {
  const argsFor = (args: string[]) => dockerHost === null ? args : ['--host', dockerHost, ...args];
  const run: Engine.DockerEngine['run'] = async (args, timeoutMs, options = {}, spaceId = null) => {
    if (!connections) return runCommand(dockerPath, argsFor(args), { ...options, timeoutMs });
    const lease = await connections.lease(spaceId);
    let killed = true;
    try {
      const request = { ...options, timeoutMs };
      if (lease.path !== null) request.env = { ...(options.env ?? process.env), PATH: lease.path };
      const result = await runCommand(dockerPath, argsFor(args), request);
      killed = false;
      return result;
    } finally {
      lease.release({ killed });
    }
  };
  const failure: Engine.DockerEngine['failure'] = (args, result) => {
    const reason = result.stderr.trim() || `exit code ${result.code}`;
    return new SpaceError('docker_command_failed', `docker ${args.slice(0, 2).join(' ')} failed: ${reason}`);
  };
  async function docker(args: string[], timeout: number) {
    const result = await run(args, timeout);
    if (result.code !== 0) throw failure(args, result);
    return result.stdout;
  }
  async function inspect<K extends DockerResourceKind>(kind: K, name: string) {
    const args = command('inspect', kind, [name]);
    const result = await run(args, queryMs);
    if (missing(result, false)) return null;
    if (result.code !== 0) throw failure(args, result);
    return parseInspectOutput<K>(result.stdout)[0];
  }
  async function findByLabel<K extends DockerResourceKind>(kind: K, filters: string[]) {
    const text = await docker(command('list', kind, filters), queryMs);
    const names = text.split('\n').filter(Boolean);
    if (!names.length) return [];
    const args = command('inspect', kind, names);
    const result = await run(args, queryMs);
    if (result.code !== 0 && !missing(result, false)) throw failure(args, result);
    return parseInspectOutput<K>(result.stdout);
  }
  async function remove(kind: string, name: string, stopped: boolean) {
    try {
      const result = await run(command(stopped ? 'stopped' : 'remove', kind, [name]), CHANGE_TIMEOUT_MS);
      if (result.code === 0 || missing(result, true)) return null;
      return { kind, name, message: result.stderr.trim() };
    } catch (error) {
      return { kind, name, message: failureField(error, 'message') };
    }
  }
  const removeOne = (kind: string, name: string) => remove(kind, name, false);
  const removeStoppedContainer = (name: string) => remove('container', name, true);
  const removeByName: Engine.DockerEngine['removeByName'] = async names => {
    const failed: Engine.DockerRemovalFailure[] = [];
    for (const [kind, name] of names) {
      try {
        if (!await inspect(kind, name)) continue;
        const problem = await removeOne(kind, name);
        if (problem) failed.push(problem);
      } catch (error) {
        failed.push({ kind, name, message: failureField(error, 'message') });
      }
    }
    return failed;
  };
  return { run, docker, failure, inspect, findByLabel, removeOne, removeStoppedContainer, removeByName, argsFor };
};
