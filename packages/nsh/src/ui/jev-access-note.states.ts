import type { JevAccessNoteProps } from "./jev-access-note";

type Frame = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
};

type NoteState = Frame & {
  props: Pick<JevAccessNoteProps, "available" | "jevAvailable" | "enterpriseMode">;
  sourceNameKey?: "settings.classification.source.custom.name";
  link?: "settings.jevAccess.setUp" | "settings.jevAccess.manage";
};

export const jevAccessNoteLocale = "fr";

export const settingsInlineLinkState = {
  id: "jev-access-note-inline",
  width: 660,
  direction: "ltr",
  link: "settings.jevAccess.manage",
} as const;

export const jevAccessNoteStates: readonly NoteState[] = [
  { id: "jev-access-note-unavailable", width: 660, direction: "ltr", props: { available: false } },
  { id: "jev-access-note-enterprise", width: 660, direction: "ltr", props: { available: true, enterpriseMode: true } },
  {
    id: "jev-access-note-missing",
    width: 660,
    direction: "ltr",
    props: { available: true },
    link: "settings.jevAccess.setUp",
  },
  {
    id: "jev-access-note-no-source-name",
    width: 660,
    direction: "ltr",
    props: { available: true, jevAvailable: true },
    link: "settings.jevAccess.manage",
  },
  {
    id: "jev-access-note-configured",
    width: 660,
    direction: "ltr",
    props: { available: true, jevAvailable: true },
    sourceNameKey: "settings.classification.source.custom.name",
    link: "settings.jevAccess.manage",
  },
  {
    id: "jev-access-note-narrow",
    width: 300,
    direction: "ltr",
    props: { available: true, jevAvailable: true },
    sourceNameKey: "settings.classification.source.custom.name",
    link: "settings.jevAccess.manage",
  },
  {
    id: "jev-access-note-enterprise-rtl",
    width: 660,
    direction: "rtl",
    props: { available: true, jevAvailable: true, enterpriseMode: true },
    sourceNameKey: "settings.classification.source.custom.name",
    link: "settings.jevAccess.manage",
  },
];
