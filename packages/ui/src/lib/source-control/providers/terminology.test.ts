import { describe, expect, test } from 'bun:test';

import { formatChangeRequestLabel, formatChangeRequestReference } from './terminology';
import { acmeDescriptor, githubLikeDescriptor, gitlabLikeDescriptor } from './descriptor.fixture';

describe('source-control terminology', () => {
  test('labels a change request with its abbreviation only where issues share its prefix', () => {
    expect(formatChangeRequestLabel(githubLikeDescriptor(), 12)).toBe('PR #12');
    expect(formatChangeRequestLabel(gitlabLikeDescriptor(), 12)).toBe('!12');
    expect(formatChangeRequestReference(githubLikeDescriptor(), 12)).toBe('#12');
    expect(formatChangeRequestReference(gitlabLikeDescriptor(), 12)).toBe('!12');
    expect(formatChangeRequestLabel(acmeDescriptor(), 3)).toBe('PR #3');
  });
});
