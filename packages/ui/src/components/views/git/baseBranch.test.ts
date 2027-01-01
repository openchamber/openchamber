import { describe, expect, test } from 'bun:test';
import { branchBaseChainRank, deriveBaseBranch, hasResolvableBaseBranch, qualifyBaseRef, resolveBranchComparisonBase, resolveBranchComparisonChain, resolveRecordedBaseRef } from './baseBranch';

describe('deriveBaseBranch', () => {
  test('prefers the repository default branch over conventional fallbacks', () => {
    expect(deriveBaseBranch({
      remoteNames: new Set(['origin']),
      localBranches: ['next'],
      defaultBranch: 'react',
    })).toBe('react');
  });

  test('accepts a remote-qualified default branch', () => {
    expect(deriveBaseBranch({
      remoteNames: new Set(['origin']),
      localBranches: ['next'],
      defaultBranch: 'origin/react',
    })).toBe('react');
  });

  test('keeps the more specific worktree origin ahead of the default branch', () => {
    expect(deriveBaseBranch({
      remoteNames: new Set(['origin']),
      localBranches: ['next', 'react', 'feature'],
      worktreeCreatedFromBranch: 'feature',
      defaultBranch: 'react',
    })).toBe('feature');
  });

  test('skips a hint that is the branch being compared', () => {
    // In a plain checkout the project root is the current worktree, so the root
    // branch hint is the current branch — a branch is never its own base.
    expect(deriveBaseBranch({
      remoteNames: new Set(['origin']),
      localBranches: ['next', 'react'],
      rootBranchHint: 'next',
      defaultBranch: 'react',
      headBranch: 'next',
    })).toBe('react');
  });

  test('falls back to conventional names when nothing is known', () => {
    expect(deriveBaseBranch({
      remoteNames: new Set(['origin']),
      localBranches: ['master', 'next'],
    })).toBe('master');
  });

  test('does not guess a conventional base when authoritative selection is required', () => {
    expect(deriveBaseBranch({
      remoteNames: new Set(['upstream']),
      localBranches: ['main', 'next'],
      headBranch: 'next',
      fallbackToConventional: false,
    })).toBe('');
  });

  test('rejects an unbound remote from an authoritative branch hint', () => {
    expect(deriveBaseBranch({
      remoteNames: new Set(['upstream']),
      knownRemoteNames: new Set(['origin', 'upstream']),
      localBranches: ['feature'],
      rootBranchHint: 'origin/main',
      headBranch: 'feature',
      fallbackToConventional: false,
    })).toBe('');
  });

  test('keeps a slash-containing local branch that is not a remote ref', () => {
    expect(deriveBaseBranch({
      remoteNames: new Set(['upstream']),
      knownRemoteNames: new Set(['origin', 'upstream']),
      localBranches: ['feature', 'release/2.0'],
      rootBranchHint: 'release/2.0',
      headBranch: 'feature',
      fallbackToConventional: false,
    })).toBe('release/2.0');
  });
});

describe('hasResolvableBaseBranch', () => {
  test('rejects the main fallback when it does not exist', () => {
    expect(hasResolvableBaseBranch({
      baseBranch: 'main',
      localBranches: ['next', 'react'],
      remoteBranches: ['origin/next', 'origin/react'],
    })).toBe(false);
  });

  test('accepts a base branch available through a remote-tracking ref', () => {
    // Safe because getRangeDiff resolves a base that exists only on a remote
    // through that remote rather than passing the bare name to git.
    expect(hasResolvableBaseBranch({
      baseBranch: 'main',
      localBranches: ['next'],
      remoteBranches: ['origin/main', 'origin/next'],
    })).toBe(true);
  });

  test('does not accept a differently-scoped branch that merely ends the same way', () => {
    expect(hasResolvableBaseBranch({
      baseBranch: 'main',
      localBranches: ['next'],
      remoteBranches: ['origin/feature/main'],
    })).toBe(false);
  });

  test('matches a base branch whose own name contains a slash', () => {
    expect(hasResolvableBaseBranch({
      baseBranch: 'release/2.0',
      localBranches: ['next'],
      remoteBranches: ['origin/release/2.0'],
    })).toBe(true);
  });
});

