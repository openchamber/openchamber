import type { PromptOrigin } from "@/lib/opencode/prompt-origin";

export type PromptOriginLinkState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  origin: PromptOrigin;
  sessionTitle?: string;
  liveTitle?: string;
};

export const promptOriginLinkStates: readonly PromptOriginLinkState[] = [
  { id: "prompt-origin-link-base", width: 320, direction: "ltr", origin: { sessionID: "saved", title: "Source session" } },
  { id: "prompt-origin-link-unknown", width: 320, direction: "ltr", origin: { sessionID: "unknown" } },
  { id: "prompt-origin-link-empty", width: 320, direction: "ltr", origin: { sessionID: "empty", title: "" } },
  {
    id: "prompt-origin-link-live", width: 320, direction: "ltr",
    origin: { sessionID: "renamed", title: "Saved title" }, sessionTitle: "  Renamed session  ", liveTitle: "Renamed session",
  },
  {
    id: "prompt-origin-link-live-only", width: 320, direction: "ltr",
    origin: { sessionID: "live-only" }, sessionTitle: "  Live session  ", liveTitle: "Live session",
  },
  {
    id: "prompt-origin-link-blank-live", width: 320, direction: "ltr",
    origin: { sessionID: "blank", title: "Title from the prompt" }, sessionTitle: "  ",
  },
  {
    id: "prompt-origin-link-narrow", width: 160, direction: "ltr",
    origin: { sessionID: "long", title: "Review the proposed changes to the session navigation and cross-project handoff" },
  },
  {
    id: "prompt-origin-link-rtl", width: 320, direction: "rtl",
    origin: { sessionID: "rtl", title: "مراجعة إعدادات المشروع" },
  },
  {
    id: "prompt-origin-link-rtl-ltr-title", width: 160, direction: "rtl",
    origin: { sessionID: "mixed", title: "Review the proposed changes to the project settings" },
  },
];

export function promptOriginLinkFixtureLocale(locale: string | undefined) {
  switch (locale) {
    case "en":
    case "tr":
    case "ar":
      return locale;
    default:
      return "ja";
  }
}
