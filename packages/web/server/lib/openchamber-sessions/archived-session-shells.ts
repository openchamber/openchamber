import type { OpenCodeClient } from '@opencode/client';
import { sessionWalkParentId } from '../session-lineage.js';

const SHELL_CANCELLATION_METADATA_KEY = 'openchamberShellCancellation';
const MAX_LINEAGE_DEPTH = 8;

type ShellStopClient = {
  session: Pick<OpenCodeClient['session'], 'get' | 'synthetic'>;
  shell: Pick<OpenCodeClient['shell'], 'remove'>;
  experimental: { job: Pick<OpenCodeClient['experimental']['job'], 'list' | 'cancel'> };
};

type ShellJob = { id: string; sessionID: string; command: string };

const describeShell = (shell: ShellJob) => `\`${shell.command}\` (shell ID: ${shell.id})`;

const archivedShellNote = (shells: readonly [ShellJob, ...ShellJob[]]) => {
  const single = shells.length === 1;
  return {
    text: (single
      ? [
        `The user archived this session or the session it works for, and that stopped the background command ${describeShell(shells[0])}.`,
        'The completion notice for it that follows reports it as cancelled, or on an older server as an error such as Shell.NotFoundError. The command did not fail on its own.',
        'Do not start it again because of that notice.',
      ]
      : [
        `The user archived this session or the session it works for, and that stopped these background commands: ${shells.map(describeShell).join(', ')}.`,
        'The completion notices for them that follow report them as cancelled, or on an older server as errors such as Shell.NotFoundError. The commands did not fail on their own.',
        'Do not start them again because of those notices.',
      ]).join(' '),
    description: single ? 'Background command stopped on archive' : 'Background commands stopped on archive',
    metadata: { [SHELL_CANCELLATION_METADATA_KEY]: { shellIDs: shells.map((shell) => shell.id) } },
  };
};

const describeError = (error: Error | string) => (error instanceof Error ? error.message : error);

export const createArchivedSessionShellStop = (client: (directory?: string) => ShellStopClient) => {
  const descendsFrom = async (sessionID: string, ancestor: string, parents: Map<string, string | null | undefined>) => {
    let current: string | null | undefined = sessionID;
    for (let depth = 0; current && depth <= MAX_LINEAGE_DEPTH; depth += 1) {
      if (current === ancestor) return true;
      const id: string = current;
      if (!parents.has(id)) parents.set(id, await client().session.get({ sessionID: id }).then(sessionWalkParentId, () => undefined));
      current = parents.get(id);
      if (current === undefined) return null;
    }
    return current === ancestor ? true : current ? null : false;
  };

  const ownedShells = async (sessionID: string) => {
    const running = await client().experimental.job.list({ status: 'running', kind: 'shell' });
    const shells = running.flatMap((job) => (job.kind === 'shell' && job.status === 'running' ? [{ id: job.id, sessionID: job.sessionID, command: job.command }] : []));
    const parents = new Map<string, string | null | undefined>();
    const owners = new Map<string, boolean | null>();
    for (const owner of new Set(shells.map((shell) => shell.sessionID))) owners.set(owner, await descendsFrom(owner, sessionID, parents));
    const unknown = [...owners].filter(([, owned]) => owned === null).map(([owner]) => owner);
    if (unknown.length > 0) console.warn(`[archived-session-shells] could not tell whether ${unknown.join(', ')} belong to ${sessionID}; their commands keep running`);
    return shells.filter((shell) => owners.get(shell.sessionID) === true);
  };

  const stopOwnerShells = async (owner: string, shells: [ShellJob, ...ShellJob[]]) => {
    const note = archivedShellNote(shells);
    const directory = (await client().session.get({ sessionID: owner })).location?.directory;
    await client().session.synthetic({ sessionID: owner, text: note.text, description: note.description, metadata: note.metadata, resume: false });
    const results = await Promise.allSettled(shells.map((shell) => client().experimental.job.cancel({ id: shell.id })
      .catch(() => client(directory).shell.remove({ id: shell.id }))));
    results.forEach((result, index) => {
      if (result.status === 'rejected') console.warn(`[archived-session-shells] could not stop ${shells[index]?.id} of ${owner}:`, describeError(result.reason));
    });
  };

  const stopShellsOf = async (sessionID: string) => {
    const byOwner = new Map<string, [ShellJob, ...ShellJob[]]>();
    for (const shell of await ownedShells(sessionID)) {
      const group = byOwner.get(shell.sessionID);
      if (group) group.push(shell);
      else byOwner.set(shell.sessionID, [shell]);
    }
    if (byOwner.size === 0 || !(await client().session.get({ sessionID })).time?.archived) return;
    await Promise.all([...byOwner].map(([owner, shells]) => stopOwnerShells(owner, shells)
      .catch((error) => console.warn(`[archived-session-shells] could not stop the commands of ${owner}:`, describeError(error)))));
  };

  let queue = Promise.resolve();
  const stop = (sessionID: string) => {
    queue = queue.then(() => stopShellsOf(sessionID))
      .catch((error) => console.warn(`[archived-session-shells] could not stop the commands of archived ${sessionID}:`, describeError(error)));
    return queue;
  };

  return { stop };
};
