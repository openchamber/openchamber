import { describe, expect, test } from 'bun:test';
import { isPausedForSubagents } from './subagentPause';

const NOW = 10_000_000_000;
type Reads = NonNullable<Parameters<typeof isPausedForSubagents>[2]>;
type Job = Awaited<ReturnType<Reads['runningJobs']>>[number];

const paused = ({ active = [], jobs = [], parents = {} }: { active?: string[] | null; jobs?: Job[]; parents?: Record<string, string> }) => (
  isPausedForSubagents('ses_1', null, {
    activeSessionIDs: async () => active,
    runningJobs: async () => jobs,
    parentOf: async (id) => parents[id],
  }, NOW)
);
const job = (kind: string, sessionID: string, childSessionID?: string, started = NOW - 1000): Job => ({ kind, sessionID, childSessionID, time: { started } });

describe('isPausedForSubagents', () => {
  test('waits for a running child, a nested subagent and a background image', async () => {
    expect(await paused({ active: ['ses_child'], parents: { ses_child: 'ses_1' } })).toBe(true);
    expect(await paused({ active: ['ses_nested'], jobs: [job('subagent', 'ses_child', 'ses_nested'), job('subagent', 'ses_1', 'ses_child')] })).toBe(true);
    expect(await paused({ jobs: [job('image', 'ses_1')] })).toBe(true);
  });

  test('announces with only a background shell, a stale job or another session at work', async () => {
    expect(await paused({ jobs: [job('shell', 'ses_1')] })).toBe(false);
    expect(await paused({ jobs: [job('subagent', 'ses_1', 'ses_gone'), job('image', 'ses_1', undefined, 0)] })).toBe(false);
    expect(await paused({ active: ['ses_1', 'ses_other'], parents: { ses_other: 'ses_2' } })).toBe(false);
  });

  test('announces when OpenCode answers nothing', async () => {
    const down = async () => { throw new Error('down'); };
    expect(await isPausedForSubagents('ses_1', null, { activeSessionIDs: down, runningJobs: down, parentOf: down }, NOW)).toBe(false);
  });
});