describe('qualifyBaseRef', () => {
  const repository = {
    localBranches: ['feature', 'main'],
    remoteBranches: ['origin/main', 'origin/release/2.0', 'upstream/main'],
    remoteNames: new Set(['origin', 'upstream']),
    primaryRemote: 'origin',
  };

  test('names the bound remote\'s copy for a bare name, since that is what a pull request merges into', () => {
    expect(qualifyBaseRef('main', repository)).toBe('origin/main');
  });

  test('keeps an explicit local choice local', () => {
    expect(qualifyBaseRef('refs/heads/main', repository)).toBe('refs/heads/main');
    expect(qualifyBaseRef('refs/heads/gone', repository)).toBeNull();
  });

  test('falls back to the local branch when the remote has no copy', () => {
    expect(qualifyBaseRef('feature', repository)).toBe('refs/heads/feature');
  });

  test('keeps a remote-tracking base on the remote the repository is bound to', () => {
    const remote = { ...repository, localBranches: ['feature'] };
    expect(qualifyBaseRef('main', remote)).toBe('origin/main');
    expect(qualifyBaseRef('origin/main', remote)).toBe('origin/main');
    expect(qualifyBaseRef('remotes/origin/release/2.0', remote)).toBe('origin/release/2.0');
  });

  test('refuses a base on another remote, however familiar its name', () => {
    // upstream/main is a different project's branch; comparing against it
    // would report changes this repository never made.
    expect(qualifyBaseRef('upstream/main', { ...repository, localBranches: ['feature'] })).toBeNull();
  });

  test('refuses what no ref answers', () => {
    expect(qualifyBaseRef(null, repository)).toBeNull();
    expect(qualifyBaseRef('   ', repository)).toBeNull();
    expect(qualifyBaseRef('never-fetched', { ...repository, localBranches: ['feature'] })).toBeNull();
    // Without a binding there is no remote authorized to supply a base.
    expect(qualifyBaseRef('main', { ...repository, localBranches: ['feature'], primaryRemote: null })).toBeNull();
  });
});

describe('resolveBranchComparisonBase', () => {
  const repository = {
    localBranches: ['feature', 'parent', 'main'],
    remoteBranches: ['origin/main', 'origin/parent', 'origin/feature'],
    remoteNames: new Set(['origin']),
    primaryRemote: 'origin',
    headBranch: 'feature',
  };
  const none = { chosen: null, pullRequest: null, createdFrom: null, defaultBranch: null };

  test('takes the first candidate that names a ref, most authoritative first', () => {
    expect(resolveBranchComparisonBase({ chosen: 'refs/heads/main', pullRequest: 'parent', createdFrom: 'main', defaultBranch: 'main' }, repository))
      .toEqual({ ref: 'refs/heads/main', source: 'chosen' });
    expect(resolveBranchComparisonBase({ ...none, pullRequest: 'parent', createdFrom: 'main', defaultBranch: 'main' }, repository))
      .toEqual({ ref: 'origin/parent', source: 'pull-request' });
    expect(resolveBranchComparisonBase({ ...none, createdFrom: 'main', defaultBranch: 'main' }, repository))
      .toEqual({ ref: 'origin/main', source: 'created-from' });
    expect(resolveBranchComparisonBase({ ...none, defaultBranch: 'main' }, repository))
      .toEqual({ ref: 'origin/main', source: 'default' });
  });

  test('passes over a chosen base that no longer exists', () => {
    expect(resolveBranchComparisonBase({ ...none, chosen: 'refs/heads/deleted', defaultBranch: 'main' }, repository))
      .toEqual({ ref: 'origin/main', source: 'default' });
  });

  test('honors an explicit choice of the branch\'s own remote-tracking copy', () => {
    expect(resolveBranchComparisonBase({ ...none, chosen: 'refs/remotes/origin/feature' }, repository))
      .toEqual({ ref: 'origin/feature', source: 'chosen' });
    expect(resolveBranchComparisonBase({ ...none, chosen: 'origin/feature', defaultBranch: 'main' }, repository))
      .toEqual({ ref: 'origin/feature', source: 'chosen' });
  });

  test('can skip the branch\'s own remote-tracking copy when the base is a pull request target', () => {
    expect(resolveBranchComparisonBase({ ...none, chosen: 'refs/remotes/origin/feature', pullRequest: 'parent' }, { ...repository, allowChosenHeadRemoteCopy: false }))
      .toEqual({ ref: 'origin/parent', source: 'pull-request' });
    expect(resolveBranchComparisonBase({ ...none, chosen: 'origin/feature' }, { ...repository, allowChosenHeadRemoteCopy: false }))
      .toBeNull();
  });

  test('never compares a branch with itself, even when chosen', () => {
    expect(resolveBranchComparisonBase({ ...none, chosen: 'refs/heads/feature', defaultBranch: 'main' }, repository))
      .toEqual({ ref: 'origin/main', source: 'default' });
    expect(resolveBranchComparisonBase({ ...none, chosen: 'refs/heads/feature' }, repository)).toBeNull();
  });

  test('automatic candidates never compare a branch with itself or its own remote copy', () => {
    expect(resolveBranchComparisonBase({ ...none, pullRequest: 'feature', defaultBranch: 'main' }, repository))
      .toEqual({ ref: 'origin/main', source: 'default' });
    expect(resolveBranchComparisonBase({ ...none, createdFrom: 'feature', defaultBranch: 'main' }, repository))
      .toEqual({ ref: 'origin/main', source: 'default' });
    expect(resolveBranchComparisonBase({ ...none, createdFrom: 'origin/feature' }, repository)).toBeNull();
    expect(resolveBranchComparisonBase({ ...none, defaultBranch: 'feature' }, repository)).toBeNull();
  });
});

