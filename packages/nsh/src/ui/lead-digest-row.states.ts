import type { Session } from "@/lib/opencode/model";

export const LEAD_DIGEST_DIRECTORY = "/Users/dev/app";

const MINUTE = 60_000;

export const leadDigestNow = Math.floor(Date.now() / MINUTE) * MINUTE;

type DigestSpec = {
  questions?: Array<{ id: string; title: string; question?: string; options?: Array<{ label: string }>; recommended?: string }>;
  tracks?: Array<{ id: string; title: string; line: string }>;
  news?: string[];
  suggestions?: string[];
  ageMinutes: number;
};

export type LeadDigestRowState = { id: string; width: number; direction: "ltr" | "rtl"; digest: DigestSpec | null };

export const leadDigestSession = (state: LeadDigestRowState): Session => {
  const updatedAt = leadDigestNow - (state.digest?.ageMinutes ?? 0) * MINUTE;
  const digest = state.digest
    ? {
        questions: (state.digest.questions ?? []).map((question) => ({
          about: "",
          question: question.question ?? "",
          options: question.options ?? [],
          ...question,
          at: updatedAt,
        })),
        tracks: state.digest.tracks ?? [],
        news: (state.digest.news ?? []).map((text) => ({ text, at: updatedAt })),
        suggestions: state.digest.suggestions ?? [],
        updatedAt,
      }
    : undefined;
  return {
    id: `ses-${state.id}`,
    projectID: "proj",
    directory: LEAD_DIGEST_DIRECTORY,
    title: "Lead",
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: updatedAt },
    metadata: digest ? { openchamber: { lead: { at: 1, digest } } } : undefined,
  };
};

export const leadDigestRowStates: readonly LeadDigestRowState[] = [
  {
    id: "lead-digest-row-full", width: 560, direction: "ltr",
    digest: {
      ageMinutes: 5,
      questions: [{ id: "q1", title: "Ship the release today?", question: "The tests pass on main.", options: [{ label: "Yes" }, { label: "Wait" }], recommended: "Yes" }],
      tracks: [{ id: "t1", title: "Release", line: "building the desktop app" }],
      news: ["The `verify` run passed"],
      suggestions: ["Split the composer refactor into two pull requests"],
    },
  },
  { id: "lead-digest-row-tracks", width: 560, direction: "ltr", digest: { ageMinutes: 90, tracks: [{ id: "t2", title: "Docs", line: "rewriting the setup guide" }] } },
  { id: "lead-digest-row-news", width: 560, direction: "ltr", digest: { ageMinutes: 0, news: ["Merged the sidebar fix"] } },
  { id: "lead-digest-row-two-questions", width: 560, direction: "ltr", digest: { ageMinutes: 3000, questions: [{ id: "q2", title: "Keep the old API?" }, { id: "q3", title: "Rename the setting?" }] } },
  { id: "lead-digest-row-none", width: 560, direction: "ltr", digest: null },
  { id: "lead-digest-row-narrow", width: 240, direction: "ltr", digest: { ageMinutes: 5, tracks: [{ id: "t3", title: "A track with a very long title", line: "and a long line of what it is doing now" }] } },
  { id: "lead-digest-row-rtl", width: 560, direction: "rtl", digest: { ageMinutes: 5, questions: [{ id: "q4", title: "Ship the release today?" }] } },
];
