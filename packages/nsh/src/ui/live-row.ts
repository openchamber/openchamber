import { computed } from "nsh";

import type { SessionSidebarRow } from "@/components/session/sidebar/sessionSidebarRowModel";

export type RowOf<K extends SessionSidebarRow["kind"]> = Extract<SessionSidebarRow, { kind: K }>;

const isRowKind = <K extends SessionSidebarRow["kind"]>(row: SessionSidebarRow, kind: K): row is RowOf<K> => row.kind === kind;

export const liveRow = <K extends SessionSidebarRow["kind"]>(item: () => SessionSidebarRow, kind: K, initial: RowOf<K>) => computed<RowOf<K>>((previous) => {
  const row = item();
  return isRowKind(row, kind) && row.key === initial.key ? row : previous ?? initial;
});
