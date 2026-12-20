export const SERVER_RECHECK_MS = 10_000;

export const rebuildServerVerdict = ({ running, newBuildId }) => {
  if (!running) return { kind: 'install' };
  const sameServer = running.buildId === newBuildId;
  if ((sameServer && running.survivesRelaunch === true) || running.workingSessions === 0) return { kind: 'install' };
  return { kind: 'ask', workingSessions: running.workingSessions, reason: sameServer ? 'quit' : 'update' };
};

const CAUSE = {
  update: 'The server code changed, so the new build restarts the server too',
  quit: 'The reopened app will not keep the running server (Keep working after you quit is off, or its network settings changed)',
};

export const rebuildServerWarning = ({ workingSessions, reason }) => {
  if (workingSessions === null) return `${CAUSE[reason]}. OpenChamber could not tell whether sessions are running.`;
  return workingSessions === 1
    ? `${CAUSE[reason]}: 1 running session will be interrupted.`
    : `${CAUSE[reason]}: ${workingSessions} running sessions will be interrupted.`;
};

export const waitForIdleServer = async ({ probe, newBuildId, wait, onStill }) => {
  for (;;) {
    const verdict = rebuildServerVerdict({ running: await probe(), newBuildId });
    if (verdict.kind === 'install') return;
    onStill(verdict.workingSessions);
    await wait(SERVER_RECHECK_MS);
  }
};
