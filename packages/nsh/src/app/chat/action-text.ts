import type { Row } from "../../chat/rows";
import type { ChatData } from "./chat-data";

export type ActionRow = Extract<Row, { kind: "user" | "footer" }>;
export type ActionScope = {
  sessionId: string;
  directory: string;
  actions: NonNullable<ChatData["messageActions"]>;
  isCurrent: () => boolean;
};
type TurnMessages = { assistantMessageIds: (turnId: string) => readonly string[]; shownText: (messageId: string) => string | null };

export function createActionText(transcript: TurnMessages) {
  const readTexts = async (scope: ActionScope, row: ActionRow, wholeTurn: boolean) => {
    const ids = wholeTurn && row.kind === "footer" ? transcript.assistantMessageIds(row.turnId) : [row.messageId];
    const texts = await Promise.all(ids.map((id) => transcript.shownText(id) ?? scope.actions.readText(scope.sessionId, id, scope.directory)));
    return texts.filter(Boolean);
  };
  const readText = async (scope: ActionScope, row: ActionRow, wholeTurn = false) => {
    const texts = await readTexts(scope, row, wholeTurn);
    return scope.isCurrent() ? texts.join("\n\n") : "";
  };
  return { readText, readTexts };
}
