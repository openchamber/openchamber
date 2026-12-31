import type { OverviewState } from './useOverview';

export type Strategy = NonNullable<OverviewState['data']>['strategy'];

export function reviewIssue({ reason, error, running, enabled }: Strategy) {
  if (running || !enabled) return;
  if (reason === 'brief') return 'lead.reviewBrief';
  if (reason === 'delivery') return 'lead.reviewDelivery';
  if (reason === 'no-response') return 'lead.reviewNoResponse';
  if (error === 'trust') return 'lead.reviewTrust';
  if (error === 'unavailable') return 'lead.reviewUnavailable';
  if (error) return 'lead.reviewFailed';
}
