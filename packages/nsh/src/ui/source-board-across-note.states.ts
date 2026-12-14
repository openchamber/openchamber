import type { SourceBoardAcrossNoteProps } from "./source-board-across-note";

export type SourceBoardAcrossNoteState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Pick<SourceBoardAcrossNoteProps, "leftOut" | "root" | "askedProvider" | "defaultOpen">;
};

const root = "/work";
export const acrossNoteLocale = "ar";
export const acrossNoteProviderLabels = new Map([
  ["gitlab", "GitLab"],
  ["forgejo", "Forgejo"],
]);

export const sourceBoardAcrossNoteStates: readonly SourceBoardAcrossNoteState[] = [
  {
    id: "source-board-across-note-empty",
    width: 360,
    direction: "ltr",
    props: { root, leftOut: [], askedProvider: null },
  },
  {
    id: "source-board-across-note-narrow",
    width: 160,
    direction: "ltr",
    props: {
      root,
      leftOut: [{ directory: "/external/mirror", reason: "unsupportedProvider", provider: "sourcehut" }],
      askedProvider: "gitlab",
    },
  },
  {
    id: "source-board-across-note-rtl",
    width: 360,
    direction: "rtl",
    props: {
      root,
      leftOut: [{ directory: "/work/الأدوات", reason: "missing" }],
      askedProvider: null,
    },
  },
  {
    id: "source-board-across-note-single",
    width: 360,
    direction: "ltr",
    props: { root, leftOut: [{ directory: "/work/client", reason: "error" }], askedProvider: "gitlab" },
  },
  {
    id: "source-board-across-note-reasons",
    width: 360,
    direction: "ltr",
    props: {
      root,
      askedProvider: "gitlab",
      defaultOpen: true,
      leftOut: [
        { directory: root, reason: "unsupportedProvider", provider: "forgejo" },
        { directory: "/work/client", reason: "missing" },
        { directory: "/work/lib/shared", reason: "no-repo" },
        { directory: "/work/tools", reason: "disconnected" },
        { directory: "/work/server", reason: "invalid-context" },
        { directory: "/work/archives/archived-repository-with-a-very-long-display-name", reason: "error" },
      ],
    },
  },
];
