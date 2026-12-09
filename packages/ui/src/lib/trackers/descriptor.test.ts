import { describe, expect, test } from 'bun:test';

import { trackerDescriptorListSchema } from './descriptor';
import { acmeTrackerDescriptor } from './descriptor.fixture';

describe('trackerDescriptorListSchema', () => {
  test('keeps a served tracker with more than the old eight patterns', () => {
    const patterns = Array.from({ length: 12 }, (_, index) => ({
      host: 'yt.example.com',
      path: `^/project${index}/([A-Za-z][A-Za-z0-9_]{0,31}-\\d{1,16})(?:/|$)`,
      origin: 'https://yt.example.com',
    }));
    const served = { ...acmeTrackerDescriptor({ id: 'ext-youtrack' }), urlPatterns: patterns };
    const broken = { ...acmeTrackerDescriptor(), id: 'Not A Valid Id' };
    const parsed = trackerDescriptorListSchema.parse([served, broken]);

    // The multi-site tracker survives at full width; only the malformed one is dropped.
    expect(parsed.map((descriptor) => descriptor.id)).toEqual(['ext-youtrack']);
    expect(parsed[0]?.urlPatterns).toHaveLength(12);
    expect(parsed[0]?.urlPatterns[11]?.origin).toBe('https://yt.example.com');
  });
});
