import { expect, it, vi } from 'vitest';
import { acceptInput } from '../agent-tool/accepted-input.js';
import { leadFieldError } from '../session-lead/actions.js';
import { applyDigestChanges, parseDigestInput } from '../session-lead/metadata.js';
import { dispatchWait } from './waits.js';
import { patchScheduledTask } from './schedule-input.js';

const accepted = (action, input) => acceptInput(action, input).input;
it('keeps distinct generated cards across batches and retries even if their id was taken', () => {
  const card = { title: 'Release version', about: 'Choose the frontend version for the next public release.', question: 'Which version?', options: ['One', 'Two'] };
  const other = { ...card, about: card.about.replace('frontend', 'backend') };
  const third = { ...card, options: ['Three', 'Four'] };
  const apply = (questions, digest, at = 1) => {
    const parsed = parseDigestInput(accepted('lead.digest', { questions }));
    expect(parsed.error).toBeUndefined();
    return applyDigestChanges({ digest }, parsed.changes, at).digest;
  };
  expect(apply([card, other, third]).questions).toHaveLength(3);
  const one = apply([card]);
  expect(apply([other], one).questions).toHaveLength(2);
  const taken = apply([{ ...other, id: one.questions[0].id }]);
  const both = apply([card], taken, 2);
  expect(both.questions.map(q => q.about)).toEqual([other.about, card.about]);
  expect(apply([card], both, 3).questions).toEqual(both.questions);
  expect(apply([{ ...third, id: both.questions[0].id }], both).questions[0].options[0].label).toBe('Three');
});
it('keeps only the last assistant reply and accepts a terminal id', () => {
  expect(accepted('session.messages', { lastAssistant: true, limit: 20 })).toEqual({ lastAssistant: true });
  expect(accepted('terminal.read', { terminalId: 'term_1' })).toEqual({ sessionId: 'term_1' });
});
it('refuses obsolete writes with a destination, tolerates obsolete routing', () => {
  for (const action of ['lead.brief', 'lead.digest', 'lead.decisions']) {
    expect(leadFieldError(action, accepted(action, { tracks: [{ line: 'Done' }] }))).toMatch(/tracks.*(Markdown|board|topic).*Nothing was saved/);
    expect(accepted(action, { sessionId: 's', projectId: 'p', directory: '/x', directionId: 'd' })).toEqual({});
  }
});
it('creates a fact question and a recommended choice without ids', () => {
  const fact = { title: 'Destination', about: 'Choose the folder where the exported report will be saved.', question: 'Which path?' };
  const input = accepted('lead.digest', { questions: [fact, { ...fact, question: 'Which format?', options: [{ label: 'CSV', recommended: true }, 'PDF'] }] });
  const { changes } = parseDigestInput(input);
  expect(changes.questions[0].options).toEqual([]);
  expect(changes.questions[1].recommended).toBe('CSV');
  expect(new Set(changes.questions.map(q => q.id)).size).toBe(2);
  expect(parseDigestInput({ questions: [{ ...fact, options: ['one'] }] })).toHaveProperty('error');
});
it('selects a wait safely and preserves or generates its note', async () => {
  const waiting = [{ waitId: 'wait_a' }, { waitId: 'wait_b' }];
  const extensionWaits = { listWaits: async () => ({ waiting }), stopWaits: vi.fn(), startWait: vi.fn() };
  const run = (action, input) => dispatchWait({ action, input: accepted(action, input), sessionID: 'ses_a', extensionWaits, resolveDirectory: async () => '/repo' });
  await expect(run('wait.stop', {})).rejects.toThrow(/wait_a.*wait_b.*all/);
  expect(extensionWaits.stopWaits).not.toHaveBeenCalled();
  waiting.pop();
  await run('wait.stop', {});
  expect(extensionWaits.stopWaits).toHaveBeenCalledWith('ses_a', 'wait_a');
  for (const note of [undefined, 'Review']) {
    await run('wait.start', { when: { session: 'ses_b' }, note });
    expect(extensionWaits.startWait).toHaveBeenLastCalledWith(expect.objectContaining({ source: 'alarm', args: { when: { session: 'ses_b' }, note: note ?? expect.stringContaining('ses_b') } }));
  }
});
it('keeps the time and timezone and restores model inheritance', () => {
  const task = { id: 't', name: 'Check', targetSessionId: 's', schedule: { kind: 'weekly', times: ['12:00'], weekdays: [1], timezone: 'Europe/Kyiv' }, execution: { prompt: 'Check', providerID: 'p', modelID: 'm', variant: 'x' } };
  const updated = patchScheduledTask(task, { once: '2027-01-01', model: '' });
  expect(updated.schedule).toMatchObject({ time: '12:00', timezone: 'Europe/Kyiv' });
  expect(updated.execution).toEqual({ prompt: 'Check', useDefaults: true });
});
