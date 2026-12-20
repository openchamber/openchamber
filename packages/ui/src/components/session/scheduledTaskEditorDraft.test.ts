import { describe, expect, test } from 'bun:test';

import {
  applyDirectoryDefaults,
  buildScheduledTaskPayload,
  enterDirectory,
  needsDirectoryDefaults,
  toDraft,
  type DirectoryOffers,
  type ScheduledTaskDraft,
} from './scheduledTaskEditorDraft';
import type { ScheduledTask } from '@/lib/scheduledTasksApi';

const baseTask: ScheduledTask = {
  id: 'task-1',
  name: 'Nightly sweep',
  enabled: true,
  targetSessionId: undefined,
  schedule: { kind: 'daily', times: ['09:00'] },
  execution: { prompt: 'sweep', providerID: 'p', modelID: 'm' },
  state: { createdAt: 1, updatedAt: 1 },
};

describe('scheduledTaskEditorDraft.toDraft', () => {
  test('defaults carry isolation off with no base branch', () => {
    const draft = toDraft(null);
    expect(draft.runInWorktree).toBe(false);
    expect(draft.baseBranch).toBe('');
  });

  test('keeps the stored isolation fields of a project-scope task', () => {
    const draft = toDraft({ ...baseTask, runInWorktree: true, baseBranch: ' release/10 ' });
    expect(draft.runInWorktree).toBe(true);
    expect(draft.baseBranch).toBe(' release/10 ');
  });

  test('an absent field reads as isolation off', () => {
    const draft = toDraft(baseTask);
    expect(draft.runInWorktree).toBe(false);
    expect(draft.baseBranch).toBe('');
  });
});

describe('scheduledTaskEditorDraft.buildScheduledTaskPayload', () => {
  test('sends the isolation fields for a new-session task', () => {
    const draft: ScheduledTaskDraft = {
      ...toDraft(baseTask),
      runInWorktree: true,
      baseBranch: 'release/10',
    };
    const payload = buildScheduledTaskPayload(draft);
    expect(payload.runInWorktree).toBe(true);
    expect(payload.baseBranch).toBe('release/10');
  });

  test('an existing-session task omits isolation fields', () => {
    const draft: ScheduledTaskDraft = {
      ...toDraft(null),
      sessionMode: 'existing',
      targetSessionId: 'ses-1',
      runInWorktree: true,
      baseBranch: 'release/10',
    };
    const payload = buildScheduledTaskPayload(draft);
    expect(payload.targetSessionId).toBe('ses-1');
    expect('runInWorktree' in payload).toBe(false);
    expect('baseBranch' in payload).toBe(false);
  });

  test('turning isolation off persists the switch but keeps the chosen branch', () => {
    const draft: ScheduledTaskDraft = {
      ...toDraft(null),
      runInWorktree: false,
      baseBranch: '  release/10  ',
    };
    const payload = buildScheduledTaskPayload(draft);
    expect(payload.runInWorktree).toBe(false);
    expect(payload.baseBranch).toBe('release/10');
  });

  test('an empty base branch is sent as an explicit clear', () => {
    const draft: ScheduledTaskDraft = {
      ...toDraft(null),
      runInWorktree: true,
      baseBranch: '   ',
    };
    const payload = buildScheduledTaskPayload(draft);
    expect(payload.runInWorktree).toBe(true);
    expect(payload.baseBranch).toBe('');
  });

  test('cleanup defaults on and is sent with the isolation fields', () => {
    const fresh = buildScheduledTaskPayload({
      ...toDraft(null),
      runInWorktree: true,
      baseBranch: 'main',
    });
    expect(fresh.cleanupWorktree).toBe(true);

    const keeping = buildScheduledTaskPayload({
      ...toDraft(null),
      runInWorktree: true,
      baseBranch: 'main',
      cleanupWorktree: false,
    });
    expect(keeping.cleanupWorktree).toBe(false);
  });

  test('a task that keeps its worktree reads back as cleanup off', () => {
    const draft = toDraft({ ...baseTask, cleanupWorktree: false });
    expect(draft.cleanupWorktree).toBe(false);
    // Absent means cleanup, which is what isolation did before the field existed.
    expect(toDraft(baseTask).cleanupWorktree).toBe(true);
  });

  test('an existing-session task omits the cleanup choice', () => {
    const draft: ScheduledTaskDraft = {
      ...toDraft(null),
      sessionMode: 'existing',
      targetSessionId: 'ses-1',
      runInWorktree: true,
      cleanupWorktree: false,
    };
    const payload = buildScheduledTaskPayload(draft);
    expect('cleanupWorktree' in payload).toBe(false);
  });

  test('a stored check reads back into the editor and saves trimmed', () => {
    const draft = toDraft({ ...baseTask, execution: { ...baseTask.execution, check: 'gh issue list' } });
    expect(draft.execution.check).toBe('gh issue list');
    expect(toDraft(baseTask).execution.check).toBe('');

    const payload = buildScheduledTaskPayload({ ...draft, execution: { ...draft.execution, check: '  gh issue list  \n' } });
    expect(payload.execution?.check).toBe('gh issue list');
  });

  test('an empty check is left out, so saving removes it', () => {
    const draft = toDraft({ ...baseTask, execution: { ...baseTask.execution, check: 'gh issue list' } });
    const payload = buildScheduledTaskPayload({ ...draft, execution: { ...draft.execution, check: '   ' } });
    expect(payload.execution && 'check' in payload.execution).toBe(false);
  });

  test('a task saved from the editor keeps skipping unchanged output, until its check is removed', () => {
    const draft = toDraft({ ...baseTask, execution: { ...baseTask.execution, check: 'df -h', checkOnChange: true } });
    expect(buildScheduledTaskPayload(draft).execution?.checkOnChange).toBe(true);
    expect('checkOnChange' in buildScheduledTaskPayload(toDraft(baseTask)).execution!).toBe(false);
    const cleared = buildScheduledTaskPayload({ ...draft, execution: { ...draft.execution, check: '' } });
    expect('checkOnChange' in cleared.execution!).toBe(false);
  });
});

