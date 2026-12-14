import type { AccountKeys } from "@/lib/account/storage";

type Enrolment = NonNullable<AccountKeys["enrolment"]>;

export type EnrolmentCodePanelState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  qr: string | null;
  props: {
    enrolment: Enrolment;
    busy: boolean;
  };
};

const EXPIRES_AT = new Date(2026, 0, 15, 14, 35).getTime();

const QR_PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

const WAITING: Enrolment = { code: "K7Q2M9XWRT", expiresAt: EXPIRES_AT, check: null, match: null };

const panel = (
  id: string,
  enrolment: Enrolment,
  extra: Partial<Pick<EnrolmentCodePanelState, "width" | "direction" | "qr">> & { busy?: boolean } = {},
): EnrolmentCodePanelState => ({
  id,
  width: extra.width ?? 420,
  direction: extra.direction ?? "ltr",
  qr: extra.qr ?? null,
  props: { enrolment, busy: extra.busy ?? false },
});

export const joinStorageStates: readonly EnrolmentCodePanelState[] = [
  panel("join-storage-code-waiting", WAITING),
  panel("join-storage-code-check", { ...WAITING, check: "482913" }),
  panel("join-storage-code-qr", { ...WAITING, link: "openchamber://join/K7Q2M9XWRT" }, { qr: QR_PIXEL }),
  panel("join-storage-code-match", { ...WAITING, match: "731942", matchConfirmed: false }),
  panel("join-storage-code-match-confirmed", { ...WAITING, match: "731942", matchConfirmed: true }),
  panel("join-storage-code-busy", { ...WAITING, match: "731942", matchConfirmed: false }, { busy: true }),
  panel("join-storage-code-narrow", { ...WAITING, check: "482913" }, { width: 220 }),
  panel("join-storage-code-rtl", { ...WAITING, match: "731942", matchConfirmed: false }, { direction: "rtl" }),
];

export type JoinStorageState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    keys: AccountKeys;
    busy: boolean;
    canScan: boolean;
  };
};

const KEYS: AccountKeys = {
  accountId: "acc_fixture",
  keys: "needs-enrolment",
  syncs: false,
  draft: null,
  enrolment: null,
  enrolmentEnded: null,
  pendingEnrolments: [],
  invitation: null,
  joined: null,
  devices: [],
  generation: 1,
  waitingRevocations: 0,
  error: null,
};

const join = (
  id: string,
  ended: AccountKeys["enrolmentEnded"],
  extra: Partial<Pick<JoinStorageState, "width" | "direction">> & { busy?: boolean; canScan?: boolean } = {},
): JoinStorageState => ({
  id,
  width: extra.width ?? 520,
  direction: extra.direction ?? "ltr",
  props: { keys: { ...KEYS, enrolmentEnded: ended }, busy: extra.busy ?? false, canScan: extra.canScan ?? false },
});

export const joinStorageJoinStorageStates: readonly JoinStorageState[] = [
  join("join-storage-base", null),
  join("join-storage-can-scan", null, { canScan: true }),
  join("join-storage-busy", null, { busy: true, canScan: true }),
  join("join-storage-denied", "denied"),
  join("join-storage-expired", "expired"),
  join("join-storage-failed", "failed"),
  join("join-storage-gone", "gone"),
  join("join-storage-cancelled", "cancelled"),
  join("join-storage-narrow", "expired", { width: 220, canScan: true }),
  join("join-storage-rtl", "denied", { direction: "rtl", canScan: true }),
];
