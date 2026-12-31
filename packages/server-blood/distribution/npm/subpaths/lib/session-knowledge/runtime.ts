import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/session-knowledge/runtime.js';
import type { KnowledgeEntries, KnowledgeInput, KnowledgeNote, KnowledgePlan, KnowledgeSummary, MemoryIndex,
  SessionKnowledgeDependencies, SessionMetadata, SessionPins, PinCopy } from './contracts.js';
import { hasProperties } from '../shared/guards.js';
import { z } from 'zod';
import { UI_BLOCKS_ASKING_GUIDANCE, UI_BLOCKS_GUIDANCE } from './ui-blocks-guidance.js';
import { leadGuidance } from '../session-lead/guidance.js';
import { readLead } from '../session-lead/metadata.js';
import { isActionDenied } from '../opencode/permission-rules.js';
import { workerGuidance, workerLink } from '../pools/worker-policy.js';
import { childOwnerOf, remoteOwnerSchema, sessionParentId } from '../session-lineage.js';
import { createKeyedSerializer } from '../shared/keyed-serializer.js';

const pinCopies = z.array(z.object({ kind: z.enum(['note', 'plan']), id: z.string(), body: z.string(), title: z.string() }));
export const KNOWLEDGE_ENTRY_KEYS = {
  checkout: 'openchamber.checkout',
  pinned: 'openchamber.pinned',
  memory: 'openchamber.memory',
  guidance: 'openchamber.guidance',
  naming: 'openchamber.naming',
  machines: 'openchamber.machines',
  actions: 'openchamber.actions',
  render: 'openchamber.render',
  secrets: 'openchamber.secrets',
  workflow: 'openchamber.workflow',
  cards: 'openchamber.cards',
  memoryRules: 'openchamber.memory-rules',
  responseStyle: 'openchamber.response-style',
  extensions: 'openchamber.extensions',
  lead: 'openchamber.lead',
  leadBrief: 'openchamber.lead-brief',
  teamRules: 'openchamber.team-rules',
  authority: 'openchamber.authority',
  leadDecisions: 'openchamber.lead-decisions',
} as const;

const CONTROL_TOOL = 'openchamber';
const MEMORY_TOOL = 'openchamber_memory';
const RENDER_TOOL = 'openchamber_render';
const SECRET_TOOL = 'openchamber_secret';
const WORKFLOW_TOOL = 'openchamber_workflow';
const ACTIONS_TOOL = 'openchamber_actions';
const placeholderBranchGuidance = (branch: string) => `Its name \`${branch}\` is a placeholder OpenChamber generated, not one the user chose,`
  + ' and it is not pushed yet. Name the task with work.name, passing branch too: work.name renames the branch to it.'
  + " Follow the naming the repository's other branches use (`git branch -a`); with none, `<type>/<short-kebab-case>`"
  + ' with the conventional commit types, such as `fix/login-timeout`. No tool or app prefix.'
  + ' A placeholder made for an issue (`issue-180-merry-salamander`) keeps the issue number: work.name puts `180-` in front of'
  + " your name's last segment (`fix/180-login-timeout`) unless your name already has it.";

const MEMORY_SAVE_SCOPE = 'Save to it in the moment without asking: user corrections, preferences and confirmed non-obvious solutions.';

const LEAD_MEMORY_SAVE_SCOPE = 'Keep user corrections to how you lead or report, constraints and approvals in your brief file.'
  + ' Save to memory without asking only what clearly holds outside this session: facts about the user, their general preferences and confirmed non-obvious solutions.';

const memorySaveGuidance = (isLead: boolean) => `openchamber_memory persists across sessions. ${isLead ? LEAD_MEMORY_SAVE_SCOPE : MEMORY_SAVE_SCOPE}`
  + ' Record project decisions with reasons, rules, recipes and hard-won findings in matching AGENTS.md, skills or module docs; use memory only if none exist or for private facts.'
  + ' Skip duplicates of code, docs or commits, unresolved decisions and unfinished work (use todos/plans). Mention saves and doc updates after your last tool call in the final reply.';

