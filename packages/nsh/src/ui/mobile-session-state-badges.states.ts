import type { PendingRequests } from "@/apps/usePendingRequests";
import type { Session } from "@/lib/opencode/model";
import type { SessionGoalStatus } from "@/lib/sessionGoalMetadata";

type Frame = { id: string; width: number; height: number; direction: "ltr" | "rtl" };
type BadgeState = Frame & (
  | { kind: "goal"; props: { session: Session } }
  | { kind: "pending" | "buttons"; props: PendingRequests }
);

const session: Session = {
  id: "session",
  projectID: "project",
  directory: "/project",
  title: "Session",
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
};

const goalStatuses: readonly SessionGoalStatus[] = ["active", "paused", "blocked", "budgetLimited", "complete"];

function frame(name: string, width = 320, direction: Frame["direction"] = "ltr", height = 20): Frame {
  return { id: `mobile-session-state-badges-${name}`, width, direction, height };
}

const none = { hasPermission: false, hasForm: false };
const permission = { hasPermission: true, hasForm: false };
const form = { hasPermission: false, hasForm: true };
const both = { hasPermission: true, hasForm: true };

export const mobileSessionStateBadgesStates: readonly BadgeState[] = [
  { ...frame("goal-none"), kind: "goal", props: { session } },
  {
    ...frame("goal-invalid"),
    kind: "goal",
    props: { session: { ...session, metadata: { openchamber: { goal: { id: "goal", status: "active", objective: " " } } } } },
  },
  ...goalStatuses.map((status): BadgeState => ({
    ...frame(`goal-${status}`),
    kind: "goal",
    props: {
      session: {
        ...session,
        metadata: { openchamber: { goal: { id: "goal", status, objective: "Update the documentation and check the examples against the application." } } },
      },
    },
  })),
  { ...frame("pending-none"), kind: "pending", props: none },
  { ...frame("pending-permission"), kind: "pending", props: permission },
  { ...frame("pending-form"), kind: "pending", props: form },
  { ...frame("pending-both"), kind: "pending", props: both },
  { ...frame("buttons-rtl", 320, "rtl", 36), kind: "buttons", props: both },
  { ...frame("buttons-narrow", 72, "rtl", 36), kind: "buttons", props: both },
  { ...frame("buttons-permission", 320, "ltr", 36), kind: "buttons", props: permission },
  { ...frame("buttons-form", 320, "ltr", 36), kind: "buttons", props: form },
  { ...frame("buttons-none", 320, "ltr", 36), kind: "buttons", props: none },
];
