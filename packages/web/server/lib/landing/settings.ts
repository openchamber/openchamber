import path from 'node:path';
import fsp from 'node:fs/promises';
import { z } from 'zod';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { branchTip, holderOf, readCopy } from './git.js';
import { settingsSchema, type LandingSettings, type ProjectLanding } from './contracts.js';
import type { LandingStore } from './store.js';

const DESCRIPTION_LIMIT = 500;
export const SETTINGS_EXAMPLE = 'landing:{branch:"main",proof:"bun run check",minutes:30}';

export interface Approval {
  propose: (input: { script: string }, scope: { sessionId: string; directory: string }) => Promise<{ runId: string }>;
  status: (input: { runId: string }) => Promise<{ attempt: number; state: string }>;
  decline: (input: { runId: string }) => Promise<object>;
}

const gone = z.object({ statusCode: z.literal(404) });
const DECIDED_WITHOUT_START = ['declined', 'stopped'];

export function describeSettings(project: string, { branch, proof, command, minutes, copies, parallel }: LandingSettings) {
  return [
    `Let OpenChamber land finished work of agents on branch ${branch} of ${project} without asking again. It never pushes.`,
    proof ? `Proof: ${proof}` : null,
    command ? `Landing command: ${command}` : null,
    !proof && !command ? 'No proof command: the lead judges each item.' : `Up to ${minutes} min each.`,
    copies ? `Copies: ${copies}` : null,
    parallel > 1 ? `Up to ${parallel} at once.` : null,
  ].filter(Boolean).join(' ');
}

const scriptFor = (project: string, description: string, branch: string) => [
  `export const meta = { name: 'turn-on-landing', description: ${JSON.stringify(description)} };`,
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
    if (description.length > DESCRIPTION_LIMIT) {
      throw new OpenChamberControlError(`The user has to read the whole setting on one card of ${DESCRIPTION_LIMIT} characters, and this one takes ${description.length}. Move a long command into a script in the repository and name that.`, 400);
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
    const { runId } = await approval.propose({ script: scriptFor(project, description, settings.branch) }, { sessionId: session.id, directory: session.directory });
    store.saveProject(project, { ...store.project(project), pending: { settings, at: now(), by: session.id, runId } });
    if (pending) await approval.decline({ runId: pending.runId }).catch(() => undefined);
    return { runId, description };
  };

  const turnOff = async (project: string) => {
    const { approved, pending } = await resolve(project);
    store.saveProject(project, {});
    if (pending) await approval.decline({ runId: pending.runId }).catch(() => undefined);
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
