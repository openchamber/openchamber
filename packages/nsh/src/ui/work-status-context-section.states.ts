import type { LoadedSkill } from "@/components/chat/work-status/loadedSkills";
import type { LinkedIssue } from "@/lib/linkedIssues";
import type { SessionKnowledgeSummary } from "@/lib/sessionKnowledgeApi";

export type WorkStatusContextSectionState = {
  id: string;
  sessionId: string;
  width: number;
  direction: "ltr" | "rtl";
  linked: readonly LinkedIssue[];
  loadedSkills: readonly LoadedSkill[];
  knowledge: SessionKnowledgeSummary;
};

export const WORK_STATUS_CONTEXT_DIRECTORY = "/work/context-fixture";
export const WORK_STATUS_CONTEXT_TRACKER_NAMES: ReadonlyMap<string, string> = new Map([["linear", "Linear"]]);

const githubIssue: LinkedIssue = {
  id: "acme/app#12", kind: "issue", number: 12, title: "Rail badge count", url: "https://github.com/acme/app/issues/12",
  author: "someone", linkedAt: 1,
};
const linearIssue: LinkedIssue = {
  id: "linear:ENG-7", kind: "tracker", provider: "linear", identifier: "ENG-7", title: "Broken login",
  url: "https://linear.app/acme/issue/ENG-7", linkedAt: 2,
};
const longIssue: LinkedIssue = {
  id: "acme/app#4821", kind: "issue", number: 4821,
  title: "The sidebar keeps a stale badge count after a session is archived from another window and the list reloads",
  url: "https://github.com/acme/app/issues/4821", author: "someone", linkedAt: 3,
};
const rtlIssue: LinkedIssue = {
  id: "linear:ENG-9", kind: "tracker", provider: "linear", identifier: "ENG-9", title: "خطأ في تسجيل الدخول",
  url: "https://linear.app/acme/issue/ENG-9", linkedAt: 4,
};

const NO_KNOWLEDGE: SessionKnowledgeSummary = { notes: [], plans: [], memory: { global: 0, project: 0 } };

export const workStatusContextSectionStates: readonly WorkStatusContextSectionState[] = [
  { id: "context-empty", sessionId: "session-empty", width: 320, direction: "ltr", linked: [], loadedSkills: [], knowledge: NO_KNOWLEDGE },
  { id: "context-linked", sessionId: "session-linked", width: 320, direction: "ltr", linked: [githubIssue, linearIssue], loadedSkills: [], knowledge: NO_KNOWLEDGE },
  { id: "context-skills", sessionId: "session-skills", width: 320, direction: "ltr", linked: [], loadedSkills: [{ id: "demo", name: "demo" }, { id: "opencode", name: "opencode" }], knowledge: NO_KNOWLEDGE },
  {
    id: "context-pinned", sessionId: "session-pinned", width: 320, direction: "ltr", linked: [], loadedSkills: [],
    knowledge: {
      notes: [{ id: "note-1", body: "Keep the badge in sync with the archive\nSecond line is not shown" }],
      plans: [{ id: "plan-1", title: "Badge rework plan" }],
      memory: { global: 2, project: 1 },
    },
  },
  { id: "context-long", sessionId: "session-long", width: 320, direction: "ltr", linked: [longIssue], loadedSkills: [], knowledge: NO_KNOWLEDGE },
  { id: "context-narrow", sessionId: "session-narrow", width: 200, direction: "ltr", linked: [githubIssue, linearIssue], loadedSkills: [], knowledge: NO_KNOWLEDGE },
  { id: "context-rtl", sessionId: "session-rtl", width: 320, direction: "rtl", linked: [rtlIssue], loadedSkills: [], knowledge: NO_KNOWLEDGE },
];
