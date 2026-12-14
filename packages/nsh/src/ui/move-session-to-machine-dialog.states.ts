import type { SessionMovePlan } from "@/lib/locations/machine-work-api";

const UNIT = "move-session-to-machine-dialog";

export type MoveFixtureError = "insecure_route" | "session_waiting_shared_page" | "unknown" | "target_changed";
export const moveRejected = "The selected checkout has changed.";

export type MoveFixtureState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  locale: "en" | "ar";
  sheet?: boolean;
  props: { sessionId: string; title: string; machineId: string; source: string | null };
  machineName?: string;
  plan?: SessionMovePlan;
  planError?: MoveFixtureError;
  move: "success" | "pending" | "fail-once";
};

const firstCheckout = { directory: "/work/orbit", name: "orbit" };
const secondCheckout = { directory: "/work/orbit-experiment/parallel-checkout-with-a-very-long-name", name: "experiment" };
const plan: SessionMovePlan = {
  identity: "example.org/team/orbit",
  checkouts: [firstCheckout],
  branch: "main",
  commit: "0123456789abcdef",
  uncommitted: false,
  newFiles: [],
  needsPush: false,
  canPush: true,
};
const choices: SessionMovePlan = {
  ...plan,
  checkouts: [firstCheckout, secondCheckout],
  branch: "feature/session-transfer",
  uncommitted: true,
  newFiles: ["notes.md", "docs/research/session-transfer-comparison-with-a-very-long-filename.md"],
  needsPush: true,
};

const initial: Omit<MoveFixtureState, "id"> = {
  width: 1280,
  height: 800,
  direction: "ltr",
  locale: "en",
  machineName: "Workshop",
  props: { sessionId: "ses_review", title: "Review the desktop layout", machineId: "0123456789ab", source: null },
  plan,
  move: "success",
};

function state(suffix: string, rest: Partial<Omit<MoveFixtureState, "id">> = {}): MoveFixtureState {
  return { ...initial, ...rest, id: `${UNIT}-${suffix}` };
}

export const moveSessionToMachineDialogStates = [
  state("base"),
  state("local", { props: { ...initial.props, machineId: "local", source: "0123456789ab" }, machineName: undefined }),
  state("loading", { plan: undefined }),
  state("unknown-machine", { machineName: undefined }),
  state("empty", { plan: { ...plan, checkouts: [] } }),
  state("choices", { plan: choices }),
  state("detached", { plan: { ...plan, branch: null, needsPush: true, canPush: false } }),
  state("insecure", { plan: undefined, planError: "insecure_route" }),
  state("plan-error", { plan: undefined, planError: "unknown" }),
  state("plan-waiting", { plan: undefined, planError: "session_waiting_shared_page" }),
  state("unknown-plan-error", { machineName: undefined, plan: undefined, planError: "target_changed" }),
  state("notes-only", { plan: { ...plan, newFiles: ["notes.md"], uncommitted: true } }),
  state("retry", { move: "fail-once" }),
  state("pending", { plan: choices, move: "pending" }),
  state("narrow", {
    width: 390,
    props: { ...initial.props, title: "Review the desktop layout, compare the staged changes and move the session to the workshop computer" },
    plan: { ...choices, newFiles: Array.from({ length: 10 }, (_, index) => `docs/preview-${index + 1}.md`) },
  }),
  state("phone-sheet", { width: 390, sheet: true }),
  state("rtl", {
    direction: "rtl",
    locale: "ar",
    props: { ...initial.props, title: "مراجعة تخطيط تطبيق سطح المكتب وتفاصيل نقل الجلسة إلى جهاز آخر" },
    plan: choices,
  }),
] as const;

export const moveSessionToMachineDialogVariants = moveSessionToMachineDialogStates.map(({ id }) => id);

export function moveFixtureState(id?: string | null): MoveFixtureState {
  return moveSessionToMachineDialogStates.find((state) => state.id === id || state.id === `${UNIT}-${id}`)
    ?? moveSessionToMachineDialogStates[0];
}

export function movedSession(projectDirectory: string, pushed: boolean) {
  return { nodeId: null, machine: "Workshop", sessionId: "ses_moved", directory: projectDirectory, key: projectDirectory, at: 0, pushed };
}
