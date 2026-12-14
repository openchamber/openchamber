import type { EnrolmentRequestData } from "./enrolment-request";

export const enrolmentFixtureLocale = "uk";
export const enrolmentAcceptedCode = "abcd-EFGH ijkl";
export const enrolmentRejectedCode = "XXXX-XXXX-XXXX";
export const enrolmentWrongCodeKey = "settings.account.storage.requests.wrongCode";

export type EnrolmentRequestState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  scan: boolean;
  deferred?: boolean;
  props: {
    request: EnrolmentRequestData;
    busy: boolean;
  };
};

const choices = ["K7M4PT", "N3J8WX", "D9Q6ZR"];
export const enrolmentMatchChoices = { state: "choose", choices } as const;

function state(
  suffix: string,
  options: {
    width?: number;
    direction?: "ltr" | "rtl";
    deviceName?: string | null;
    busy?: boolean;
    scan?: boolean;
    deferred?: boolean;
    match?: EnrolmentRequestData["match"];
  } = {},
): EnrolmentRequestState {
  const id = `enrolment-request-${suffix}`;
  const { width = 272, direction = "ltr", deviceName = "Atlas", busy = false, scan = true, match, deferred } = options;
  return {
    id, width, direction, scan, deferred,
    props: { busy, request: { id, deviceId: `device-${suffix}`, deviceName, kind: null, createdAt: 0, match } },
  };
}

export const enrolmentRequestColumns: readonly (readonly EnrolmentRequestState[])[] = [
  [
    state("base", { width: 640 }),
    state("busy", { width: 640, busy: true }),
    state("no-scan", { width: 640, scan: false, deviceName: null }),
    state("waiting", { width: 640, match: { state: "waiting" } }),
  ],
  [
    state("choose", { match: enrolmentMatchChoices }),
    state("choose-busy", { busy: true, match: enrolmentMatchChoices }),
    state("choose-empty", { match: { state: "choose", choices: [] } }),
    state("elsewhere", { match: { state: "elsewhere" }, scan: false }),
  ],
  [
    state("lost", { width: 300, match: { state: "lost" }, scan: false }),
    state("narrow", { width: 204, deviceName: "Mac", scan: false }),
    state("rtl", { width: 300, direction: "rtl", deviceName: "حاسوب المختبر المحمول لفريق البحث والتطوير في مكتب المدينة", match: enrolmentMatchChoices }),
    state("pending-approval", { width: 300, scan: false, deferred: true }),
  ],
];

export const enrolmentRequestStates = enrolmentRequestColumns.flat();
