type MutationRevisions = {
  mutationRevision: number;
  mutationRevisionBySessionId: Map<string, number>;
};

export const mutationRevisionPatch = (state: MutationRevisions, ids: Iterable<string>): MutationRevisions => {
  const mutationRevision = state.mutationRevision + 1;
  const mutationRevisionBySessionId = new Map(state.mutationRevisionBySessionId);
  for (const id of ids) mutationRevisionBySessionId.set(id, mutationRevision);
  return { mutationRevision, mutationRevisionBySessionId };
};

export const advanceMutationRevision = (state: MutationRevisions, sessionId: string): void => {
  state.mutationRevision += 1;
  state.mutationRevisionBySessionId.set(sessionId, state.mutationRevision);
};
