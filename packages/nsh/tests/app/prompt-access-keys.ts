export const REQUESTS = "prompt-access.moves";
export const NODE = "0123456789ab";
export const CHECKOUT = `/nodes/${NODE}/srv/app`;
export const PLACES = {
  project: "/work/app/src",
  worktree: "/trees/app-fix",
  gone: "/work/app/gone",
  outside: "/elsewhere/notes",
  outsideChild: "/elsewhere/notes",
  space: "/spaces-kept/lab",
  moved: "/work/app",
  child: "/work/app",
  machine: `/nodes/${NODE}/srv/old-tree`,
};
export type Place = keyof typeof PLACES;
