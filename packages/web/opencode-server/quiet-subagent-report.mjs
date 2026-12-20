export const QUIET_REPORT_LIMIT_MS = 10 * 60_000;

export const interimNotes = new Set();
globalThis[Symbol.for('openchamber.subagent.interim')] = interimNotes;

export const takeQuietReport = ({ report, join, parent }) => {
  const declared = interimNotes.delete(report.recovery.childSessionID);
  return declared && !join && report.status === 'completed' && Boolean(report.recovery.outstanding?.length)
    && !parent?.parentID && parent?.metadata?.openchamber?.kind === 'operator-child';
};

const delay = (Effect, ms) => Effect.callback((resume) => {
  const timer = setTimeout(() => resume(Effect.void), ms);
  timer.unref?.();
  return Effect.sync(() => clearTimeout(timer));
});

const ownerOf = (work) => (work.kind === 'subagent' ? work.parentSessionID : work.sessionID);

// external: https://github.com/anomalyco/opencode/blob/v2.6.6/packages/core/src/session/doorbell.ts A stopped session must stay silent, so only work that still runs rings for its note.
export const wakeAtLimit = (Effect, { report, deps }) => {
  const { childSessionID, parentSessionID, outstanding } = report.recovery;
  const owners = new Set([childSessionID, ...outstanding.flatMap((item) => [item.sessionID, item.childSessionID])]);
  return delay(Effect, QUIET_REPORT_LIMIT_MS).pipe(
    Effect.andThen(Effect.all([
      Effect.suspend(() => deps.inbox.list(parentSessionID)),
      Effect.suspend(() => deps.jobs.runningBackground),
      Effect.suspend(() => deps.draining),
    ])),
    Effect.flatMap(([unread, running, draining]) => {
      const waits = unread.some((item) => item.id === report.notificationID)
        && (draining.has(childSessionID) || running.some((work) => owners.has(ownerOf(work))));
      return waits ? Effect.andThen(deps.ring(parentSessionID), deps.poke(parentSessionID)) : Effect.void;
    }),
    Effect.interruptible,
    Effect.ignoreCause({ log: 'Warn', message: 'Waking the parent for a held subagent note failed' }),
    Effect.forkDetach,
  );
};
