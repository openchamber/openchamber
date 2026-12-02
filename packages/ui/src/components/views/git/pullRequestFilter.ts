import type { RepositoryReferencePeople, RepositoryReferenceState } from '@/lib/api/types';
import type { ChangeRequest } from '@/lib/source-control/types';
import { joinProjectPath } from '@/lib/source-control/projectPath';
import { REPOSITORY_PEOPLE } from '@/components/references/referencePickerItems';

export type PullRequestStatusFilter = 'all' | 'open' | 'draft' | 'merged' | 'closed';

export type PullRequestFilter = {
  status: PullRequestStatusFilter;
  people: RepositoryReferencePeople;
  repository: string;
  author: string;
  labels: readonly string[];
};

export const PULL_REQUEST_STATUS_FILTERS = ['all', 'open', 'draft', 'merged', 'closed'] as const satisfies readonly PullRequestStatusFilter[];
export const PULL_REQUEST_PEOPLE = REPOSITORY_PEOPLE.pull;

export const DEFAULT_PULL_REQUEST_FILTER: PullRequestFilter = {
  status: 'open',
  people: 'any',
  repository: '',
  author: '',
  labels: [],
};

const pullRequestRepository = (pr: ChangeRequest): string => joinProjectPath(pr.project.owner, pr.project.name);

export const pullRequestListState = (status: PullRequestStatusFilter): RepositoryReferenceState => (
  status === 'draft' ? 'open' : status
);

const matchesStatus = (pr: ChangeRequest, status: PullRequestStatusFilter): boolean => {
  if (status === 'all') return true;
  if (status === 'draft') return pr.state === 'open' && pr.draft === true;
  return pr.state === status;
};

export const filterPullRequests = (
  prs: readonly ChangeRequest[],
  filter: PullRequestFilter,
  statusTaken: boolean,
): ChangeRequest[] => prs.filter((pr) => (
  (statusTaken || matchesStatus(pr, filter.status))
  && (!filter.repository || pullRequestRepository(pr) === filter.repository)
  && (!filter.author || pr.author?.username === filter.author)
  && filter.labels.every((name) => (pr.labels ?? []).some((label) => label.name === name))
));

export const pullRequestFilterChoices = (prs: readonly ChangeRequest[], filter: PullRequestFilter) => ({
  repositories: [...new Set([...(filter.repository ? [filter.repository] : []), ...prs.map(pullRequestRepository)])],
  authors: [...new Set([...(filter.author ? [filter.author] : []), ...prs.flatMap((pr) => (pr.author ? [pr.author.username] : []))])],
  labels: [...new Map(prs.flatMap((pr) => pr.labels ?? []).map((entry) => [entry.name, entry])).values()]
    .sort((left, right) => left.name.localeCompare(right.name)),
});
