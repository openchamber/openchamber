import type { MobileCommentDraft } from "@/components/chat/composer/comment/mobileCommentDraft";

export type MobileCommentComposerState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  draft: Extract<MobileCommentDraft, { status: "open" }>;
};

const scope = { runtimeKey: "fixture", directory: "/workspace/openchamber", sessionKey: "session" };

const open = (plainText: string, text = "", draftId?: string): Extract<MobileCommentDraft, { status: "open" }> => {
  const draft: Extract<MobileCommentDraft, { status: "open" }> = {
    status: "open",
    scope,
    quote: { plainText, markdownText: plainText, messageId: null },
    text,
    generation: 1,
  };
  if (draftId) draft.draftId = draftId;
  return draft;
};

export const mobileCommentComposerStates: readonly MobileCommentComposerState[] = [
  { id: "mobile-comment-composer-new", width: 390, direction: "ltr", draft: open("The reconnect loop retries every second") },
  {
    id: "mobile-comment-composer-with-text",
    width: 390,
    direction: "ltr",
    draft: open("The reconnect loop retries every second", "Back off exponentially here"),
  },
  {
    id: "mobile-comment-composer-editing",
    width: 390,
    direction: "ltr",
    draft: open("  Cache the parsed config  ", "Keep this one", "draft_1"),
  },
  {
    id: "mobile-comment-composer-long-quote",
    width: 320,
    direction: "ltr",
    draft: open("A quoted passage that runs long enough to fade out at the end of the preview line instead of wrapping"),
  },
  { id: "mobile-comment-composer-rtl", width: 390, direction: "rtl", draft: open("הלולאה מנסה שוב כל שנייה", "להוסיף השהיה") },
];