export const SESSION_LINK_GUIDANCE = 'For control actions use tools.openchamber inside execute; if execute is unavailable call openchamber directly.'
  + ' Immediately session.link each issue, PR or MR assigned for work, investigation or review, opened or resolved here. Skip passing mentions.';

export const WORK_NAME_GUIDANCE = "Call work.name once the task is clear: up to 4 words naming the task, never a step, in the language of the user's latest message. A branch name stays in English. Rename only for a different task. Keep user names.";

export const WAIT_GUIDANCE = 'Code Mode: refusals throw. Use wait.start only for pending work that will not wake you itself.'
  + ' A background subagent or a wake already arranged at handoff needs no timer.'
  + ' wait.start {args:{when}} wakes once on one condition or the first of a list. wait.list shows examples. For custom conditions use {source:"script",args:{code,minutes,hours}}. End your turn when ready. No polling or recurring model calls. A recurring check for a duty the user gave you: schedule.create with a check command, which wakes you only on a finding.';

export const DISPATCH_GUIDANCE = 'Small tasks: subagent tool. session.create: prompt alone for a user chat, outcome and authority to delegate. An optional prompt adds context.'
  + ' Find existing sessions by title via session.list. Use returnResult:true with session.send to someone else’s session or session.fork for a reply.'
  + ' Background subagents and ownWork results wake you. Keep immediate delivery unless noisy (watch.start childIds, minutes; watch.read for detail). Many similar tasks or a standing group sharing resources: weigh squad.create within the approved models, verify squad.result evidence.';

export const WAKE_REPLY_GUIDANCE = 'After a background or session wake, say in your final reply what changed since your last one and repeat outstanding questions, decisions and user steps. Do not recap earlier findings.';

export const directToolsGuidance = (names: string[]) =>
  `For ${names.join(', ')}, call directly when offered as a direct tool. Otherwise in execute use search({query: name, limit: 1}) with the exact tool name alone (no namespace or keywords), then await the call.`;

const SHOW_PAGE_GUIDANCE = 'openchamber_render: one inline HTML page per answer for mockups (match project CSS/theme) or custom drawings. Always use reply blocks for data, charts and comparisons. Show display-only pages just before final reply; avoid repeating them.';

export const RENDER_PAGE_GUIDANCE = SHOW_PAGE_GUIDANCE
  + ' Visual design choices: html with awaitAnswer. For any nonblocking choice use answerLater instead and continue; answers arrive as messages.';

export const LEAD_ASKING_GUIDANCE = 'Asking the user: a decision goes on a lead.digest question card, never in a block of your reply or the question tool.'
  + ' When the answer needs what a card cannot hold, such as a visual comparison or typed fields, use openchamber_render with answerLater:'
  + ' the call returns at once, so reports keep reaching you while the page is open.';

const LEAD_UI_BLOCKS_GUIDANCE = UI_BLOCKS_GUIDANCE.replace(UI_BLOCKS_ASKING_GUIDANCE, () => LEAD_ASKING_GUIDANCE);

export const REPLY_COMMAND_GUIDANCE = 'Commands for the user to run: reply with a ```bash fence and end turn. Run uses the session folder without stdin; no prompts. Continue automatically on output.';

export const WORKFLOW_GUIDANCE = 'When a task has many similar independent pieces (a review per file, an audit across modules, a migration of many files) or needs cross-checks at scale, explicitly offer a workflow (openchamber_workflow runs many background agents). Do this even when only planning. Skip single features and short loops.'
  + ' Before proposing, look up models.list via tools.openchamber inside execute (await tools.openchamber({action:"models.list"})) or call openchamber directly if execute is unavailable. For each phase, propose a specific model from an available provider based on the capabilities needed and remaining quota when known. Unspecified agents inherit your model.'
  + ' For planning only, give the workflow proposal in your reply without asking for approval yet. Run on request after chat approval of plan and models even with auto-approval; never start one unasked.';

