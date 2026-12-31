import type { SourceControlMutationTarget, SourceControlProjectRef } from '@openchamber/sdk';
import type { createGitLabClient } from './client.js';
import type { GitLabMappedIssue, GitLabMappedMergeRequest } from './mappers.js';
type Client = ReturnType<typeof createGitLabClient>;
type Reply = Awaited<ReturnType<Client['Projects']['show']>>;
type MergeRequestReply = Awaited<ReturnType<Client['MergeRequests']['show']>>;
type NumberedTarget = {
    projectId: string;
    number: number;
};
type Outcome = {
    state: string;
    result?: object;
};
interface ProjectWithRaw {
    project: SourceControlProjectRef;
}
interface ItemWriteDeps {
    client: Pick<Client, 'Issues' | 'MergeRequests'>;
    showProject(path: string): Promise<ProjectWithRaw>;
    requireIssue<P extends SourceControlProjectRef>(raw: Reply, project: P): GitLabMappedIssue<P>;
    requireMutationResponse(raw: MergeRequestReply, project: SourceControlProjectRef, providerTarget: NumberedTarget, expected?: SourceControlMutationTarget): GitLabMappedMergeRequest<SourceControlProjectRef>;
    requireMutationMergeRequest<P extends SourceControlProjectRef>(raw: MergeRequestReply, project: P): GitLabMappedMergeRequest<P>;
}
type ItemFlags = {
    writeAccess?: boolean;
};
export declare const gitlabItemFlags: <Value, ProjectRaw>(value: Value, projectRaw: ProjectRaw) => Value & ItemFlags;
type BranchFlags = {
    branchWriteAccess?: boolean;
};
export declare const gitlabBranchFlags: <Value, ProjectRaw>(value: Value, projectRaw: ProjectRaw) => Value & BranchFlags;
export declare const gitlabItemWrites: (deps: ItemWriteDeps) => {
    setIssueAssignees(payload: {
        assignees: string[];
        providerTarget: NumberedTarget;
        targetProject: SourceControlProjectRef;
    }): Promise<{}>;
    reconcileIssueAssignees(providerTarget: NumberedTarget, assignees: string[]): Promise<Outcome>;
    setChangeRequestBase(payload: {
        base: string;
        providerTarget: NumberedTarget;
        targetProject: SourceControlProjectRef;
        expectedTarget: SourceControlMutationTarget;
    }): Promise<{}>;
    reconcileChangeRequestBase(providerTarget: NumberedTarget, base: string): Promise<Outcome>;
    rebaseChangeRequest({ providerTarget }: {
        providerTarget: NumberedTarget;
    }): Promise<{}>;
    reconcileRebaseMutation(providerTarget: NumberedTarget): Promise<Outcome>;
};
export {};
