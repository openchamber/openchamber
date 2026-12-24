import { machineCheckoutScopesOf } from "@/components/session/sidebar/list/machineProjects";
import { getChatsRootFromDirectory } from "@/lib/chatDirectories";
import type { NodeMark } from "@/lib/locations/nodes-store";
import { normalizePath } from "@/lib/pathNormalization";

export function sessionFolderScopes(input: {
  workScope: string | null | undefined;
  projectPath: string | null | undefined;
  projectPaths: readonly string[];
  sessionDirectory: string;
  nodes: ReadonlyMap<string, NodeMark>;
  showMachines: boolean;
  splitByComputer: boolean;
  worktreesOf: (projectRoot: string) => readonly { path: string }[];
}) {
  const scopes: string[] = [];
  let machineScopes: string[] = [];
  const push = (candidate: string | null | undefined) => {
    const normalized = normalizePath(candidate ?? null);
    if (normalized && !scopes.includes(normalized)) scopes.push(normalized);
  };
  const projectRoot = normalizePath(input.projectPath ?? null);
  if (input.workScope) push(input.workScope);
  else if (projectRoot) {
    push(projectRoot);
    if (!input.showMachines || !input.splitByComputer) {
      machineScopes = machineCheckoutScopesOf(input.nodes, input.projectPaths, projectRoot);
      if (input.showMachines) machineScopes.forEach(push);
    }
  } else {
    push(getChatsRootFromDirectory(input.sessionDirectory));
    push(input.sessionDirectory);
  }
  const offered = [...scopes];
  machineScopes.forEach(push);
  push(projectRoot);
  push(input.sessionDirectory);
  if (projectRoot) input.worktreesOf(projectRoot).forEach((worktree) => push(worktree.path));
  return { scopes, offered };
}
