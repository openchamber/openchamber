import type { SpaceEntry } from "@/lib/spaces/spaces-api";
import type { SpaceActionState } from "@/lib/spaces/spaces-store";

import type { SpaceApplyButtonProps } from "./space-apply-button";

type FixtureProps = Omit<SpaceApplyButtonProps, "openApplyDialog" | "testID">;

export type SpaceApplyButtonState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: FixtureProps;
  entry?: Pick<SpaceEntry, "state"> & Partial<Pick<SpaceEntry, "projectFolder">>;
  action?: SpaceActionState;
};

export const spaceApplyButtonLocale = "fr";
export const applyButtonLabel = "Appliquer les modifications";
export const applyButtonHint = "Ramener le travail de cet espace dans le projet";

function space(
  name: string,
  spaceId: string,
  options: {
    entry?: SpaceApplyButtonState["entry"] | null;
    action?: SpaceActionState;
    applicable?: boolean;
    compact?: boolean;
    direction?: "rtl";
    isVSCodeRuntime?: boolean;
  } = {},
): SpaceApplyButtonState {
  return {
    id: `space-apply-button-${name}`,
    width: options.compact ? 40 : 320,
    direction: options.direction ?? "ltr",
    props: {
      directory: `/spaces/${spaceId}/project`,
      spaceId,
      isSpaceApplicable: options.applicable ?? true,
      busy: options.action?.kind === "running",
      compact: options.compact,
      isVSCodeRuntime: options.isVSCodeRuntime,
    },
    entry: options.entry === null ? undefined : options.entry ?? { state: "running" },
    action: options.action,
  };
}

export const spaceApplyButtonStates: readonly SpaceApplyButtonState[] = [
  space("base", "a1b2c3d4e5f1"),
  space("busy", "a1b2c3d4e5f2", { action: { kind: "running", action: "restart" } }),
  space("narrow", "a1b2c3d4e5f3", { compact: true }),
  space("rtl", "a1b2c3d4e5f4", { direction: "rtl" }),
  space("stopped", "a1b2c3d4e5f5", { entry: { state: "exited" } }),
  space("action-failed", "a1b2c3d4e5f6", { action: { kind: "failed", action: "restart", failure: { code: "place_not_found", message: "" } } }),
  space("journey-pending", "a1b2c3d4e5f7", { entry: null, applicable: false }),
  space("space-failed", "a1b2c3d4e5f8", { entry: { state: "failed" }, applicable: false }),
  space("project-missing", "a1b2c3d4e5f9", {
    entry: { state: "running", projectFolder: { path: "/workspace/project", found: false } },
    applicable: false,
  }),
  { id: "space-apply-button-local", width: 320, direction: "ltr", props: { directory: "/workspace/project" } },
  { id: "space-apply-button-no-directory", width: 320, direction: "ltr", props: { directory: null } },
  { id: "space-apply-button-unset-directory", width: 320, direction: "ltr", props: { directory: undefined } },
];

export const spaceApplyButtonOff = space("feature-off", "a1b2c3d4e5fa");
export const spaceApplyButtonVSCode = space("vscode", "a1b2c3d4e5fb", { isVSCodeRuntime: true });
