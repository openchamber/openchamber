import type { ReferencePickerItem } from "@/components/references/referencePickerItems";
import type { RepositoryChangeRequestReference, TrackerItem } from "@/lib/api/types";

export const referencePickerDialogStates = [
  { id: "reference-picker-dialog", variant: "multiple", mobile: false, source: "tracker:linear", open: true, selection: "multiple", purpose: "attach" },
  { id: "reference-picker-dialog-closed", variant: "closed", mobile: false, source: "tracker:linear", open: false, selection: "multiple", purpose: "attach" },
  { id: "reference-picker-dialog-single", variant: "single", mobile: false, source: "tracker:linear", open: true, selection: "single", purpose: "worktree" },
  { id: "reference-picker-dialog-mobile", variant: "mobile", mobile: true, source: "tracker:linear", open: true, selection: "multiple", purpose: "attach" },
  { id: "reference-picker-dialog-mobile-single", variant: "translated", mobile: true, source: "tracker:linear", open: true, selection: "single", purpose: "worktree" },
  { id: "reference-picker-dialog-empty", variant: "empty", mobile: false, source: "tracker:linear", open: true, selection: "multiple", purpose: "attach" },
  { id: "reference-picker-dialog-loading", variant: "loading", mobile: false, source: "tracker:linear", open: true, selection: "multiple", purpose: "attach" },
  { id: "reference-picker-dialog-error", variant: "error", mobile: false, source: "tracker:linear", open: true, selection: "multiple", purpose: "attach" },
  { id: "reference-picker-dialog-disconnected", variant: "disconnected", mobile: false, source: "tracker:linear", open: true, selection: "multiple", purpose: "attach" },
  { id: "reference-picker-dialog-unsupported", variant: "unsupported", mobile: false, source: "tracker:linear", open: true, selection: "multiple", purpose: "attach" },
  { id: "reference-picker-dialog-repository", variant: "repository", mobile: false, source: "repository", open: true, selection: "multiple", purpose: "attach" },
  { id: "reference-picker-dialog-no-project", variant: "no-project", mobile: false, source: "repository", open: true, selection: "single", purpose: "worktree" },
  { id: "reference-picker-dialog-confirming", variant: "confirming", mobile: false, source: "tracker:linear", open: true, selection: "multiple", purpose: "attach" },
  { id: "reference-picker-dialog-partial", variant: "partial", mobile: false, source: "tracker:linear", open: true, selection: "multiple", purpose: "attach" },
] as const;

export type PickerState = typeof referencePickerDialogStates[number];
export const localRepository = "/work/app";
export const failureMessage = "The second reference could not be attached.";
export const readError = "Reference listing is unavailable.";

const trackerItems: TrackerItem[] = [
  {
    id: "one", identifier: "APP-11", title: "Repair the settings layout", provider: "linear",
    url: "https://linear.example.test/issue/APP-11", description: "Update the settings page.",
    state: { id: "open", name: "Open", category: "todo" },
  },
  {
    id: "two", identifier: "APP-29", title: "مراجعة إعدادات المشروع وتجربة التنقل من اليمين إلى اليسار", provider: "linear",
    url: "https://linear.example.test/issue/APP-29", description: "Check the narrow and wide layouts.",
    state: { id: "open", name: "Open", category: "todo" },
  },
];

export const pull: RepositoryChangeRequestReference = {
  kind: "pull", provider: "github", number: 42, title: "Review settings update",
  url: "https://github.com/acme/app/pull/42", body: "Change the settings header", bodyTruncated: false,
  createdAt: null, updatedAt: null, author: null, labels: [], commentCount: 0,
  sourceRepo: { owner: "acme", repo: "app", source: "github" },
  state: "open", draft: false, head: "settings", base: "main", headSha: "a".repeat(40), headRepo: null,
};

export function tracks(state: PickerState, query = "") {
  if (state.variant === "empty") return [];
  const normalized = query.trim().toLowerCase();
  return trackerItems.filter((item) => `${item.identifier} ${item.title}`.toLowerCase().includes(normalized));
}

export function choices(state: PickerState, query = ""): ReferencePickerItem[] {
  if (state.source === "repository") return state.variant === "repository" ? [{ source: "repository", reference: pull }] : [];
  return tracks(state, query).map((item) => ({ source: "tracker", provider: item.provider, item }));
}

export const trackerDetails = (id: string) => trackerItems.find((item) => item.id === id) ?? null;
export const pullDetails = { number: pull.number, body: pull.body, comments: [], commentTotal: 0, pull: null };
export const pickerDirectory = (state: PickerState) => state.variant === "repository" ? localRepository : null;
