import { cleanup, effect, host, keymap, List, platform, Scroll, signal, Text, View } from "nsh";
import type { ScrollRef } from "nsh";

import { t } from "../../src/lib/i18n";
import { OutgoingZoneHeader, useCrossfadeZoneHeaders } from "../../src/ui/crossfade-zone-headers";
import { crossfadeZoneHeadersColumns, ZONE_ROW_HEIGHT, ZONE_TAIL_HEIGHT } from "../../src/ui/crossfade-zone-headers.states";
import type { CrossfadeZoneHeadersState } from "../../src/ui/crossfade-zone-headers.states";
import { probe } from "../probe";

type ZoneRow =
  | { kind: "space"; key: string; height: number }
  | { kind: "header"; key: string; zone: number; label: () => string }
  | { kind: "row"; key: string; zone: number; index: number; text: string };

function ZoneScroller({ state }: { state: CrossfadeZoneHeadersState }) {
  const { id, height, scrollOffset, zones, mode, interactive, virtualStarts, leadingSpace } = state;
  const scroll = signal<ScrollRef | null>(null);
  const activation = signal<string | null>(null);
  const rows: ZoneRow[] = [];
  const headers: { key: string; index: number }[] = [];
  let top = 0;
  let initialFirst = 0;
  const append = (row: ZoneRow) => {
    if (top <= scrollOffset) initialFirst = rows.length;
    rows.push(row);
    top += row.kind === "space" ? row.height : ZONE_ROW_HEIGHT;
  };
  if (leadingSpace) append({ kind: "space", key: "lead", height: leadingSpace });
  zones.forEach((zone, index) => {
    const start = virtualStarts?.[index] ?? top;
    if (start > top) append({ kind: "space", key: `space-${index}`, height: start - top });
    const key = `${id}-header-${index}`;
    headers.push({ key, index: rows.length });
    append({ kind: "header", key, zone: index, label: () => zone.headerKey ? t(zone.headerKey) : zone.header });
    zone.rows.forEach((text, row) => append({ kind: "row", key: `${id}-row-${index}-${row}`, zone: index, index: row, text }));
  });
  const tail = Math.max(ZONE_TAIL_HEIGHT, height - top);
  const firstVisible = signal(initialFirst);
  const handoff = useCrossfadeZoneHeaders(() => headers, firstVisible, () => mode !== undefined || state.props.suspended === true);
  effect(() => {
    const [pinned] = handoff.stickyHeaderIndices();
    probe(`${id}-pinned:${pinned === undefined ? "none" : rows[pinned].key}`)();
  });
  if (interactive) {
    cleanup(keymap.bind("arrowdown", () => scroll()?.scrollTo({ y: virtualStarts?.[1], animated: false }), { when: "always", overFocused: true }));
  }
  const labelClass = "min-w-0 flex-1 truncate text-[13px] font-medium leading-[20px] text-foreground";
  const headerClass = "h-7 flex-row items-center bg-sidebar px-2";
  const outgoing = (key: string) => {
    if (handoff.activeKey() !== key) return null;
    const previous = handoff.outgoing();
    const row = rows.find((candidate) => candidate.key === previous);
    if (row?.kind !== "header") return null;
    return (
      <OutgoingZoneHeader headerKey={row.key} testID={`${id}-fade`} onFinish={handoff.finishFade}>
        <View class={headerClass} onLayout={probe(`${row.key}-fade`)}>
          <Text class={labelClass}>{row.label()}</Text>
        </View>
      </OutgoingZoneHeader>
    );
  };

  return (
    <Scroll testID={id} ref={scroll.set} contentOffset={{ y: scrollOffset }} bounces={false} scrollbar={false}
      class="w-full bg-sidebar" style={{ height }}>
      <List each={rows} keyExtractor={(row) => row.key} viewport="parent" estimatedItemSize={virtualStarts ? virtualStarts[1] / headers[1].index : ZONE_ROW_HEIGHT}
        stickyHeaderIndices={handoff.stickyHeaderIndices()}
        onViewableItemsChange={({ viewableItems }) => firstVisible.set(viewableItems[0]?.index ?? 0)}>
        {(item) => () => {
          const row = item();
          if (row.kind === "space") return <View style={{ height: row.height }} />;
          if (row.kind === "row") return (
            <View testID={row.key} class="h-7 flex-row items-center px-2">
              <Text class="min-w-0 flex-1 truncate text-[13px] leading-[20px] text-muted-foreground">
                {interactive && row.zone === 1 && row.index === 0 ? activation() ?? row.text : row.text}
              </Text>
            </View>
          );
          return (
            <View class="relative">
              <View testID={row.key} class={headerClass}>
                {!interactive ? (
                  <Text testID={`${row.key}-label`} class={labelClass}>{row.label()}</Text>
                ) : (
                  <View testID={`${row.key}-button`} role="button" accessibilityLabel={row.label()}
                    disabled={row.zone === 1} class="h-5 flex-row items-center px-1 focus-visible:bg-interactive-hover"
                    onFocus={probe(`${row.key}-focus`)} onBlur={probe(`${row.key}-blur`)}
                    onPress={() => {
                      probe(`${row.key}-activate:${row.label()}`)();
                      activation.set(row.label());
                    }}>
                    <Text class="text-[13px] font-medium leading-[20px] text-foreground">{row.label()}</Text>
                  </View>
                )}
              </View>
              {outgoing(row.key)}
            </View>
          );
        }}
      </List>
      <View style={{ height: tail }} />
    </Scroll>
  );
}

export function CrossfadeZoneHeadersFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground">
      {crossfadeZoneHeadersColumns.map((column) => (
        <View class="items-start gap-3">
          {column.map((state) => (
            <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
              <ZoneScroller state={state} />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}
