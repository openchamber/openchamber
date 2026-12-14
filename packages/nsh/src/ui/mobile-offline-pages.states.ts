import type { ReceivedPage, ReceivedPageItem } from "@/lib/received-pages/api";

export const offlineDocument: ReceivedPage = {
  receivedId: "phone.fixture.release", shareId: "release", host: "example.test", status: "open", kind: "message",
  wantsAnswer: false, expiresAt: null, attemptsLeft: null, opened: true, title: "Release notes for the documentation and examples",
  source: { format: "message", text: "The documentation is ready for review.", summary: null }, answer: null, via: "link", sender: null,
};

export const offlineItems: ReceivedPageItem[] = [
  { ...offlineDocument, createdAt: 2 },
  { ...offlineDocument, receivedId: "phone.fixture.untitled", shareId: "untitled", title: null, status: "expired", createdAt: 1 },
];

type Start = "closed" | "pending" | "empty" | "list" | "detail";
function state(name: string, start: Start, width = 390, direction: "ltr" | "rtl" = "ltr", notice?: "unreachable" | "relay-limit" | "auth-expired") {
  return { id: `mobile-offline-pages-${name}`, start, width, height: 640, direction, notice };
}

const list = state("list", "list");
export const mobileOfflinePagesStates = [
  list,
  state("closed", "closed"),
  state("pending", "pending"),
  state("empty", "empty"),
  state("detail", "detail"),
  state("unreachable", "closed", 390, "ltr", "unreachable"),
  state("relay-limit", "closed", 390, "ltr", "relay-limit"),
  state("auth-expired", "closed", 390, "ltr", "auth-expired"),
  state("narrow", "list", 280),
  state("rtl", "list", 360, "rtl"),
];

export function mobileOfflinePagesFixtureState(id?: string | null) {
  return mobileOfflinePagesStates.find((candidate) => candidate.id === id) ?? list;
}
