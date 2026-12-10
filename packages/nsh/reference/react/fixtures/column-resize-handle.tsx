import React from "react";

import { ColumnResizeHandle } from "@/components/ui/ColumnResizeHandle";

import { resizeColumns } from "../../../src/ui/column-resize-handle.states";

export function ColumnResizeHandleFixture() {
  const [widths, setWidths] = React.useState(() => resizeColumns.map((column) => column.width));
  const row = React.useRef<HTMLTableRowElement>(null);
  React.useLayoutEffect(() => {
    row.current?.querySelectorAll<HTMLElement>('[role="separator"]').forEach((handle, index) => {
      handle.dataset.testid = `handle-${resizeColumns[index].id}`;
    });
  }, []);
  const setWidth = (index: number) => (width: number) =>
    setWidths((current) => current.map((value, at) => (at === index ? width : value)));
  return (
    <div style={{ padding: 16 }}>
      <table style={{ borderCollapse: "separate", borderSpacing: 0, tableLayout: "fixed" }}>
        <thead>
          <tr ref={row}>
            {resizeColumns.map((column, index) => (
              <th
                key={column.id}
                data-testid={`cell-${column.id}`}
                className="relative h-8 bg-muted px-2 text-start typography-ui-label font-medium"
                style={{ width: widths[index] }}
              >
                <span data-testid={`label-${column.id}`} className="block">{column.label}</span>
                <ColumnResizeHandle
                  label={`Resize ${column.label}`}
                  onResize={setWidth(index)}
                  onResizeEnd={setWidth(index)}
                  onReset={() => setWidth(index)(column.width)}
                />
              </th>
            ))}
          </tr>
        </thead>
      </table>
    </div>
  );
}
