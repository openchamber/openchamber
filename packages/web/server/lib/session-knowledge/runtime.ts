import type {
  Checkout,
  KnowledgeEntries,
  KnowledgeInput,
  KnowledgeNote,
  KnowledgePlan,
  KnowledgeSummary,
  MemoryIndex,
  MemoryIndexMeasurement,
  MemoryTitle,
  SessionKnowledgeDependencies,
  SessionMetadata,
  SessionPins,
} from './contracts.js';
import { hasMessage, isNonEmptyString, isOpenChamberMetadata, isSessionMetadata, isStoredPins } from './guards.js';
import { z } from 'zod';
import type { PinCopy } from './contracts.js';

import { UI_BLOCKS_ASKING_GUIDANCE, UI_BLOCKS_GUIDANCE } from './ui-blocks-guidance.js';
import { leadGuidance } from '../session-lead/guidance.js';
import { readLead } from '../session-lead/metadata.js';
import { isActionDenied } from '../opencode/permission-rules.js';
import { workerGuidance, workerLink } from '../pools/worker-policy.js';
import { childOwnerOf, remoteOwnerSchema, sessionParentId } from '../session-lineage.js';
import { createKeyedSerializer } from '../shared/keyed-serializer.js';

const pinCopies = z.array(z.object({ kind: z.enum(['note', 'plan']), id: z.string(), body: z.string(), title: z.string() }));
const PINS_METADATA_KEY = 'project_context_pins';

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

const TOOL_ENTRY_KEYS = [
  KNOWLEDGE_ENTRY_KEYS.memory,
  KNOWLEDGE_ENTRY_KEYS.guidance,
  KNOWLEDGE_ENTRY_KEYS.naming,
  KNOWLEDGE_ENTRY_KEYS.machines,
  KNOWLEDGE_ENTRY_KEYS.actions,
  KNOWLEDGE_ENTRY_KEYS.render,
  KNOWLEDGE_ENTRY_KEYS.secrets,
  KNOWLEDGE_ENTRY_KEYS.workflow,
  KNOWLEDGE_ENTRY_KEYS.cards,
  KNOWLEDGE_ENTRY_KEYS.memoryRules,
  KNOWLEDGE_ENTRY_KEYS.checkout,
  KNOWLEDGE_ENTRY_KEYS.lead,
  KNOWLEDGE_ENTRY_KEYS.leadBrief,
  KNOWLEDGE_ENTRY_KEYS.leadDecisions,
] as const;

const CONTROL_TOOL = 'openchamber';
const MEMORY_TOOL = 'openchamber_memory';
const RENDER_TOOL = 'openchamber_render';
const SECRET_TOOL = 'openchamber_secret';
const WORKFLOW_TOOL = 'openchamber_workflow';
const ACTIONS_TOOL = 'openchamber_actions';

const KNOWLEDGE_MAX_LENGTH = 8000;

const truncate = (value: string) => (
  value.length <= KNOWLEDGE_MAX_LENGTH
    ? value
    : `${value.slice(0, KNOWLEDGE_MAX_LENGTH - 1)}…\n\n(truncated)`
);

const describeCheckout = ({ directory, branch, placeholder = false }: Checkout) => {
  if (!branch) return `This session works in \`${directory}\`, with no branch checked out.`;
  const where = `This session works in \`${directory}\`, on branch \`${branch}\`.`;
  return placeholder ? `${where} ${placeholderBranchGuidance(branch)}` : where;
};

const placeholderBranchGuidance = (branch: string) => `Its name \`${branch}\` is a placeholder OpenChamber generated, not one the user chose,`
  + ' and it is not pushed yet. Name the task with work.name, passing branch too: work.name renames the branch to it.'
  + " Follow the naming the repository's other branches use (`git branch -a`); with none, `<type>/<short-kebab-case>`"
  + ' with the conventional commit types, such as `fix/login-timeout`. No tool or app prefix.'
  + ' A placeholder made for an issue (`issue-180-merry-salamander`) keeps the issue number: work.name puts `180-` in front of'
  + " your name's last segment (`fix/180-login-timeout`) unless your name already has it.";

const memoryTitleLines = (entries: MemoryTitle[]) => entries
  .slice()
  .sort((a, b) => (b.updatedAt ?? b.createdAt) - (a.updatedAt ?? a.createdAt))
  .map((entry) => `- ${entry.title}`);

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

