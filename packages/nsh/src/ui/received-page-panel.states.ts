import type { ReceivedPage } from "@/lib/received-pages/api";

export type ReceivedPagePanelLoad = "ready" | "loading" | "failed" | "missing";

export type ReceivedPagePanelState = {
  id: string;
  receivedId: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  load: ReceivedPagePanelLoad;
  page: ReceivedPage | null;
  html: string;
  canAddToChat: boolean;
};

const page = (receivedId: string, extra: Partial<ReceivedPage> = {}): ReceivedPage => ({
  receivedId,
  shareId: "share-1",
  host: "share.example",
  status: "open",
  kind: "html",
  wantsAnswer: false,
  expiresAt: null,
  attemptsLeft: 5,
  opened: true,
  title: "Release checklist",
  source: { format: "html", text: "Release checklist", summary: null },
  answer: null,
  via: "link",
  sender: null,
  ...extra,
});

const HTML = "<!doctype html><html><body><h1>Release checklist</h1><p>Pick the release date.</p></body></html>";

const state = (id: string, extra: Partial<ReceivedPagePanelState> = {}): ReceivedPagePanelState => ({
  id,
  receivedId: `rp_${id}`,
  width: 480,
  height: 300,
  direction: "ltr",
  load: "ready",
  page: page(`rp_${id}`),
  html: HTML,
  canAddToChat: true,
  ...extra,
});

export const receivedPagePanelStates: readonly ReceivedPagePanelState[] = [
  state("received-page-panel-base"),
  state("received-page-panel-waiting", { page: page("rp_received-page-panel-waiting", { wantsAnswer: true }) }),
  state("received-page-panel-answered", { page: page("rp_received-page-panel-answered", { wantsAnswer: true, status: "answered", answer: { summary: "Friday works", data: { date: "friday" }, submittedAt: 1 } }) }),
  state("received-page-panel-account", { page: page("rp_received-page-panel-account", { via: "account", sender: { label: "Olena", contact: "confirmed" } }) }),
  state("received-page-panel-pin", { page: page("rp_received-page-panel-pin", { opened: false }) }),
  state("received-page-panel-locked", { page: page("rp_received-page-panel-locked", { opened: false, status: "locked", attemptsLeft: 0 }) }),
  state("received-page-panel-no-add", { canAddToChat: false }),
  state("received-page-panel-loading", { load: "loading", page: null }),
  state("received-page-panel-failed", { load: "failed", page: null }),
  state("received-page-panel-missing", { load: "missing", page: null }),
  state("received-page-panel-narrow", { width: 300 }),
  state("received-page-panel-rtl", { direction: "rtl", page: page("rp_received-page-panel-rtl", { title: "قائمة الإصدار" }) }),
];
