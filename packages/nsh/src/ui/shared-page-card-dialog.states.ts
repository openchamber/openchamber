import type { SharedPageCardDialogProps } from "./shared-page-card-dialog";

type SharedPageReference = NonNullable<SharedPageCardDialogProps["reference"]>;

export const sharedPageCardDialogReference: SharedPageReference = {
  kind: "shared-page",
  shareKey: "pages.example.test/fixture",
  receivedId: null,
  host: "pages.example.test",
  title: "Release checklist",
  opened: false,
  contextText: "",
};

type State = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  locale: "en" | "ar";
  props: Pick<SharedPageCardDialogProps, "reference" | "bottomSheet">;
};

const desktop = { width: 1280, height: 800, direction: "ltr", locale: "en" } as const;

export const sharedPageCardDialogStates: readonly State[] = [
  { ...desktop, id: "shared-page-card-dialog-base", props: { reference: sharedPageCardDialogReference } },
  { ...desktop, id: "shared-page-card-dialog-closed", props: { reference: null } },
  {
    ...desktop,
    id: "shared-page-card-dialog-loading",
    props: { reference: { ...sharedPageCardDialogReference, receivedId: "fixture-loading", title: null } },
  },
  {
    ...desktop,
    id: "shared-page-card-dialog-narrow",
    width: 300,
    props: {
      reference: {
        ...sharedPageCardDialogReference,
        host: "review-a-long-release-checklist-for-the-upcoming-update.example.test",
        title: "Release checklist for the international preview and follow-up review",
      },
    },
  },
  {
    ...desktop,
    id: "shared-page-card-dialog-rtl",
    direction: "rtl",
    locale: "ar",
    props: { reference: { ...sharedPageCardDialogReference, title: null } },
  },
  {
    ...desktop,
    id: "shared-page-card-dialog-sheet",
    width: 390,
    height: 560,
    props: { reference: sharedPageCardDialogReference, bottomSheet: true },
  },
];

export function sharedPageCardDialogState(id: string | undefined): State {
  return sharedPageCardDialogStates.find((state) => state.id === id) ?? sharedPageCardDialogStates[0];
}
