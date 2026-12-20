import type { ScheduledTask } from '@/lib/scheduledTasksApi';
import type { I18nKey, I18nParams } from '@/lib/i18n';
import { isValidCronExpression } from '@/lib/cron';
import { canonicalizeTimezone } from '@/lib/timezones';

export type ScheduledTaskDraft = {
  id?: string;
  sessionMode: 'new' | 'existing';
  targetSessionId: string;
  name: string;
  enabled: boolean;
  schedule: {
    kind: 'daily' | 'weekly' | 'once' | 'cron';
    times: string[];
    onceDate: string;
    onceTime: string;
    weekdays: number[];
    timezone: string;
    cronExpression: string;
  };
  execution: {
    prompt: string;
    check: string;
    checkOnChange: boolean;
    providerID: string;
    modelID: string;
    variant: string;
    agent: string;
    useDefaults: boolean;
    goalEnabled: boolean;
    goalTokenBudget: number | null;
    permissionAutoAccept: boolean;
  };
  runInWorktree: boolean;
  baseBranch: string;
  cleanupWorktree: boolean;
  state?: ScheduledTask['state'];
  choices: { model: Choice; variant: Choice; agent: Choice };
  choicesFrom?: string;
  awaitsCatalog?: boolean;
};

type Choice = 'default' | 'picked' | 'carried';

const normalizeDraftTimes = (task: ScheduledTask | null): string[] => {
  if (!task) {
    return ['09:00'];
  }
  const candidates = Array.isArray(task.schedule.times)
    ? task.schedule.times
    : (task.schedule.time ? [task.schedule.time] : []);

  const valid = candidates
    .filter((value) => typeof value === 'string' && /^([01]\d|2[0-3]):([0-5]\d)$/.test(value))
    .map((value) => value.trim());

  const unique = Array.from(new Set(valid)).sort((a, b) => a.localeCompare(b));
  return unique.length > 0 ? unique : ['09:00'];
};

export const needsDirectoryDefaults = ({ execution, choices }: ScheduledTaskDraft): boolean =>
  Object.values(choices).includes('carried')
  || (!execution.useDefaults && (choices.model === 'default' || choices.agent === 'default'));

type DirectoryDefaults = { providerId: string; modelId: string; variant?: string | null; agentName: string | undefined };
const NO_DEFAULTS: DirectoryDefaults = { providerId: '', modelId: '', agentName: undefined };

type Offer = 'offered' | 'missing' | 'unknown';

const CHOICE_AFTER_CHECK = { offered: 'picked', missing: 'default', unknown: 'carried' } as const;

export type DirectoryOffers = {
  model: (providerID: string, modelID: string) => Offer;
  variant: (providerID: string, modelID: string, variant: string) => Offer;
  agent: (name: string) => Offer;
};

const fillDefaults = (draft: ScheduledTaskDraft, defaults: DirectoryDefaults): ScheduledTaskDraft => {
  const execution = { ...draft.execution };
  if (draft.choices.model === 'default') {
    execution.providerID = defaults.providerId;
    execution.modelID = defaults.modelId;
    if (draft.choices.variant === 'default') execution.variant = defaults.variant ?? '';
  }
  if (draft.choices.agent === 'default') execution.agent = defaults.agentName ?? '';
  return { ...draft, execution };
};

export const enterDirectory = (draft: ScheduledTaskDraft, directory: string, retargeted: boolean): ScheduledTaskDraft => {
  const carry = (choice: Choice): Choice => (choice === 'picked' ? 'carried' : choice);
  const { model, variant, agent } = draft.choices;
  const moved = draft.choicesFrom !== undefined || retargeted;
  return {
    ...fillDefaults(draft, NO_DEFAULTS),
    choicesFrom: directory,
    awaitsCatalog: false,
    choices: moved ? { model: carry(model), variant: carry(variant), agent: carry(agent) } : draft.choices,
  };
};

