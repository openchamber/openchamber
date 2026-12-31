import { binding } from '../../native.js';
import type { LiveSummariesResult, TrackedItemReaders } from '../../../contracts/lib/tracked-items/contracts.js';
import type { createTrackedItemReaders as Create } from '../../../contracts/lib/tracked-items/readers.js';

const source = binding<(result: LiveSummariesResult) => Awaited<ReturnType<TrackedItemReaders['sourceControl']>>>('tracked.source');
export const createTrackedItemReaders: typeof Create = ({ readLiveSummaries, trackers }) => ({
  async sourceControl({ provider, instance, accountId = null, pulls, issues, discussions = [], details = false }) {
    if (!(readLiveSummaries instanceof Function)) return { status: 'disconnected' };
    return source(await readLiveSummaries({
      provider, instance, accountId, refs: pulls, issueRefs: issues, discussionRefs: discussions, details,
    }));
  },
  async workItems({ provider, identifiers, instance }) {
    const tracker = await trackers?.implementation(provider);
    if (!(tracker?.liveSummaries instanceof Function)) return { status: 'disconnected' };
    const result = await tracker.liveSummaries(identifiers, ...instance ? [instance] : []);
    return result?.connected ? { status: 'ok', items: result.items ?? [] } : { status: 'disconnected' };
  },
});
