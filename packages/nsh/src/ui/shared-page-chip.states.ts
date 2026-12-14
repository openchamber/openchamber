import type { ComposerReference } from "@/components/chat/composer/composerReferences";
import type { ReceivedPage } from "@/lib/received-pages/api";

type SharedPageReference = Extract<ComposerReference, { kind: "shared-page" }>;

export type SharedPageChipFixtureState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  reference: SharedPageReference;
  page: ReceivedPage | null;
  turnedOff?: boolean;
  checked?: boolean;
  registerError?: string;
  relayError?: string;
  outline?: readonly string[];
  reactShows?: boolean;
};

const reference = (patch: Partial<SharedPageReference> = {}): SharedPageReference => ({
  kind: "shared-page",
  shareKey: "share-key-fixture",
  receivedId: "rcv-1",
  host: "pages.example.com",
  title: null,
  opened: false,
  contextText: "",
  ...patch,
});

const page = (patch: Partial<ReceivedPage> = {}): ReceivedPage => ({
  receivedId: "rcv-1",
  host: "pages.example.com",
  status: "open",
  wantsAnswer: true,
  expiresAt: null,
  attemptsLeft: null,
  opened: true,
  title: "Pick the release date",
  source: null,
  answer: null,
  via: "link",
  shareId: null,
  kind: null,
  sender: null,
  ...patch,
});

export const sharedPageChipStates: readonly SharedPageChipFixtureState[] = [
  { id: "shared-page-chip-failed", width: 320, direction: "ltr", reference: reference({ receivedId: null }), page: null, registerError: "The link was not registered.", reactShows: true },
  { id: "shared-page-chip-loading", width: 320, direction: "ltr", reference: reference(), page: null },
  { id: "shared-page-chip-waiting", width: 320, direction: "ltr", reference: reference(), page: page(), checked: true, outline: ["Pick a date", "Say why", "Add a note", "Hidden fourth"] },
  { id: "shared-page-chip-read-only", width: 320, direction: "ltr", reference: reference(), page: page({ wantsAnswer: false }), checked: true },
  { id: "shared-page-chip-locked", width: 320, direction: "ltr", reference: reference(), page: page({ status: "locked", opened: false }), checked: true },
  { id: "shared-page-chip-relay-error", width: 320, direction: "ltr", reference: reference(), page: page({ opened: false }), checked: true, relayError: "The relay did not answer." },
  { id: "shared-page-chip-turned-off", width: 320, direction: "ltr", reference: reference(), page: null, turnedOff: true },
  { id: "shared-page-chip-narrow", width: 160, direction: "ltr", reference: reference({ receivedId: null }), page: null, registerError: "The link was not registered." },
  { id: "shared-page-chip-rtl", width: 320, direction: "rtl", reference: reference(), page: page({ wantsAnswer: false }), checked: true },
];
