import type { SourceControlJson, SourceControlJsonObject, SourceControlMutationTarget } from '@openchamber/sdk';
import { fieldAt } from './contracts.js';
import type { Octokit } from './contracts.js';
import { isProviderString, requireProviderArray } from './mappers.js';
import type { GitHubMutationInput } from './mutations.js';

type Project = Pick<SourceControlMutationTarget['project'], 'owner' | 'name'>;
type DigestOf = <Fields extends { target: SourceControlMutationTarget }>(fields: Fields) => string;
type NameList = (value: SourceControlJson | undefined, name: string, limit: number) => string[];
type Rejected = <Result>(operation: () => Promise<Result>) => Promise<Result>;

export interface LabelChange { add: string[]; remove: string[] }

export const normalizeLabels = (
  body: SourceControlJsonObject, limit: number, digestOf: DigestOf, nameList: NameList, mutationError: (message: string) => Error,
) => {
  if (body.add === undefined && body.remove === undefined) {
    const labels = nameList(body.labels, 'labels', limit);
    return { input: { labels }, digest: (target: SourceControlMutationTarget) => digestOf({ target, labels }) };
  }
  const add = nameList(body.add ?? [], 'add', limit);
  const remove = nameList(body.remove ?? [], 'remove', limit);
  if (add.some((name) => remove.includes(name))) throw mutationError('labels are invalid');
  return { input: { addLabels: add, removeLabels: remove }, digest: (target: SourceControlMutationTarget) => digestOf({ target, add, remove }) };
};

export const labelChangeOf = (input: GitHubMutationInput): LabelChange => {
  if (!input.addLabels || !input.removeLabels) throw new TypeError('GitHub label change is missing');
  return { add: input.addLabels, remove: input.removeLabels };
};

export const changeFromSet = (current: string[], labels: string[]): LabelChange => ({
  add: labels.filter((name) => !current.includes(name)),
  remove: current.filter((name) => !labels.includes(name)),
});

export const labelsMatch = (names: string[], input: GitHubMutationInput, sameNames: (left: string[], right: string[]) => boolean) => {
  if (input.labels !== undefined) return sameNames(names, input.labels);
  const { add, remove } = labelChangeOf(input);
  return add.every((name) => names.includes(name)) && !remove.some((name) => names.includes(name));
};

export const issueLabelNames = async (octokit: Octokit, project: Project, number: number) => {
  const current = await octokit.rest.issues.listLabelsOnIssue({ owner: project.owner, repo: project.name, issue_number: number, per_page: 100 });
  const names = requireProviderArray(current?.data, 'GitHub returned an invalid label list').map((label) => fieldAt(label, 'name'));
  return names.every(isProviderString) ? names : null;
};

// external: https://docs.github.com/en/rest/issues/labels GitHub adds labels by POST and removes one per DELETE, which answers 404 for a label the item lacks.
export const writeIssueLabels = async (octokit: Octokit, project: Project, number: number, input: GitHubMutationInput, rejected: Rejected) => {
  const issue = { owner: project.owner, repo: project.name, issue_number: number };
  if (input.labels !== undefined) {
    const labels = input.labels;
    requireProviderArray(fieldAt(await rejected(() => octokit.rest.issues.setLabels({ ...issue, labels })), 'data'), 'GitHub returned an invalid label list');
    return {};
  }
  const { add, remove } = labelChangeOf(input);
  if (add.length) {
    requireProviderArray(fieldAt(await rejected(() => octokit.rest.issues.addLabels({ ...issue, labels: add })), 'data'), 'GitHub returned an invalid label list');
  }
  let changed = add.length > 0;
  for (const name of remove) {
    try {
      await rejected(() => octokit.rest.issues.removeLabel({ ...issue, name }));
      changed = true;
    } catch (error) {
      if (fieldAt(error, 'status') === 404) continue;
      if (!changed) throw error;
      throw new Error('GitHub changed only part of the labels', { cause: error });
    }
  }
  return {};
};
