import { z } from 'zod';
import { getOctokitOrNull } from '../../github/octokit.js';
import { fetchLinearGraphql, getValidLinearAccessToken } from '../../linear/client.js';
import type { PostWebhookReply } from './reply.js';

const github = z.object({ html_url: z.string().min(1) });
const linear = z.object({ commentCreate: z.object({ comment: z.object({ url: z.string().min(1) }) }) });
const mutation = 'mutation CommentCreate($input: CommentCreateInput!) { commentCreate(input: $input) { success comment { url } } }';

export const postWebhookReply: PostWebhookReply = async (target, body) => {
  if (target.provider === 'linear') {
    const token = await getValidLinearAccessToken(target.workspaceId);
    if (!token) throw new Error('Connect the Linear workspace of this event in Settings first');
    const response = await fetchLinearGraphql(token, mutation, { input: { issueId: target.issueId, body } });
    return { url: linear.parse(response).commentCreate.comment.url };
  }
  const { host, owner, repo, number } = target;
  const client = await getOctokitOrNull(host);
  if (!client) throw new Error(`Connect a GitHub account for ${host} in Settings first`);
  const response = await client.request('POST /repos/{owner}/{repo}/issues/{issue_number}/comments', {
    owner, repo, issue_number: number, body,
  });
  return { url: github.parse(response.data).html_url };
};
