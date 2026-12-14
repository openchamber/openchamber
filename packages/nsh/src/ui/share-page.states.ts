import type { JsonValue } from "@/lib/opencode/model";
import type { SharePageData } from "@/share-document/page";

import type { Locale } from "../lib/i18n";

export type SharePageState = { id: string; page: SharePageData; locale: Locale; width: number; sent?: JsonValue; failure?: boolean };
const message: SharePageData = { format: "message", title: "Release notes", text: "Please review the **release notes**.", expectAnswer: true };
const plan: SharePageData = { format: "plan", title: "Release plan", steps: [{ id: "check", title: "Check the build", detail: "Review the package." }, { id: "publish", title: "Publish", detail: null }], expectAnswer: true };
const ui: SharePageData = { title: "Deployment question", ui: 'root = Stack([question])\nquestion = Choice("region", ["Europe", "North America"], "Region")', expectAnswer: true };
const base: SharePageState = { id: "share-message", page: message, locale: "en", width: 620 };
export const sharePageStates: readonly SharePageState[] = [
  base,
  { ...base, id: "share-message-read-only", page: { ...message, expectAnswer: false } },
  { ...base, id: "share-message-sent", sent: { reply: "Looks good." } },
  { ...base, id: "share-message-error", failure: true },
  { ...base, id: "share-plan", page: plan },
  { ...base, id: "share-plan-read-only", page: { ...plan, expectAnswer: false } },
  { ...base, id: "share-plan-approved", page: plan, sent: { comments: [] } },
  { ...base, id: "share-plan-sent", page: plan, sent: { comments: [{ stepId: "check", text: "Run the package smoke test." }] } },
  { ...base, id: "share-ui", page: ui },
  { ...base, id: "share-ui-read-only", page: { ...ui, expectAnswer: false } },
  { ...base, id: "share-ui-sent", page: ui, sent: { values: { region: "Europe" } } },
  { ...base, id: "share-narrow-rtl", page: plan, locale: "ar", width: 320 },
  { ...base, id: "share-uk", page: message, locale: "uk" },
];
export const sharePageStateOf = (id: string | null) => sharePageStates.find((state) => state.id === id) ?? base;