export const SECRET_REQUEST_GUIDANCE = 'Always request API keys, tokens, passwords and other secrets privately via openchamber_secret (action "secret.request" for a file, "secret.run" for a command). Never ask for them in chat text. Call secret.list before asking for a new one and reuse a listed name exactly.';

export const PROJECT_ACTIONS_GUIDANCE = 'Start this app via saved actions.list then actions.run (tools.openchamber_actions in execute or direct if unavailable). Avoid duplicate shell runs.';

export const MACHINES_GUIDANCE = 'machines.list: names, reach, versions and project folders. Run here unless the user requested a specific machine. For that machine use target {kind:"node",node:"id or name"} (session.create, models.search). Use project-relative prompts. Missing project: project menu → Use on a machine….';

export const WORKFLOW_MACHINES_GUIDANCE = 'For a machine the user requested, use workflow agent target {kind:"node",node:"name"}; omit with forkFrom. Remote uses host default model, needs project there and relative paths.';

const guidance = {
  save: memorySaveGuidance(false), leadSave: memorySaveGuidance(true), placeholderBranchGuidance,
  leadGuidance, directToolsGuidance, SESSION_LINK_GUIDANCE, WAIT_GUIDANCE, DISPATCH_GUIDANCE,
  WAKE_REPLY_GUIDANCE, WORK_NAME_GUIDANCE, LEAD_UI_BLOCKS_GUIDANCE, UI_BLOCKS_GUIDANCE,
  SHOW_PAGE_GUIDANCE, RENDER_PAGE_GUIDANCE, REPLY_COMMAND_GUIDANCE, SECRET_REQUEST_GUIDANCE,
  WORKFLOW_GUIDANCE, PROJECT_ACTIONS_GUIDANCE, MACHINES_GUIDANCE, WORKFLOW_MACHINES_GUIDANCE,
};
export const measureMemoryIndex = binding<typeof API.measureMemoryIndex>('sessionRuntime.memory');
const entriesFor = binding<(input: KnowledgeInput, hints: typeof guidance) => KnowledgeEntries>('sessionRuntime.entries');
export const buildKnowledgeEntries: typeof API.buildKnowledgeEntries = input => entriesFor(input, guidance);
type Runtime = ReturnType<typeof API.createSessionKnowledgeRuntime>;
type Context = Awaited<ReturnType<SessionKnowledgeDependencies['projectContextRuntime']['readContext']>>;
type Memory = Awaited<ReturnType<SessionKnowledgeDependencies['agentMemoryRuntime']['readAll']>>;
const select = binding<{
  (context: Context | undefined, pins: SessionPins, summary: true): Omit<KnowledgeSummary, 'memory'>;
  (context: Context | undefined, pins: SessionPins, summary: false): Pick<Context, 'notes' | 'plans'>;
}>('sessionRuntime.selection');
const visible = binding<{
  (memory: Memory | undefined, summary: true): KnowledgeSummary['memory'];
  (memory: Memory | undefined, summary: false, enabled: boolean): MemoryIndex;
}>('sessionRuntime.visibility');
const pinsFor = binding<(session: Parameters<Runtime['readPins']>[0], schema: typeof pinCopies) => SessionPins>('sessionRuntime.pins');
const change = binding<(pins: SessionPins, kind: PinCopy['kind'], id: string, pinned: boolean, copy?: Pick<PinCopy, 'title' | 'body'>) => SessionPins>('sessionRuntime.pinChange');
const writesFor = binding<(entries: Partial<KnowledgeEntries>, held: ReadonlyMap<string, unknown> | undefined, lead: boolean) => [string, string][] | null>('sessionRuntime.writes');
type Worker = ReturnType<typeof workerLink>;
const toolEntries = binding<(entries: KnowledgeEntries, worker: Worker, host: boolean | null, failed: boolean, hint: string) => Partial<KnowledgeEntries>>('sessionRuntime.tools');
const teamEntries = binding<(update: Parameters<Runtime['syncTeam']>[2], remote: z.output<typeof remoteOwnerSchema> | undefined, worker: Worker, child: ReturnType<typeof childOwnerOf>, parent: ReturnType<typeof sessionParentId>) => Partial<KnowledgeEntries> | null>('sessionRuntime.team');
const readPins: Runtime['readPins'] = session => pinsFor(session, pinCopies);

