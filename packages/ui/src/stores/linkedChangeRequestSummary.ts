import type { ChangeRequestLiveSummary } from '@/lib/api/types';
import { getSourceControlBaseUrl } from '@/lib/source-control/identity';
import { deriveSummary, summarySignature, type PrVisualSummary, type SourceControlStatus } from './useGitHubPrStatusStore';

type LinkedChangeRequest = { owner: string; repo: string; number: number; url: string; title: string };

const linkedPrStatus = (link: LinkedChangeRequest, summary: ChangeRequestLiveSummary): SourceControlStatus => ({
  connected: true,
  repo: { owner: link.owner, repo: link.repo, url: '' },
  pr: {
    number: summary.number,
    title: summary.title || link.title,
    url: link.url,
    state: summary.state,
    draft: summary.draft,
    base: '',
    head: '',
    headSha: summary.headSha,
    mergeable: summary.mergeable,
    mergeableState: summary.mergeableState,
  },
  checks: summary.checks,
});

const canonicalChangeRequestUrl = (link: LinkedChangeRequest, instance: string): string => {
  let segments: string[];
  try {
    segments = new URL(link.url).pathname.toLowerCase().split('/').filter(Boolean);
  } catch {
    return link.url;
  }
  const after = link.owner.split('/').length + 1;
  const end = segments.findIndex((segment, index) => index > after && segment === String(link.number));
  const path = end >= 0 ? segments.slice(0, end + 1) : segments;
  return `${getSourceControlBaseUrl({ instance }).toLowerCase()}/${path.join('/')}`;
};

const summariesByLiveState = new WeakMap<ChangeRequestLiveSummary, Map<string, PrVisualSummary>>();

export const getLinkedChangeRequestVisualSummary = (
  link: LinkedChangeRequest,
  summary: ChangeRequestLiveSummary,
  identity: { provider: string; instance: string },
): PrVisualSummary | null => {
  const folded = { ...link, owner: link.owner.toLowerCase(), repo: link.repo.toLowerCase() };
  const derived = deriveSummary(
    linkedPrStatus({ ...folded, url: canonicalChangeRequestUrl(folded, identity.instance) }, summary),
    identity.provider,
  );
  if (!derived) return null;
  const signature = summarySignature(derived);
  let bySignature = summariesByLiveState.get(summary);
  if (!bySignature) {
    bySignature = new Map();
    summariesByLiveState.set(summary, bySignature);
  }
  const held = bySignature.get(signature);
  if (held) return held;
  bySignature.set(signature, derived);
  return derived;
};
