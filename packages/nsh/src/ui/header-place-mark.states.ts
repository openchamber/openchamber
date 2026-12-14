import type { HeaderPlaceMarkProps } from "./header-place-mark";

export type HeaderPlaceMarkState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: HeaderPlaceMarkProps;
};

const local = "/Users/me/spoon-knife";
const missing = "/Users/me/removed";
const machine = "f0f00f5875a1";
const unnamed = "f0f00f5875a2";
const unknown = "f0f00f5875a3";
const rtlMachine = "f0f00f5875a4";
const space = "/spaces/abcd12340001/work";
const unnamedSpace = "/spaces/abcd12340002/work";
const unknownSpace = "/spaces/abcd12340003/work";
const nodeDirectory = (id: string, path = "spoon-knife") => `/nodes/${id}/home/me/${path}`;
const studio = { nodeId: machine, nodeMark: { name: "studio" } };

function state(
  name: string,
  props: Partial<HeaderPlaceMarkProps>,
  width = 320,
  direction: HeaderPlaceMarkState["direction"] = "ltr",
): HeaderPlaceMarkState {
  return {
    id: `header-place-mark-${name}`,
    width,
    direction,
    props: { directory: local, branch: null, draft: false, ...props },
  };
}

export const headerPlaceMarkStates: readonly HeaderPlaceMarkState[] = [
  state("local-branch", { branch: "main" }),
  state("machine-branch", { ...studio, directory: nodeDirectory(machine), branch: "curious-engine" }),
  state("machine-only", { ...studio, directory: nodeDirectory(machine) }),
  state("machine-unnamed", { nodeId: unnamed, nodeMark: { name: "" }, directory: nodeDirectory(unnamed) }),
  state("machine-unknown", { nodeId: unknown, directory: nodeDirectory(unknown) }),
  state("space", { directory: space, spaceName: "Робочий простір", branch: "hidden-in-space" }),
  state("space-draft", { directory: space, spaceName: "Робочий простір", draft: true }),
  state("space-unnamed", { directory: unnamedSpace, spaceName: "", branch: "unnamed-space-branch" }),
  state("space-unknown", { directory: unknownSpace, branch: "unknown-space-branch" }),
  state("folder-gone", { directory: missing, branch: "hidden-when-gone", folderGone: true }),
  state("machine-folder-gone", { ...studio, directory: nodeDirectory(machine, "removed"), branch: "hidden-on-machine", folderGone: true }),
  state("draft-folder-gone", { directory: missing, branch: "kept-in-draft", folderGone: true, draft: true }),
  state("draft-machine", { ...studio, directory: nodeDirectory(machine), branch: "draft-branch", draft: true }),
  state("empty", { directory: null }),
  state("empty-branch", { branch: "" }),
  state("narrow", { branch: "feature/reconcile-project-configuration-across-worktrees" }, 108),
  state("rtl", { nodeId: rtlMachine, nodeMark: { name: "محطة العمل" }, directory: nodeDirectory(rtlMachine), branch: "feature/rtl" }, 320, "rtl"),
];