export const applyDirectoryDefaults = (
  draft: ScheduledTaskDraft,
  answer: DirectoryDefaults | null,
  offers: DirectoryOffers,
): ScheduledTaskDraft => {
  if (!needsDirectoryDefaults(draft)) return draft;
  const settle = (choice: Choice, value: string, offer: () => Offer): Choice => {
    if (choice !== 'carried') return choice;
    return value ? CHOICE_AFTER_CHECK[offer()] : 'picked';
  };
  const defaults = draft.execution.useDefaults ? NO_DEFAULTS : answer ?? NO_DEFAULTS;
  const filled = fillDefaults({
    ...draft,
    choices: {
      model: settle(draft.choices.model, draft.execution.modelID, () => offers.model(draft.execution.providerID, draft.execution.modelID)),
      agent: settle(draft.choices.agent, draft.execution.agent, () => offers.agent(draft.execution.agent)),
      variant: draft.choices.variant,
    },
  }, defaults);
  const { providerID, modelID, variant } = filled.execution;
  const variantChoice = settle(draft.choices.variant, variant, () => offers.variant(providerID, modelID, variant));
  const dropsVariant = variantChoice !== draft.choices.variant && variantChoice === 'default';
  const choices = { ...filled.choices, variant: variantChoice };
  return fillDefaults({
    ...filled,
    choices,
    awaitsCatalog: Object.values(choices).includes('carried'),
    execution: { ...filled.execution, variant: dropsVariant ? '' : variant },
  }, defaults);
};

export const toDraft = (task: ScheduledTask | null): ScheduledTaskDraft => {
  const timezoneFallback = canonicalizeTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
  if (!task) {
    return {
      name: '',
      sessionMode: 'new',
      targetSessionId: '',
      enabled: true,
      schedule: {
        kind: 'daily',
        times: ['09:00'],
        onceDate: getLocalDateISO(),
        onceTime: '09:00',
        weekdays: [1],
        timezone: timezoneFallback,
        cronExpression: '',
      },
      execution: {
        prompt: '',
        check: '',
        checkOnChange: false,
        providerID: '',
        modelID: '',
        variant: '',
        agent: '',
        useDefaults: false,
        goalEnabled: false,
        goalTokenBudget: null,
        permissionAutoAccept: false,
      },
      runInWorktree: false,
      baseBranch: '',
      cleanupWorktree: true,
      choices: { model: 'default', variant: 'default', agent: 'default' },
    };
  }

  return {
    id: task.id,
    sessionMode: task.targetSessionId ? 'existing' : 'new',
    targetSessionId: task.targetSessionId || '',
    name: task.name,
    enabled: task.enabled,
    schedule: {
      kind: task.schedule.kind === 'cron'
        ? 'cron'
        : (task.schedule.kind === 'once'
          ? 'once'
          : (task.schedule.kind === 'weekly' ? 'weekly' : 'daily')),
      times: normalizeDraftTimes(task),
      onceDate: typeof task.schedule.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(task.schedule.date)
        ? task.schedule.date
        : getLocalDateISO(),
      onceTime: typeof task.schedule.time === 'string' && /^([01]\d|2[0-3]):([0-5]\d)$/.test(task.schedule.time)
        ? task.schedule.time
        : '09:00',
      weekdays: Array.isArray(task.schedule.weekdays) ? task.schedule.weekdays : [1],
      timezone: canonicalizeTimezone(task.schedule.timezone || timezoneFallback),
      cronExpression: task.schedule.kind === 'cron' && typeof task.schedule.cron === 'string'
        ? task.schedule.cron
        : '',
    },
    execution: {
      prompt: task.execution.prompt,
      check: task.execution.check || '',
      checkOnChange: task.execution.checkOnChange === true,
      providerID: task.execution.providerID || '',
      modelID: task.execution.modelID || '',
      variant: task.execution.variant || '',
      agent: task.execution.agent || '',
      useDefaults: task.execution.useDefaults === true,
      goalEnabled: task.execution.goalEnabled === true,
      goalTokenBudget: typeof task.execution.goalTokenBudget === 'number' && task.execution.goalTokenBudget > 0
        ? task.execution.goalTokenBudget
        : null,
      permissionAutoAccept: task.execution.permissionAutoAccept === true,
    },
    runInWorktree: task.runInWorktree === true,
    baseBranch: task.baseBranch || '',
    cleanupWorktree: task.cleanupWorktree !== false,
    state: task.state,
    choices: { model: task.execution.modelID ? 'picked' : 'default', variant: 'picked', agent: 'picked' },
  };
};

