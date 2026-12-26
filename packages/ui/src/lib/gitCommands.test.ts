import { expect, test } from 'bun:test';
import { mayRunGitAction } from './gitCommands';

test('commands that can move the branch, the index or HEAD are git actions', () => {
  for (const command of [
    'git checkout main', 'git -C /repo switch -c next', 'git status && git commit -m "x"', 'git -c a.b=c stash pop',
    'cd app; git add -A', 'gh pr checkout 12', 'gh pr merge 12 --squash', '/usr/bin/git reset --hard', 'git -C "a b" status', 'git -C status checkout main',
    'git -C dir switch x', 'git --git-dir status --work-tree . switch x', 'git --git-dir=/r/.git --no-pager commit',
    'gh -R owner/repo pr checkout 12', 'gh --repo=owner/repo pr checkout 12', 'gh pr -R owner/repo merge 12', 'gh pr co 12', 'gh co 12', 'gh repo --force sync',
  ]) expect([command, mayRunGitAction(command)]).toEqual([command, true]);
});

test('commands that only read git or do not use it are not', () => {
  for (const command of [
    'bun test', 'git status --short', 'git -C /repo --no-pager log -3 | cat', 'git diff --stat; git show HEAD', 'cat .gitignore', 'gh pr view 12',
    'gh -R owner/repo pr view 12', 'gh pr -R owner/repo list', 'git --git-dir /r/.git status',
  ]) expect([command, mayRunGitAction(command)]).toEqual([command, false]);
});
