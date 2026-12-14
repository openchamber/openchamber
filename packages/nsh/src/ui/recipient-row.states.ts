import type { RowRecipient } from "./recipient-row";

export const RECIPIENT_NOW = Date.now();
const HOUR = 3_600_000;

const base: RowRecipient = {
  recipientId: "r1",
  label: "Olena",
  delivery: "link",
  email: null,
  status: "open",
  link: "https://share.example/p/abc",
  pin: "4821",
  opens: [],
  error: null,
  expiresAt: RECIPIENT_NOW + 30 * HOUR,
};

export type RecipientRowState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  recipient: RowRecipient;
  documentReady: boolean;
  dismissable: boolean;
};

const state = (id: string, recipient: Partial<RowRecipient>, extra: Partial<RecipientRowState> = {}): RecipientRowState => ({
  id,
  width: 420,
  direction: "ltr",
  recipient: { ...base, ...recipient },
  documentReady: true,
  dismissable: false,
  ...extra,
});

export const recipientRowStates: readonly RecipientRowState[] = [
  state("recipient-row-base", {}),
  state("recipient-row-opened", { opens: [RECIPIENT_NOW - 2 * HOUR] }),
  state("recipient-row-account", { delivery: "account", email: "olena@example.com", link: null, pin: null }),
  state("recipient-row-account-opened", { delivery: "account", email: "olena@example.com", link: null, pin: null, opens: [RECIPIENT_NOW - 50 * HOUR] }),
  state("recipient-row-draft", { status: "draft", expiresAt: null }),
  state("recipient-row-preparing", { status: "preparing", link: null, pin: null, expiresAt: null }),
  state("recipient-row-answered", { status: "answered", answeredAt: RECIPIENT_NOW - HOUR, answerSummary: "Option B, with the shorter timeline.\nI can review it on Friday." }),
  state("recipient-row-answered-plain", { status: "answered", answeredAt: null, answerSummary: null }),
  state("recipient-row-locked", { status: "locked" }),
  state("recipient-row-expired", { status: "expired", expiresAt: RECIPIENT_NOW - HOUR }, { dismissable: true }),
  state("recipient-row-cancelled", { status: "cancelled" }),
  state("recipient-row-confirm", { status: "confirm", email: "olena@example.com", link: null, pin: null }),
  state("recipient-row-failed", { status: "failed", error: "The mail server refused the address", link: null, pin: null }),
  state("recipient-row-not-ready", {}, { documentReady: false }),
  state("recipient-row-long", { label: "Olena Kovalenko from the platform team in the Kyiv office" }),
  state("recipient-row-narrow", {}, { width: 220 }),
  state("recipient-row-rtl", { label: "أولينا" }, { direction: "rtl" }),
];
