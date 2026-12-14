import type { CodeSelectionShown } from "./code-selection-comment-menu";

export type CodeSelectionCommentMenuState = { id: string; direction: "ltr" | "rtl"; shown: CodeSelectionShown };

export const CODE_SELECTION_FRAME = { width: 720, height: 420 };

const QUOTE = { code: "const total = items.reduce((sum, item) => sum + item.price, 0);", startLine: 12, endLine: 14 };

const MENU: CodeSelectionCommentMenuState = {
  id: "selection-menu",
  direction: "ltr",
  shown: { filePath: "src/cart/total.ts", quote: QUOTE, anchor: { x: 320, y: 180 }, commentMode: false, highlightRects: null },
};

export const codeSelectionCommentMenuStates: readonly CodeSelectionCommentMenuState[] = [
  MENU,
  {
    id: "selection-comment",
    direction: "ltr",
    shown: {
      ...MENU.shown,
      commentMode: true,
      highlightRects: [{ left: 40, top: 240, width: 420, height: 18 }, { left: 40, top: 258, width: 260, height: 18 }],
    },
  },
  { ...MENU, id: "selection-menu-rtl", direction: "rtl" },
];

export const codeSelectionStateOf = (id: string | null | undefined): CodeSelectionCommentMenuState => (
  codeSelectionCommentMenuStates.find((state) => state.id === id) ?? MENU
);
