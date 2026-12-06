import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parse } from 'yaml';

const workflow = parse(readFileSync(new URL('../.github/workflows/issue-intake.yml', import.meta.url), 'utf8'));
const verify = workflow.jobs.intake.steps.find((step) => step.name === 'Verify issue type label');

function verifyTypeLabel(labels, githubExit = 0) {
  // Run the workflow's shell code with a stand-in for the GitHub API.
  const result = spawnSync('bash', ['--noprofile', '--norc', '-ec', `
    gh() {
      [[ "$*" == 'issue view 42 --repo example/repo --json labels' ]] || return 2
      printf '%s\\n' "$ISSUE_JSON"
      return "$GITHUB_EXIT"
    }
    ${verify.run}
  `], {
    encoding: 'utf8',
    env: {
      PATH: process.env.PATH,
      GITHUB_REPOSITORY: 'example/repo',
      ISSUE_NUMBER: '42',
      ISSUE_JSON: JSON.stringify({ labels: labels.map((name) => ({ name })) }),
      GITHUB_EXIT: String(githubExit),
    },
  });
  assert.ifError(result.error);
  return result;
}

const workflowToolsAvailable = process.platform !== 'win32'
  && spawnSync('jq', ['--version']).status === 0;

test('intake fails visibly if GitHub has no type label', { skip: !workflowToolsAvailable }, () => {
  for (const labels of [[], ['area:chat-ui', 'root-cause:found'], ['feature']]) {
    const result = verifyTypeLabel(labels);
    assert.equal(result.status, 1);
    assert.match(result.stdout, /::error::Issue #42 has no type label/);
  }
});

test('intake accepts a type label already on the issue', { skip: !workflowToolsAvailable }, () => {
  for (const type of ['bug', 'enhancement', 'documentation', 'question']) {
    const result = verifyTypeLabel(['area:chat-ui', type]);
    assert.equal(result.status, 0, result.stderr);
  }
});

test('intake reports an unreadable issue separately from a missing label', { skip: !workflowToolsAvailable }, () => {
  const result = verifyTypeLabel([], 1);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /::error::Could not verify the type label for issue #42/);
});
