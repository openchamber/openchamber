import { describe, expect, test } from 'bun:test';

import { draftWorkflowArgs, readWorkflowArgs, type WorkflowArgsSpec } from './args';
import { workflowRunDetailSchema, workflowRunSchema, type JsonNode, type WorkflowRun } from './model';
import type { JsonValue } from '@/lib/opencode/model';
import { buildWorkflowNavigation } from './navigation';
import { readResult, resultTone } from './resultModel';

const treeOf = (value: JsonValue): JsonNode => {
  const { result } = workflowRunDetailSchema.parse({ runId: 'wf_tree', logs: [], script: '', result: value });
  if (result?.kind !== 'json') throw new Error('expected a JSON result');
  return result.tree;
};

const run = (id: string, createdAt: number, fields: Partial<WorkflowRun> = {}): WorkflowRun => workflowRunSchema.parse({
  id,
  parentSessionId: 'ses_a',
  directory: '/p',
  name: 'pr-triage-finish',
  description: 'Finish PRs',
  state: 'completed',
  attempt: 1,
  createdAt,
  currentPhase: null,
  phases: [],
  agents: [],
  logs: [],
  ...fields,
});

describe('workflow navigation', () => {
  test('puts runs that wait on the user first, then working ones, and groups the rest by workflow, newest first', () => {
    const question = { key: 'q', question: 'Rebase #8008?', choices: null, phase: null, askedAt: 5 };
    const runs = [
      run('wf_a', 1),
      run('wf_b', 2, { name: 'audit', savedName: 'audit' }),
      run('wf_c', 3, { state: 'running', questions: [question] }),
      run('wf_d', 4, { state: 'running' }),
      run('wf_e', 5),
      run('wf_f', 6, { state: 'awaiting-approval' }),
    ];
    const navigation = buildWorkflowNavigation(runs, [], '', () => undefined);
    expect(navigation.needsYou.map((entry) => entry.id)).toEqual(['wf_f', 'wf_c']);
    expect(navigation.running.map((entry) => entry.id)).toEqual(['wf_d']);
    expect(navigation.history.map((group) => [group.name, group.runs.map((entry) => entry.id)])).toEqual([
      ['pr-triage-finish', ['wf_e', 'wf_a']],
      ['audit', ['wf_b']],
    ]);
  });

  test('finds a run by every word of the query in its summary or its session title', () => {
    const runs = [
      run('wf_a', 1, { agents: [{ key: 'k', label: 'review #8008', phase: null, state: 'completed' }] }),
      run('wf_b', 2, { parentSessionId: 'ses_b' }),
    ];
    const titles = (id: string) => (id === 'ses_b' ? 'Release prep' : undefined);
    expect(buildWorkflowNavigation(runs, [], '#8008', titles).history[0]?.runs.map((entry) => entry.id)).toEqual(['wf_a']);
    expect(buildWorkflowNavigation(runs, [], 'release PREP', titles).history[0]?.runs.map((entry) => entry.id)).toEqual(['wf_b']);
    expect(buildWorkflowNavigation(runs, [], 'release 8008', titles).history).toEqual([]);
  });
});

describe('structured result', () => {
  test('turns a list of like records into a table: short fields are columns, repeated words are badges with tallies, long text opens under the row', () => {
    const node = readResult(treeOf({
      summary: 'Two merged.\n\nOne waits.',
      prs: [
        { pr: '#7931', verdict: 'merged', commits: 2, note: 'x'.repeat(200) },
        { pr: '#7663', verdict: 'needs author', commits: 1, note: 'short' },
        { pr: '#8008', verdict: 'merged', commits: 3, note: 'short' },
      ],
    }));
    expect(node.kind).toBe('record');
    if (node.kind !== 'record') return;
    expect(node.sections.map(([key, value]) => [key, value.kind])).toEqual([['summary', 'text'], ['prs', 'table']]);
    const table = node.sections[1]?.[1];
    if (table?.kind !== 'table') throw new Error('expected a table');
    expect(table.columns.map((column) => [column.key, column.badges, column.numeric])).toEqual([['pr', false, false], ['verdict', true, false], ['commits', false, true]]);
    expect(table.tallies).toEqual([{ key: 'verdict', value: 'merged', count: 2 }, { key: 'verdict', value: 'needs author', count: 1 }]);
    expect(table.rows[0]?.detail).toEqual({ kind: 'record', facts: [], sections: [['note', { kind: 'text', text: 'x'.repeat(200) }]] });
    expect(table.rows[1]?.detail).toEqual({ kind: 'record', facts: [['note', { kind: 'scalar', text: 'short', type: 'string' }]], sections: [] });
  });

  test('colours only words that state an outcome', () => {
    expect([resultTone('merged'), resultTone('needs author'), resultTone('Failed'), resultTone('#7931')]).toEqual(['success', 'warning', 'error', 'neutral']);
  });
});

describe('declared workflow args', () => {
  const spec: WorkflowArgsSpec = {
    prs: { type: 'array', items: 'number', required: true },
    mode: { type: 'string', enum: ['apply', 'report'], default: 'report' },
    dryRun: { type: 'boolean', default: false },
    note: { type: 'text' },
  };

  test('starts from an earlier run and turns the form back into the declared args only', () => {
    const draft = draftWorkflowArgs(spec, { prs: [7931, 8008], mode: 'apply', trigger: { kind: 'cron' } });
    expect(draft).toEqual({ text: { prs: '7931, 8008', mode: 'apply', note: '' }, flags: { dryRun: false } });
    expect(readWorkflowArgs(spec, draft)).toEqual({ args: { prs: [7931, 8008], mode: 'apply', dryRun: false }, problem: null });
  });

  test('names the field that is missing or does not parse', () => {
    const draft = draftWorkflowArgs(spec);
    expect(readWorkflowArgs(spec, { ...draft, text: { ...draft.text, prs: '' } }).problem).toEqual({ name: 'prs', kind: 'required' });
    expect(readWorkflowArgs(spec, { ...draft, text: { ...draft.text, prs: '1, two' } }).problem).toEqual({ name: 'prs', kind: 'number' });
  });
});
