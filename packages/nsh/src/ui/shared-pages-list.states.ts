import type { ReceivedPageItem } from "@/lib/received-pages/api";
import type { WaitingPage } from "@/lib/share-pages/api";

type SharedPagesListState = {
  id: string;
  width: number;
  direction?: "rtl";
  waitingPages: WaitingPage[] | null;
  waitingTurnedOff?: boolean;
  receivedPages: ReceivedPageItem[] | null;
  receivedError?: string;
  receivedTurnedOff?: boolean;
};

const sentAt = new Date(2023, 5, 15, 11, 0).getTime();

export const receivedPage: ReceivedPageItem = {
  receivedId: "review",
  shareId: null,
  host: "pages.example.test",
  status: "open",
  kind: "plan",
  wantsAnswer: true,
  expiresAt: null,
  attemptsLeft: null,
  opened: false,
  title: "Plan de lancement",
  via: "link",
  sender: null,
  createdAt: sentAt,
  answer: null,
};

export const waitingPage: WaitingPage = {
  sessionId: "session-agenda",
  callId: "share-agenda",
  title: "Ordre du jour",
  documentReady: false,
  recipients: [{
    recipientId: "reviewer",
    label: "Camille",
    delivery: "link",
    email: null,
    status: "draft",
    link: null,
    pin: null,
    sentAt,
    expiresAt: null,
    opens: [],
    error: null,
  }],
};

const receivedPages = [receivedPage];
const waitingPages = [waitingPage];
const longTitle = "Préparation du prochain lancement et liste complète des points à vérifier avant la réunion";

export const sharedPagesListStates: readonly (readonly SharedPagesListState[])[] = [
  [
    { id: "shared-pages-list-received-only", width: 320, waitingPages: [], receivedPages },
    { id: "shared-pages-list-loading", width: 320, waitingPages: null, receivedPages: null },
    { id: "shared-pages-list-error", width: 320, waitingPages: [], receivedPages: null, receivedError: "Offline" },
    { id: "shared-pages-list-empty", width: 320, waitingPages: [], receivedPages: [] },
    { id: "shared-pages-list-off", width: 320, waitingPages, waitingTurnedOff: true, receivedPages, receivedTurnedOff: true },
    {
      id: "shared-pages-list-narrow",
      width: 160,
      waitingPages: [],
      receivedPages: [{ ...receivedPage, title: longTitle }],
    },
  ],
  [
    { id: "shared-pages-list-both", width: 320, waitingPages, receivedPages },
    { id: "shared-pages-list-waiting-only", width: 320, waitingPages, receivedPages: [] },
    { id: "shared-pages-list-waiting-with-loading", width: 320, waitingPages, receivedPages: null },
  ],
  [
    { id: "shared-pages-list-waiting-with-error", width: 320, waitingPages, receivedPages: null, receivedError: "Offline" },
    { id: "shared-pages-list-waiting-with-off", width: 320, waitingPages, receivedPages, receivedTurnedOff: true },
    {
      id: "shared-pages-list-rtl",
      width: 300,
      direction: "rtl",
      waitingPages: [{ ...waitingPage, title: longTitle }],
      receivedPages: [receivedPage, { ...receivedPage, receivedId: "follow-up", title: "Prochaine réunion" }],
    },
  ],
];
