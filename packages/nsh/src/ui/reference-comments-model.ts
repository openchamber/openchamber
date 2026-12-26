import { platform } from "nsh";

import { relativeTimeOf } from "@/components/references/referencePickerItems";
import type { ReviewActionsTarget } from "@/components/references/ReferenceReviews";
import type { ReferenceCommentItem } from "@/components/references/referenceTimeline";
import type { EmojiShortcodes } from "@/lib/emoji/shortcodes";
import type { RepositoryLinkContext } from "@/lib/source-control/repositoryLinks";

import { t } from "../lib/i18n";
import { cx } from "./class-names";

export type ReferenceThreadActions = {
  reply?: (threadId: string, body: string) => Promise<boolean>;
  setResolved?: (threadId: string, resolved: boolean) => Promise<boolean>;
  setAnswer?: (threadId: string, answer: boolean) => Promise<boolean>;
  reviews?: ReviewActionsTarget;
};

export type ReferenceCommentActions = {
  update: (comment: ReferenceCommentItem, body: string) => Promise<void>;
  remove: (comment: ReferenceCommentItem) => Promise<void>;
};

export type ScopedCommentActions = ReferenceCommentActions & { draftScope: string };

export type ReferenceLinks = {
  repository: RepositoryLinkContext | null;
  directory: string | null;
  issuePrefix: string;
  changeRequestPrefix: string;
};
export type Shared = {
  now: number;
  links: ReferenceLinks;
  rewriteMarkdown?: (markdown: string) => string;
  emojiShortcodesOf?: (markdown: string) => EmojiShortcodes | null;
  openLink: (url: string) => void;
  onAttachComment?: (comment: ReferenceCommentItem) => void;
  threadActions?: ReferenceThreadActions;
  commentActions?: ScopedCommentActions;
};

export const NO_LINKS: ReferenceLinks = { repository: null, directory: null, issuePrefix: "#", changeRequestPrefix: "#" };
export const touch = platform.idiom === "phone" || platform.idiom === "pad";

export const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
export const MICRO = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
export const COMMENT_MENU_BUTTON_CLASS = cx(
  "size-5 max-[1025px]:pointer-coarse:size-9 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-opacity hover:bg-interactive-hover hover:text-foreground focus-visible:opacity-100",
  touch ? "opacity-100" : "opacity-0",
);
export const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

export const isConversationComment = (comment: ReferenceCommentItem): boolean => (
  comment.id !== undefined && !comment.location && !comment.context
);

export const relativeLabel = (iso: string | null, now: number) => {
  const relative = relativeTimeOf(iso, now);
  if (!relative) return null;
  return relative.key === "common.relative.justNow" ? t(relative.key) : t(relative.key, { count: relative.count ?? 0 });
};
