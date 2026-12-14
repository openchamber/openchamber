import type { ReceivedPageSenderProps } from "./received-page-sender";

export type ReceivedPageSenderState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Pick<ReceivedPageSenderProps, "sender">;
};

export const receivedPageSenderLocale = "fr";
export const receivedPageSenderFrameHeight = 84;

export const receivedPageSenderStates: readonly ReceivedPageSenderState[] = [
  { id: "received-page-sender-confirmed", width: 520, direction: "ltr", props: { sender: { label: "Camille", contact: "confirmed" } } },
  { id: "received-page-sender-unconfirmed", width: 520, direction: "ltr", props: { sender: { label: "Morgan", contact: "unconfirmed" } } },
  { id: "received-page-sender-keys-changed", width: 520, direction: "ltr", props: { sender: { label: "Charlie", contact: "keys-changed" } } },
  { id: "received-page-sender-empty-label", width: 520, direction: "ltr", props: { sender: { label: "", contact: "confirmed" } } },
  {
    id: "received-page-sender-narrow",
    width: 320,
    direction: "ltr",
    props: { sender: { label: "Camille Duval, Groupe de coordination des projets et des services numériques", contact: "keys-changed" } },
  },
  { id: "received-page-sender-rtl", width: 520, direction: "rtl", props: { sender: { label: "ليلى", contact: "keys-changed" } } },
];
