import type { ReceivedPage } from "@/lib/received-pages/api";

import type { ReceivedPageCardProps } from "./received-page-card";

export const receivedPageCardLocale = "fr";

type Props = Omit<ReceivedPageCardProps, "openReceivedPage" | "testID">;

type State = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Props;
  failure?: 403 | 404 | 500;
};

const emptyRead = { page: null, error: null, missing: false, turnedOff: false };
const longTitle = "Rapport de préparation et de vérification avant la prochaine mise en production";
const longOutline = [
  "Confirmer la disponibilité des environnements de vérification",
  "Vérifier la documentation",
  "Relire les changements",
  "Préparer le compte rendu",
  "Archiver le dossier",
];

type StateOptions = {
  page?: Partial<ReceivedPage>;
  outline?: string[];
  payloadTitle?: string;
  noId?: boolean;
  contentsOnly?: boolean;
  vscode?: boolean;
  width?: number;
  direction?: State["direction"];
  failure?: State["failure"];
};

function state(name: string, options: StateOptions = {}): State {
  const id = `received-page-card-${name}`;
  const payload = {
    kind: "shared-page" as const,
    receivedId: options.noId ? null : id,
    host: "example.com",
    title: options.payloadTitle ?? "Shared report",
    opened: options.page?.opened ?? false,
  };
  const receivedPage = options.page ? {
    ...emptyRead,
    page: {
      receivedId: id,
      shareId: null,
      host: payload.host,
      status: "open" as const,
      kind: null,
      wantsAnswer: false,
      expiresAt: null,
      attemptsLeft: null,
      opened: false,
      title: null,
      source: options.outline ? { format: "html" as const, text: options.outline.map((line) => `<h2>${line}</h2>`).join(""), summary: null } : null,
      answer: null,
      via: "link" as const,
      sender: null,
      ...options.page,
    },
  } : options.failure ? {
    ...emptyRead,
    error: options.failure === 403 ? null : "Fixture request failed",
    missing: options.failure === 404,
    turnedOff: options.failure === 403,
  } : undefined;

  return {
    id,
    width: options.width ?? 320,
    direction: options.direction ?? "ltr",
    failure: options.failure,
    props: {
      payload,
      contentsOnly: options.contentsOnly,
      isVSCodeRuntime: options.vscode,
      receivedPage,
      receivedPageText: options.outline ? { outline: options.outline } : undefined,
    },
  };
}

export const receivedPageCardColumns: readonly (readonly State[])[] = [
  [
    state("waiting", {
      page: { title: "Release checklist", opened: true, wantsAnswer: true },
      outline: ["Confirm the test plan", "Review the release notes"],
    }),
    state("no-id", { noId: true }),
    state("host-title", { noId: true, payloadTitle: "" }),
    state("pending"),
    state("read-error", { failure: 500 }),
    state("gone", { failure: 404 }),
    state("turned-off", { failure: 403 }),
    state("vscode", { vscode: true }),
    state("unopened", { page: {} }),
  ],
  [
    state("contents-only", { contentsOnly: true, page: { opened: true }, outline: [] }),
    state("locked", { page: { status: "locked" } }),
    state("expired", { page: { status: "expired" } }),
    state("answered-elsewhere", { page: { status: "answered" } }),
    state("cancelled", { page: { status: "cancelled" } }),
    state("link-missing", { page: { status: "missing" } }),
    state("narrow", {
      width: 184,
      page: { title: longTitle, opened: true, status: "answered", answer: { summary: "Ready", data: null, submittedAt: 1 } },
      outline: longOutline,
    }),
    state("rtl", {
      direction: "rtl",
      page: { title: "تقرير المراجعة", opened: true },
      outline: ["ملخص التقرير", "Review checklist"],
    }),
  ],
];

export const receivedPageCardStates = receivedPageCardColumns.flat();
