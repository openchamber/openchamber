import React from "react";

export type MeasuredLayout = { readonly width: number; readonly height: number };

export function useMarkdownTableMeasurement(
  table: MeasuredLayout | null,
  container: MeasuredLayout | null,
  settled: boolean,
  measureChat: boolean,
  read: (table: MeasuredLayout, container: MeasuredLayout, chatViewport: MeasuredLayout | null) => void,
  chatViewport: MeasuredLayout | null = null,
): void {
  const tableRef = React.useRef(table);
  tableRef.current = table;
  const chat = measureChat ? chatViewport : null;
  const hasTable = table !== null;
  React.useLayoutEffect(() => {
    const measuredTable = tableRef.current;
    if (!measuredTable || !container || !settled) return;
    read(measuredTable, container, chat);
  }, [hasTable, container?.width, container?.height, chat?.width, chat?.height, settled, read]);
}
