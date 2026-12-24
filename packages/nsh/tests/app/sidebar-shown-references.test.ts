import { expect, test } from "nsh/test";

import type { SessionGroup, SessionNode } from "@/components/session/sidebar/types";
import { githubLikeDescriptor } from "@/lib/source-control/providers/descriptor.fixture";
import { createRepositoryUrlMatcher } from "@/lib/source-control/repositoryUrlMatcher";
import { trackedItemKey } from "@/lib/trackedItems/model";

import { shownReferences } from "../../src/app/sidebar/shown-references";

const matcher = createRepositoryUrlMatcher([githubLikeDescriptor()], []);
const issueKey = (number: number) => `github|github.com|issue|acme/app#${number}`;

const chat = (number: number, children: SessionNode[] = []): SessionNode => ({
  children, worktree: null,
  session: {
    id: `ses_${number}`, directory: "/work", projectID: "a", title: `Chat ${number}`, cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 1 },
    metadata: { openchamber: { linked_issues: [
      { id: `acme/app#${number}`, kind: "issue", number, title: `Issue ${number}`, url: `https://github.com/acme/app/issues/${number}`, linkedAt: 1 },
    ] } },
  },
});
const group = (id: string, sessions: SessionNode[], over: Partial<SessionGroup> = {}): SessionGroup => ({
  id, label: id, branch: null, description: null, isMain: false, worktree: null, directory: `/work-${id}`, sessions, ...over,
});

const read = (view: { activities?: string[]; projects?: string[]; timeline?: boolean } = {}) => {
  const { branches, items } = shownReferences({
    pinnedItems: () => [{ node: chat(1) }],
    pinnedWorktrees: () => [],
    workEntries: () => [{ kind: "group", groupKey: "a:work", projectId: "a", group: group("work", [chat(2)], { branch: "in-work" }) }],
    customEntries: () => new Map([["mine", [{ kind: "group", groupKey: "a:mine", projectId: "a", group: group("mine", [chat(3)]) }]]]),
    timeEntries: () => view.timeline ? [] : null,
    groupWorks: () => [],
    folderByMember: () => new Map(),
    projectSections: () => [
      { project: { id: "a" }, groups: [
        group("root", [chat(4, [chat(5)])], { isMain: true, branch: "main" }),
        group("named", [], { branch: "fix/login" }),
        group("read-from-git", []),
        group("old", [chat(6)], { isArchivedBucket: true, branch: "gone" }),
      ] },
      { project: { id: "b" }, groups: [group("other", [chat(7)], { branch: "other" })] },
    ],
    branches: () => new Map([["/work-read-from-git", "from-git"]]),
    view: () => ({ collapsedActivities: new Set(view.activities), collapsedProjects: new Set(view.projects) }),
  }, matcher);
  return { branches: branches.map(({ branch }) => branch).sort(), items: items.map(trackedItemKey).sort() };
};

test("asks for the state of every linked issue and worktree branch in the open sections, but not of the archive or the main checkout", () => {
  expect(read()).toEqual({ branches: ["fix/login", "from-git", "in-work", "other"], items: [1, 2, 3, 4, 5, 7].map(issueKey) });
});

test("a closed section or project asks for nothing", () => {
  expect(read({ activities: ["work", "section:mine"], projects: ["b"] })).toEqual({ branches: ["fix/login", "from-git"], items: [1, 4, 5].map(issueKey) });
});

test("grouped by time, the project tree that is not drawn asks for nothing", () => {
  expect(read({ timeline: true })).toEqual({ branches: ["in-work"], items: [1, 2, 3].map(issueKey) });
});