const choices = ({ execution }: ScheduledTaskDraft) => [execution.providerID, execution.modelID, execution.variant, execution.agent];
const offering = (models: Record<string, string[]>, agents: string[]): DirectoryOffers => ({
  model: (providerID, modelID) => (`${providerID}/${modelID}` in models ? 'offered' : 'missing'),
  variant: (providerID, modelID, variant) => (models[`${providerID}/${modelID}`]?.includes(variant) ? 'offered' : 'missing'),
  agent: (name) => (agents.includes(name) ? 'offered' : 'missing'),
});
const defaults = { providerId: 'beta-lab', modelId: 'beta-model', variant: 'low', agentName: 'beta-agent' };
const betaOffers = offering({ 'beta-lab/beta-model': ['low', 'high'], 'shared/swift': ['high'] }, ['beta-agent', 'plan']);

describe('scheduledTaskEditorDraft.applyDirectoryDefaults', () => {
  test('a fresh draft takes the directory defaults', () => {
    expect(choices(applyDirectoryDefaults(toDraft(null), defaults, betaOffers))).toEqual(['beta-lab', 'beta-model', 'low', 'beta-agent']);
  });

  test('a model and agent the user picked while the defaults resolved stay', () => {
    const draft = toDraft(null);
    const picked: ScheduledTaskDraft = { ...draft, execution: { ...draft.execution, providerID: 'acme', modelID: 'swift', agent: 'plan' }, choices: { model: 'picked', variant: 'default', agent: 'picked' } };
    expect(choices(applyDirectoryDefaults(picked, defaults, betaOffers))).toEqual(['acme', 'swift', '', 'plan']);
    expect(needsDirectoryDefaults(picked)).toBe(false);
  });

  test('a thinking level the user changed while the defaults resolved stays', () => {
    const draft = toDraft(null);
    const changed: ScheduledTaskDraft = { ...draft, execution: { ...draft.execution, variant: 'max' }, choices: { ...draft.choices, variant: 'picked' } };
    expect(choices(applyDirectoryDefaults(changed, defaults, betaOffers))).toEqual(['beta-lab', 'beta-model', 'max', 'beta-agent']);
  });

  test('an edited task without a model keeps its saved thinking level and agent', () => {
    const task = toDraft({ ...baseTask, targetSessionId: 'ses-1', execution: { prompt: 'sweep', providerID: '', modelID: '', variant: 'high', agent: 'alpha-agent' } });
    expect(choices(applyDirectoryDefaults(enterDirectory(task, '/alpha', false), defaults, betaOffers))).toEqual(['beta-lab', 'beta-model', 'high', 'alpha-agent']);
  });

  test('a task that runs on the session defaults asks the project for none and takes none', () => {
    const task = toDraft({ ...baseTask, execution: { prompt: 'sweep', providerID: '', modelID: '', agent: 'alpha-agent', useDefaults: true } });
    expect(needsDirectoryDefaults(task)).toBe(false);
    expect(choices(applyDirectoryDefaults(task, defaults, betaOffers))).toEqual(['', '', '', 'alpha-agent']);
    expect(needsDirectoryDefaults({ ...task, execution: { ...task.execution, useDefaults: false } })).toBe(true);
  });
});