export const DISPATCH_GUIDANCE = 'Small tasks: subagent tool. session.create: prompt alone for a user chat, outcome and authority to delegate. An optional prompt adds context. For your own result (even if the user requested the chat), nested ownership comes only from openchamber session.create; outcome and authority set ownWork. In execute call tools.openchamber({action:"session.create",parameters:{outcome:"...",authority:"..."}}); tools.opencode.session.create cannot create an owned child.'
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

const memoryRules = ({ global, project, enabled }: MemoryIndex, isLead: boolean) => [
  enabled ? memorySaveGuidance(isLead) : '',
  enabled || global.length || project.length
    ? 'Memory titles only, newest first. Before acting read every relevant entry via openchamber_memory for conditions and reasons, once per conversation and again after summarization. Verify files, flags and commands.'
    : '',
].filter(Boolean).join('\n\n');

const buildMemoryBlock = ({ global, project, enabled = false, complete = false }: MemoryIndex) => {
  if (global.length === 0 && project.length === 0) {
    return enabled && complete ? 'Nothing is stored yet.' : '';
  }
  const scopes = [
    { heading: '### About the user', lines: memoryTitleLines(global) },
    { heading: '### About this project', lines: memoryTitleLines(project) },
  ].filter((scope) => scope.lines.length > 0);

  const OMITTED_NOTE_RESERVE = 120;
  let budget = KNOWLEDGE_MAX_LENGTH - OMITTED_NOTE_RESERVE
    - scopes.reduce((sum, scope) => sum + scope.heading.length + 4, 0);
  let omitted = 0;
  const sections = scopes.map((scope) => {
    const kept = [];
    for (const line of scope.lines) {
      if (line.length + 1 > budget) {
        budget = 0;
        omitted += 1;
        continue;
      }
      kept.push(line);
      budget -= line.length + 1;
    }
    return kept.length > 0 ? `${scope.heading}\n\n${kept.join('\n')}` : '';
  }).filter(Boolean);

  return [
    ...sections,
    ...(omitted > 0 ? [`${omitted} older titles did not fit here; memory.list gives every title.`] : []),
  ].join('\n\n');
};

export const measureMemoryIndex = ({ global, project }: Pick<MemoryIndex, 'global' | 'project'>): MemoryIndexMeasurement => {
  const block = buildMemoryBlock({ global, project, enabled: true, complete: true });
  const omitted = Number(/(\d+) older titles did not fit here/.exec(block)?.[1] ?? 0);
  return { budget: KNOWLEDGE_MAX_LENGTH, used: block.length, omitted };
};

const buildPinnedBlock = ({ notes, plans }: { notes: KnowledgeNote[]; plans: KnowledgePlan[] }) => {
  const sections = [];
  if (notes.length > 0) {
    const rendered = notes
      .slice()
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((note) => `- ${note.body.trim()}`)
      .join('\n');
    sections.push(`## Pinned notes\n\n${rendered}`);
  }
  for (const plan of plans) {
    sections.push(plan.body
      ? `## Pinned plan: ${plan.title}\n\n${plan.body}`
      : `## Pinned plan: ${plan.title}\n\n(plan content unavailable)`);
  }
  if (sections.length === 0) return '';

  return [
    'The user pinned the following project context.',
    ...sections,
  ].join('\n\n');
};

export const REPLY_COMMAND_GUIDANCE = 'Commands for the user to run: reply with a ```bash fence and end turn. Run uses the session folder without stdin; no prompts. Continue automatically on output.';

export const WORKFLOW_GUIDANCE = 'When a task has many similar independent pieces (a review per file, an audit across modules, a migration of many files) or needs cross-checks at scale, explicitly offer a workflow (openchamber_workflow runs many background agents). Do this even when only planning. Skip single features and short loops.'
  + ' Before proposing, look up models.list via tools.openchamber inside execute (await tools.openchamber({action:"models.list"})) or call openchamber directly if execute is unavailable. For each phase, propose a specific model from an available provider based on the capabilities needed and remaining quota when known. Unspecified agents inherit your model.'
  + ' For planning only, give the workflow proposal in your reply without asking for approval yet. Run on request after chat approval of plan and models even with auto-approval; never start one unasked.';

export const SECRET_REQUEST_GUIDANCE = 'Always request API keys, tokens, passwords and other secrets privately via openchamber_secret (action "secret.request" for a file, "secret.run" for a command). Never ask for them in chat text. Call secret.list before asking for a new one and reuse a listed name exactly.';

