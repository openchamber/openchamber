import crypto from 'crypto';
import fs from 'fs';
import { listAgentFiles } from './agent-files.js';
import { readSectionEntry } from './config-v2.js';
import { isRecord, isString } from '../shared/object-guards.js';
import type { AgentEntity, AgentMode } from './config-v2-contracts.js';

export interface AgentWriteGuard {
  removeIfEmpty?: boolean;
  overrideRevision?: string;
}

// external: https://github.com/anomalyco/opencode/tree/v2.5.1/packages/core/src/plugin (agent.ts, plan.ts) OpenCode reports only the effective mode, so the mode under an override comes from its own definitions.
const BUILT_IN_AGENT_MODES: ReadonlyMap<string, AgentMode> = new Map([
  ['build', 'primary'],
  ['plan', 'primary'],
  ['general', 'subagent'],
  ['explore', 'subagent'],
]);

const digest = (parts: readonly unknown[]) => crypto.createHash('sha256').update(JSON.stringify(parts)).digest('hex');

export const NO_OVERRIDE_REVISION = 'none';
export const markdownRevision = (filePath: string) => digest(['md', filePath, fs.readFileSync(filePath, 'utf8')]);
export const jsonRevision = <Section>(filePath: string | null, section: Section) => digest(['json', filePath, section]);

type JsonLayers<Layer> = Record<'userConfig' | 'userOverrideConfig' | 'projectConfig' | 'customConfig', Layer>;

export function builtInModeUnderOverride<Layer>(agentName: string, agentDirs: () => readonly string[], readLayers: () => JsonLayers<Layer>): AgentMode | undefined {
  const mode = BUILT_IN_AGENT_MODES.get(agentName);
  if (!mode) return undefined;
  const files = agentDirs().flatMap((dir) => listAgentFiles(dir)).filter((file) => file.id === agentName);
  const layers = readLayers();
  const entries = [layers.userConfig, layers.userOverrideConfig, layers.projectConfig, layers.customConfig]
    .filter((config) => readSectionEntry(config, 'agents', agentName).value !== undefined);
  return files.length + entries.length <= 1 ? mode : undefined;
}

export function takeAgentWriteGuard<Body>(body: Body): AgentWriteGuard {
  if (!isRecord(body)) return {};
  const { removeIfEmpty, overrideRevision } = body;
  delete body.removeIfEmpty;
  delete body.overrideRevision;
  const guard: AgentWriteGuard = { removeIfEmpty: removeIfEmpty === true };
  if (isString(overrideRevision)) guard.overrideRevision = overrideRevision;
  return guard;
}

export function planAgentWrite(entity: AgentEntity, revision: string, guard: AgentWriteGuard): 'write' | 'remove' | 'conflict' {
  if (!guard.removeIfEmpty || Object.keys(entity).length > 0) return 'write';
  return guard.overrideRevision === revision ? 'remove' : 'conflict';
}

export const removedOverride = { source: 'none', scope: null, path: null, revision: NO_OVERRIDE_REVISION } as const;
export const changedOverride = { success: false, conflict: true, path: null, error: 'The agent configuration changed on disk' } as const;
