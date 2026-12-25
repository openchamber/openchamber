import { signal, type Accessor } from "nsh";
import type { MessageShell } from "openchamber-native";

import type { RowAnchor } from "../chat/open-position";
import type { Row, Turn } from "../chat/rows";

export function createRowPlaces({ rows, turns, turnOf, turnIdOfMessage, messageOf, ownerOfPart, openTurn }: {
  rows: Accessor<readonly Row[]>;
  turns: () => readonly Turn[];
  turnOf: (turnId: string) => Turn | undefined;
  turnIdOfMessage: (messageId: string) => string | undefined;
  messageOf: (messageId: string) => MessageShell | undefined;
  ownerOfPart: (partId: string) => string | undefined;
  openTurn: (turnId: string) => void;
}) {
  const scrollRequest = signal<{ index: number; viewOffset?: number } | { end: true } | null>(null);

  const messageOfRow = (row: Row): string | undefined => {
    if (row.kind === "user" || row.kind === "origin") return row.messageId;
    if (row.kind === "footer") return row.key.slice(2);
    if ("partId" in row) return ownerOfPart(row.partId);
    const turn = turnOf(row.turnId);
    return turn?.loose?.id ?? turn?.assistant[0]?.id;
  };

  /** The message's first row, opening its folded turn when needed; -1 when the message is not loaded or has no row. */
  const rowOfMessage = (id: string): number => {
    const message = messageOf(id);
    if (!message) return -1;
    const parts = new Set(message.parts.map((part) => part.id));
    const locate = () => rows().findIndex((row) =>
      row.kind === "user" || row.kind === "origin" ? row.messageId === id :
      ("partId" in row && parts.has(row.partId)) || row.key === `f:${id}`);
    let row = locate();
    if (row < 0) {
      const turn = turns().find((item) => item.assistant.some((assistant) => assistant.id === id));
      if (!turn) return -1;
      openTurn(turn.id);
      row = locate();
    }
    return row;
  };

  return {
    scrollRequest,
    messageOfRow,
    rowOfMessage,
    scrollToRow: (index: number) => scrollRequest.set({ index }),
    scrollToEnd: () => scrollRequest.set({ end: true }),
    scrollToRowAt: (index: number, viewOffset: number) => scrollRequest.set({ index, viewOffset }),
    revealMessage(id: string): boolean {
      const row = rowOfMessage(id);
      if (row < 0) return false;
      scrollRequest.set({ index: row });
      return true;
    },
    /** The row that draws a text part, opening its folded turn when needed; -1 when the part has none. */
    rowOfTextPart(messageId: string, partId: string): number {
      const locate = () => rows().findIndex((row) => row.kind === "user" || row.kind === "origin" ? row.partIds.includes(partId) : row.kind === "text" && row.partId === partId);
      const row = locate();
      const turnId = turnIdOfMessage(messageId);
      if (row >= 0 || turnId === undefined) return row;
      openTurn(turnId);
      return locate();
    },
    indexOfRowKey: (anchor: { rowKey: string }) => {
      const at = rows().findIndex((row) => row.key === anchor.rowKey);
      return at < 0 ? undefined : at;
    },
    anchorAt(index: number, offsetTop: number): RowAnchor | null {
      const row = rows()[index];
      const messageId = row ? messageOfRow(row) : undefined;
      return row && messageId !== undefined ? { rowKey: row.key, messageId, offsetTop } : null;
    },
    indexOfAnchor(anchor: RowAnchor): number {
      const exact = rows().findIndex((row) => row.key === anchor.rowKey);
      return exact >= 0 ? exact : rows().findIndex((row) => messageOfRow(row) === anchor.messageId);
    },
  };
}
