import type { ProjectEntry } from "@/lib/api/types";

export const projectsSidebarProjects: readonly ProjectEntry[] = [
  { id: "project-openchamber", path: "/Users/me/projects/openchamber", label: "openchamber" },
  { id: "project-website", path: "/Users/me/projects/openchamber-website", label: "openchamber-website" },
  { id: "project-long", path: "/Users/me/projects/a-project-with-a-name-long-enough-to-truncate-in-the-sidebar" },
];

export type ProjectsSidebarState = { id: string; width: number; height: number; direction: "ltr" | "rtl" };

export const projectsSidebarStates: readonly ProjectsSidebarState[] = [
  { id: "projects-sidebar-base", width: 260, height: 320, direction: "ltr" },
  { id: "projects-sidebar-narrow", width: 180, height: 320, direction: "ltr" },
  { id: "projects-sidebar-rtl", width: 260, height: 320, direction: "rtl" },
];
