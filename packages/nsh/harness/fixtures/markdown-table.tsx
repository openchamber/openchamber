import { host, signal, View } from "nsh";

import { MarkdownTable } from "../../src/ui/markdown-table";
import { CHAT_WIDTH, markdownTableColumns } from "../../src/ui/markdown-table.states";
import { probe } from "../probe";

export function MarkdownTableCellFixture() {
  const wrap = signal(true);
  const settled = signal(false);
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-4 bg-background p-4 text-foreground antialiased">
      {markdownTableColumns.map((column) => (
        <View class="items-start gap-3">
          {column.map((state) => {
            const { id, node, width, dir, purpose, chat, nested, natural } = state;
            const live = () => state.settled === false && !settled();
            return (
              <View
                testID={`${id}-frame`}
                class="items-start"
                style={{ width: chat ? CHAT_WIDTH : width, direction: dir ?? "ltr" }}
              >
                <View style={{ width }}>
                  <MarkdownTable
                    testID={id}
                    node={node}
                    dir={dir}
                    purpose={purpose}
                    settled={!live()}
                    inMainChat={chat}
                    chatTableExpansion={chat}
                    tableMeasurement={live() ? null : {
                      natural: natural ?? [80, 104],
                      available: width - 2,
                      chat: chat && !nested ? { available: CHAT_WIDTH - 2, offset: 0 } : null,
                    }}
                    tableCellWrap={wrap()}
                    onTableCellWrapChange={(value) => {
                      probe(`${id}-wrap:${value}`)();
                      if (state.settled === false && host.params.settlePending === "true") settled.set(true);
                      else wrap.set(value);
                    }}
                    tableWidthScope={state.resize ? id : undefined}
                    columnWidths={state.saved ? { 0: state.saved } : undefined}
                    onColumnWidthsChange={(tableId, widths) => probe(`${tableId}:${JSON.stringify(widths)}`)()}
                    copyText={state.clipboard ? (text) => {
                      probe(`${id}-copy:${JSON.stringify(text)}`)();
                      return state.clipboard === "success";
                    } : undefined}
                    onDownload={(file) => probe(`${id}-download:${JSON.stringify(file)}`)()}
                  />
                </View>
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
}
