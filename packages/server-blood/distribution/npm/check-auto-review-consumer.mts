import {
  FINAL_MARKER_CLEAN, FINAL_MARKER_DISPUTED, LOOP_RULES, MAX_ROUNDS, createAutoReviewRuntime, readDisputeSummary, readReviewVerdict,
  registerAutoReviewRoutes, type AutoReviewOptions, type AutoReviewRoutes, type PublicRun, type ReviewSnapshot,
} from '@openchamber/web/server/lib/auto-review/runtime.js';

declare const options: AutoReviewOptions;
declare const app: AutoReviewRoutes;
const runtime = createAutoReviewRuntime({ ...options, onRunEnded: ({ status }) => {
  const ended: 'clean' | 'disputed' | 'limit' | 'failed' = status;
  return void ended;
} });
registerAutoReviewRoutes(app, runtime);
const release: () => void = runtime.start();
const { run, revision } = await runtime.startRun({
  originalSessionID: 'ses_original', reviewSessionID: 'ses_review', directory: '/repo',
  prompts: { reviewStart: '', reviewRules: '', feedbackToImplementer: '', responseToReviewer: '' },
});
const shown: PublicRun = run;
const removed: null = (await runtime.removeRun(shown.originalSessionID)).run;
const snapshot: ReviewSnapshot = runtime.snapshot();
// @ts-expect-error A review needs its prompts.
await runtime.startRun({ originalSessionID: 'ses_original', reviewSessionID: 'ses_review', directory: '/repo' });
const rounds: 5 = MAX_ROUNDS;
const markers: ['FINAL_REVIEW_STATUS: no_remaining_findings', 'FINAL_REVIEW_STATUS: disputed'] = [FINAL_MARKER_CLEAN, FINAL_MARKER_DISPUTED];
const text: string = readDisputeSummary(readReviewVerdict(LOOP_RULES).feedback);
release();
export { markers, removed, revision, rounds, snapshot, text };
