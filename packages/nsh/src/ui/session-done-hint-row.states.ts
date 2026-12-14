import type { Session } from "@/lib/opencode/model";

import type { SessionDoneHintRowProps } from "./session-done-hint-row";

export const DONE_HINT_LOCALE = "ar";

type Settings = { sessionWorkEnabled: boolean; sessionDoneHintEnabled: boolean };
type State = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Pick<SessionDoneHintRowProps, "sessionId" | "directory" | "session" | "status" | "pending">;
  settings?: Partial<Settings>;
};

function state(
  name: string,
  changes: Partial<State["props"]> = {},
  frame: Partial<Pick<State, "width" | "direction" | "settings">> = {},
): State {
  const id = `session-done-hint-row-${name}`;
  const directory = "/done-hint-fixture";
  const session: Session = {
    id,
    directory,
    projectID: "done-hint-fixture",
    title: id,
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 3, idle: 2 },
    metadata: { openchamber: { work: { state: "open", suggestDoneAt: 2 } } },
  };
  return {
    id,
    width: 320,
    direction: "ltr",
    ...frame,
    props: { sessionId: id, directory, session, ...changes },
  };
}

const stale = state("stale");
const done = state("done");

export const sessionDoneHintRowStates: readonly State[] = [
  state("base"),
  state("narrow", {}, { width: 190 }),
  state("rtl", { status: { type: "idle" } }, { direction: "rtl" }),
  state("pending", { pending: true }),
  state("busy", { status: { type: "busy" } }),
  state("no-session-record", { session: null }),
  state("no-session-id", { sessionId: null }),
  {
    ...stale,
    props: { ...stale.props, session: stale.props.session && {
      ...stale.props.session,
      metadata: { openchamber: { work: { state: "open", suggestDoneAt: 1 } } },
    } },
  },
  {
    ...done,
    props: { ...done.props, session: done.props.session && {
      ...done.props.session,
      metadata: { openchamber: { work: { state: "done", suggestDoneAt: 2 } } },
    } },
  },
  state("work-off", {}, { settings: { sessionWorkEnabled: false } }),
  state("hint-off", {}, { settings: { sessionDoneHintEnabled: false } }),
];

export function doneHintFixtureStates(selected?: string | null) {
  return sessionDoneHintRowStates.filter(({ id, settings }) => selected ? id === selected : !settings);
}

export function doneHintFixtureSettings(states: readonly State[]): Settings {
  return { sessionWorkEnabled: true, sessionDoneHintEnabled: true, ...states[0]?.settings };
}
