import type { BrowserStepProblem, BrowserStepView } from "@/lib/account/browserLogin";
import type { AccountBrowserStepProps } from "./account-browser-step";

type Frame = {
  id: string;
  view: BrowserStepView | null;
  tunnel: boolean;
  width: number;
  direction: "ltr" | "rtl";
};

export const fixtureLocale = "fr";
export const sampleQrLink = "https://example.test/add-browser";
export const workingView = { kind: "working" } as const;
export const cancelledView = { kind: "problem", reason: "cancelled" } as const;

const codeView = {
  kind: "code",
  code: "MANA-RUVA",
  match: null,
  link: sampleQrLink,
  expiresAt: new Date(2030, 0, 15, 13, 30).getTime(),
} as const;

const frame = (name: string, view: Frame["view"], { tunnel = false, direction = "ltr", width = 296 }: Partial<Pick<Frame, "tunnel" | "direction" | "width">> = {}): Frame =>
  ({ id: `account-browser-step-${name}`, view, tunnel, direction, width });

const problem = (reason: BrowserStepProblem, tunnel = false) =>
  frame(`${reason}${tunnel ? "-tunnel" : ""}`, { kind: "problem", reason }, { tunnel });

export const accountBrowserStepColumns = [
  [
    problem("denied"),
    frame("qr", codeView),
    problem("expired"),
    problem("cancelled"),
    frame("empty", null),
  ],
  [
    problem("refused"),
    frame("no-qr", { ...codeView, link: "" }),
    frame("qr-unavailable", { ...codeView, link: `${sampleQrLink}/${"a".repeat(4_000)}` }),
    problem("removed"),
    problem("lost"),
    problem("needs_setup", true),
    problem("enrolment_expired"),
    frame("done", { kind: "done", returnPath: "/" }),
  ],
  [
    frame("match", { ...codeView, match: "123456" }),
    problem("signed_out"),
    problem("signed_out", true),
    problem("storage"),
    problem("needs_setup"),
    problem("not_ready"),
  ],
  [
    frame("working", workingView),
    problem("storage", true),
    problem("not_ready", true),
    problem("unknown"),
    problem("enrolment_failed"),
    frame("rtl", { kind: "problem", reason: "storage" }, { direction: "rtl" }),
    frame("narrow", workingView, { width: 160 }),
  ],
] as const;

export const accountBrowserStepStates = accountBrowserStepColumns.flat();

type ProblemKeys = Record<BrowserStepProblem, NonNullable<AccountBrowserStepProps["problemMessageKey"]>>;

export const expectedProblemKeys = {
  removed: "sessionAuth.account.browser.problem.removed",
  refused: "sessionAuth.account.browser.problem.refused",
  expired: "sessionAuth.account.browser.problem.expired",
  cancelled: "sessionAuth.account.browser.problem.cancelled",
  lost: "sessionAuth.account.browser.problem.lost",
  signed_out: "sessionAuth.account.browser.problem.signedOut",
  storage: "sessionAuth.account.browser.problem.storage",
  needs_setup: "sessionAuth.account.browser.problem.needsSetup",
  not_ready: "sessionAuth.account.browser.problem.notReady",
  unknown: "sessionAuth.account.error.unavailable",
  denied: "sessionAuth.account.browser.problem.denied",
  enrolment_expired: "sessionAuth.account.browser.problem.enrolmentExpired",
  enrolment_failed: "sessionAuth.account.browser.problem.enrolmentFailed",
} satisfies ProblemKeys;

export const expectedTunnelProblemKeys = {
  ...expectedProblemKeys,
  signed_out: "sessionAuth.account.browser.problem.signedOutTunnel",
  storage: "sessionAuth.account.browser.problem.storageTunnel",
  needs_setup: "sessionAuth.account.browser.problem.needsSetupTunnel",
  not_ready: "sessionAuth.account.browser.problem.notReadyTunnel",
} satisfies ProblemKeys;
