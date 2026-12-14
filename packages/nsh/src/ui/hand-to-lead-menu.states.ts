import type { Session } from "@/lib/opencode/model";

const session = (id: string, title: string, lead?: { icon: string; color?: string }): Session => ({
  id,
  title,
  projectID: "proj-1",
  directory: "/work/app",
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 0, updated: 0 },
  metadata: lead ? { openchamber: { lead: { at: 1_765_000_000_000, avatar: lead } } } : undefined,
});

export const handToLeadSession = session("ses-worker", "Fix the flaky upload test");

export const handToLeadEmptyProject = "proj-empty";

export const handToLeadLeads: readonly Session[] = [
  session("ses-lead-1", "Release lead", { icon: "crown", color: "blue" }),
  session("ses-lead-2", "", { icon: "wizard" }),
  session("ses-lead-3", "A lead with a long title that runs past the menu's widest width and truncates", { icon: "flag" }),
];

export type HandToLeadMenuVariant = "open" | "closed" | "no-leads" | "no-project";

export type HandToLeadMenuState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  variant: HandToLeadMenuVariant;
  projectId: string | null;
  leads: readonly Session[];
};

export const handToLeadMenuStates: readonly HandToLeadMenuState[] = [
  {
    id: "hand-to-lead-menu-open",
    width: 320,
    height: 104,
    direction: "ltr",
    variant: "open",
    projectId: "proj-1",
    leads: handToLeadLeads,
  },
  {
    id: "hand-to-lead-menu-closed",
    width: 320,
    height: 104,
    direction: "ltr",
    variant: "closed",
    projectId: "proj-1",
    leads: handToLeadLeads,
  },
  {
    id: "hand-to-lead-menu-no-leads",
    width: 320,
    height: 104,
    direction: "ltr",
    variant: "no-leads",
    projectId: handToLeadEmptyProject,
    leads: [],
  },
  {
    id: "hand-to-lead-menu-no-project",
    width: 320,
    height: 104,
    direction: "ltr",
    variant: "no-project",
    projectId: null,
    leads: handToLeadLeads,
  },
  {
    id: "hand-to-lead-menu-narrow",
    width: 160,
    height: 104,
    direction: "ltr",
    variant: "open",
    projectId: "proj-1",
    leads: handToLeadLeads,
  },
  {
    id: "hand-to-lead-menu-rtl",
    width: 320,
    height: 104,
    direction: "rtl",
    variant: "open",
    projectId: "proj-1",
    leads: handToLeadLeads,
  },
];
