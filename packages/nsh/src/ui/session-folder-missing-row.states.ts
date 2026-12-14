import type { Session } from "@/lib/opencode/model";

export const missingNode = "a1b2c3d4e5f6";
export const unnamedNode = "b2c3d4e5f6a1";
export const checkout = `/nodes/${missingNode}/project`;
export const localCheckout = "/fixture/project";
export const missingLocal = `${localCheckout}/lost-worktree`;
export const missingRemote = `${checkout}/lost-worktree`;
const unnamedRemote = `/nodes/${unnamedNode}/папка-для-вузького-екрана`;

export const folderMissingStates = [
  { id: "local", directory: missingLocal, busy: false, width: 430 },
  { id: "busy", directory: missingLocal, busy: true, width: 430 },
  { id: "remote", directory: missingRemote, nodeId: missingNode, checkout, machine: "Fixture runner", busy: false, width: 530 },
  { id: "no-checkout", directory: `/nodes/${missingNode}/unknown`, nodeId: missingNode, machine: "Fixture runner", busy: false, width: 400 },
  { id: "rtl", directory: unnamedRemote, nodeId: unnamedNode, busy: false, width: 235, rtl: true },
] as const;

export function missingSession(id: string, directory: string, parentID?: string): Session {
  return { id, parentID, title: id, directory, projectID: "fixture", cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 1 } };
}