export const validateDraft = (draft: ScheduledTaskDraft, t: (key: I18nKey, params?: I18nParams) => string): string | null => {
  if (draft.sessionMode === 'existing' && !draft.targetSessionId) return t('sessions.scheduledTasks.editor.targetRequired');
  if (!draft.name.trim()) {
    return t('sessions.scheduledTasks.editor.validation.taskNameRequired');
  }
  if (!draft.execution.prompt.trim()) {
    return t('sessions.scheduledTasks.editor.validation.promptRequired');
  }
  if (!draft.execution.useDefaults && (!draft.execution.providerID.trim() || !draft.execution.modelID.trim())) {
    return t('sessions.scheduledTasks.editor.validation.modelRequired');
  }

  if (draft.schedule.kind === 'once') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.schedule.onceDate)) {
      return t('sessions.scheduledTasks.editor.validation.dateFormat');
    }
    if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(draft.schedule.onceTime)) {
      return t('sessions.scheduledTasks.editor.validation.timeFormat');
    }
  } else if (draft.schedule.kind === 'cron') {
    if (!draft.schedule.cronExpression.trim()) {
      return t('sessions.scheduledTasks.editor.validation.cronRequired');
    }
    const cronResult = isValidCronExpression(draft.schedule.cronExpression);
    if (!cronResult.valid) {
      return t('sessions.scheduledTasks.editor.validation.cronInvalid');
    }
  } else {
    const validTimes = draft.schedule.times.filter((value) => /^([01]\d|2[0-3]):([0-5]\d)$/.test(value));
    if (validTimes.length === 0) {
      return t('sessions.scheduledTasks.editor.validation.atLeastOneTime');
    }
  }

  if (draft.schedule.kind === 'weekly' && draft.schedule.weekdays.length === 0) {
    return t('sessions.scheduledTasks.editor.validation.atLeastOneWeekday');
  }

  if (!draft.schedule.timezone.trim()) {
    return t('sessions.scheduledTasks.editor.validation.timezoneRequired');
  }

  return null;
};

const dedupeSortTimes = (times: string[]) => {
  const filtered = times.filter((value) => /^([01]\d|2[0-3]):([0-5]\d)$/.test(value));
  return Array.from(new Set(filtered)).sort((a, b) => a.localeCompare(b));
};

export const buildScheduledTaskPayload = (draft: ScheduledTaskDraft): Partial<ScheduledTask> => {
  const execution: ScheduledTask['execution'] = {
    prompt: draft.execution.prompt,
    ...(draft.execution.useDefaults ? { useDefaults: true } : {}),
    providerID: draft.execution.providerID,
    modelID: draft.execution.modelID,
    ...(draft.execution.variant.trim() ? { variant: draft.execution.variant.trim() } : {}),
    ...(draft.execution.agent.trim() ? { agent: draft.execution.agent.trim() } : {}),
    ...(draft.execution.permissionAutoAccept ? { permissionAutoAccept: true } : {}),
    ...(draft.execution.goalEnabled ? { goalEnabled: true } : {}),
    ...(draft.execution.goalEnabled && draft.execution.goalTokenBudget
      ? { goalTokenBudget: draft.execution.goalTokenBudget }
      : {}),
  };
  const check = draft.execution.check.trim();
  if (check) execution.check = check;
  if (check && draft.execution.checkOnChange) execution.checkOnChange = true;
  const payload: Partial<ScheduledTask> = {
    ...(draft.id ? { id: draft.id } : {}),
    name: draft.name.trim(),
    targetSessionId: draft.sessionMode === 'existing' ? draft.targetSessionId : '',
    enabled: draft.enabled,
    schedule: {
      kind: draft.schedule.kind,
      timezone: draft.schedule.timezone.trim(),
      ...(draft.schedule.kind === 'cron'
        ? { cron: draft.schedule.cronExpression.trim() }
        : draft.schedule.kind === 'once'
          ? {
              date: draft.schedule.onceDate,
              time: draft.schedule.onceTime,
          }
          : {
              times: dedupeSortTimes(draft.schedule.times),
              ...(draft.schedule.kind === 'weekly' ? { weekdays: draft.schedule.weekdays } : {}),
            }),
    },
    execution,
  };
  if (draft.sessionMode === 'new') {
    payload.runInWorktree = draft.runInWorktree;
    payload.baseBranch = draft.baseBranch.trim();
    payload.cleanupWorktree = draft.cleanupWorktree;
  }
  return payload;
};

function getLocalDateISO(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