describe('resolveBranchComparisonChain', () => {
  const repository = {
    localBranches: ['feature', 'parent', 'middle', 'main'],
    remoteBranches: ['origin/main', 'origin/parent', 'origin/middle', 'origin/feature'],
    remoteNames: new Set(['origin']),
    primaryRemote: 'origin',
    headBranch: 'feature',
  };

  test('lists every layer in priority order and labels each by its source', () => {
    expect(resolveBranchComparisonChain({
      chosen: 'refs/heads/parent',
      pullRequest: 'middle',
      detected: [
        { base: 'origin/parent', source: 'created-from' },
        { base: 'middle', source: 'restacked-parent' },
        { base: 'parent', source: 'recorded-parent' },
      ],
      defaultBranch: 'main',
    }, repository)).toEqual([
      { ref: 'refs/heads/parent', source: 'chosen' },
      { ref: 'origin/middle', source: 'pull-request' },
      { ref: 'origin/parent', source: 'created-from' },
      { ref: 'origin/main', source: 'default' },
    ]);
  });

  test('orders layers by priority, keeps a recorded parent above a nearer stack layer', () => {
    expect(resolveBranchComparisonChain({
      chosen: null,
      pullRequest: null,
      detected: [
        { base: 'parent', source: 'recorded-parent' },
        { base: 'middle', source: 'nearer-stack-layer' },
      ],
      defaultBranch: 'main',
    }, repository)).toEqual([
      { ref: 'origin/middle', source: 'nearer-stack-layer' },
      { ref: 'origin/parent', source: 'recorded-parent' },
      { ref: 'origin/main', source: 'default' },
    ]);
  });

  test('omits the current branch and its own remote copy, and deduplicates the same ref', () => {
    expect(resolveBranchComparisonChain({
      chosen: null,
      pullRequest: 'feature',
      detected: [
        { base: 'origin/parent', source: 'restacked-parent' },
        { base: 'parent', source: 'recorded-parent' },
        { base: 'created-from-unknown', source: 'created-from' },
      ],
      defaultBranch: 'main',
    }, repository)).toEqual([
      { ref: 'origin/parent', source: 'restacked-parent' },
      { ref: 'origin/main', source: 'default' },
    ]);
  });

  test('ranks recorded parent above created-from and default last', () => {
    expect(resolveBranchComparisonChain({
      chosen: null,
      pullRequest: null,
      detected: [
        { base: 'main', source: 'created-from' },
        { base: 'parent', source: 'recorded-parent' },
      ],
      defaultBranch: 'main',
    }, repository)).toEqual([
      { ref: 'origin/parent', source: 'recorded-parent' },
      { ref: 'origin/main', source: 'created-from' },
    ]);
    expect(branchBaseChainRank('chosen')).toBeLessThan(branchBaseChainRank('pull-request'));
    expect(branchBaseChainRank('pull-request')).toBeLessThan(branchBaseChainRank('restacked-parent'));
    expect(branchBaseChainRank('restacked-parent')).toBeLessThan(branchBaseChainRank('nearer-stack-layer'));
    expect(branchBaseChainRank('nearer-stack-layer')).toBeLessThan(branchBaseChainRank('recorded-parent'));
    expect(branchBaseChainRank('recorded-parent')).toBeLessThan(branchBaseChainRank('created-from'));
    expect(branchBaseChainRank('created-from')).toBeLessThan(branchBaseChainRank('default'));
  });
});

describe('resolveRecordedBaseRef', () => {
  const refs = { localBranches: ['main', 'feature', 'origin/main'], remoteBranches: ['origin/main', 'origin/develop'], headBranch: 'feature' };

  test('a recorded ref resolves to itself, local and remote-tracking kept apart', () => {
    expect(resolveRecordedBaseRef('refs/heads/main', refs)).toBe('refs/heads/main');
    expect(resolveRecordedBaseRef('origin/main', refs)).toBe('origin/main');
    expect(resolveRecordedBaseRef('refs/remotes/origin/develop', refs)).toBe('origin/develop');
    expect(resolveRecordedBaseRef('refs/heads/origin/main', refs)).toBe('refs/heads/origin/main');
  });

  test('an older bare name is the local branch, never the remote of the same name', () => {
    expect(resolveRecordedBaseRef('main', refs)).toBe('refs/heads/main');
    expect(resolveRecordedBaseRef('develop', refs)).toBeNull();
  });

  test('a base that is gone or is the head itself resolves to nothing, not to another base', () => {
    expect(resolveRecordedBaseRef('refs/heads/release', refs)).toBeNull();
    expect(resolveRecordedBaseRef('origin/release', refs)).toBeNull();
    expect(resolveRecordedBaseRef('refs/heads/feature', refs)).toBeNull();
    expect(resolveRecordedBaseRef('feature', refs)).toBeNull();
  });
});
