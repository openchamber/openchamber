import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const workflow = parse(readFileSync(join(repoRoot, '.github/workflows/issue-intake.yml'), 'utf8'));
const step = (name) => workflow.jobs.intake.steps.find((candidate) => candidate.name === name).run;

const workflowToolsAvailable = process.platform !== 'win32'
  && spawnSync('jq', ['--version']).status === 0;

function runBash(script, env) {
  const result = spawnSync('bash', ['--noprofile', '--norc', '-ec', script], {
    cwd: repoRoot,
    encoding: 'utf8',
    env: { PATH: process.env.PATH, GITHUB_REPOSITORY: 'example/repo', ISSUE_NUMBER: '42', ...env },
  });
  assert.ifError(result.error);
  return result;
}

// The "Mark issue without a type label" step, with a stand-in for gh that
// answers `issue view` the way its --jq filter would, `label list` with
// whether needs-triage exists, and records every other call.
function markStep(labels, { viewFails = false, closed = false, labelExists = true } = {}) {
  const result = runBash(`
    gh() {
      if [[ "$1 $2" == 'issue view' ]]; then
        [ "$VIEW_FAILS" = 1 ] && return 1
        [ "$CLOSED" = 1 ] && return 0
        [ -n "$LABELS" ] && printf '%s\n' "$LABELS"
        echo open
        return 0
      fi
      if [[ "$1 $2" == 'label list' ]]; then
        [ "$LABEL_EXISTS" = 1 ] && echo needs-triage
        return 0
      fi
      echo "gh $*"
    }
    ${step('Mark issue without a type label')}
  `, {
    LABELS: labels.join('\n'),
    VIEW_FAILS: viewFails ? '1' : '0',
    CLOSED: closed ? '1' : '0',
    LABEL_EXISTS: labelExists ? '1' : '0',
  });
  const calls = result.stdout.split('\n').filter((line) => line.startsWith('gh '));
  return { ...result, calls };
}

test('an issue without a type label gets needs-triage', { skip: !workflowToolsAvailable }, () => {
  for (const labels of [[], ['area:chat-ui', 'root-cause:found'], ['feature']]) {
    const result = markStep(labels);
    assert.equal(result.status, 1);
    assert.match(result.stdout, /::error::Issue #42 has no type label; marked needs-triage/);
    assert.deepEqual(result.calls, ['gh issue edit 42 --repo example/repo --add-label needs-triage']);
  }
});

test('needs-triage is created the first time it is needed', { skip: !workflowToolsAvailable }, () => {
  const result = markStep([], { labelExists: false });
  assert.equal(result.status, 1);
  assert.equal(result.calls.length, 2);
  assert.match(result.calls[0], /^gh label create needs-triage --repo example\/repo /);
  assert.equal(result.calls[1], 'gh issue edit 42 --repo example/repo --add-label needs-triage');
});

test('a closed issue, such as a duplicate, is left alone', { skip: !workflowToolsAvailable }, () => {
  const result = markStep([], { closed: true });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.calls, []);
});

test('an issue with a type label is left alone', { skip: !workflowToolsAvailable }, () => {
  for (const type of ['bug', 'enhancement', 'documentation', 'question']) {
    const result = markStep(['area:chat-ui', type]);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.calls, []);
  }
});

test('needs-triage comes off once a later intake sets a type', { skip: !workflowToolsAvailable }, () => {
  const result = markStep(['needs-triage', 'bug']);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.calls, ['gh issue edit 42 --repo example/repo --remove-label needs-triage']);
});

test('unreadable labels fail without touching the issue', { skip: !workflowToolsAvailable }, () => {
  const result = markStep([], { viewFails: true });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /::error::Could not read the labels of issue #42/);
  assert.deepEqual(result.calls, []);
});

