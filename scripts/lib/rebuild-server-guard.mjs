export const SERVER_RECHECK_MS = 10_000;

export const rebuildServerVerdict = ({ running, newBuildId }) => {
  if (!running || running.buildId === newBuildId || running.workingSessions === 0) return { kind: 'install' };
  return { kind: 'ask', workingSessions: running.workingSessions };
};

export const rebuildServerWarning = (workingSessions) => {
  if (workingSessions === null) {
    return 'The server code changed, so the new build restarts the server too. OpenChamber could not tell whether sessions are running.';
  }
  return workingSessions === 1
    ? 'The server code changed, so the new build restarts the server too: 1 running session will be interrupted.'
    : `The server code changed, so the new build restarts the server too: ${workingSessions} running sessions will be interrupted.`;
};

export const waitForIdleServer = async ({ probe, newBuildId, wait, onStill }) => {
  for (;;) {
    const verdict = rebuildServerVerdict({ running: await probe(), newBuildId });
    if (verdict.kind === 'install') return;
    onStill(verdict.workingSessions);
    await wait(SERVER_RECHECK_MS);
  }
};