export const PROJECT_ACTIONS_GUIDANCE = 'Start this app via saved actions.list then actions.run (tools.openchamber_actions in execute or direct if unavailable). Avoid duplicate shell runs.';

export const MACHINES_GUIDANCE = 'machines.list: names, reach, versions and project folders. Run here unless the user requested a specific machine. For that machine use target {kind:"node",node:"id or name"} (openchamber session.create, models.search). Use project-relative prompts. Missing project: project menu → Use on a machine….';

export const WORKFLOW_MACHINES_GUIDANCE = 'For a machine the user requested, use workflow agent target {kind:"node",node:"name"}; omit with forkFrom. Remote uses host default model, needs project there and relative paths.';

export const buildKnowledgeEntries = ({ notes, plans, memory, linking = false, naming = false, rendering = false, secrets = false, workflows = false, projectActions = false, machines = false, checkout = null, responseStyleInstruction, extensions, lead }: KnowledgeInput) => {
  const isLead = linking && Boolean(lead);
  const directTools = [rendering ? RENDER_TOOL : '', secrets ? SECRET_TOOL : '', workflows ? WORKFLOW_TOOL : ''].filter(Boolean);
  const entries: KnowledgeEntries = {
    [KNOWLEDGE_ENTRY_KEYS.memoryRules]: memoryRules(memory, isLead),
    [KNOWLEDGE_ENTRY_KEYS.memory]: truncate(buildMemoryBlock(memory)),
    [KNOWLEDGE_ENTRY_KEYS.guidance]: linking ? [
      SESSION_LINK_GUIDANCE, WAIT_GUIDANCE,
      ...(isLead ? [] : [DISPATCH_GUIDANCE, WAKE_REPLY_GUIDANCE]),
    ].join('\n\n') : '',
    [KNOWLEDGE_ENTRY_KEYS.naming]: linking && naming ? WORK_NAME_GUIDANCE : '',
    [KNOWLEDGE_ENTRY_KEYS.render]: rendering ? [
      isLead ? LEAD_UI_BLOCKS_GUIDANCE : UI_BLOCKS_GUIDANCE,
      isLead ? SHOW_PAGE_GUIDANCE : RENDER_PAGE_GUIDANCE,
      REPLY_COMMAND_GUIDANCE,
    ].join('\n\n') : '',
    [KNOWLEDGE_ENTRY_KEYS.secrets]: secrets ? SECRET_REQUEST_GUIDANCE : '',
    [KNOWLEDGE_ENTRY_KEYS.workflow]: workflows && !isLead ? WORKFLOW_GUIDANCE : '',
    [KNOWLEDGE_ENTRY_KEYS.cards]: directTools.length ? directToolsGuidance(directTools) : '',
    [KNOWLEDGE_ENTRY_KEYS.actions]: projectActions ? PROJECT_ACTIONS_GUIDANCE : '',
    [KNOWLEDGE_ENTRY_KEYS.machines]: [
      machines && linking ? MACHINES_GUIDANCE : '',
      machines && workflows ? WORKFLOW_MACHINES_GUIDANCE : '',
    ].filter(Boolean).join('\n\n'),
  };
  if (notes && plans) entries[KNOWLEDGE_ENTRY_KEYS.pinned] = truncate(buildPinnedBlock({ notes, plans }));
  if (responseStyleInstruction !== undefined) {
    entries[KNOWLEDGE_ENTRY_KEYS.responseStyle] = (responseStyleInstruction ?? '').trim();
  }
  if (extensions !== undefined) entries[KNOWLEDGE_ENTRY_KEYS.extensions] = truncate(extensions);
  if (!linking) entries[KNOWLEDGE_ENTRY_KEYS.checkout] = '';
  else if (checkout) entries[KNOWLEDGE_ENTRY_KEYS.checkout] = describeCheckout(checkout);
  if (!linking || lead === null) {
    entries[KNOWLEDGE_ENTRY_KEYS.lead] = '';
    entries[KNOWLEDGE_ENTRY_KEYS.leadBrief] = '';
    entries[KNOWLEDGE_ENTRY_KEYS.leadDecisions] = '';
  } else if (lead) {
    entries[KNOWLEDGE_ENTRY_KEYS.lead] = leadGuidance(lead.modelApproval);
    if (lead.brief !== undefined) entries[KNOWLEDGE_ENTRY_KEYS.leadBrief] = lead.brief ?? 'This lead has no brief yet. Get its path with lead.brief.';
  }
  return entries;
};

