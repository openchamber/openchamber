import { ReviewAvatar, ReviewDraftCard, ReviewThreadCard } from "@/components/review/ReviewCards";
import type { ChangeRequestReview } from "@/components/review/useChangeRequestReview";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import {
  cardTestID,
  reviewAvatarStates,
  reviewDraftCardStates,
  reviewThreadCardStates,
  type ReviewFlags,
} from "../../../src/ui/review-cards.states";
import { Tagger } from "./tag";

const never = new Promise<boolean>(() => {});

function fixtureReview(flags: ReviewFlags): ChangeRequestReview {
  const answer = () => (flags.hang ? never : Promise.resolve(true));
  return {
    state: null,
    readFailed: false,
    fileComments: true,
    canWrite: flags.canWrite,
    addComment: answer,
    updateComment: answer,
    deleteComment: answer,
    reply: flags.reply ? answer : undefined,
    setResolved: flags.resolve ? answer : undefined,
    attachThread: () => undefined,
    submit: answer,
    discard: answer,
  };
}

const set = (element: Element | null | undefined, id: string) => {
  if (element && element.getAttribute("data-testid") !== id) element.setAttribute("data-testid", id);
};

const tagByline = (row: Element, prefix: string) => {
  set(row.children[0], `${prefix}-avatar`);
  set(row.children[2], `${prefix}-time`);
};

const tag = (root: HTMLElement) => {
  for (const { id } of reviewAvatarStates) {
    set(root.querySelector(`[data-testid="${id}"]`)?.firstElementChild, cardTestID(id));
  }
  for (const { id, review } of reviewDraftCardStates) {
    const card = root.querySelector(`[data-testid="${id}"]`)?.firstElementChild;
    if (!card) continue;
    const testID = cardTestID(id);
    set(card, testID);
    if (card.getAttribute("data-comment-card") !== "true") continue;
    const header = card.children[0];
    set(header?.children[0], `${testID}-avatar`);
    set(header?.children[2], `${testID}-pending`);
    if (review.canWrite) {
      set(header?.children[3]?.querySelector("button"), `${testID}-edit`);
      set(header?.children[4]?.querySelector("button"), `${testID}-delete`);
    }
    set(card.children[1], `${testID}-body`);
  }
  for (const { id, thread, review } of reviewThreadCardStates) {
    const card = root.querySelector(`[data-testid="${id}"]`)?.firstElementChild;
    if (!card) continue;
    const testID = cardTestID(id);
    set(card, testID);
    if (card.tagName === "BUTTON") {
      set(card.querySelector(".border-edge"), `${testID}-outdated`);
      continue;
    }
    const header = card.children[0];
    if (header) tagByline(header, `${testID}-byline`);
    set(header?.children[3], `${testID}-outdated`);
    set(card.children[1], `${testID}-body`);
    thread.comments.slice(1).forEach((reply, index) => {
      const row = card.children[2 + index];
      if (!row) return;
      set(row, `${testID}-reply-${reply.id}`);
      if (row.children[0]) tagByline(row.children[0], `${testID}-reply-${reply.id}-byline`);
    });
    const footer = card.lastElementChild;
    if (!footer) continue;
    const field = footer.querySelector("textarea");
    if (field) {
      set(footer, `${testID}-reply-form`);
      set(footer.children[0], `${testID}-reply-input`);
      set(field, `${testID}-reply-input-field`);
      const buttons = footer.children[1]?.querySelectorAll("button") ?? [];
      set(buttons[0], `${testID}-reply-cancel`);
      set(buttons[1], `${testID}-reply-send`);
      continue;
    }
    set(footer, `${testID}-actions`);
    const buttons = [...footer.querySelectorAll("button")];
    if (thread.canReply && review.reply) set(buttons.shift(), `${testID}-reply-open`);
    set(buttons.shift(), `${testID}-attach`);
    if (thread.canResolve && review.resolve) set(buttons.shift(), `${testID}-resolve`);
  }
};

export function ReviewCardsFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger apply={tag} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {reviewAvatarStates.map(({ id, width, direction, person }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
              <div data-testid={id} style={{ display: "flex", alignItems: "center", gap: 0 }}>
                <ReviewAvatar person={person} />
              </div>
            </div>
          ))}
          {reviewDraftCardStates.map(({ id, width, direction, comment, fileLabel, maxWidth, review }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
              <div data-testid={id}>
                <ReviewDraftCard comment={comment} review={fixtureReview(review)} excerpt={null} fileLabel={fileLabel} maxWidth={maxWidth} />
              </div>
            </div>
          ))}
          {reviewThreadCardStates.map(({ id, width, direction, thread, maxWidth, review }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
              <div data-testid={id}>
                <ReviewThreadCard thread={thread} review={fixtureReview(review)} excerpt={null} maxWidth={maxWidth} />
              </div>
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
