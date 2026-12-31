import { assigneesMatch, flags, matches, outcome } from '../../forge-write.js';
type Api = typeof import('../../../contracts/lib/gitlab/item-writes.js');
export const gitlabBranchFlags: Api['gitlabBranchFlags'] = (value, raw) => ({ ...value, ...flags(raw, 'branch') });
export const gitlabItemFlags: Api['gitlabItemFlags'] = (value, raw) => ({ ...value, ...flags(raw, 'item') });
export const gitlabItemWrites: Api['gitlabItemWrites'] = ({
  client, showProject, requireIssue, requireMutationResponse, requireMutationMergeRequest,
}) => {
  async function current(projectId: string, number: number) {
    const { project } = await showProject(projectId);
    return requireMutationMergeRequest(await client.MergeRequests.show(projectId, number), project);
  }
  return {
    async setIssueAssignees({ assignees, targetProject, providerTarget: { projectId, number } }) {
      const assigneeIds = assignees.map(Number);
      const raw = await client.Issues.edit(projectId, number, { assigneeIds });
      assigneesMatch(requireIssue(raw, targetProject), assigneeIds, true, number);
      return {};
    },
    async reconcileIssueAssignees({ projectId, number }, assignees) {
      const { project } = await showProject(projectId);
      const raw = await client.Issues.show(number, { projectId });
      return outcome(assigneesMatch(requireIssue(raw, project), assignees.map(String), false));
    },
    async setChangeRequestBase({ providerTarget, targetProject, expectedTarget, base }) {
      const raw = await client.MergeRequests.edit(providerTarget.projectId, providerTarget.number, { targetBranch: base });
      const { base: _base, ...expected } = expectedTarget;
      matches(requireMutationResponse(raw, targetProject, providerTarget, expected).base, base, 'gitlab');
      return {};
    },
    async reconcileChangeRequestBase({ projectId, number }, base) {
      return outcome(matches((await current(projectId, number)).base, base));
    },
    async rebaseChangeRequest({ providerTarget: { projectId, number } }) {
      await client.MergeRequests.rebase(projectId, number);
      return {};
    },
    async reconcileRebaseMutation({ projectId, number }) {
      await current(projectId, number);
      return outcome(false);
    },
  };
};
