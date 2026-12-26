import { computed, effect, List, untracked, View } from "nsh";
import type { JSX, ListRef, ScrollRef } from "nsh";
import type { SessionSidebarRow, SessionSidebarRowModel } from "@/components/session/sidebar/sessionSidebarRowModel";
import { SESSION_TREE_BASE_PADDING_PX } from "@/components/session/sidebar/sessions/sessionTreeGeometry";
import type { SessionTreeGuide } from "@/components/session/sidebar/sessions/sessionTreeGeometry";

import { trace } from "../testbuild/trace";
import { ListedSessionRow } from "./listed-session-row";
import type { SidebarScrollRequest } from "./machine-checkout-scroll";
import { SessionTreeGuides } from "./session-tree-guides";

export type SessionSidebarHeldRow = { key: string; offset: number };

export type SessionSidebarSectionSpacing = "pb-4" | "pb-3" | "pb-2" | "pb-1.5" | "pb-0.5";

const ESTIMATED_ROW_SIZE = 32;

export type SessionSidebarRowLike = { key: string; kind: SessionSidebarRow["kind"]; treeGuides?: readonly SessionTreeGuide[] };

type Props<Row extends SessionSidebarRowLike> = {
  model: Pick<SessionSidebarRowModel, "rowIndexByKey"> & { rows: readonly Row[] };
  scrollElement: ScrollRef | null;
  pinnedRowIndexes: ReadonlySet<number>;
  stickyHeaderIndices?: number[];
  renderRow: (row: () => Row, index: () => number) => JSX.Element;
  renderHeaderFade?: (row: Row) => JSX.Element;
  onFirstVisibleIndexChange: (index: number) => void;
  onVisibleSessionRow?: () => void;
  guideSlotStartPx?: number;
  scrollRequest?: SidebarScrollRequest | null;
  projectDivider?: boolean;
  getStickyHeaderHeight?: (scrollElement: ScrollRef) => number;
  heldRowRef?: { current: SessionSidebarHeldRow | null };
  sectionSpacingAfter?: (row: Row, nextRow: Row | undefined) => SessionSidebarSectionSpacing | undefined;
  testID?: string;
};

export function SessionSidebarRows<Row extends SessionSidebarRowLike = SessionSidebarRow>(props: Props<Row>) {
  let list: ListRef | undefined;
  const rows = () => props.model.rows;
  const rowsMatchedByKey = computed(() => {
    const current = rows();
    return { length: current.length, at: (index: number) => current[index] };
  });
  const spacingAfter = (row: Row, nextRow: Row | undefined) => props.sectionSpacingAfter?.(row, nextRow);
  const part = (name: string, key: string) => (props.testID ? `${props.testID}-${name}-${key}` : undefined);

  effect(() => {
    const request = props.scrollRequest;
    if (!request || !props.scrollElement) return;
    // The look tells an app scroll of the list from the test agent's by these lines.
    trace("sidebar", "scroll-request", { index: request.index, id: request.id });
    untracked(() => list?.scrollToIndex({ index: request.index, viewPosition: request.viewPosition ?? 0.5 }));
  });

  effect(() => {
    const model = props.model;
    const holder = props.heldRowRef;
    const held = holder?.current;
    if (!held || !holder) return;
    holder.current = null;
    const index = model.rowIndexByKey.get(held.key);
    if (index === undefined) return;
    trace("sidebar", "scroll-hold", { key: held.key, index, offset: held.offset });
    untracked(() => list?.scrollToIndex({ index, viewOffset: held.offset }));
  });

  const renderRowWithGuides = (row: () => Row, index: () => number) => {
    const hasGuides = computed(() => Boolean(row().treeGuides));
    return () => hasGuides() ? (
      <View class="relative">
        {props.renderRow(row, index)}
        <SessionTreeGuides guides={row().treeGuides ?? []} slotStartPx={props.guideSlotStartPx ?? SESSION_TREE_BASE_PADDING_PX} />
      </View>
    ) : props.renderRow(row, index);
  };

  return (
    <List
      ref={(node) => {
        list = node;
      }}
      each={rowsMatchedByKey()}
      viewport="parent"
      estimatedItemSize={ESTIMATED_ROW_SIZE}
      keyExtractor={(row) => row.key}
      stickyHeaderIndices={props.stickyHeaderIndices}
      keptIndices={[...props.pinnedRowIndexes]}
      maintainVisibleContentPosition={{}}
      onViewableItemsChange={({ viewableItems }) => {
        const first = viewableItems.reduce((lowest, token) => Math.min(lowest, token.index), Number.POSITIVE_INFINITY);
        props.onFirstVisibleIndexChange(Number.isFinite(first) ? first : 0);
        if (props.onVisibleSessionRow && viewableItems.some(({ index }) => rows()[index]?.kind === "session")) {
          props.onVisibleSessionRow();
        }
      }}
    >
      {(row, index) => {
        const nextRow = () => rows()[index() + 1];
        const spacing = () => spacingAfter(row(), nextRow());
        const divider = () => props.projectDivider !== false && spacing() === "pb-3" && nextRow()?.kind === "project-header";
        return (
          <View testID={part("row", row().key)} class={`relative ${spacing() ?? ""}`}
            onLayout={props.testID ? ({ bounds }) => console.log(`[trace] row-layout ${row().key} ${JSON.stringify(bounds)}`) : undefined}>
            {/* A splice can replace the item without rebinding this cell. */}
            <ListedSessionRow.Provider value={true}>{renderRowWithGuides(row, index)}</ListedSessionRow.Provider>
            {props.renderHeaderFade?.(row())}
            {divider() ? (
              <View class="pointer-events-none absolute start-1.5 end-1.5 bottom-[5.5px] h-px bg-foreground/8" />
            ) : null}
          </View>
        );
      }}
    </List>
  );
}
