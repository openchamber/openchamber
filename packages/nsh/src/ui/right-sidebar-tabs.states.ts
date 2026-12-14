import type { ProjectRef } from "@/lib/projectContextApi";
import type { ViewedNodePlan } from "@/lib/viewedNodePlan";

export const project: ProjectRef = { id: "app", path: "/work/app" };
export const chats: ProjectRef = { id: "openchamber:chats", path: "/test-home/chats" };
export const sessionId = "ses_project_context";
export const rawPlan = "# Project plan\n\nUpdate the layout before editing the shared configuration.";
const matchingPlan: ViewedNodePlan = { sessionId, directory: project.path, title: "Project plan", raw: rawPlan };

export const rightSidebarTabsStates = [
  { id: "right-sidebar-tabs", width: 440, variant: "project", project, plan: null, visible: true, directory: project.path },
  { id: "right-sidebar-tabs-no-project", width: 360, variant: "no-project", project: null, plan: null, visible: true, directory: "/other/unregistered" },
  { id: "right-sidebar-tabs-hidden", width: 440, variant: "hidden", project, plan: null, visible: false, directory: project.path },
  { id: "right-sidebar-tabs-chats", width: 360, variant: "chats", project: chats, plan: null, visible: true, directory: `${chats.path}/thread` },
  { id: "right-sidebar-tabs-plan", width: 440, variant: "plan", project, plan: matchingPlan, visible: true, directory: project.path },
  { id: "right-sidebar-tabs-plan-error", width: 330, variant: "plan-error", project, plan: { ...matchingPlan, raw: null }, visible: true, directory: project.path },
  { id: "right-sidebar-tabs-plan-stale-session", width: 440, variant: "plan-stale-session", project, plan: { ...matchingPlan, sessionId: "ses_previous" }, visible: true, directory: project.path },
  { id: "right-sidebar-tabs-plan-stale-directory", width: 440, variant: "plan-stale-directory", project, plan: { ...matchingPlan, directory: "/work/previous" }, visible: true, directory: project.path },
  { id: "right-sidebar-tabs-rtl", width: 250, variant: "rtl", project: null, plan: null, visible: true, directory: "/other/unregistered" },
] as const;

export type SidebarState = typeof rightSidebarTabsStates[number];
