import type { TrackerItem } from "@/lib/api/types";

export type TrackerReplyState = {
  id: `tracker-reply-${string}`;
  width: number;
  direction: "ltr" | "rtl";
  draft: string;
  response: "success" | "pending" | "error";
};

export const trackerReplyRows: readonly (readonly TrackerReplyState[])[] = [
  [
    { id: "tracker-reply-empty", width: 320, direction: "ltr", draft: "", response: "success" },
    { id: "tracker-reply-ready", width: 320, direction: "ltr", draft: "Fixed in the next build.", response: "pending" },
    { id: "tracker-reply-whitespace", width: 320, direction: "ltr", draft: "   ", response: "success" },
  ],
  [
    {
      id: "tracker-reply-narrow", width: 160, direction: "ltr", response: "success",
      draft: "The preview now keeps its layout after a refresh, including when the panel is narrow.",
    },
    {
      id: "tracker-reply-rtl", width: 320, direction: "rtl", response: "success",
      draft: "تحافظ المعاينة الآن على ترتيبها بعد التحديث، حتى عندما تكون اللوحة ضيقة. سيظهر الإصلاح في الإصدار التالي.",
    },
    { id: "tracker-reply-error", width: 320, direction: "ltr", draft: "Trying again.", response: "error" },
  ],
];

export const trackerReplyItem = (id: string): TrackerItem => ({
  provider: "linear",
  id,
  identifier: id.replace("tracker-reply-", "ENG-").toUpperCase(),
  title: "Preview layout",
  url: "https://linear.app/example/issue/ENG-12",
  state: { id: "started", name: "In progress", category: "in-progress" },
  assignee: null,
  container: { id: "eng", key: "ENG", name: "Engineering" },
  priority: "none",
  labels: [],
  description: "",
  comments: [],
});
