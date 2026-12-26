import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { runWorkflowSandbox } from './sandbox.js';
import { parseWorkflowScript } from './script.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../..');
const readWorkflow = async (name) => parseWorkflowScript(await fs.readFile(path.join(repoRoot, '.openchamber/workflows', `${name}.js`), 'utf8'));

const run = (body, args, respond) => {
  const calls = [];
  const sandbox = runWorkflowSandbox({
    body,
    args,
    runId: `wf_${body.length}`,
    steps: {},
    onAgent: async (call) => {
      calls.push(call);
      return respond(call);
    },
    onAsk: async () => ({ choice: null, note: 'yes' }),
    onReply: async ({ text }) => ({ url: `https://example.test/${text.length}` }),
  });
  return { calls, value: sandbox.result.then((end) => end.value) };
};

const prepLineOf = (prompt) => prompt.split('\n').find((line) => line.includes('prep.sh')) || '';

const VERDICT = {
  verdicts: [{
    number: 7, title: 'Fix a bug', author: 'tester', head: 'a'.repeat(40),
    verdict: 'PUSH-BACK', visible: 'only-the-bug-gone', productQuestion: '', weCanFinish: true,
    summary: 'summary', reasoning: 'reasoning', scope: 'scope', readyAction: 'fix the bug', checks: 'green',
    closes: [], needsHands: '',
  }],
};

describe('PR triage workflows on the host', () => {
  it('pr-round asks the fix agent to prepare a PR without installing its dependencies on the host', async () => {
    const { body } = await readWorkflow('pr-round');
    const { calls, value } = run(body, {
      models: { reviewer: 'review-model', editor: 'editor-model', second: 'second-model' },
      groups: [[7]],
    }, () => VERDICT);
    await value;
    const fix = calls.find((call) => call.options.id === 'fix-7');
    expect(fix).toBeTruthy();
    const prep = prepLineOf(fix.prompt);
    expect(prep).toContain('TRIAGE_SKIP_INSTALL=1');
    expect(fix.prompt).not.toMatch(/and installs dependencies/i);
  });

  it('pr-port asks the port agent to prepare a PR without installing its dependencies on the host', async () => {
    const { body } = await readWorkflow('pr-port');
    const { calls, value } = run(body, { prs: [8] }, () => ({
      status: 'ON_MAIN', commit: '', subject: 'Done', summary: 'summary', authorComment: 'Thanks', closes: [],
      validation: '', notes: '', reason: 'Already on main',
    }));
    await value;
    const port = calls.find((call) => call.options.label === 'Port #8');
    expect(port).toBeTruthy();
    expect(prepLineOf(port.prompt)).toContain('TRIAGE_SKIP_INSTALL=1');
  });
});