describe('scheduledTaskEditorDraft.enterDirectory', () => {
  const pickedInAlpha = (execution: Partial<ScheduledTaskDraft['execution']>, variant: 'default' | 'picked' = 'picked') => {
    const draft = enterDirectory(toDraft(null), '/alpha', false);
    return enterDirectory({ ...draft, execution: { ...draft.execution, ...execution }, choices: { model: 'picked', variant, agent: 'picked' } }, '/beta', true);
  };

  test('what the first directory filled in goes, and the next one fills its own', () => {
    const filled = applyDirectoryDefaults(enterDirectory(toDraft(null), '/alpha', false), { providerId: 'alpha-lab', modelId: 'alpha-model', variant: 'high', agentName: 'alpha-agent' }, betaOffers);
    const moved = enterDirectory(filled, '/beta', true);
    expect(choices(moved)).toEqual(['', '', '', '']);
    expect(choices(applyDirectoryDefaults(moved, defaults, betaOffers))).toEqual(['beta-lab', 'beta-model', 'low', 'beta-agent']);
  });

  test('picks the next directory offers stay, and Save waits until that is known', () => {
    const moved = pickedInAlpha({ providerID: 'shared', modelID: 'swift', variant: 'high', agent: 'plan' });
    expect(needsDirectoryDefaults(moved)).toBe(true);
    const settled = applyDirectoryDefaults(moved, defaults, betaOffers);
    expect(choices(settled)).toEqual(['shared', 'swift', 'high', 'plan']);
    expect(needsDirectoryDefaults(settled)).toBe(false);
  });

  test('only the pick the next directory does not offer is replaced by its default', () => {
    const settle = (execution: Partial<ScheduledTaskDraft['execution']>) => choices(applyDirectoryDefaults(pickedInAlpha(execution), defaults, betaOffers));
    expect(settle({ providerID: 'shared', modelID: 'swift', variant: 'high', agent: 'alpha-agent' })).toEqual(['shared', 'swift', 'high', 'beta-agent']);
    expect(settle({ providerID: 'alpha-lab', modelID: 'alpha-model', variant: 'max', agent: 'plan' })).toEqual(['beta-lab', 'beta-model', 'low', 'plan']);
    expect(settle({ providerID: 'shared', modelID: 'swift', variant: 'max', agent: 'plan' })).toEqual(['shared', 'swift', '', 'plan']);
  });

  test('a saved task is checked only once it moves', () => {
    const task = toDraft({ ...baseTask, execution: { prompt: 'sweep', providerID: 'gone', modelID: 'model', variant: 'high', agent: 'gone-agent' } });
    const home = enterDirectory(task, '/alpha', false);
    expect(needsDirectoryDefaults(home)).toBe(false);
    expect(choices(applyDirectoryDefaults(enterDirectory(home, '/beta', true), defaults, betaOffers))).toEqual(['beta-lab', 'beta-model', 'high', 'beta-agent']);
  });

  test('a moved task on the session defaults drops what is not offered and fills nothing in', () => {
    const moved = pickedInAlpha({ providerID: 'alpha-lab', modelID: 'alpha-model', variant: 'max', agent: 'plan', useDefaults: true });
    expect(choices(applyDirectoryDefaults(moved, defaults, betaOffers))).toEqual(['', '', '', 'plan']);
  });
});
