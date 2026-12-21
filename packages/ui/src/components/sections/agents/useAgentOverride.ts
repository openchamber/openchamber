import React from 'react';
import { useAgentsStore, type AgentConfig, type AgentEntity, type AgentEntityEnvelope } from '@/stores/useAgentsStore';
import type { AgentMutationResult } from '@/stores/agentMutation';
import type { Agent } from '@/lib/opencode/model';

type AgentMode = NonNullable<AgentEntity['mode']>;

interface OverrideState {
  revision: string | null;
  lineage: ReadonlySet<string>;
  runtimeProvided: boolean;
  inheritedMode?: AgentMode;
}

export type WriteAgent = (config: Partial<AgentConfig>, readRevision?: string) => Promise<AgentMutationResult>;

export function useAgentOverride(
  selectionKey: string,
  agentName: string | null,
  directory: string | null,
  catalogAgent: Agent | null,
) {
  const updateAgent = useAgentsStore((state) => state.updateAgent);
  const statesRef = React.useRef(new Map<string, OverrideState>());
  const catalogAtWriteRef = React.useRef(new Map<string, Agent | null>());
  const writeCountRef = React.useRef(0);

  const read = React.useCallback(async (fetchEntity: () => Promise<AgentEntityEnvelope | null>) => {
    while (true) {
      const writes = writeCountRef.current;
      const envelope = await fetchEntity();
      if (writes === writeCountRef.current) return envelope;
    }
  }, []);

  const inheritedModeOf = React.useCallback((envelope: AgentEntityEnvelope): AgentMode | undefined => {
    const known = statesRef.current.get(selectionKey)?.inheritedMode ?? envelope.builtInMode;
    if (envelope.config.mode !== undefined) return known;
    const catalogIsOlderThanWrite = catalogAgent !== null && catalogAtWriteRef.current.get(selectionKey) === catalogAgent;
    return (catalogIsOlderThanWrite ? known : undefined) ?? catalogAgent?.mode;
  }, [catalogAgent, selectionKey]);

  const adopt = React.useCallback((envelope: AgentEntityEnvelope) => {
    const previous = statesRef.current.get(selectionKey);
    const revision = envelope.revision ?? null;
    statesRef.current.set(selectionKey, {
      revision,
      lineage: revision !== null && previous?.lineage.has(revision) ? previous.lineage : new Set(revision === null ? [] : [revision]),
      runtimeProvided: previous?.runtimeProvided === true || envelope.source === 'none' || envelope.builtInMode !== undefined,
      inheritedMode: inheritedModeOf(envelope),
    });
  }, [inheritedModeOf, selectionKey]);

  const storedMode = React.useCallback(
    (mode: AgentMode): AgentMode | null => (statesRef.current.get(selectionKey)?.inheritedMode === mode ? null : mode),
    [selectionKey],
  );

  const write = React.useCallback<WriteAgent>(async (config, readRevision) => {
    if (agentName === null) return { ok: false };
    const before = statesRef.current.get(selectionKey);
    const known = before && before.revision !== null && (readRevision === undefined || before.lineage.has(readRevision));
    const guard = known ? { overrideRevision: before.revision ?? undefined, removeIfEmpty: before.runtimeProvided } : undefined;
    catalogAtWriteRef.current.set(selectionKey, useAgentsStore.getState().getAgentByName(agentName, directory) ?? null);
    const result = await updateAgent(agentName, config, directory, guard);
    if (!result.ok && !result.written) return result;
    writeCountRef.current += 1;
    const current = statesRef.current.get(selectionKey) ?? before;
    const revision = result.revision ?? null;
    if (current) {
      const lineage = new Set(known ? before.lineage : []);
      if (revision !== null) lineage.add(revision);
      statesRef.current.set(selectionKey, { ...current, revision, lineage });
    }
    return result;
  }, [agentName, directory, selectionKey, updateAgent]);

  return React.useMemo(() => ({ read, inheritedModeOf, adopt, storedMode, write }), [read, inheritedModeOf, adopt, storedMode, write]);
}
