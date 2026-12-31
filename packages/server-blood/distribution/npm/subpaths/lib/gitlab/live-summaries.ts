import { binding } from '../../native.js';
type Api = typeof import('../../../contracts/lib/gitlab/live-summaries.js');
type Args = Parameters<Api['liveMergeRequestSummary']>;
const live = binding<(ref: Args[0], raw: Args[1], path: string | undefined, merge: boolean) =>
  ReturnType<Api['liveMergeRequestSummary']>>('forges.live');
export const liveMergeRequestSummary: Api['liveMergeRequestSummary'] = (ref, raw, path) => live(ref, raw, path, true);
export const liveIssueSummary: Api['liveIssueSummary'] = (ref, raw) => live(ref, raw, undefined, false);
