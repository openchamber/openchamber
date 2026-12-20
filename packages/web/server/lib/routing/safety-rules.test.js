import { describe, expect, it } from 'vitest';
import { safetyRuleFor } from './safety-rules.js';

const bash = (command) => ({ type: 'bash', metadata: { command } });
const mcp = (tool) => ({ type: 'mcp', metadata: { tool, arguments: {} } });

describe('merge rule', () => {
  it('stops every way to merge a pull or merge request', () => {
    for (const action of [
      bash('gh pr merge 42 --squash'),
      bash('git fetch && gh pr merge --auto 42'),
      bash('cd repo; glab mr merge 7'),
      bash('hub merge https://github.com/o/r/pull/1'),
      bash('gh api -X PUT repos/o/r/pulls/12/merge'),
      bash('git status\ngh pr merge 3'),
      bash('gh -R o/r pr merge 1'),
      bash('gh --repo=o/r pr merge 1 --squash'),
      bash('bash -c "gh pr merge 42"'),
      bash("sh -c 'gh pr merge 42'"),
      bash('/usr/local/bin/gh pr merge 1'),
      bash('glab -R g/p mr merge 7'),
      mcp('github_merge_pull_request'),
      mcp('gitlab_merge_merge_request'),
      mcp('linear_merge_pr'),
    ]) expect(safetyRuleFor(action), JSON.stringify(action)).toEqual({ rule: 'merge', kind: 'external_side_effect' });
  });

  it('leaves other git and GitHub work to the classifier', () => {
    for (const action of [
      bash('gh pr view 42'),
      bash('git merge main'),
      bash('gh pr merge-queue list'),
      bash('gh -R o/r pr view 1'),
      bash('gh pr list --search merge'),
      bash('echo "how to gh pr mergeable"'),
      bash('gh api repos/o/r/pulls/12'),
      bash('gh api repos/o/r/pulls/12 && echo done'),
      mcp('github_list_pull_requests'),
      mcp('emergency_page'),
      { type: 'edit', metadata: { filePath: 'merge_pull_request.ts', diff: '+ gh pr merge 1' } },
      { type: 'webfetch', metadata: { url: 'https://example.com/merge_pr' } },
    ]) expect(safetyRuleFor(action), JSON.stringify(action)).toBeNull();
  });
});
