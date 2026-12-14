import type { MessageSearchHit } from "@/lib/messageSearch";
import type { MatchSegment } from "@/lib/search/matchSegments";

export const messageFixtureLocale = "uk";
const prefix = "command-palette-messages";

type MessageState = {
  hit: MessageSearchHit;
  projectLabel: string | null;
  snippetSegments?: readonly MatchSegment[];
};

type MessageFrame = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  rows: readonly MessageState[];
};

const dateThisYear = new Date(new Date().getFullYear(), 2, 14, 12).getTime();
const olderDate = new Date(2020, 0, 12, 12).getTime();

const userHit: MessageSearchHit = {
  id: "base",
  role: "user",
  directory: "/projects/atlas",
  sessionId: "atlas-setup",
  sessionTitle: "Atlas setup",
  createdAt: dateThisYear,
  snippet: "Check the proxy and cache.",
};

export function messageStateId(frame: MessageFrame, { hit }: MessageState) {
  return `${frame.id}-message:${hit.role}:${hit.id}`;
}

export function messageChosenId(rowId: string) {
  return `${rowId}-chosen`;
}

export const commandPaletteMessagesStates: readonly MessageFrame[] = [
  {
    id: prefix,
    width: 360,
    height: 222,
    direction: "ltr",
    rows: [
      {
        hit: userHit,
        projectLabel: "Atlas",
        snippetSegments: [
          { text: "Check the ", matched: false },
          { text: "proxy", matched: true },
          { text: " and ", matched: false },
          { text: "cache", matched: true },
          { text: ".", matched: false },
        ],
      },
      {
        hit: {
          ...userHit,
          id: "archived",
          role: "assistant",
          snippet: "Build passed.",
          sessionTitle: "Build report",
          sessionId: "atlas-build",
          createdAt: olderDate,
          archived: true,
        },
        projectLabel: null,
      },
      {
        hit: {
          ...userHit,
          id: "empty",
          snippet: "",
          sessionTitle: "",
          sessionId: "atlas-empty",
          createdAt: Number.NaN,
        },
        projectLabel: "",
      },
    ],
  },
  {
    id: `${prefix}-narrow`,
    width: 228,
    height: 124,
    direction: "ltr",
    rows: [{
      hit: {
        ...userHit,
        id: "long",
        role: "assistant",
        sessionTitle: "An unusually long session title with deployment notes",
        snippet: "Перевіряю налаштування проксі та кешування для проєкту. Потім перевірю всі зміни.",
      },
      projectLabel: "Atlas infrastructure and deployment tools",
    }],
  },
  {
    id: `${prefix}-rtl`,
    width: 360,
    height: 105,
    direction: "rtl",
    rows: [{
      hit: {
        ...userHit,
        id: "rtl",
        sessionTitle: "إعداد المشروع",
        snippet: "تحقق من اتصال الخادم.",
      },
      projectLabel: "البنية التحتية",
    }],
  },
];
