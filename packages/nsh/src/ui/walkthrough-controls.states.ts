import { buildWalkthroughView, type WalkthroughView } from "@/lib/walkthrough/model";
import type { WalkthroughHunk, WalkthroughResult, WalkthroughStage } from "@/lib/walkthrough/types";

type Direction = "ltr" | "rtl";

export type WalkthroughReviewData = {
  status: "idle" | "loading" | "generating" | "ready" | "error";
  stage: WalkthroughStage | null;
  result: WalkthroughResult | null;
  isGenerating: boolean;
  generateDisabled: boolean;
  languageMissing: boolean;
  modelMissing: boolean;
  shownLocale: string;
  activeLanguage: "en" | "uk" | "ar";
  activeModelId: string;
  activeProviderId: string | null;
  errorMessage: string | null;
  regenerateBlocked: boolean;
  blocked: boolean;
  activeStopId: string | null;
  activeStopPosition: number;
};

export type WalkthroughControlsState = {
  id: string;
  width: number;
  direction: Direction;
  component: "language" | "generate" | "steps" | "banners" | "empty" | "export" | "options";
  size?: "default" | "mobile";
  hasView?: boolean;
  review: WalkthroughReviewData;
};

export const BLOCKED_TEXT_KEYS = {
  title: "walkthrough.blocked.emptyDiff.title",
  description: "walkthrough.blocked.emptyDiff.description",
} as const;

const hunk = (id: string): WalkthroughHunk => ({
  id, path: "packages/ui/src/lib/utils.ts", oldPath: null, status: "modified", scope: "working", header: "@@ -1,3 +1,4 @@",
  newStart: 1, added: 1, deleted: 0, patch: "@@ -1,3 +1,4 @@\n a\n+b\n c",
});

const RESULT: WalkthroughResult = {
  source: { kind: "working-tree", scope: "all" },
  walkthrough: {
    title: "Badge rework",
    focus: "",
    chapters: [
      {
        id: "c1", title: "Store changes", icon: "wrench", blurb: "",
        stops: [
          { id: "s1", title: "Count archived sessions", hunkIds: ["h1"], importance: "critical", prose: "" },
          { id: "s2", title: "Reset the badge on reload", hunkIds: ["h2"], importance: "normal", prose: "" },
        ],
      },
      {
        id: "c2", title: "Sidebar rendering with a chapter title long enough to truncate in the menu", icon: "path", blurb: "",
        stops: [{ id: "s3", title: "Draw the badge", hunkIds: ["h3"], importance: "normal", prose: "" }],
      },
    ],
  },
  hunks: [hunk("h1"), hunk("h2"), hunk("h3")],
  hunkCount: 3,
};

const STALE_RESULT: WalkthroughResult = { ...RESULT, hunks: [hunk("h1"), hunk("h2")], hunkCount: 2 };

export const walkthroughResultOf = (data: WalkthroughReviewData): WalkthroughView | null => buildWalkthroughView(data.result);

const base: WalkthroughReviewData = {
  status: "idle",
  stage: null,
  result: null,
  isGenerating: false,
  generateDisabled: false,
  languageMissing: false,
  modelMissing: false,
  shownLocale: "en",
  activeLanguage: "en",
  activeModelId: "glm-5.3-flash",
  activeProviderId: "zai-coding-plan",
  errorMessage: null,
  regenerateBlocked: false,
  blocked: false,
  activeStopId: null,
  activeStopPosition: 1,
};

const ready: WalkthroughReviewData = { ...base, status: "ready", result: RESULT, activeStopId: "s2", activeStopPosition: 2 };

export const walkthroughControlsStates: readonly WalkthroughControlsState[] = [
  { id: "language-default", width: 240, direction: "ltr", component: "language", review: base },
  { id: "language-mobile", width: 240, direction: "ltr", component: "language", size: "mobile", review: { ...base, activeLanguage: "uk" } },
  { id: "language-rtl", width: 240, direction: "rtl", component: "language", review: { ...base, activeLanguage: "ar" } },
  { id: "generate-new", width: 240, direction: "ltr", component: "generate", hasView: false, review: base },
  { id: "generate-again", width: 240, direction: "ltr", component: "generate", hasView: true, review: ready },
  { id: "generate-disabled", width: 240, direction: "ltr", component: "generate", hasView: false, review: { ...base, generateDisabled: true } },
  { id: "generate-cancel", width: 240, direction: "ltr", component: "generate", hasView: true, review: { ...ready, status: "generating", isGenerating: true } },
  { id: "steps", width: 240, direction: "ltr", component: "steps", review: ready },
  { id: "banner-generating", width: 360, direction: "ltr", component: "banners", review: { ...ready, status: "generating", isGenerating: true, stage: "collecting" } },
  { id: "banner-language", width: 360, direction: "ltr", component: "banners", review: { ...ready, languageMissing: true, activeLanguage: "uk" } },
  { id: "banner-model", width: 360, direction: "ltr", component: "banners", review: { ...ready, modelMissing: true } },
  { id: "banner-both", width: 360, direction: "ltr", component: "banners", review: { ...ready, languageMissing: true, modelMissing: true } },
  { id: "banner-blocked", width: 360, direction: "ltr", component: "banners", review: { ...ready, regenerateBlocked: true } },
  { id: "banner-stale", width: 360, direction: "ltr", component: "banners", review: { ...ready, result: STALE_RESULT } },
  { id: "banner-error", width: 360, direction: "ltr", component: "banners", review: { ...base, status: "error", errorMessage: "The model stopped before it finished the walkthrough. Try again, or pick a model with a larger context window and output limit." } },
  { id: "banner-rtl", width: 360, direction: "rtl", component: "banners", review: { ...ready, languageMissing: true, activeLanguage: "ar" } },
  { id: "empty-loading", width: 360, direction: "ltr", component: "empty", review: { ...base, status: "loading" } },
  { id: "empty-idle", width: 360, direction: "ltr", component: "empty", review: base },
  { id: "empty-mobile", width: 320, direction: "ltr", component: "empty", size: "mobile", review: base },
  { id: "export-offered", width: 240, direction: "ltr", component: "export", review: ready },
  { id: "export-blocked", width: 240, direction: "ltr", component: "export", review: { ...ready, blocked: true } },
  { id: "options", width: 280, direction: "ltr", component: "options", hasView: true, review: ready },
  { id: "options-mobile", width: 280, direction: "ltr", component: "options", size: "mobile", hasView: false, review: base },
  { id: "options-narrow", width: 160, direction: "ltr", component: "options", hasView: true, review: ready },
];
