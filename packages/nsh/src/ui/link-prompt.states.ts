import type { LinkPromptProps } from "./link-prompt";

export type LinkPromptState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  outcome?: "pending" | "shown" | "wrong" | "failed";
  props: Pick<LinkPromptProps, "link" | "keys" | "busy">;
};

export const linkPromptLocale = "uk";

const join: LinkPromptProps["link"] = { type: "join-account", accountId: "account", code: "123456" };
const add: LinkPromptProps["link"] = { ...join, type: "add-device", enrolmentId: "request" };
const request = { id: "request", deviceId: "device", deviceName: "ThinkPad", kind: "desktop", createdAt: 0 };
const keys: LinkPromptProps["keys"] = {
  accountId: "account",
  keys: "ready",
  syncs: true,
  draft: null,
  enrolment: null,
  enrolmentEnded: null,
  pendingEnrolments: [],
  devices: [],
  generation: 0,
  waitingRevocations: 0,
  error: null,
};
const ready = { ...keys, pendingEnrolments: [request] };
const longName = "Майстерня на Подолі, робоча станція для спільного проєкту";

function state(
  name: string,
  link: LinkPromptProps["link"],
  accountKeys: LinkPromptProps["keys"],
  options: { busy?: boolean; outcome?: LinkPromptState["outcome"]; width?: number; direction?: LinkPromptState["direction"] } = {},
): LinkPromptState {
  return {
    id: `link-prompt-${name}`,
    width: options.width ?? 360,
    direction: options.direction ?? "ltr",
    outcome: options.outcome,
    props: { link, keys: accountKeys, busy: options.busy ?? false },
  };
}

export const linkPromptColumns: readonly (readonly LinkPromptState[])[] = [
  [
    state("base", join, keys),
    state("busy", join, keys, { busy: true }),
    state("narrow", join, keys, { width: 156 }),
    state("other-account", { ...add, accountId: "other" }, ready),
    state("missing", add, keys),
  ],
  [
    state("loading", add, ready, { outcome: "pending" }),
    state("shown", add, ready, { outcome: "shown" }),
    state("wrong", add, ready, { outcome: "wrong" }),
    state("failed", add, ready, { outcome: "failed" }),
    state("unnamed-busy", add, { ...keys, pendingEnrolments: [{ ...request, deviceName: null }] }, { outcome: "shown", busy: true }),
    state("rtl", add, { ...keys, pendingEnrolments: [{ ...request, deviceName: longName }] }, { outcome: "shown", direction: "rtl" }),
  ],
];

export const linkPromptStates = linkPromptColumns.flat();

export async function linkPromptCheck(outcome: LinkPromptState["outcome"]): Promise<string | null> {
  if (outcome === "pending") return new Promise(() => {});
  if (outcome === "failed") throw new Error("Account service unavailable");
  return outcome === "shown" ? "987654" : null;
}
