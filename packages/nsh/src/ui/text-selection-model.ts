import type { DesktopMenuPlacement } from "@/components/chat/message/selectionMenuPosition";
import type { CommentImagePaste } from "@/components/comments/useCommentImagePaste";
import type { ChatQuoteAnchor } from "@/lib/chatQuoteAnchor";

export type TextSelectionRect = { left: number; top: number; width: number; height: number };

export type TextSelectionReport = {
  text: string;
  markdownText?: string;
  rect?: TextSelectionRect;
  messageId?: string | null;
  anchor?: ChatQuoteAnchor | null;
  dragging?: boolean;
  frame?: boolean;
  dismiss?: boolean;
  clear?: () => void;
};
export type MenuPosition = { x: number; y: number; placement: DesktopMenuPlacement; show: boolean };

export type PendingSelection = {
  plainText: string;
  markdownText: string;
  rect: TextSelectionRect;
  messageId: string | null;
  frame: boolean;
  anchor?: ChatQuoteAnchor | null;
  clear?: () => void;
};
export const noImagePaste = (): CommentImagePaste => ({
  takePastedImages: () => null,
  attachCitedImages: () => Promise.resolve(),
  discardPastedImages: () => undefined,
  snapshotPastedImages: () => new Map(),
  adoptPastedImages: () => undefined,
  pendingFilenames: new Set(),
});
export const trimSelectionValue = (value: string): string => value.trim();

export type SelectionNoteInput = { body: string; source: "selection"; origin?: { sessionId: string } };
export const normalizeDistilledInsight = (insight: string): string => insight.trim().replace(/^[-*+]\s+/, "");
