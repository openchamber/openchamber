import type { Session } from "@/lib/opencode/model";

export const fixtureLocale = "fr";
export const triggerID = "take-over-worktree-item-trigger";
export const triggerKey = "sessions.sidebar.session.menu.takeOver";

type State = {
  id: string;
  path: string | null;
  width: number;
  direction: "ltr" | "rtl";
  sessions: readonly Session[];
  count: number;
  iconClassName?: string;
  disabled?: boolean;
  failed?: boolean;
};

function session(id: string, directory: string, owned = true): Session {
  return {
    id,
    directory,
    projectID: "take-over-fixture",
    title: id,
    metadata: owned ? { openchamber: { kind: "operator-child", parentID: "operator-fixture" } } : undefined,
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 1 },
  };
}

function state(name: string, count: number, variant: Partial<Omit<State, "id" | "count" | "sessions">> = {}): State {
  const id = `take-over-worktree-item-${name}`;
  const path = `/fixture/${id}`;
  return {
    id,
    path,
    width: 320,
    direction: "ltr",
    ...variant,
    count,
    sessions: [
      ...Array.from({ length: count }, (_, index) => session(`${id}-${index}`, index ? `${path}/nested` : path)),
      session(`${id}-unowned`, path, false),
      session(`${id}-outside`, `${path}-neighbor`),
    ],
  };
}

export const takeOverWorktreeItemStates = [
  state("one", 1),
  state("many", 2, { iconClassName: "me-1 size-4" }),
  state("empty", 0),
  state("no-path", 0, { path: null }),
  state("disabled", 1, { disabled: true }),
  state("narrow", 12, { width: 240 }),
  state("rtl", 2, { direction: "rtl" }),
  state("partial-failure", 2, { failed: true }),
];
