export interface AgentOverrideGuard {
  overrideRevision?: string;
  removeIfEmpty?: boolean;
}

export interface AgentMutationResult {
  ok: boolean;
  written?: boolean;
  revision?: string | null;
  conflict?: boolean;
  requiresManualRestart?: boolean;
}
