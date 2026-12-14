import type { ProjectSetupSource } from "@/lib/openchamberConfig";

export type ProjectScopeChipState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: { source: ProjectSetupSource };
};

export const projectSettingsBitsStates: readonly ProjectScopeChipState[] = [
  { id: "project-scope-shared", width: 320, direction: "ltr", props: { source: "shared" } },
  { id: "project-scope-personal", width: 320, direction: "ltr", props: { source: "personal" } },
  { id: "project-scope-rtl", width: 320, direction: "rtl", props: { source: "shared" } },
];

export type ProjectSetupUnavailableState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  load: "loading" | "failed";
};

export const projectSettingsBitsProjectSetupUnavailableStates: readonly ProjectSetupUnavailableState[] = [
  { id: "project-setup-loading", width: 480, direction: "ltr", load: "loading" },
  { id: "project-setup-failed", width: 480, direction: "ltr", load: "failed" },
  { id: "project-setup-failed-narrow", width: 220, direction: "ltr", load: "failed" },
  { id: "project-setup-failed-rtl", width: 480, direction: "rtl", load: "failed" },
];
