import { z } from 'zod';
import { parseNodeKey } from '../nodes/paths.js';
import type { ControlInput, ControlOptions } from '../openchamber-control/contracts.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import type { SquadControl } from '../openchamber-control/squad-worker.js';
import { workerLink } from '../pools/worker-policy.js';
import { childOwnerOf } from '../session-lineage.js';
import { asNonEmptyString } from '../shared/guards.js';
import { areaId, areaIds, learnedSchema, mapPatchSchema, type Learned } from './contracts.js';
import { parseMapInput } from './input.js';
import type { AreaMaps } from './runtime.js';

const createdSchema = z.object({ sessionId: z.string().min(1), directory: z.string().min(1) });
const reportAnswerSchema = z.looseObject({ note: z.string().optional() });
const modelSchema = z.object({ model: z.object({ providerID: z.string(), id: z.string() }) }).transform(({ model }) => `${model.providerID}/${model.id}`);
const leadSchema = z.object({ openchamber: z.object({ lead: z.object({}) }) });

const REPORT_CORRECTIONS = 'Put corrections in your final report as map:{missing:["..."],wrong:["..."]}; the agent that started you keeps them.';

type Directory = ControlInput['directory'];
const localTarget = z.object({ kind: z.literal('local') }).optional();
const startsHere = ({ worktree, existingBranch, pullRequest, target }: ControlInput) => (
  !asNonEmptyString(worktree) && !asNonEmptyString(existingBranch) && pullRequest === undefined && localTarget.safeParse(target).success);

interface MapControl {
  squads: SquadControl | undefined;
  projectPath: (id: string) => Promise<string | undefined>;
}

const asLines = ({ area, missing = [], wrong = [] }: Learned) => [
  `Map corrections${area ? ` for ${area}` : ''}, to fold in with map.write:`,
  ...missing.map((text) => `- missing: ${text}`), ...wrong.map((text) => `- wrong: ${text}`),
].join('\n');

export async function withAreaMaps<Answer>(
  action: string, input: ControlInput, contextDirectory: Directory, options: ControlOptions,
  { squads, projectPath }: MapControl, run: (input: ControlInput) => Promise<Answer>,
) {
  const isMapAction = action.startsWith('map.');
  const attaches = action === 'session.create' && input.area !== undefined;
  const reports = action === 'report.send' && !options.contextPoolFence && input.map !== undefined;
  if (!isMapAction && !attaches && !reports) return run(input);
  const maps = squads?.areaMaps;
  if (!squads || !maps || options.hubCaller) throw new OpenChamberControlError('Area maps are not available here', 503);
  const caller = asNonEmptyString(options.contextSessionId);

  const directoryOf = async () => {
    const projectId = asNonEmptyString(input.projectId);
    const named = asNonEmptyString(input.directory) ?? (projectId ? await projectPath(projectId) : null);
    const directory = named && !parseNodeKey(named) ? named : asNonEmptyString(contextDirectory);
    if (!directory) throw new OpenChamberControlError('Area maps belong to a project folder; name it with directory', 400);
    return directory;
  };

  if (isMapAction) return runMapAction(action, input, await directoryOf(), maps, squads, caller);
  if (attaches) {
    const { area, ...rest } = input;
    const areas = parseMapInput('area', 'area', areaIds, area);
    const prompt = asNonEmptyString(input.prompt);
    if (!areas.length) return run(rest);
    if (input.ownWork !== true || !prompt) throw new OpenChamberControlError('area goes with ownWork: true and a prompt on session.create', 400);
    if (input.goal === true) throw new OpenChamberControlError('area does not go with goal: the map would become part of the goal. Leave one of them out', 400);
    const directory = await directoryOf();
    await maps.assertKnown(directory, areas);
    const attached = await maps.attach(directory, areas, startsHere(input));
    const answer = await run({ ...rest, prompt: `${prompt}\n\n${attached.text}` });
    const created = createdSchema.safeParse(answer).data;
    if (created && !parseNodeKey(created.directory)) await maps.bind(created.sessionId, directory, areas);
    return answer;
  }
  const { map, ...rest } = input;
  const learned = parseMapInput('report', 'map', learnedSchema, map);
  if (!caller || (!learned.missing?.length && !learned.wrong?.length)) return run(rest);
  if (childOwnerOf(await squads.readCaller(caller))?.kind === 'remote') {
    return run({ ...rest, summary: [asNonEmptyString(input.summary), asLines(learned)].filter(Boolean).join('\n\n') });
  }
  maps.assertSessionArea(caller, learned);
  const answer = await run(rest);
  const refused = await maps.learnFromSession(caller, await directoryOf(), learned);
  const accepted = refused ? reportAnswerSchema.safeParse(answer).data : undefined;
  return accepted ? { ...accepted, note: [accepted.note, refused].filter(Boolean).join(' ') } : answer;
}

async function runMapAction(action: string, input: ControlInput, directory: string, maps: AreaMaps, squads: SquadControl, caller: string | null) {
  const session = caller ? await squads.readCaller(caller) : null;
  const child = childOwnerOf(session);
  if (caller && (squads.mailbox?.active(caller) || child?.kind === 'remote')) {
    throw new OpenChamberControlError(`Area maps are kept on the computer of the agent that started you. ${REPORT_CORRECTIONS}`, 409);
  }
  if (action === 'map.list') return maps.list(directory);
  const area = parseMapInput('area', 'area', areaId, input.area);
  if (action === 'map.read') return maps.read(directory, area);
  if (action !== 'map.write') throw new OpenChamberControlError(`Unsupported OpenChamber action: ${action}`, 400);
  const isLead = leadSchema.safeParse(session?.metadata).success;
  if (!session || asNonEmptyString(session.parentID) || !(isLead || child || workerLink(session.metadata))) {
    throw new OpenChamberControlError('Only a lead, a session started with ownWork and a squad worker write area maps. Hand your map to the agent that started you.', 403);
  }
  return maps.write(directory, area, parseMapInput('map.write', 'map', mapPatchSchema, input.map ?? {}), { session: session.id, model: modelSchema.safeParse(session).data });
}
