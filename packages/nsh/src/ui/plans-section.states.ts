import type { ProjectPlanLink, ProjectRef } from "@/lib/projectContextApi";

export const fixtureProject: ProjectRef = { id: "plans-project", path: "/workspace/plans" };
export const projectForFrame = (frame: string): ProjectRef => frame === "plans-main"
  ? fixtureProject
  : { id: `${fixtureProject.id}-${frame}`, path: `${fixtureProject.path}/${frame}` };

export const fixturePlans: ProjectPlanLink[] = [
  { id: "first", file: "first.md", title: "Organize the work", createdAt: Date.UTC(2020, 0, 7, 12), pinned: true, progress: { done: 1, total: 3 } },
  { id: "shared", file: "shared.md", title: "Shared release checklist", createdAt: Date.UTC(2020, 1, 9, 12), pinned: false, source: "shared", progress: { done: 2, total: 2 } },
  { id: "long", file: "long.md", title: "A thorough review of all the settings carried through to the next release", createdAt: Date.UTC(2020, 2, 10, 12), pinned: false },
  { id: "translated", file: "translated.md", title: "خطة العمل لمراجعة الخطوات وإصدار النسخة الجديدة", createdAt: Date.UTC(2020, 3, 11, 12), pinned: false, progress: { done: 0, total: 3 } },
];

export const progressStates = [
  { id: "plans-progress-start", progress: { done: 0, total: 3 } },
  { id: "plans-progress-partial", progress: { done: 2, total: 3 } },
  { id: "plans-progress-done", progress: { done: 3, total: 3 } },
] as const;

export const plansSectionStates = [
  { id: "plans-main", width: 360, direction: "ltr", empty: false, query: "", selectedPlanId: "first" },
  { id: "plans-empty", width: 360, direction: "ltr", empty: true, query: "", selectedPlanId: null },
  { id: "plans-no-results", width: 360, direction: "ltr", empty: false, query: "zzzz-no-plan", selectedPlanId: null },
  { id: "plans-filtered", width: 360, direction: "ltr", empty: false, query: "checklist", selectedPlanId: "shared" },
  { id: "plans-narrow", width: 200, direction: "ltr", empty: false, query: "", selectedPlanId: "long" },
  { id: "plans-rtl", width: 360, direction: "rtl", empty: false, query: "", selectedPlanId: "translated" },
] as const;
