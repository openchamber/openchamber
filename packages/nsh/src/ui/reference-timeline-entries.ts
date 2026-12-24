import { buildReferenceTimeline, sortCommentsByTime } from "@/components/references/referenceTimeline";
import type { ReferenceCommentItem, ReferenceTimelineEntry } from "@/components/references/referenceTimeline";
import { foldTrackerCollapsibles } from "@/components/references/trackerCollapsibles";
import type { RepositoryReferenceComment, RepositoryReferenceDetail, TrackerItem } from "@/lib/api/types";

import { t } from "../lib/i18n";

const reviewVerdictLabel = (review: "approved" | "changes_requested" | "dismissed") =>
  review === "approved"
    ? t("references.picker.preview.review.approved")
    : review === "changes_requested"
      ? t("references.picker.preview.review.changesRequested")
      : t("references.picker.comment.dismissed");

const repositoryComment = (comment: RepositoryReferenceComment, key: string): ReferenceCommentItem => {
  const location = comment.path ? `${comment.path}${comment.line ? `:${comment.line}` : ""}` : null;
  const item: ReferenceCommentItem = {
    kind: "comment",
    key,
    author: comment.author?.login ?? null,
    avatarUrl: comment.author?.avatarUrl ?? null,
    body: comment.body,
    createdAt: comment.createdAt,
    context: location ?? (comment.review && comment.review !== "commented" ? reviewVerdictLabel(comment.review) : null),
    location,
  };
  if (comment.id !== undefined) item.id = comment.id;
  if (comment.canUpdate !== undefined) item.canUpdate = comment.canUpdate;
  if (comment.canDelete !== undefined) item.canDelete = comment.canDelete;
  if (comment.answer) item.answer = comment.answer;
  if (comment.excerpt) item.excerpt = comment.excerpt;
  if (comment.thread) {
    item.thread = {
      ...comment.thread,
      replies: comment.thread.replies.map((reply, index) => ({ ...repositoryComment(reply, `${key}/${index}`), context: null })),
    };
  }
  return item;
};

export const repositoryTimeline = (detail: RepositoryReferenceDetail): ReferenceTimelineEntry[] =>
  buildReferenceTimeline(
    detail.comments.map((comment, index) => repositoryComment(comment, `${comment.url}#${index}`)),
    (detail.pull?.commits ?? []).map((commit) => ({
      sha: commit.sha,
      headline: commit.headline,
      author: commit.author?.login ?? commit.authorName,
      avatarUrl: commit.author?.avatarUrl ?? null,
      committedAt: commit.committedAt,
      url: commit.url,
    })),
    detail.references ?? [],
  );

export const trackerTimeline = (issue: TrackerItem, newestFirst: boolean): ReferenceTimelineEntry[] => {
  const items = (issue.comments ?? []).map((comment): ReferenceCommentItem => ({
    kind: "comment",
    key: comment.id,
    author: comment.author?.name ?? null,
    avatarUrl: comment.author?.avatarUrl ?? null,
    body: foldTrackerCollapsibles(comment.body),
    createdAt: comment.createdAt,
    context: null,
    location: null,
  }));
  return newestFirst ? sortCommentsByTime(items, true) : items;
};
