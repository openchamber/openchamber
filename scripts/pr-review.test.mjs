import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const workflowPath = fileURLToPath(new URL('../.github/workflows/pr-review.yml', import.meta.url));
const workflow = parse(readFileSync(workflowPath, 'utf8'));
const safetyScript = workflow.jobs.review.steps.find((step) => step.name === 'Check review safety').run;

const workflowToolsAvailable = process.platform !== 'win32'
  && spawnSync('jq', ['--version']).status === 0;

// The "Check review safety" step, with a stand-in for gh that applies the
// step's own --jq filter to the files API answer.
function checkSafety(files) {
  const dir = mkdtempSync(join(tmpdir(), 'pr-review-safety-'));
  try {
    const output = join(dir, 'output');
    const result = spawnSync('bash', ['--noprofile', '--norc', '-ec', `
      gh() { printf '%s' "$FILES" | jq -r "\${@: -1}"; }
      ${safetyScript}
    `], {
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        GITHUB_REPOSITORY: 'example/repo',
        GITHUB_OUTPUT: output,
        PR_NUMBER: '42',
        FILES: JSON.stringify(files),
      },
    });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    return readFileSync(output, 'utf8');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const skipped = (path) => `safe=false\nchanged_sensitive_files<<EOF\n${path}\nEOF\n`;

test('review policy and automation files skip the automated review', { skip: !workflowToolsAvailable }, () => {
  for (const path of [
    '.github/PULL_REQUEST_TEMPLATE.md',
    '.github/workflows/pr-review.yml',
    '.github/scripts/pr-checks.cjs',
    '.github/actions/restore-shared-web/action.yml',
    'AGENTS.md',
    'packages/web/AGENTS.md',
    'packages/docs/CONTRIBUTING.md',
    'packages/web/.agents/skills/example/SKILL.md',
    'packages/web/.opencode/agent/example.md',
    'packages/web/.opencode/opencode.json',
  ]) {
    assert.equal(checkSafety([{ filename: 'src/index.ts' }, { filename: path }]), skipped(path), path);
  }
});

test('a sensitive file renamed away still skips the automated review', { skip: !workflowToolsAvailable }, () => {
  const files = [{ filename: 'docs/old-guide.md', previous_filename: 'packages/web/AGENTS.md' }];
  assert.equal(checkSafety(files), skipped('packages/web/AGENTS.md'));
});

test('nested .github folders and ordinary files keep the automated review', { skip: !workflowToolsAvailable }, () => {
  const files = [
    'templates/example/.github/PULL_REQUEST_TEMPLATE.md',
    'templates/example/.github/workflows/ci.yml',
    'templates/example/.github/scripts/check.cjs',
    'templates/example/.github/actions/setup/action.yml',
    'docs/MY_AGENTS.md',
    'src/index.ts',
  ].map((filename) => ({ filename }));
  assert.equal(checkSafety(files), 'safe=true\n');
});
