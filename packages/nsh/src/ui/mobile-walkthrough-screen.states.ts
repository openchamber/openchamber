import type { WalkthroughEntry } from "@/stores/useWalkthroughStore";
import type { WalkthroughResult, WalkthroughTarget } from "@/lib/walkthrough/types";

export const walkthroughMobileTarget = { source: { kind: "working-tree", scope: "working" } } satisfies WalkthroughTarget;
export const walkthroughMobileDirectory = "/fixture/walkthrough";

const sampleResult: WalkthroughResult = {
  source: walkthroughMobileTarget.source,
  generatedAt: "2026-11-30T10:00:00Z",
  language: "en",
  walkthrough: {
    title: "Client and server changes",
    focus: "Two changes to review before merging.",
    chapters: [{
      id: "review", title: "Review", icon: "path", blurb: "Start with the client, then check the server.",
      stops: [
        { id: "client", title: "Client state", hunkIds: ["a"], importance: "normal", prose: "The client now shows server state." },
        { id: "server", title: "Server state", hunkIds: ["b"], importance: "normal", prose: "The server returns the updated connection status." },
      ],
    }],
  },
  hunks: [
    { id: "a", path: "client.ts", oldPath: null, status: "modified", scope: "working", header: "@@ -1 +1 @@", newStart: 1, added: 1, deleted: 1, patch: "@@ -1 +1 @@\n-old\n+new\n" },
    { id: "b", path: "server.ts", oldPath: null, status: "modified", scope: "working", header: "@@ -1 +1 @@", newStart: 1, added: 1, deleted: 1, patch: "@@ -1 +1 @@\n-closed\n+open\n" },
  ],
  hunkCount: 2,
};

export const mobileWalkthroughScreenStates = [
  { id: "ready", label: "Contents" },
  { id: "empty", label: "Empty" },
  { id: "loading", label: "Loading" },
  { id: "blocked", label: "Blocked" },
  { id: "stages", label: "Generating" },
  { id: "stale", label: "Stale" },
  { id: "rtl", label: "Narrow RTL" },
  { id: "regenerated", label: "New result" },
] as const;

export type WalkthroughMobileState = (typeof mobileWalkthroughScreenStates)[number]["id"];

export function mobileWalkthroughEntry(id: WalkthroughMobileState): WalkthroughEntry {
  const blank: WalkthroughEntry = { status: "idle", stage: null, result: null, readiness: null, error: null };
  switch (id) {
    case "empty": return blank;
    case "loading": return { ...blank, status: "loading" };
    case "blocked": return { ...blank, status: "error", error: { code: "server-unsupported", message: "Walkthrough endpoint unavailable" } };
    case "stages": return { ...blank, status: "generating", stage: "collecting" };
    case "stale": return { ...blank, status: "ready", result: { ...sampleResult, hunks: sampleResult.hunks.slice(0, 1) } };
    case "regenerated": return { ...blank, status: "ready", result: { ...sampleResult, generatedAt: "2026-11-30T10:01:00Z" } };
    default: return { ...blank, status: "ready", result: sampleResult };
  }
}

export const mobileWalkthroughSubtitle = (id: WalkthroughMobileState) => id === "rtl"
  ? "סקירת שינויים ארוכה במיוחד עם שם מאגר שצריך להישאר בשורה אחת"
  : "Working changes";