export const createSessionKnowledgeRuntime: typeof API.createSessionKnowledgeRuntime = dependencies => {
  const {
    projectContextRuntime,
    agentMemoryRuntime,
    resolveProjectId,
    isAgentMemoryEnabled,
    isToolHost = async () => true,
    readAgentRules = async () => [],
    isMemoryToolAvailable,
    isSessionLinkingAvailable = null,
    isWorkNamingAvailable = async () => false,
    readCheckoutBranch = null,
    readPlaceholderBranch = null,
    isPageRenderingAvailable = async () => false,
    isSecretRequestAvailable = async () => false,
    isWorkflowAvailable = async () => false,
    hasProjectActions = async () => false,
    isMachineWorkAvailable = async () => false,
    readExtensionInstructions = async () => '',
    readLeadBrief = null,
    isLeadModelApprovalEnabled,
    readSessionMetadata = null,
    readTeamRules,
    persistSessionMetadata = null,
    instructionEntries = null,
  } = dependencies;

  const requireMetadataStore = () => {
    if (!readSessionMetadata || !persistSessionMetadata) {
      throw new Error('project knowledge needs a session metadata store');
    }
    return { readSessionMetadata, persistSessionMetadata };
  };

  const readStoredSession = async (sessionId: string) => {
    if (!readSessionMetadata) throw new TypeError('readSessionMetadata is not a function');
    return { metadata: await readSessionMetadata(sessionId) };
  };

  async function contextFor(project: string | null, pins: SessionPins) {
    if (project && (pins.notes.length || pins.plans.length)) return projectContextRuntime.readContext(project);
    return undefined;
  }
  async function readPinned(project: string | null, pins: SessionPins) {
    const context = select(await contextFor(project, pins), pins, false);
    const plans = await Promise.all(context.plans.map(async ({ id, title }) => {
      try {
        const content = await projectContextRuntime.readPlan(project ?? '', id);
        return { id, title, body: content?.body?.trim() || '' };
      } catch { return { id, title, body: '' }; }
    }));
    const notes = context.notes;
    for (const copy of pins.copies ?? []) {
      if (copy.kind === 'note') notes.push({ ...copy, createdAt: 0 });
      else plans.push(copy);
    }
    return { notes, plans };
  }
  async function readMemory(project: string | null, enabled: boolean) {
    if (enabled) {
      try { return await agentMemoryRuntime.readAll(project || null); } catch { return undefined; }
    }
    return undefined;
  }
  const collect: Runtime['collect'] = async (directory, pins = { notes: [], plans: [] }, send) => {
    const project = directory ? await resolveProjectId(directory) : '';
    const pinned = pins ? await readPinned(project, pins).catch(() => undefined) : undefined;
    const notes: KnowledgeNote[] | undefined = pinned?.notes;
    const plans: KnowledgePlan[] | undefined = pinned?.plans;
    const hostHasTools = await Promise.resolve(isToolHost(directory)).catch(() => null);
    const agentRules = hostHasTools === true && send
      ? await readAgentRules(send.sessionId, directory, send.nextAgent).catch(() => null)
      : [];
    const toolHost = agentRules ? hostHasTools : null;
    const has = (tool: string) => toolHost === true && agentRules !== null && !isActionDenied(agentRules, tool);
    const memoryEnabled = has(MEMORY_TOOL) && (isMemoryToolAvailable
      ? await isMemoryToolAvailable().catch(() => false)
      : true);
    const memory = visible(await readMemory(project, memoryEnabled), false, memoryEnabled);
    const linking = has(CONTROL_TOOL) && isSessionLinkingAvailable
      ? await Promise.resolve(isSessionLinkingAvailable()).catch(() => false)
      : false;
    const naming = linking && Boolean(directory)
      && await Promise.resolve(isWorkNamingAvailable(directory)).catch(() => false);
    const branch = linking && directory && readCheckoutBranch
      ? await Promise.resolve(readCheckoutBranch(directory)).catch(() => null)
      : null;
    const placeholder = branch && readPlaceholderBranch
      ? await Promise.resolve(readPlaceholderBranch(directory, branch)).then((name) => name === branch, () => false)
      : false;
    const checkout = branch !== null ? { directory, branch, placeholder } : null;

    const rendering = has(RENDER_TOOL) && await Promise.resolve(isPageRenderingAvailable()).catch(() => false);
    const secrets = has(SECRET_TOOL) && await Promise.resolve(isSecretRequestAvailable()).catch(() => false);
    const workflows = has(WORKFLOW_TOOL) && await Promise.resolve(isWorkflowAvailable()).catch(() => false);
    const projectActions = has(ACTIONS_TOOL) && Boolean(directory) && await Promise.resolve(hasProjectActions(directory)).catch(() => false);
    const machines = (linking || workflows) && await Promise.resolve(isMachineWorkAvailable()).catch(() => false);

    return { notes, plans, memory, linking, naming, rendering, secrets, workflows, projectActions, machines, checkout, toolHost };
  };
  const collectSummary: Runtime['collectSummary'] = async (directory, pins = { notes: [], plans: [] }) => {
    const project = directory ? await resolveProjectId(directory) : '';
    const context = select(await contextFor(project, pins), pins, true);
    const enabled = Boolean(project) && (!isAgentMemoryEnabled || await isAgentMemoryEnabled().catch(() => false));
    const summary: KnowledgeSummary = { notes: context.notes, plans: context.plans, memory: visible(await readMemory(project, enabled), true) };
    if (context.unreadablePlans) summary.unreadablePlans = context.unreadablePlans;
    return summary;
  };
  const collectSummaryForSession = async (sessionId: string, directory: string) => {
    const pins = readPins(readSessionMetadata ? await readStoredSession(sessionId) : null);
    const summary = await collectSummary(directory, pins);
    for (const copy of pins.copies ?? []) {
      if (copy.kind === 'note') summary.notes.push({ id: copy.id, body: copy.body });
      else summary.plans.push({ id: copy.id, title: copy.title });
    }
    return summary;
  };

  const writeEntries = async (sessionId: string, directory: string, entries: Partial<KnowledgeEntries>, requireLead = false) => {
    if (!instructionEntries) return false;
    const current = await instructionEntries.list?.(sessionId, directory).catch(() => undefined);
    const held = current && new Map(current.map(({ key, value }) => [key, value]));
    const changed = writesFor(entries, held, requireLead);
    if (!changed) return false;
    const writes = await Promise.allSettled(changed.map(([key, text]) => (text
      ? instructionEntries.put(sessionId, directory, key, text)
      : instructionEntries.remove(sessionId, directory, key))));
    const failed = writes.find((write) => write.status === 'rejected');
    if (failed) console.warn('[session-knowledge] entry write failed:', failed.reason?.message || failed.reason);
    return !failed;
  };

  const syncOnce = async (sessionId: string, directory: string, responseStyleInstruction?: string | null, nextAgent?: string) => {
    if (!instructionEntries || !sessionId) return false;
    try {
      const session = await readStoredSession(sessionId).catch(() => null);
      const { toolHost, ...collected } = await collect(directory, session ? readPins(session) : null, { sessionId, nextAgent });
      const built = buildKnowledgeEntries({
        ...collected, responseStyleInstruction,
        extensions: await readExtensionInstructions(directory).catch(() => null) ?? undefined,
        lead: await readLeadContext(sessionId, session),
      });
      const worker = workerLink(session?.metadata);
      const entries = toolEntries(built, worker, toolHost, Boolean(readSessionMetadata && !session), workerGuidance);
      if (session) {
        const child = childOwnerOf(session);
        if (!worker) {
          const authority = child && z.object({ authority: z.string() }).safeParse(session.metadata?.openchamber).data?.authority;
          entries[KNOWLEDGE_ENTRY_KEYS.authority] = authority ? `You decide: ${authority}` : '';
        }
        if (!child && !worker) entries[KNOWLEDGE_ENTRY_KEYS.teamRules] = '';
        else if (child?.kind !== 'remote' && !worker?.remoteOwner && readTeamRules) {
          const owner = sessionParentId(session);
          const rules = owner ? await readTeamRules(owner).catch(() => undefined) : undefined;
          if (rules !== undefined) entries[KNOWLEDGE_ENTRY_KEYS.teamRules] = rules?.trim() ?? '';
        }
      }
      return await writeEntries(sessionId, directory, entries);
    } catch (error) {
      console.warn('[session-knowledge] sync failed:', (hasProperties(error) ? error.message : undefined) || error);
      return false;
    }
  };

  const readLeadContext = async (sessionId: string, session: { metadata: SessionMetadata | undefined } | null): Promise<KnowledgeInput['lead'] | undefined> => {
    if (!session) return undefined;
    if (!readLead(session.metadata)) return null;
    const [brief, modelApproval] = await Promise.all([
      readLeadBrief?.(sessionId).catch(() => undefined),
      isLeadModelApprovalEnabled?.() ?? true,
    ]);
    return { brief, modelApproval };
  };

  const serializeSync = createKeyedSerializer();
  const syncLeadBrief = (sessionId: string, directory: string, decisions?: string) => serializeSync(sessionId, async () => {
    if (!instructionEntries || !readLeadBrief) return false;
    const { metadata } = await readStoredSession(sessionId);
    if (!readLead(metadata) || workerLink(metadata)) return false;
    const brief = await readLeadBrief(sessionId);
    if (!brief) return false;
    const entries: Partial<KnowledgeEntries> = { [KNOWLEDGE_ENTRY_KEYS.leadBrief]: brief };
    if (decisions !== undefined) entries[KNOWLEDGE_ENTRY_KEYS.leadDecisions] = decisions;
    return writeEntries(sessionId, directory, entries, true);
  });

  const sync = (sessionId: string, directory: string, responseStyleInstruction?: string | null, nextAgent?: string) =>
    serializeSync(sessionId, () => syncOnce(sessionId, directory, responseStyleInstruction, nextAgent));

  const syncTeam = (sessionId: string, directory: string, update: {
    owner: string; hub?: string; rules?: string | undefined; authority?: string | undefined;
  }) => serializeSync(sessionId, async () => {
    const session = await readStoredSession(sessionId).catch(() => null);
    if (!session) return false;
    const child = childOwnerOf(session);
    const worker = workerLink(session.metadata);
    const remote = child?.kind === 'remote' ? child : remoteOwnerSchema.safeParse(worker?.remoteOwner).data;
    const entries = teamEntries(update, remote, worker, child, sessionParentId(session));
    return entries ? writeEntries(sessionId, directory, entries) : false;
  });
  const serializePin = createKeyedSerializer();
  const setPin: Runtime['setPin'] = (sessionId, directory, kind, id, pinned, copy) => serializePin(sessionId, async () => {
    const store = requireMetadataStore();
    const pins = readPins(await readStoredSession(sessionId));
    const result = change(pins, kind, id, pinned, copy);
    await store.persistSessionMetadata(sessionId, directory, { openchamber: { project_context_pins: pins } });
    return result;
  });
  return { collect, collectSummary, collectSummaryForSession, sync, syncTeam, syncLeadBrief, readPins, setPin };
};
