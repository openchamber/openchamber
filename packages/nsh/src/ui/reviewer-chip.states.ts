import type { RepositoryReferenceReviewer } from "@/lib/api/types";
import type { ReviewerStateValue } from "@/lib/source-control/types";

export const readyReviewerAvatar =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGPwqr+AFTEMLQkA0pFmQeiQS3sAAAAASUVORK5CYII=";
export const failedReviewerAvatar = "data:image/png;base64,AAAA";

type ReviewerChipCase = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  kind: "person" | "state";
  props: { person: RepositoryReferenceReviewer; state?: ReviewerStateValue };
};

export const reviewerChipStates: readonly ReviewerChipCase[] = [
  { id: "reviewer-chip-person", width: 240, direction: "ltr", kind: "person", props: { person: { id: "ada", login: "ada" } } },
  { id: "reviewer-chip-avatar", width: 240, direction: "ltr", kind: "person", props: { person: { id: "mira", login: "mira", avatarUrl: readyReviewerAvatar } } },
  { id: "reviewer-chip-broken", width: 240, direction: "ltr", kind: "person", props: { person: { id: "nora", login: "nora", avatarUrl: failedReviewerAvatar } } },
  { id: "reviewer-chip-unstated", width: 240, direction: "ltr", kind: "state", props: { person: { id: "alex", login: "alex" } } },
  { id: "reviewer-chip-approved", width: 240, direction: "ltr", kind: "state", props: { person: { id: "ana", login: "ana" }, state: "approved" } },
  { id: "reviewer-chip-narrow", width: 112, direction: "ltr", kind: "state", props: { person: { id: "kim", login: "kim-with-a-very-long-reviewer-login", avatarUrl: readyReviewerAvatar }, state: "changes_requested" } },
  { id: "reviewer-chip-commented", width: 240, direction: "ltr", kind: "state", props: { person: { id: "luz", login: "luz" }, state: "commented" } },
  { id: "reviewer-chip-pending", width: 240, direction: "ltr", kind: "state", props: { person: { id: "gus", login: "gus" }, state: "pending" } },
  { id: "reviewer-chip-dismissed", width: 240, direction: "ltr", kind: "state", props: { person: { id: "lee", login: "lee" }, state: "dismissed" } },
  { id: "reviewer-chip-rtl", width: 240, direction: "rtl", kind: "state", props: { person: { id: "salma", login: "سلمى", avatarUrl: readyReviewerAvatar }, state: "approved" } },
];
