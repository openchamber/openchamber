import { binding } from '../../native.js';

export const CONVERSATION_COMMENT_KINDS = new Set([
  'change-request-comment-update', 'change-request-comment-delete', 'issue-comment-update', 'issue-comment-delete',
]);
export const ISSUE_KINDS = new Set([
  'issue-comment', 'issue-comment-update', 'issue-comment-delete', 'issue-state', 'issue-labels', 'issue-update',
  'issue-assignees', 'change-request-comment-update', 'change-request-comment-delete',
]);
export const DISCUSSION_KINDS = new Set([
  'discussion-comment', 'discussion-comment-update', 'discussion-comment-delete', 'discussion-state',
  'discussion-answer', 'discussion-labels', 'discussion-update',
]);
export const REVIEW_DRAFT_OPERATIONS = new Set([
  'review-comment', 'review-comment-update', 'review-comment-delete', 'review-discard',
]);
export const DISCUSSION_CLOSE_REASONS = Object.freeze({ resolved: 'RESOLVED', outdated: 'OUTDATED', duplicate: 'DUPLICATE' });
export const REVIEW_EVENTS = Object.freeze({
  approve: { event: 'APPROVE', state: 'APPROVED' },
  'request-changes': { event: 'REQUEST_CHANGES', state: 'CHANGES_REQUESTED' },
  comment: { event: 'COMMENT', state: 'COMMENTED' },
});

type Kind<T> = (issues: Set<string>, discussions: Set<string>, name: string) => T;
export const ownKind = binding<Kind<boolean>>('github.ownKind').bind(null, ISSUE_KINDS, DISCUSSION_KINDS);
export const recordKind = binding<Kind<string>>('github.recordKind').bind(null, ISSUE_KINDS, DISCUSSION_KINDS);
export const operationOf = binding<Kind<string>>('github.operationOf').bind(null, ISSUE_KINDS, DISCUSSION_KINDS);
