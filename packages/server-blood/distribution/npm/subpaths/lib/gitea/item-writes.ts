import { binding } from '../../native.js';
import { assigneesMatch, flags, matches, outcome } from '../../forge-write.js';
type Api = typeof import('../../../contracts/lib/gitea/item-writes.js');
type Target = Parameters<ReturnType<Api['giteaItemWrites']>['reconcileIssueAssignees']>[0];
const logins = binding<(ids: string[], issue: unknown, users: unknown[] | undefined, label: string) => string[] | null>('forges.logins');
export const giteaBranchFlags: Api['giteaBranchFlags'] = raw => flags(raw, 'gitea');
export const giteaItemWrites: Api['giteaItemWrites'] = ({
  client, targetRepo, repoPath, providerLabel, requireIssue, projectOfTarget, malformed, repoUsers,
  requirePull, requireExpected, readTargetPull,
}) => {
  const path = (target: Target, type: string) => `${repoPath(targetRepo(target))}/${type}/${target.number}`;
  const current = async (target: Target) => requirePull(await readTargetPull(target), projectOfTarget(target));
  async function resolve(target: Target, ids: string[]) {
    if (!ids.length) return [];
    const repo = targetRepo(target);
    const issue = await client.get(`${repoPath(repo)}/issues/${target.number}`);
    const known = logins(ids, issue, undefined, providerLabel);
    if (known) return known;
    const resolved = logins(ids, issue, await repoUsers(repo, 'assignees'), providerLabel);
    if (!resolved) throw malformed(`${providerLabel} answered an unexpected assignee set`);
    return resolved;
  }
  return {
    async setIssueAssignees({ providerTarget: target, assignees }) {
      const wanted = await resolve(target, assignees);
      const raw = await client.patch(path(target, 'issues'), { assignees: wanted });
      assigneesMatch(requireIssue(raw, projectOfTarget(target)), wanted, true, target.number, malformed, providerLabel);
      return {};
    },
    async reconcileIssueAssignees(target, assignees) {
      const wanted = await resolve(target, assignees);
      const issue = requireIssue(await client.get(path(target, 'issues')), projectOfTarget(target));
      return outcome(assigneesMatch(issue, wanted, false, target.number, malformed, providerLabel));
    },
    async setChangeRequestBase({ providerTarget: target, base, expectedTarget }) {
      const raw = await client.patch(path(target, 'pulls'), { base });
      const pull = requirePull(raw, projectOfTarget(target));
      requireExpected({ number: expectedTarget.number }, pull);
      matches(pull.base, base, 'gitea');
      return {};
    },
    async reconcileChangeRequestBase(target, base) {
      return outcome(matches((await current(target)).base, base));
    },
    async updateChangeRequestBranch({ providerTarget: target, expectedHeadSha, expectedTarget }) {
      const pull = await current(target);
      requireExpected({ number: expectedTarget.number, headSha: expectedHeadSha }, pull, { beforeWrite: true });
      await client.post(`${path(target, 'pulls')}/update?style=merge`);
      return {};
    },
    async reconcileChangeRequestBranch(target) {
      await readTargetPull(target);
      return outcome(false);
    },
  };
};
