import { signal, Text, View } from "nsh";

import { ColumnResizeHandle } from "../../src/ui/column-resize-handle";
import { resizeColumns } from "../../src/ui/column-resize-handle.states";
import { probe } from "../probe";

function RightToLeft() {
  const width = signal(120);
  return (
    <View class="flex-row" style={{ direction: "rtl" }}>
      <View testID="cell-rtl" class="relative h-8 shrink-0 justify-center bg-muted px-2 text-[13.5px] leading-[20px] font-medium" style={{ width: width() }}>
        <Text>الاسم</Text>
        <ColumnResizeHandle
          testID="handle-rtl"
          label="Resize"
          rtl
          width={width()}
          onResize={(next) => width.set(next)}
          onResizeEnd={(next) => width.set(next)}
          onReset={() => width.set(120)}
        />
      </View>
    </View>
  );
}

export function ColumnResizeHandleFixture() {
  const widths = signal(resizeColumns.map((column) => column.width));
  const setWidth = (index: number, width: number) =>
    widths.set(widths().map((value, at) => (at === index ? width : value)));
  return (
    <View class="self-start">
      <View testID="fixture" class="self-start p-4 bg-background text-foreground antialiased">
        <View class="flex-row">
          {resizeColumns.map((column, index) => (
            <View
              testID={`cell-${column.id}`}
              class="relative h-8 shrink-0 justify-center bg-muted px-2 text-[13.5px] leading-[20px] font-medium"
              style={{ width: widths()[index] }}
            >
              <Text testID={`label-${column.id}`}>{column.label}</Text>
              <ColumnResizeHandle
                testID={`handle-${column.id}`}
                label={`Resize ${column.label}`}
                width={widths()[index]}
                onResize={(width) => setWidth(index, width)}
                onResizeEnd={(width) => {
                  setWidth(index, width);
                  probe(`end:${column.id}:${width}`)();
                }}
                onReset={() => {
                  setWidth(index, column.width);
                  probe(`reset:${column.id}`)();
                }}
              />
            </View>
          ))}
        </View>
        <View class="mt-4 self-start">
          <RightToLeft />
        </View>
      </View>
    </View>
  );
}
