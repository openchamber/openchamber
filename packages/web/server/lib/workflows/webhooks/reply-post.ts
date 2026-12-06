import { z } from 'zod';

import { getOctokitOrNull } from '../../github/octokit.js';
import { fetchLinearGraphql, getValidLinearAccessToken } from '../../linear/client.js';
import type { PostWebhookReply } from './reply.js';

const COMMENT_CREATE = 'mutation CommentCreate($input: CommentCreateInput!) { commentCreate(input: $input) { success comment { url } } }';

const githubCommentSchema = z.object({ html_url: z.string().min(1) });
const linearCommentSchema = z.object({ commentCreate: z.object({ comment: z.object({ url: z.string().min(1) }) }) });

export const postWebhookReply: PostWebhookReply = async (target, text) => {
  if (target.provider === 'github') {
    const octokit = await getOctokitOrNull(target.host);
    if (!octokit) throw new Error(`Connect a GitHub account for ${target.host} in Settings first`);
    const { data } = await octokit.request('POST /repos/{owner}/{repo}/issues/{issue_number}/comments', {
      owner: target.owner,
      repo: target.repo,
      issue_number: target.number,
      body: text,
    });
    return { url: githubCommentSchema.parse(data).html_url };
  }
  const token = await getValidLinearAccessToken(target.workspaceId);
  if (!token) throw new Error('Connect the Linear workspace of this event in Settings first');
  const data = await fetchLinearGraphql(token, COMMENT_CREATE, { input: { issueId: target.issueId, body: text } });
  return { url: linearCommentSchema.parse(data).commentCreate.comment.url };
};