export const createSessionKnowledgeRuntime = (dependencies: SessionKnowledgeDependencies) => {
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

  const readPins = (session?: { metadata?: unknown } | null): SessionPins => {
    const metadata = isSessionMetadata(session?.metadata) ? session.metadata : {};
    const openchamber = isOpenChamberMetadata(metadata.openchamber) ? metadata.openchamber : {};
    const pins = isStoredPins(openchamber[PINS_METADATA_KEY]) ? openchamber[PINS_METADATA_KEY] : {};
    const copies = pinCopies.safeParse(pins.copies);
    const result: SessionPins = {
      notes: Array.isArray(pins.notes)
        ? [...new Set(pins.notes.filter(isNonEmptyString).map((entry) => entry.trim()))]
        : [],
      plans: Array.isArray(pins.plans)
        ? [...new Set(pins.plans.filter(isNonEmptyString).map((entry) => entry.trim()))]
        : [],
    };
    if (copies.success) result.copies = copies.data;
    return result;
  };

  const collect = async (directory: string, pins: SessionPins | null = { notes: [], plans: [] }, send?: { sessionId: string; nextAgent?: string | undefined }) => {
    const projectId = directory ? await resolveProjectId(directory) : '';

    let notes: KnowledgeNote[] | undefined = [];
    let plans: KnowledgePlan[] | undefined = [];
    if (!pins) {
      notes = undefined;
      plans = undefined;
    } else if (projectId && (pins.notes.length > 0 || pins.plans.length > 0)) {
      try {
        const context = await projectContextRuntime.readContext(projectId);
        const noteIds = new Set(pins.notes);
        const planIds = new Set(pins.plans);
        notes = (context.notes || []).filter((note) => noteIds.has(note.id));
        const pinnedPlans = (context.plans || []).filter((plan) => planIds.has(plan.id));
        plans = await Promise.all(pinnedPlans.map(async (plan) => {
          try {
            const content = await projectContextRuntime.readPlan(projectId, plan.id);
            return { id: plan.id, title: plan.title, body: content?.body?.trim() || '' };
          } catch {
            return { id: plan.id, title: plan.title, body: '' };
          }
        }));
      } catch {
        notes = undefined;
        plans = undefined;
      }
    }

    for (const copy of pins?.copies ?? []) {
      if (copy.kind === 'note') notes?.push({ ...copy, createdAt: 0 });
      else plans?.push(copy);
    }
    const hostHasTools = await Promise.resolve(isToolHost(directory)).catch(() => null);
    const agentRules = hostHasTools === true && send
      ? await readAgentRules(send.sessionId, directory, send.nextAgent).catch(() => null)
      : [];
    const toolHost = agentRules ? hostHasTools : null;
    const has = (tool: string) => toolHost === true && agentRules !== null && !isActionDenied(agentRules, tool);

    let memory: MemoryIndex = { global: [], project: [], enabled: false, complete: false };
    const memoryEnabled = has(MEMORY_TOOL) && (isMemoryToolAvailable
      ? await isMemoryToolAvailable().catch(() => false)
      : true);
    if (memoryEnabled) {
      try {
        const stored = await agentMemoryRuntime.readAll(projectId || null);
        const visible = (entries: MemoryTitle[]) => entries.filter((entry) => !entry.flagged);
        memory = {
          global: stored.globalFailed ? [] : visible(stored.global),
          project: stored.projectFailed ? [] : visible(stored.project),
          enabled: true,
          complete: !stored.globalFailed && !stored.projectFailed,
        };
      } catch {
        memory = { global: [], project: [], enabled: true, complete: false };
      }
    }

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

  const collectSummary = async (directory: string, pins: SessionPins = { notes: [], plans: [] }): Promise<KnowledgeSummary> => {
    const projectId = directory ? await resolveProjectId(directory) : '';
    const empty = { notes: [], plans: [], memory: { global: 0, project: 0 } };
    if (!projectId) return empty;

    let notes: KnowledgeSummary['notes'] = [];
    let plans: KnowledgeSummary['plans'] = [];
    let unreadablePlans: string[] = [];
    if (pins.notes.length > 0 || pins.plans.length > 0) {
      const context = await projectContextRuntime.readContext(projectId);
      const noteIds = new Set(pins.notes);
      const planIds = new Set(pins.plans);
      notes = (context.notes || []).filter((note) => noteIds.has(note.id))
        .map((note) => ({ id: note.id, body: note.body, origin: note.origin ?? null }));
      plans = (context.plans || []).filter((plan) => planIds.has(plan.id))
        .map((plan) => ({ id: plan.id, title: plan.title }));
      if (context.sharedPlansError) {
        const readable = new Set(plans.map((plan) => plan.id));
        unreadablePlans = pins.plans.filter((id) => !readable.has(id));
      }
    }

    let memory = { global: 0, project: 0 };
    const memoryEnabled = isAgentMemoryEnabled
      ? await isAgentMemoryEnabled().catch(() => false)
      : true;
    if (memoryEnabled) {
      try {
        const stored = await agentMemoryRuntime.readAll(projectId);
        memory = {
          global: stored.globalFailed ? 0 : stored.global.length,
          project: stored.projectFailed ? 0 : stored.project.length,
        };
      } catch {
        memory = { global: 0, project: 0 };
      }
    }

    const summary: KnowledgeSummary = { notes, plans, memory };
    if (unreadablePlans.length > 0) summary.unreadablePlans = unreadablePlans;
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
    if (requireLead && !held?.has(KNOWLEDGE_ENTRY_KEYS.lead)) return false;
    const changed = Object.entries(entries).filter(([key, text]) =>
      !held || (text ? held.get(key) !== text : held.has(key)));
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
      const entries: Partial<KnowledgeEntries> = buildKnowledgeEntries({
        ...collected,
        responseStyleInstruction,
        extensions: await readExtensionInstructions(directory).catch(() => null) ?? undefined,
        lead: await readLeadContext(sessionId, session),
      });
      if (workerLink(session?.metadata)) {
        for (const key of TOOL_ENTRY_KEYS) {
          if (key !== KNOWLEDGE_ENTRY_KEYS.checkout && key !== KNOWLEDGE_ENTRY_KEYS.memory &&
              key !== KNOWLEDGE_ENTRY_KEYS.memoryRules && key !== KNOWLEDGE_ENTRY_KEYS.actions) entries[key] = '';
        }
        entries[KNOWLEDGE_ENTRY_KEYS.guidance] = workerGuidance;
      } else if (toolHost === null || (readSessionMetadata && !session)) {
        for (const key of TOOL_ENTRY_KEYS) if (toolHost === null || entries[key]) delete entries[key];
      }
      if (session) {
        const child = childOwnerOf(session);
        const worker = workerLink(session.metadata);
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
      console.warn('[session-knowledge] sync failed:', (hasMessage(error) ? error.message : undefined) || error);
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
    if (update.hub) {
      if (!remote || remote.hub !== update.hub || remote.sessionId !== update.owner) return false;
    } else if (remote || (!child && !worker) || sessionParentId(session) !== update.owner) return false;
    const entries: Partial<KnowledgeEntries> = {};
    if (update.rules !== undefined) entries[KNOWLEDGE_ENTRY_KEYS.teamRules] = update.rules.trim();
    if (update.authority !== undefined && worker) entries[KNOWLEDGE_ENTRY_KEYS.authority] = update.authority ? `You decide: ${update.authority}` : '';
    return writeEntries(sessionId, directory, entries);
  });

  const serializePin = createKeyedSerializer();
  const setPin = (sessionId: string, directory: string, kind: 'note' | 'plan', id: string, pinned: boolean, copy?: Pick<PinCopy, 'body' | 'title'>): Promise<SessionPins> => serializePin(sessionId, async () => {
    const { persistSessionMetadata } = requireMetadataStore();
    const pins = readPins(await readStoredSession(sessionId));
    const key = kind === 'note' ? 'notes' : 'plans';
    const next = new Set(pins[key]);
    if (pinned && !copy) next.add(id);
    else next.delete(id);
    const copies = pins.copies?.filter((item) => item.id !== id || item.kind !== kind) ?? [];
    if (pinned && copy) copies.push({ ...copy, id, kind });
    const stored = { ...pins, [key]: [...next] };
    if (copies.length || pins.copies) stored.copies = copies;
    await persistSessionMetadata(sessionId, directory, {
      openchamber: { [PINS_METADATA_KEY]: stored },
    });
    return {
      notes: [...stored.notes, ...copies.filter((item) => item.kind === 'note').map((item) => item.id)],
      plans: [...stored.plans, ...copies.filter((item) => item.kind === 'plan').map((item) => item.id)],
    };
  });

  return {
    collect,
    collectSummary,
    collectSummaryForSession,
    sync,
    syncTeam,
    syncLeadBrief,
    readPins,
    setPin,
  };
};
