import { referenceLinkChip } from "@/lib/messages/referenceLinkChip";
import type { Part } from "@/lib/opencode/model";
import { unknownProviderDescriptor } from "@/lib/source-control/providers/descriptor";

import type { ReferenceLinkChips } from "./reference-link-chips";

export type ReferenceLinkChipsState = { id: string; width: number; direction: "ltr" | "rtl"; text: string; withChips: boolean };

const ISSUE_URL = "https://github.com/openchamber/openchamber/issues/6308";
const TRACKER_URL = "https://linear.app/openchamber/issue/OPE-282/some-title";

const part: Part = { id: "prt_issue", sessionID: "ses_1", messageID: "msg_1", type: "text", text: "context" };

export const referenceChips: ReferenceLinkChips = new Map([
  [ISSUE_URL, {
    chip: referenceLinkChip({ kind: "repository-issue", number: 6308, title: "Let a project pick its model", provider: "github" }, unknownProviderDescriptor),
    url: ISSUE_URL,
    part,
  }],
  [TRACKER_URL, {
    chip: referenceLinkChip({ kind: "tracker-item", provider: "linear", identifier: "OPE-282", title: "Some title" }, unknownProviderDescriptor),
    url: TRACKER_URL,
    part,
  }],
]);

export const referenceLinkChipsStates: readonly ReferenceLinkChipsState[] = [
  { id: "refs-plain", width: 360, direction: "ltr", text: "No links here.", withChips: true },
  { id: "refs-issue", width: 360, direction: "ltr", text: `See ${ISSUE_URL} for details.`, withChips: true },
  { id: "refs-both", width: 360, direction: "ltr", text: `${ISSUE_URL} and ${TRACKER_URL}`, withChips: true },
  { id: "refs-other-link", width: 360, direction: "ltr", text: "Read https://example.com/docs first.", withChips: true },
  { id: "refs-no-chips", width: 360, direction: "ltr", text: `See ${ISSUE_URL} for details.`, withChips: false },
  { id: "refs-narrow", width: 180, direction: "ltr", text: `A long sentence before ${ISSUE_URL} and after it.`, withChips: true },
  { id: "refs-rtl", width: 360, direction: "rtl", text: `راجع ${ISSUE_URL} للتفاصيل.`, withChips: true },
];

export const referenceLinkStarts = (text: string): number[] => [ISSUE_URL, TRACKER_URL].flatMap((url) => {
  const start = text.indexOf(url);
  return start >= 0 ? [start] : [];
});
