import type { WorkStatusWarmingToggleProps } from "./work-status-warming-toggle";

export const warmingToggleId = (name: string) => `work-status-warming-toggle-${name}`;
export const warmingFixtureGeometry = { gap: 44, paddingBlock: 64, paddingInline: 160, rowHeight: 20 };
export const warmingFixtureDuration = 180_000;

type WarmingState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Omit<WorkStatusWarmingToggleProps, "testID" | "setSessionWarm">;
  warmFor?: number;
  reject?: boolean;
};

function state(name: string, overrides: Partial<Omit<WarmingState, "id" | "props">> & {
  props?: Partial<WarmingState["props"]>;
} = {}): WarmingState {
  const { props, ...frame } = overrides;
  return {
    id: warmingToggleId(name),
    width: 320,
    direction: "ltr",
    ...frame,
    props: { sessionId: name, directory: "/workspace", enabled: true, ...props },
  };
}

export const workStatusWarmingToggleStates = [
  state("off"),
  state("waiting", { props: { warmUntil: null } }),
  state("remaining", { warmFor: warmingFixtureDuration }),
  state("expired", { props: { warmUntil: 0 } }),
  state("narrow", { width: 112 }),
  state("rtl", { direction: "rtl" }),
  state("failure", { props: { warmUntil: null }, reject: true }),
  state("no-session", { props: { sessionId: null } }),
  state("no-directory", { props: { directory: null } }),
  state("unsupported", { props: { directory: "/spaces/0123456789ab", warmingSupported: false } }),
  state("child", { props: { parentID: "off" } }),
];
