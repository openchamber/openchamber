import type { ReceivedPageItem } from "@/lib/received-pages/api";

type Frame = {
  id: string;
  width: number;
  direction?: "rtl";
};

type ListState = Frame & {
  height?: number;
  feed: keyof typeof receivedPagesFeeds;
  captioned?: boolean;
  hidden?: boolean;
};

type RowState = Frame & { page: ReceivedPageItem };

function page(receivedId: string, title: string | null, fields: Partial<ReceivedPageItem> = {}): ReceivedPageItem {
  return {
    receivedId,
    title,
    shareId: null,
    host: "pages.example.org",
    status: "open",
    kind: null,
    wantsAnswer: false,
    expiresAt: null,
    attemptsLeft: null,
    opened: false,
    answer: null,
    via: "link",
    sender: null,
    createdAt: 0,
    ...fields,
  };
}

export const RECEIVED_PAGES_LOCALE = "fr";
export const RECEIVED_PAGES_UNIT = "received-pages-list";
export const recoveredPage = page("recovered", "Compte rendu");
export const refreshedPage = page("unopened", "Planning actualisé");

const locked = page("locked", "Accès au dossier", { status: "locked" });
const waiting = page("waiting", "Budget du trimestre", {
  via: "account",
  sender: { label: "Camille Durand", contact: "keys-changed" },
  opened: true,
  wantsAnswer: true,
});
const sent = page("sent", "Résumé du projet", {
  via: "account",
  sender: { label: "Noémie Martin", contact: "confirmed" },
  status: "answered",
  answer: { summary: "D’accord", submittedAt: 1 },
});

export const receivedPagesFeeds = {
  error: { pages: null, error: "Service unavailable", turnedOff: false },
  loading: { pages: null, error: null, turnedOff: false },
  off: { pages: [], error: null, turnedOff: true },
  empty: { pages: [], error: null, turnedOff: false },
  populated: { pages: [page("unopened", null), waiting], error: null, turnedOff: false },
  stale: { pages: [sent], error: "Refresh failed", turnedOff: false },
};

const id = (name: string) => `${RECEIVED_PAGES_UNIT}-${name}`;

export const receivedPagesMessageStates: readonly ListState[] = [
  { id: id("error"), width: 376, height: 96, feed: "error" },
  { id: id("loading"), width: 376, height: 72, feed: "loading" },
  { id: id("off"), width: 376, height: 92, feed: "off" },
  { id: id("empty"), width: 376, height: 72, feed: "empty" },
  { id: id("captioned-loading"), width: 376, feed: "loading", captioned: true, hidden: true },
  { id: id("captioned-error"), width: 376, feed: "error", captioned: true, hidden: true },
  { id: id("captioned-off"), width: 376, feed: "off", captioned: true, hidden: true },
  { id: id("captioned-empty"), width: 376, feed: "empty", captioned: true, hidden: true },
];

export const receivedPagesListStates: readonly ListState[] = [
  { id: id("populated"), width: 320, feed: "populated" },
  { id: id("captioned"), width: 320, feed: "populated", captioned: true },
  { id: id("stale"), width: 320, feed: "stale" },
];

export const receivedPageRowStates: readonly RowState[] = [
  { id: id("locked-narrow"), width: 166, page: locked },
  { id: id("expired"), width: 310, page: page("expired", "Ordre du jour", { status: "expired" }) },
  { id: id("answered-elsewhere"), width: 310, page: page("answered-elsewhere", "Dates de livraison", { status: "answered" }) },
  { id: id("cancelled"), width: 310, page: page("cancelled", "Invitation", { status: "cancelled" }) },
  { id: id("missing"), width: 310, page: page("missing", "Proposition", { status: "missing" }) },
  {
    id: id("read-only-rtl"),
    width: 166,
    direction: "rtl",
    page: page("read-only-rtl", "محضر الاجتماع وخطة العمل المفصلة للأسبوع القادم", {
      via: "account",
      host: "long-shared-pages.example.org",
      opened: true,
    }),
  },
];
