type Frame = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
};

type BodyContent =
  | { text: string; labelKey?: never }
  | { text?: never; labelKey: "chat.toolPart.content.loading" | "chat.toolPart.content.loadFailed" };

export type BlockLineState = Frame & (
  | { kind: "line"; toggle?: true; topOffset?: number; bottomOffset?: number }
  | ({ kind: "body"; opacity?: number } & BodyContent)
  | { kind: "details"; initiallyOpen: boolean; summary: string; text: string }
);

export const blockLineStates: readonly BlockLineState[] = [
  { id: "block-line-default", kind: "line", width: 320, direction: "ltr", toggle: true },
  { id: "block-line-offsets", kind: "line", width: 320, direction: "ltr", topOffset: 1, bottomOffset: 4, toggle: true },
  { id: "block-line-no-disclosure", kind: "line", width: 112, direction: "ltr", bottomOffset: 4 },
  { id: "block-line-rtl-offsets", kind: "line", width: 112, direction: "rtl", topOffset: 1, toggle: true },
  { id: "block-line-body", kind: "body", width: 320, direction: "ltr", opacity: 0.5, text: "Found two files containing the project settings." },
  { id: "block-line-body-empty", kind: "body", width: 320, direction: "ltr", text: "" },
  { id: "block-line-body-loading", kind: "body", width: 320, direction: "ltr", labelKey: "chat.toolPart.content.loading" },
  { id: "block-line-body-error", kind: "body", width: 320, direction: "ltr", labelKey: "chat.toolPart.content.loadFailed" },
  {
    id: "block-line-body-narrow",
    kind: "body",
    width: 136,
    direction: "ltr",
    text: "Configuration, authentication, synchronization.",
  },
  {
    id: "block-line-body-rtl",
    kind: "body",
    width: 320,
    direction: "rtl",
    text: "تم العثور على ملفين يحتويان على إعدادات المشروع.",
  },
  {
    id: "block-line-details-open",
    kind: "details",
    width: 320,
    direction: "ltr",
    initiallyOpen: true,
    summary: "Search results",
    text: "Found a match.",
  },
  {
    id: "block-line-details-closed",
    kind: "details",
    width: 320,
    direction: "ltr",
    initiallyOpen: false,
    summary: "File changes",
    text: "Updated the configuration.",
  },
];
