import type { Session } from "@/lib/opencode/model";

export const goneLocal = "/home/fixture/project/deleted-worktree";
export const goneNodeId = "a1b2c3d4e5f6";
export const goneCheckout = `/nodes/${goneNodeId}/work/project`;
export const goneRemote = `${goneCheckout}/deleted-worktree`;
export const goneUnknown = `/nodes/${goneNodeId}/work/unknown`;
export const goneDestination = "/home/fixture/project";

export function goneSession(id: string, directory: string, parentID?: string): Session {
  return {
    id, directory, title: id, projectID: id === "unknown-session" ? "unknown-project" : "fixture-project", parentID,
    time: { created: 1, updated: 1 }, cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  };
}

export const folderGoneMoveStates = [
  { id: "local", sessionId: "local-session", directory: goneLocal, width: 360 },
  { id: "remote", sessionId: "remote-session", directory: goneRemote, width: 360, nodeId: goneNodeId, checkout: goneCheckout },
  { id: "remote-no-root", sessionId: "missing-session", directory: goneRemote, width: 285, nodeId: goneNodeId, checkout: goneCheckout },
  { id: "unknown", sessionId: "unknown-session", directory: goneUnknown, width: 285, nodeId: goneNodeId },
  { id: "no-session", sessionId: null, directory: goneLocal, width: 285 },
  { id: "rtl", sessionId: "rtl-session", directory: goneRemote, width: 240, nodeId: goneNodeId, checkout: goneCheckout, rtl: true },
] as const;

export const folderGoneRoot = goneSession("remote-session", goneRemote);
export const folderGoneChild = goneSession("remote-child", goneRemote, folderGoneRoot.id);
