import type { ThemeState, ThemeStateAttributesProps } from "./theme-state-attributes";

export type ThemeStateFixture = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Omit<ThemeStateAttributesProps, "onThemeStateChange"> & { daypart: ThemeState["daypart"] };
  activity: ThemeState["activity"];
};

export const themeStateFixtureDirectory = "/theme-fixture";
const session = { sessionId: "ses_theme", sessionDirectory: themeStateFixtureDirectory };
const longAgentName = "مساعد التخطيط والمراجعة للمشاريع ذات المتطلبات الهندسية المعقدة";

export const themeStateAttributesStates: readonly ThemeStateFixture[] = [
  { id: "theme-state-attributes-idle", width: 320, direction: "ltr", props: { daypart: "morning" }, activity: "idle" },
  { id: "theme-state-attributes-open-idle", width: 320, direction: "ltr", props: { ...session, daypart: "day", agentName: "build" }, activity: "idle" },
  { id: "theme-state-attributes-busy", width: 320, direction: "ltr", props: { ...session, daypart: "day", sessionTurnActivity: "running" }, activity: "busy" },
  { id: "theme-state-attributes-busy-before-failed", width: 320, direction: "ltr", props: { ...session, daypart: "day", sessionTurnActivity: "running", sessionFailed: true }, activity: "busy" },
  { id: "theme-state-attributes-permission", width: 320, direction: "ltr", props: { ...session, daypart: "evening", hasBlockingPermissions: true, sessionTurnActivity: "running" }, activity: "waiting" },
  { id: "theme-state-attributes-form", width: 320, direction: "ltr", props: { ...session, daypart: "evening", hasBlockingForms: true, sessionFailed: true }, activity: "waiting" },
  { id: "theme-state-attributes-failed", width: 320, direction: "ltr", props: { ...session, daypart: "night", sessionFailed: true }, activity: "failed" },
  { id: "theme-state-attributes-narrow", width: 160, direction: "ltr", props: { ...session, sessionDirectory: "", daypart: "night", hasBlockingPermissions: true, sessionTurnActivity: "running", agentName: "" }, activity: "busy" },
  { id: "theme-state-attributes-rtl", width: 320, direction: "rtl", props: { ...session, daypart: "morning", agentName: longAgentName }, activity: "idle" },
];

export const themeStateFixtureHours = { morning: 5, day: 12, evening: 17, night: 22 } satisfies Record<ThemeState["daypart"], number>;

export function themeStateMatches(state: ThemeStateFixture, actual: { [K in keyof ThemeState]: string | undefined } | undefined): boolean {
  return actual?.activity === state.activity && actual.agent === (state.props.agentName || undefined) && actual.daypart === state.props.daypart;
}
