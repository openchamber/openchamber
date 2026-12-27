import path from 'node:path';
import fsp from 'node:fs/promises';
import { z } from 'zod';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { branchTip, holderOf, readCopy } from './git.js';
import { settingsSchema, type LandingSettings, type ProjectLanding } from './contracts.js';
import type { LandingStore } from './store.js';
import { MAX_DESCRIPTION_LENGTH } from '../workflows/script.js';

export const SETTINGS_EXAMPLE = 'landing:{branch:"main",proof:"bun run check",minutes:30}';

export const APPROVAL_RUN = 'turn-on-landing';
const NO_CARD = 'The user turns landing on with a workflow card, and workflows are off in OpenChamber. Only the user can switch them on: Settings, General, OpenChamber Tools, "Workflow tool". Ask them to, then propose again. Until then you land work yourself.';

export interface Approval {
  propose: (input: { script: string }, scope: { sessionId: string; directory: string }) => Promise<{ runId: string }>;
  status: (input: { runId: string }) => Promise<{ attempt: number; state: string }>;
  withdraw: (input: { runId: string }) => Promise<object>;
}

const gone = z.object({ statusCode: z.literal(404) });
export const switchedOff = z.object({ statusCode: z.literal(403), message: z.string().includes('turned off') });
const DECIDED_WITHOUT_START = ['declined', 'stopped'];

export function describeSettings(project: string, { branch, proof, command, minutes, copies, parallel }: LandingSettings) {
  const limit = `(up to ${minutes} minute${minutes === 1 ? '' : 's'})`;
  return [
    `When an agent finishes, OpenChamber puts its changes on branch "${branch}" by itself, without asking you each time.`,
    proof ? `First it checks them with "${proof}" ${limit}; if that fails, the agent gets them back to fix.` : null,
    !proof && !command ? 'Nothing is run to check them: the lead agent looks at each change first.' : null,
    command ? `It uses the project's own command "${command}" ${limit}, which can also push them, for example to GitHub.` : 'They stay on this computer: nothing is pushed.',
    parallel > 1 ? `Up to ${parallel} at a time.` : null,
    `Project: ${project}.`,
    copies ? `Agents work in: ${copies}.` : null,
  ].filter(Boolean).join(' ');
}

const scriptFor = (project: string, description: string, branch: string) => [
  `export const meta = { name: '${APPROVAL_RUN}', description: ${JSON.stringify(description)} };`,
  `return ${JSON.stringify(`The user turned landing on for ${project}, branch ${branch}. Agents submit with land in their final report.`)};`,
].join('\n');

export const createLandingSettings = ({ store, approval, now }: { store: LandingStore; approval: Approval; now: () => number }) => {
  const resolve = async (project: string): Promise<ProjectLanding> => {
    const saved = store.project(project);
    const { pending } = saved;
    if (!pending) return saved;
    const run = await approval.status({ runId: pending.runId }).catch((error) => (gone.safeParse(error).success ? null : undefined));
    if (run === undefined) return saved;
    const { runId, ...proposed } = pending;
    const next: ProjectLanding = run && run.attempt > 0
      ? { approved: { ...proposed, at: now() } }
      : !run || DECIDED_WITHOUT_START.includes(run.state) ? { ...(saved.approved && { approved: saved.approved }) } : saved;
    if (next !== saved && store.project(project).pending?.runId === runId) store.saveProject(project, next);
    return next;
  };

  const check = async (project: string, settings: LandingSettings) => {
    if (process.platform === 'win32') throw new OpenChamberControlError('Landing by OpenChamber does not work on Windows yet.', 400);
    const { branch, copies } = settings;
    const tip = await branchTip(project, branch);
    if (!tip) throw new OpenChamberControlError(`${project} has no local branch ${branch}.`, 400);
    await holderOf(project, [tip], tip);
    if (copies && !(await fsp.stat(copies).catch(() => null))?.isDirectory()) throw new OpenChamberControlError(`${copies} is not a folder. copies is the folder where this project keeps its working copies.`, 400);
    if (copies && path.normalize(copies).replace(/\/$/, '') === project) throw new OpenChamberControlError('copies is a folder that holds the copies, not the project itself.', 400);
    const description = describeSettings(project, settings);
    if (description.length > MAX_DESCRIPTION_LENGTH) {
      throw new OpenChamberControlError(`The user has to read the whole setting on one card of ${MAX_DESCRIPTION_LENGTH} characters, and this one takes ${description.length}. Move a long command into a script in the repository and name that.`, 400);
    }
    return description;
  };

  const propose = async (parsed: ReturnType<typeof settingsSchema.safeParse>, session: { id: string; directory: string }, project: string) => {
    if (!parsed.success) {
      const [issue] = parsed.error.issues;
      throw new OpenChamberControlError(`landing is not right: ${issue?.path.join('.') || 'landing'}: ${issue?.message ?? 'unreadable'}. It takes branch, proof, command, minutes, copies and parallel, for example ${SETTINGS_EXAMPLE}.`, 400);
    }
    const settings = parsed.data;
    const description = await check(project, settings);
    const { pending } = await resolve(project);
    const { runId } = await approval.propose({ script: scriptFor(project, description, settings.branch) }, { sessionId: session.id, directory: session.directory })
      .catch((error) => { throw switchedOff.safeParse(error).success ? new OpenChamberControlError(NO_CARD, 403) : error; });
    store.saveProject(project, { ...store.project(project), pending: { settings, at: now(), by: session.id, runId } });
    if (pending) await approval.withdraw({ runId: pending.runId }).catch(() => undefined);
    return { runId, description };
  };

  const turnOff = async (project: string) => {
    const { approved, pending } = await resolve(project);
    store.saveProject(project, {});
    if (pending) await approval.withdraw({ runId: pending.runId }).catch(() => undefined);
    return Boolean(approved || pending);
  };

  const projectOf = async (directory: string) => {
    const copy = await readCopy(directory);
    if (!copy) throw new OpenChamberControlError(`${directory} is not a git repository on this machine.`, 400);
    return copy.project;
  };

  return { resolve, propose, turnOff, projectOf };
};
export type LandingSettingsStore = ReturnType<typeof createLandingSettings>;
