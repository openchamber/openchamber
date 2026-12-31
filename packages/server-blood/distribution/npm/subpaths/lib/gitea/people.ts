import { binding } from '../../native.js';
type Factory = typeof import('../../../contracts/lib/gitea/people.js').createPeopleReader;
type Source = Parameters<Factory>[0];
type Candidates = Awaited<ReturnType<ReturnType<Factory>['listReviewerCandidates']>>;
const reviewers = binding<(users: Awaited<ReturnType<Source['repoUsers']>>, map: Source['mapUser'],
  identity: Source['identity']) => Candidates>('git.reviewers');

export const createPeopleReader: Factory = ({ network, repoUsers, mapUser, identity }) => ({
  async listReviewerCandidates(directory, selector, remote, { role } = {}) {
    const { target } = await network(directory, selector, remote);
    const users = await repoUsers(target.project, role === 'assignee' ? 'assignees' : 'collaborators');
    return reviewers(users, mapUser, identity);
  },
});
