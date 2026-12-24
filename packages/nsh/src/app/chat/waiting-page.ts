import type { Row } from "../../chat/rows";

export function waitingPageOf(rows: readonly Row[]): Extract<Row, { kind: "page" }> | null {
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    const row = rows[i];
    if (row.kind === "user" || row.kind === "origin") break;
    if (row.kind === "page" && row.waits) return row;
  }
  return null;
}
