import { binding } from '../../../native.js';
import { SpaceError } from '../errors.js';
import { buildToolsCheckRunArgs, buildToolsFillRunArgs, TOOLS_MARKER_MISSING_EXIT_CODE } from '../hardening.js';
import * as labels from '../labels.js';
import { buildFillInput } from '../tools-filler.js';
import { requireToolsSource, toolsContentKey } from '../tools.js';
import { CHANGE_TIMEOUT_MS, ROLLBACK_SETTLE_MS, entryLabels, entryName, failureField, isInterrupted, type DockerRemovalFailure } from './docker-engine.js';
import type { createDockerTools as Create } from '../../../../contracts/lib/spaces/places/docker-tools.js';
export type { DockerToolsOptions } from '../../../../contracts/lib/spaces/places/docker-tools.js';

const action = binding<(entry: unknown, tags: unknown, owner: string, key: string, name: string, ctor: typeof SpaceError) =>
  'fill' | 'check'>('isolated.volumeAction');
export const createDockerTools: typeof Create = ({ engine, owner, toolsSource, image, now, wait }) => {
  const source = requireToolsSource(toolsSource);
  const key = toolsContentKey(source, image);
  const volume = labels.toolsResourceName(owner, key);
  const tags = (role: string) => labels.labelArgs(labels.buildToolsLabels({
    owner, key, role, description: source.description, created: now().toISOString(),
  }));
  const oneShot = (role: string) => ({
    containerName: labels.toolsResourceName(owner, key, role), labelArguments: tags(role), toolsVolume: volume, image,
  });
  const listeners = new Set<() => void>();
  let pending: Promise<string> | undefined;
  let filling = false;
  async function find(kind: 'volume' | 'container', filter: { key?: string; role?: string }) {
    const entries = await engine.findByLabel(kind, labels.toolsLabelFilterArgs({ owner, ...filter }));
    return entries.filter(item => labels.parseToolsLabels(entryLabels(kind, item))?.owner === owner).map(entryName);
  }
  const volumes = () => find('volume', { role: labels.ROLE_TOOLS });
  async function clearContainers() {
    const errors: DockerRemovalFailure[] = [];
    for (const name of await find('container', { key })) {
      const error = await engine.removeOne('container', name);
      if (error) errors.push(error);
    }
    return errors;
  }
  async function prune() {
    try { for (const name of await volumes()) if (name !== volume) await engine.removeOne('volume', name); }
    catch { return; }
  }
  async function marker() {
    const args = buildToolsCheckRunArgs(oneShot(labels.ROLE_TOOLS_CHECK));
    const answer = await engine.run(args, CHANGE_TIMEOUT_MS);
    if (answer.code === TOOLS_MARKER_MISSING_EXIT_CODE) return 'missing';
    if (answer.code) throw engine.failure(args, answer);
    return answer.stdout.trim() === key ? 'filled' : 'wrong';
  }
  function failure(name: string, error: unknown) {
    return [{ kind: 'volume', name, message: failureField(error, 'message') }];
  }
  async function rollback() {
    try { return [...await clearContainers(), ...await engine.removeByName([['volume', volume]])]; }
    catch (error) { return failure(volume, error); }
  }
  async function fill() {
    const { description, packageJson, files } = source;
    try {
      await engine.docker(['volume', 'create', ...tags(labels.ROLE_TOOLS), volume], CHANGE_TIMEOUT_MS);
      const answer = await engine.run(buildToolsFillRunArgs(oneShot(labels.ROLE_TOOLS_FILL)), 1800000, {
        stdin: buildFillInput({ key, packageJson, files }), maxOutputBytes: 16777216,
      });
      if (answer.code) {
        const why = answer.stderr.trim().slice(-2000) || `exit code ${answer.code}`;
        throw new SpaceError('tools_fill_failed',
          `Installing ${description} failed: ${why}. Common causes: the Docker machine cannot reach the npm registry, or this version was never published.`);
      }
      if (await marker() !== 'filled') throw new SpaceError('tools_fill_failed',
        `Installing ${description} ended without the fill marker, or the space user cannot read it.`);
    } catch (cause) {
      let rollbackFailures = await rollback();
      const uncertain = isInterrupted(cause);
      if (uncertain) { await wait(ROLLBACK_SETTLE_MS); rollbackFailures = await rollback(); }
      const names = rollbackFailures.map(item => `${item.kind} ${item.name}`).join(', ');
      const tail = names ? ` Clean-up also failed for: ${names}.` : '';
      const wrapped = new SpaceError(failureField(cause, 'code') ?? 'tools_fill_failed',
        `Could not prepare the tools for spaces. ${failureField(cause, 'message')}${tail}`, { rollbackFailures, uncertain });
      wrapped.cause = cause;
      throw wrapped;
    }
  }
  async function ensure() {
    const entry = await engine.inspect('volume', volume);
    const next = action(entry, labels.parseToolsLabels(entry?.Labels), owner, key, volume, SpaceError);
    const errors = await clearContainers();
    if (errors.length) throw new SpaceError('tools_cleanup_failed',
      `Could not remove an old tools container: ${errors.map(e => `${e.name} (${e.message})`).join(', ')}`);
    if (next === 'check') {
      const state = await marker();
      if (state === 'filled') return volume;
      const problem = await engine.removeOne('volume', volume);
      if (problem && state === 'wrong') throw new SpaceError('tools_marker_mismatch',
        `The tools for spaces are damaged and must be installed again, but spaces still use them. Apply or discard the work in the spaces that were made with ${source.description}, remove those spaces, then try again.`,
        { volume, reason: problem.message });
      if (problem) throw new SpaceError('tools_volume_stuck',
        `The tools volume ${volume} was never filled to the end and could not be removed: ${problem.message}`);
    }
    filling = true;
    for (const callback of listeners) callback();
    await fill();
    await prune();
    return volume;
  }
  return {
    ensure({ onFill } = {}) {
      if (onFill) {
        if (filling) onFill();
        else listeners.add(onFill);
      }
      pending ??= ensure().finally(() => { pending = undefined; filling = false; listeners.clear(); });
      return pending;
    },
    prune,
    async removeIfUnlabelled(name) {
      try {
        const entry = await engine.inspect('volume', name);
        if (!entry || Object.keys(entry.Labels ?? {}).length) return [];
        const error = await engine.removeOne('volume', name);
        return error ? [error] : [];
      } catch (error) { return failure(name, error); }
    },
    async listOurs() {
      return { current: volume, volumes: await volumes(), oneShots: [
        ...await find('container', { role: labels.ROLE_TOOLS_FILL }),
        ...await find('container', { role: labels.ROLE_TOOLS_CHECK }),
      ] };
    },
  };
};
