import path from 'node:path';
import { isInsideOrSameDirectory } from '../git/repository-paths.js';
import { parseNodeKey } from '../nodes/paths.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { landError, landInput, LAND_EXAMPLE, OPEN_STATES, type LandingRecord, type LandingSettings } from './contracts.js';
import { branchTip, branchTips, compose, discardSnapshot, holderOf, isWithin, landingId, readCopy, keepSnapshot, makeSnapshot, readState, unmergedFiles } from './git.js';
import type { LandingSettingsStore } from './settings.js';
import type { LandingStore } from './store.js';

export type LandGiven = Parameters<typeof landInput.safeParse>[0];
export interface Submitter { item: string; owner: string; worker: string | null; title: string; directory: string }
export interface Prepared { record: LandingRecord; repeated: boolean; judgedByLead: boolean }

const REUSED = ['judge', 'queued', 'returned', 'decision', 'unsubmitted'];

const refuse = (reason: string) => new OpenChamberControlError(`Nothing was submitted: ${reason}`, 400);
const again = `Fix it and send the report again with ${LAND_EXAMPLE}, or leave land out and say in summary where the changes are.`;

export const landingNote = ({ judgedByLead }: Prepared) => (judgedByLead
  ? 'Your changes are kept as they are now and land after the one who runs you accepts them. Nothing more to do: end your turn.'
  : 'OpenChamber took your changes as they are now. It proves and lands them by itself, or returns them to you with the log. Do not wait or watch: end your turn.');

export const createSubmit = ({ store, settings, now }: { store: LandingStore; settings: LandingSettingsStore; now: () => number }) => {
  const checkPlace = async (directory: string, submitter: Submitter) => {
    if (parseNodeKey(directory) || parseNodeKey(submitter.directory)) throw refuse(`landing works only for copies on this machine. Leave land out and say in summary where the changes are.`);
    if (!path.isAbsolute(directory)) throw refuse(`land.directory has to be the absolute path of your copy. ${again}`);
    const [copy, home] = await Promise.all([readCopy(directory), readCopy(submitter.directory)]);
    if (!copy) throw refuse(`${directory} is not a git copy on this machine. ${again}`);
    const { approved } = await settings.resolve(copy.project);
    if (home?.project !== copy.project && !(approved?.settings.copies && isInsideOrSameDirectory(approved.settings.copies, directory))) {
      throw refuse(`${directory} is a copy of ${copy.project}, not of the project you work in${home ? `, ${home.project}` : ''}. ${again}`);
    }
    if (!approved) throw refuse(`the user has not turned landing on for ${copy.project}. The one who runs you can propose it with lead.landing. Leave land out and say in summary where the changes are.`);
    return { copy, landing: approved.settings };
  };

  const checkChanges = async (top: string, project: string, { branch, command }: LandingSettings, current: string) => {
    if (current === branch && !command) throw refuse(`${top} has ${branch} itself checked out, so there is nothing to compare it with. Make the change in a separate copy of the project. ${again}`);
    const unmerged = await unmergedFiles(top);
    if (unmerged.length) throw refuse(`these files have unresolved conflicts: ${unmerged.slice(0, 10).join(', ')}. ${again}`);
    if (!(await branchTips(project, branch)).length) throw refuse(`${project} has no branch ${branch} any more. Tell the one who runs you.`);
  };

  const landedBefore = async (top: string, project: string) => {
    const landed = store.landedFrom(project, top);
    return landed?.commit && !await isWithin(top, landed.commit, 'HEAD') ? landed.commit.slice(0, 12) : null;
  };

  const checkBase = async (top: string, project: string, { branch, command }: LandingSettings, snapshot: string, message: string) => {
    const nothing = Boolean(await holderOf(project, await branchTips(project, branch), snapshot));
    const tip = nothing || command ? null : await branchTip(project, branch);
    if (!nothing && (!tip || (await compose(project, tip, snapshot, message)).state !== 'conflict')) return;
    const before = await landedBefore(top, project);
    if (before) throw refuse(`${top} still starts from before ${before}, the commit your earlier change became on ${branch}, so git cannot tell what is new. Commit what you have there, merge ${branch} into it, keep your current version where they meet, and check it. ${again}`);
    if (nothing) throw refuse(`${top} has nothing to land: ${branch} already has everything in it. If your changes are somewhere else, name that copy. ${again}`);
  };

  const prepare = async (given: LandGiven, submitter: Submitter): Promise<Prepared> => {
    const parsed = landInput.safeParse(given);
    if (!parsed.success) throw refuse(landError(parsed.error));
    const { directory, message, args = [], proof } = parsed.data;
    const { copy: { top, project, branch: current }, landing } = await checkPlace(directory, submitter);
    await checkChanges(top, project, landing, current);
    if (args.length && !landing.command) throw refuse(`args go to the project's own landing command, and this project has none. Leave args out. ${again}`);

    const state = await readState(top);
    const earlier = store.ofItem(submitter.item).filter((record) => OPEN_STATES.includes(record.state));
    const byLead = proof === 'lead' || earlier.some((record) => record.byLead);
    const judgedByLead = byLead || (!landing.proof && !landing.command);
    const same = earlier.findLast((record) => record.tree === state.tree && record.message === message && record.args.join('\0') === args.join('\0')
      && ['judge', 'queued', 'proving', 'landing'].includes(record.state));
    if (same) return { record: same, repeated: true, judgedByLead: same.state === 'judge' };

    const reused = earlier.findLast((record) => REUSED.includes(record.state));
    const id = reused?.id ?? landingId();
    const snapshot = await makeSnapshot(top, state);
    await checkBase(top, project, landing, snapshot, message);
    await keepSnapshot(project, id, snapshot);
    const at = now();
    return { repeated: false, judgedByLead, record: {
      ...submitter, id, project, directory: top, message, args, snapshot, tree: state.tree, ...(byLead && { byLead }),
      state: judgedByLead ? 'judge' : 'queued', at, submitted: reused?.snapshot ? reused.submitted : at,
      returns: reused?.returns ?? earlier.at(-1)?.returns ?? 0, runs: 0, turns: reused?.turns ?? 0, outbox: [],
    } };
  };

  const insert = (prepared: Prepared) => {
    if (prepared.repeated) return () => {};
    const found = store.get(prepared.record.id);
    const before = found && REUSED.includes(found.state) ? found : null;
    if (found && !before) {
      prepared.record = { ...prepared.record, id: landingId() };
      const { project, id, snapshot } = prepared.record;
      if (snapshot) void keepSnapshot(project, id, snapshot).catch((error: Error) => console.warn(`[landing] could not keep the snapshot of ${id}:`, error.message));
    }
    const { record } = prepared;
    store.write(record);
    return () => {
      if (before) store.write(before);
      else store.remove(record.id);
    };
  };

  const discard = async ({ record, repeated }: Prepared) => {
    if (repeated) return;
    const kept = store.get(record.id)?.snapshot;
    await (kept ? keepSnapshot(record.project, record.id, kept) : discardSnapshot(record.project, record.id));
  };

  return { prepare, insert, discard };
};
