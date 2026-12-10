import React from "react";

import { ColumnResizeHandle } from "@/components/ui/ColumnResizeHandle";

import { resizeColumns } from "../../../src/ui/column-resize-handle.states";

function RightToLeft() {
  const [width, setWidth] = React.useState(120);
  const row = React.useRef<HTMLTableRowElement>(null);
  React.useLayoutEffect(() => {
    const handle = row.current?.querySelector<HTMLElement>('[role="separator"]');
    if (handle) handle.dataset.testid = "handle-rtl";
  }, []);
  return (
    <table dir="rtl" style={{ borderCollapse: "separate", borderSpacing: 0, tableLayout: "fixed", marginTop: 16 }}>
      <thead>
        <tr ref={row}>
          <th data-testid="cell-rtl" className="relative h-8 bg-muted px-2 text-start typography-ui-label font-medium" style={{ width }}>
            <span className="block">الاسم</span>
            <ColumnResizeHandle label="Resize" onResize={setWidth} onResizeEnd={setWidth} onReset={() => setWidth(120)} />
          </th>
        </tr>
      </thead>
    </table>
  );
}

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
      <RightToLeft />
    </div>
  );
}
