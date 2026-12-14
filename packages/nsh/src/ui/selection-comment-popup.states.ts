export type SelectionCommentPopupState = {
  id: string;
  anchor: { x: number; y: number };
  commentMode?: boolean;
  commentText: string;
  highlight?: { left: number; top: number; width: number; height: number };
  isMobile?: true;
  direction?: "rtl";
};

const longComment = "Explain why this branch skips the cache\nwhen the request carries a session ID.";

export const selectionCommentPopupStates: readonly SelectionCommentPopupState[] = [
  { id: "selection-comment-popup-base", anchor: { x: 200, y: 120 }, commentText: "Explain this line" },
  { id: "selection-comment-popup-comment", anchor: { x: 700, y: 360 }, commentMode: true, commentText: longComment },
  { id: "selection-comment-popup-clamped", anchor: { x: 1260, y: 18 }, commentMode: true, commentText: "Short note" },
  { id: "selection-comment-popup-empty", anchor: { x: 40, y: 800 }, commentMode: true, commentText: "" },
  {
    id: "selection-comment-popup-highlight",
    anchor: { x: 1000, y: 120 },
    commentText: "Selected text",
    highlight: { left: 940, top: 124, width: 120, height: 20 },
  },
  { id: "selection-comment-popup-rtl", anchor: { x: 400, y: 240 }, commentText: "Explain this line", direction: "rtl" },
];

export const narrowPopupState: SelectionCommentPopupState = {
  id: "selection-comment-popup-narrow",
  anchor: { x: 376, y: 40 },
  commentMode: true,
  commentText: "Short note",
};

export const mobilePopupState: SelectionCommentPopupState = {
  id: "selection-comment-popup-mobile",
  anchor: { x: 200, y: 300 },
  commentText: "هذا السطر",
  highlight: { left: 100, top: 304, width: 120, height: 20 },
  isMobile: true,
  direction: "rtl",
};

export const mobileCommentPopupState: SelectionCommentPopupState = {
  ...mobilePopupState,
  id: "selection-comment-popup-mobile-comment",
  commentMode: true,
};

const allStates = [...selectionCommentPopupStates, narrowPopupState, mobilePopupState, mobileCommentPopupState];

export function selectionCommentPopupFixtureStates(state: string | null) {
  const match = allStates.find(({ id }) => id === state);
  return match ? [match] : selectionCommentPopupStates;
}
