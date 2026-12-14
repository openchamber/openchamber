import type { TrackerContainerMapping, TrackerMappingResult } from "@/lib/trackers/types";

import type { TrackerMappingProject } from "./tracker-project-mapping";

export const trackerMappingProjects: TrackerMappingProject[] = [
  { id: "p1", path: "/Users/dev/projects/openchamber", label: "OpenChamber" },
  { id: "p2", path: "/Users/dev/projects/website", label: "" },
  { id: "p3", path: "/Users/dev/projects/a-very-long-project-folder-name-for-the-marketing-site-redesign", label: "Marketing site redesign with the new pricing pages" },
];

const containers: TrackerContainerMapping[] = [
  { id: "c1", key: "OC", name: "OpenChamber", kind: "project", projectPath: "/Users/dev/projects/openchamber" },
  { id: "c2", key: null, name: "Website", projectPath: null },
  { id: "c3", key: "OPS", name: "Operations", kind: "project", projectPath: "/Users/dev/projects/archived-ops" },
  { id: "c4", key: "SPR", name: "Sprint 12", kind: "sprint", projectPath: null },
];

export type TrackerProjectMappingState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  provider: string;
  providerId: string;
  result: TrackerMappingResult | "fail";
};

export const trackerProjectMappingStates: readonly TrackerProjectMappingState[] = [
  { id: "tracker-project-mapping-mapped", width: 560, direction: "ltr", provider: "Linear", providerId: "linear", result: { connected: true, defaultProjectPath: "/Users/dev/projects/openchamber", containers } },
  { id: "tracker-project-mapping-no-default", width: 560, direction: "ltr", provider: "Linear", providerId: "linear", result: { connected: true, defaultProjectPath: null, containers: containers.slice(0, 2) } },
  { id: "tracker-project-mapping-unknown-default", width: 560, direction: "ltr", provider: "GitHub", providerId: "github", result: { connected: true, defaultProjectPath: "/Users/dev/old/checkout", containers: [] } },
  { id: "tracker-project-mapping-load-failed", width: 560, direction: "ltr", provider: "Linear", providerId: "linear", result: "fail" },
  { id: "tracker-project-mapping-disconnected", width: 560, direction: "ltr", provider: "Linear", providerId: "linear", result: { connected: false } },
  { id: "tracker-project-mapping-narrow", width: 240, direction: "ltr", provider: "Linear", providerId: "linear", result: { connected: true, defaultProjectPath: "/Users/dev/projects/a-very-long-project-folder-name-for-the-marketing-site-redesign", containers: containers.slice(0, 1) } },
  { id: "tracker-project-mapping-rtl", width: 560, direction: "rtl", provider: "Linear", providerId: "linear", result: { connected: true, defaultProjectPath: null, containers: containers.slice(1, 3) } },
];