// The "Intake issue" step, with a stand-in model that answers each attempt
// with the next entry of REPLIES (an empty entry is a run with no text).
function intakeStep(replies) {
  const temp = mkdtempSync(join(tmpdir(), 'issue-intake-test-'));
  try {
    const result = runBash(`
      timeout() { shift 3; "$@"; }
      opencode() {
        count=$(( $(cat "$RUNNER_TEMP/attempts" 2>/dev/null || echo 0) + 1 ))
        echo "$count" > "$RUNNER_TEMP/attempts"
        reply="$(jq -r --argjson i "$count" '.[$i - 1] // ""' <<< "$REPLIES")"
        [ -n "$reply" ] && jq -cn --arg text "$reply" '{type: "text", part: {messageID: "m", text: $text}}'
        return 0
      }
      ${step('Intake issue')}
    `, { RUNNER_TEMP: temp, REPLIES: JSON.stringify(replies) });
    const read = (name) => {
      try {
        return readFileSync(join(temp, name), 'utf8');
      } catch {
        return null;
      }
    };
    return { ...result, attempts: Number(read('attempts')), comment: read('intake-message.md') };
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

const withType = '**For the maintainer:** cause traced\n\n<!-- intake {"labels":["bug","area:chat"],"duplicate":false} -->';
const withoutType = '**For the maintainer:** cause traced\n\n<!-- intake {"labels":["area:chat"],"duplicate":false} -->';
const noTrailer = '**For the maintainer:** cause traced';

test('a comment with a type label is kept after one attempt', { skip: !workflowToolsAvailable }, () => {
  const result = intakeStep([withType]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.attempts, 1);
  assert.equal(result.comment.trim(), withType);
});

test('a duplicate needs no type label', { skip: !workflowToolsAvailable }, () => {
  const duplicate = '**For the maintainer:** duplicate of #1\n\n<!-- intake {"labels":[],"duplicate":true} -->';
  const result = intakeStep([duplicate]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.attempts, 1);
});

test('a comment without a type label gets a second attempt', { skip: !workflowToolsAvailable }, () => {
  for (const first of [withoutType, noTrailer]) {
    const result = intakeStep([first, withType]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.attempts, 2);
    assert.equal(result.comment.trim(), withType);
  }
});

test('a comment still without a type after two attempts is posted', { skip: !workflowToolsAvailable }, () => {
  const result = intakeStep([noTrailer, '']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.attempts, 2);
  assert.equal(result.comment.trim(), noTrailer);
  assert.match(result.stdout, /::warning::attempt 1 wrote an intake comment without a type label/);
});

test('two attempts without any comment fail the step', { skip: !workflowToolsAvailable }, () => {
  const result = intakeStep(['', '']);
  assert.equal(result.status, 1);
  assert.equal(result.comment, null);
  assert.match(result.stdout, /::error::issue-intake finished without a comment for #42/);
});

// The "Post intake comment and labels" step when intake left no comment, with
// a stand-in for gh that records every call and fails when POST_FAILS is set.
function postStepWithoutComment({ postFails = false } = {}) {
  const temp = mkdtempSync(join(tmpdir(), 'issue-intake-test-'));
  try {
    const result = runBash(`
      gh() {
        echo "gh $1 $2" >&2
        [ "$POST_FAILS" = 1 ] && return 1
        return 0
      }
      ${step('Post intake comment and labels')}
    `, { RUNNER_TEMP: temp, POST_FAILS: postFails ? '1' : '0' });
    const calls = result.stderr.split('\n').filter((line) => line.startsWith('gh '));
    return { ...result, calls };
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

test('a run without a comment posts one notice and changes no labels', { skip: !workflowToolsAvailable }, () => {
  const result = postStepWithoutComment();
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.calls, ['gh api repos/example/repo/issues/42/comments']);
});

test('a failed notice post only warns', { skip: !workflowToolsAvailable }, () => {
  const result = postStepWithoutComment({ postFails: true });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /::warning::could not post the intake-failure notice/);
});

