export type QuoteCommentMenuState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  anchorX: number;
  anchorY: number;
  quote: string;
  fileLabel: string;
  target?: "added" | "no-room";
};

export const QUOTE_FIXTURE_PADDING = 16;
export const QUOTE_FIXTURE_GAP = 12;
export const QUOTE_FRAME_HEIGHT = 120;

export const quoteFrameAnchor = (state: QuoteCommentMenuState, index: number) => ({
  x: QUOTE_FIXTURE_PADDING + state.anchorX,
  y: QUOTE_FIXTURE_PADDING + index * (QUOTE_FRAME_HEIGHT + QUOTE_FIXTURE_GAP) + state.anchorY,
});

export const quoteMenuTestID = (stateID: string) => `${stateID}-menu`;

const QUOTE = "Revenue grew 12% in the third quarter";
const FILE = "reports/q3-summary.xlsx";

export const quoteCommentMenuStates: readonly QuoteCommentMenuState[] = [
  { id: "quote-comment-menu-base", width: 480, direction: "ltr", anchorX: 240, anchorY: 90, quote: QUOTE, fileLabel: FILE },
  {
    id: "quote-comment-menu-long",
    width: 480,
    direction: "ltr",
    anchorX: 240,
    anchorY: 90,
    quote: "Виручка зросла на 12% у третьому кварталі, головно завдяки новим клієнтам у регіоні, і цей рядок достатньо довгий, щоб переноситися",
    fileLabel: "reports/finance/quarterly/2026/q3-summary-with-a-rather-long-file-name.xlsx",
  },
  { id: "quote-comment-menu-start-edge", width: 480, direction: "ltr", anchorX: 12, anchorY: 90, quote: QUOTE, fileLabel: FILE },
  { id: "quote-comment-menu-narrow", width: 220, direction: "ltr", anchorX: 110, anchorY: 90, quote: QUOTE, fileLabel: FILE },
  { id: "quote-comment-menu-rtl", width: 480, direction: "rtl", anchorX: 240, anchorY: 90, quote: QUOTE, fileLabel: FILE },
  { id: "quote-comment-menu-added", width: 480, direction: "ltr", anchorX: 240, anchorY: 90, quote: QUOTE, fileLabel: FILE, target: "added" },
  { id: "quote-comment-menu-no-room", width: 480, direction: "ltr", anchorX: 240, anchorY: 90, quote: QUOTE, fileLabel: FILE, target: "no-room" },
];
