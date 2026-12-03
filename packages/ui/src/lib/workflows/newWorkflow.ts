import { useSessionUIStore } from '@/sync/session-ui-store';

export type NewWorkflowStart = 'manual' | 'schedule' | 'event';

export type NewWorkflowPreset = { task: string; start: NewWorkflowStart; when: string };

export type NewWorkflowDraft = NewWorkflowPreset & {
  agent?: string;
  model?: { providerId: string; modelId: string };
  submission?: number;
};

export type NewWorkflowRequest = {
  task: string;
  start: NewWorkflowStart;
  when: string;
  timezone: string;
  edit: string | null;
};

export type NewWorkflowSender = {
  directory: string;
  providerID: string;
  modelID: string;
  agent: string | undefined;
  variant: string | undefined;
};

export const newWorkflowVisibleText = (request: NewWorkflowRequest, labels: { title: string; when: string }): string => {
  const lines = [labels.title, '', request.task.trim()];
  if (request.start !== 'manual' && request.when.trim()) lines.push('', `${labels.when}: ${request.when.trim()}`);
  return lines.join('\n');
};

const START_TEXT = {
  manual: () => 'It runs when the user starts it from the Workflows panel or asks for it. Add no triggers.',
  schedule: (request) => `It starts on its own on a schedule: "${request.when.trim() || 'ask the user when'}", time zone ${request.timezone}. Write that as a cron trigger in meta.triggers with this time zone.`,
  event: (request) => `It starts on its own on an event: "${request.when.trim() || 'ask the user which event'}". Pick the matching trigger (a webhook from the named service, a pull request event, or an extension's wait) and ask the user only if none fits.`,
} satisfies Record<NewWorkflowStart, (request: NewWorkflowRequest) => string>;

export const newWorkflowBrief = (request: NewWorkflowRequest): string => [
  request.edit
    ? `Change the saved OpenChamber workflow "${request.edit}" (.openchamber/workflows/${request.edit}.js in this project) as the user's message above says. Read the file first.`
    : 'Write an OpenChamber workflow for this project that does what the user\'s message above says.',
  'Use the openchamber_workflow tool: its script parameter describes the language. Read the parts of the project the task touches first, so the prompts name real paths and commands.',
  request.edit ? 'Keep its triggers and declared args as they are unless the message asks to change them.' : START_TEXT[request.start](request),
  'If the task needs input that changes from run to run (paths, numbers, a mode), declare it in meta.args so the Workflows panel asks for it before each run.',
  'Pick a model per phase: a cheap one for reading and checking against a fixed list, a strong one where a phase weighs judgement or writes what lands in the project.',
  `Check the script with workflow.check, then save it with workflow.save${request.edit ? ' and overwrite: true' : ''}. Do not run it.`,
  'Then tell the user in a few sentences what it does, its phases and models, and where they run it: the Workflows panel. If it has triggers, tell them the triggers stay off until they turn them on there.',
].join('\n\n');

export const startNewWorkflowSession = async (request: NewWorkflowRequest, sender: NewWorkflowSender, visibleText: string, title: string): Promise<string> => {
  const store = useSessionUIStore.getState();
  const session = await store.createSession(title, sender.directory, undefined, {
    model: { providerID: sender.providerID, id: sender.modelID, variant: sender.variant },
    agent: sender.agent,
  });
  if (!session) throw new Error('Could not create the session');
  await useSessionUIStore.getState().sendMessage(
    visibleText,
    sender.providerID,
    sender.modelID,
    sender.agent,
    undefined,
    undefined,
    [{ text: newWorkflowBrief(request), synthetic: true }],
    sender.variant ?? null,
    undefined,
    { sessionId: session.id },
  );
  return session.id;
};
