import { effect, keymap, Scroll, signal, Text, View } from "nsh";
import type { ScrollRef } from "nsh";

import type { JsonValue } from "@openchamber/sdk";
import { readPath, stringifyTemplateValue } from "@/lib/guests/tool-presentation";

import { t } from "../lib/i18n";
import { OverlayScroll } from "./overlay-scrollbar/overlay-scrollbar";

export type GuestToolTableProps = {
  rows: readonly JsonValue[];
  columns: readonly string[];
  testID?: string;
};

const ROW_LIMIT = 200;
const CELL_LIMIT = 200;
const MIN_COLUMN_WIDTH = 120;
const MAX_COLUMN_WIDTH = 320;

function TableBody({ columns, rows, testID }: GuestToolTableProps) {
  const visibleRows = rows.slice(0, ROW_LIMIT);
  const hiddenCount = rows.length - visibleRows.length;
  const preferredWidths = columns.map(() => MIN_COLUMN_WIDTH);
  const widths = signal<readonly number[] | undefined>(undefined);
  const viewportWidth = signal(0);
  const focused = signal(false);
  const measuredCells = new Set<number>();
  const preferredWidth = () => (widths() ?? preferredWidths).reduce((sum, width) => sum + width, 0);
  const overflow = () => viewportWidth() > 0 && preferredWidth() > viewportWidth();
  const id = (part: string) => testID === undefined ? undefined : `${testID}-${part}`;
  let scrollRef: ScrollRef | undefined;
  let scrollX = 0;
  const scrollBy = (delta: number) => {
    const maxOffset = preferredWidth() - viewportWidth();
    scrollX = Math.min(maxOffset, Math.max(0, scrollX + delta));
    scrollRef?.scrollTo({ x: scrollX, animated: false });
  };

  effect(() => {
    if (!focused() || !overflow()) return;
    return keymap.bind({ left: () => scrollBy(-40), right: () => scrollBy(40) }, { forFocus: true, repeat: true });
  });

  const measureCell = (row: number, column: number, width: number) => {
    const cell = row * columns.length + column;
    if (measuredCells.has(cell)) return;
    measuredCells.add(cell);
    preferredWidths[column] = Math.max(preferredWidths[column] ?? MIN_COLUMN_WIDTH, width);
    if (measuredCells.size === (visibleRows.length + 1) * columns.length) {
      widths.set(preferredWidths);
    }
  };

  const renderRow = (values: readonly string[], row: number) => {
    const header = row === 0;
    const rowID = header ? "header" : `row-${row - 1}`;
    return (
      <View
        testID={id(rowID)}
        role="row"
        class={`self-start flex-row items-stretch ${values.length > 0 && (header || row < visibleRows.length) ? "border-b border-oc-edge" : ""}`}
      >
        {values.map((value, column) => (
          <View
            testID={id(`${rowID}-cell-${column}`)}
            role={header ? "columnheader" : "cell"}
            class={`shrink-0 justify-center px-4 py-2.5 ${column < values.length - 1 ? "border-e border-oc-edge" : ""}`}
            style={{ width: widths()?.[column] ?? "max-content", minWidth: MIN_COLUMN_WIDTH, maxWidth: MAX_COLUMN_WIDTH }}
            onLayout={widths() === undefined ? ({ bounds }) => measureCell(row, column, bounds.size.width) : undefined}
          >
            {value ? (
              <Text class={`text-start whitespace-normal text-[14px] leading-[20px] ${header ? "font-semibold text-foreground" : "text-foreground/90"}`}>
                {value}
              </Text>
            ) : null}
          </View>
        ))}
      </View>
    );
  };

  return (
    <View testID={testID} class="self-start max-w-full shrink-0 gap-1">
      <View style={{ width: preferredWidth(), maxWidth: "100%" }}>
        <OverlayScroll
          testID={id("tile")}
          thumbTestID={id("thumb")}
          axis="horizontal"
          class="w-full overflow-hidden rounded-lg bg-oc-tile"
          renderTarget={(bindings) => (
            <Scroll
              {...bindings}
              testID={id("viewport")}
              class="w-full"
              horizontal
              focusable={overflow()}
              onFocus={() => focused.set(true)}
              onBlur={() => focused.set(false)}
              onLayout={({ bounds }) => viewportWidth.set(bounds.size.width)}
              onScroll={(event) => {
                scrollX = event.offset.x;
                bindings.onScroll(event);
              }}
            >
              <View testID={id("table")} role="table" selectable class="self-start shrink-0" style={{ width: "max-content" }}>
                <View role="rowgroup">{renderRow(columns, 0)}</View>
                <View role="rowgroup">
                  {visibleRows.map((row, index) =>
                    renderRow(columns.map((column) => stringifyTemplateValue(readPath(row, column), CELL_LIMIT)), index + 1)
                  )}
                </View>
              </View>
            </Scroll>
          )}
          ref={(ref) => { scrollRef = ref; }}
        />
      </View>
      {hiddenCount > 0 ? (
        <Text testID={id("more")} class="text-[12px] leading-[17px] text-muted-foreground">
          {t("chat.toolPart.moreRows", { count: hiddenCount })}
        </Text>
      ) : null}
    </View>
  );
}

export function GuestToolTable(props: GuestToolTableProps) {
  return () => <TableBody rows={props.rows} columns={props.columns} testID={props.testID} />;
}
