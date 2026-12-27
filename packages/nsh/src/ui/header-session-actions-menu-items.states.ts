import type { Session } from "@/lib/opencode/model";

export type HeaderSessionMenuState = {
  id: string;
  session?: Session;
  parent?: Session;
  current?: boolean;
  shortcut?: string;
  restoreFails?: boolean;
  workEnabled?: boolean;
  pinned?: boolean;
  pinnedInWork?: boolean;
  direction?: "rtl";
  width?: number;
  late?: boolean;
};

const directory = "/workspace";

export function session(id: string, archived?: number, parentID?: string, metadata?: Session["metadata"]): Session {
  return {
    id, title: id, directory, projectID: "project", parentID, metadata, cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 1, archived },
  };
}

const target = session("target");
const archived = session("target", 2);
const nested = session("target", 2, "parent");
const tracking = session("target", undefined, undefined, { openchamber: { pinned: { at: 1 }, work: { state: "open", openedAt: 1 } } });
const pinned = session("target", undefined, undefined, { openchamber: { pinned: { at: 1 } } });

export const headerSessionMenuStates = [
  { id: "current", session: target, current: true, shortcut: "mod+shift+x" },
  { id: "empty" },
  { id: "active", session: target },
  { id: "late-record", session: target, late: true },
  { id: "timestamp-zero", session: session("target", 0) },
  { id: "disabled-shortcut", session: target, current: true, shortcut: "__unassigned__" },
  { id: "archived", session: archived },
  { id: "restore-failure", session: archived, restoreFails: true },
  { id: "archived-active-parent", session: nested, parent: session("parent") },
  { id: "archived-archived-parent", session: nested, parent: session("parent", 2) },
  { id: "archived-unknown-parent", session: nested },
  { id: "work-off", session: target, workEnabled: false },
  { id: "pinned-blocked", session: pinned, pinned: true },
  { id: "pinned-in-work", session: tracking, pinned: true, pinnedInWork: true },
  { id: "subsession", session: session("target", undefined, "parent"), parent: session("parent") },
  { id: "narrow", session: target, width: 340 },
  { id: "rtl", session: target, direction: "rtl" },
] satisfies HeaderSessionMenuState[];

export function headerSessionState(id: string): HeaderSessionMenuState {
  return headerSessionMenuStates.find((state) => state.id === id) ?? headerSessionMenuStates[0];
}
