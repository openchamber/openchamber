import { host, platform, signal, Text, View } from "nsh";
import { t as catalogText } from "nsh/i18n";

import { t } from "../../src/lib/i18n";
import { formatTemplate } from "../../src/lib/i18n/format";
import { pressWithoutLift, SortableSidebarSection, type SidebarSectionDragSource, type SidebarSectionSortable } from "../../src/ui/sortable-sidebar-section";
import { sectionFixtureRowHeight as height, sortableSidebarSectionStates, type SectionFixtureRow } from "../../src/ui/sortable-sidebar-section.states";
import { loadEngineLocale } from "../engine-locale";
import { probe } from "../probe";

type Frame = (typeof sortableSidebarSectionStates)[number];
const transition = { duration: 160, easing: "cubic-bezier(0.25, 1, 0.5, 1)" } as const;

function title(row: SectionFixtureRow, rtl: boolean) {
  if (!row.titleKey) return row.title;
  return rtl ? catalogText(row.titleKey, { locale: "ar" }) : t(row.titleKey);
}

function Caption(props: { row: SectionFixtureRow; rtl: boolean; id?: string; preview?: boolean }) {
  const expanded = signal(true);
  const name = () => title(props.row, props.rtl);
  return (
    <View class="h-[34px] flex-row items-center justify-between gap-2 ps-2 pe-2">
      <Text class="min-w-0 shrink text-[13px] leading-[18px] text-muted-foreground"
        style={{ numberOfLines: 1, textAlign: "start" }}>{name()}</Text>
      {props.row.action ? (
        <View
          testID={props.preview ? undefined : `${props.id}-action`}
          role={props.preview ? undefined : "button"}
          accessibilityLabel={props.preview ? undefined : t(
            expanded() ? "sessions.sidebar.group.collapseAria" : "sessions.sidebar.group.expandAria", { label: name() ?? "" },
          )}
          accessibilityState={{ expanded: expanded() }}
          focusable={!props.preview}
          class="size-6 shrink-0 items-center justify-center focus-visible:bg-interactive-hover"
          onTouchStart={pressWithoutLift(() => true)}
          onPress={props.preview ? undefined : () => {
            expanded.set(!expanded());
            probe(`press:${props.id}-action`)();
          }}
        ><Text class="text-[13px] leading-[18px] text-muted-foreground">{expanded() ? "−" : "+"}</Text></View>
      ) : null}
    </View>
  );
}

function SectionFrame(frame: Frame) {
  const order = signal(frame.rows);
  const active = signal<{ from: number; over: number; offset: number } | null>(null);
  const nodes = new Map<string, SidebarSectionDragSource["element"]>();
  const rtl = frame.direction === "rtl";
  const indexOf = (sectionId: string) => order().findIndex((row) => row.sectionId === sectionId);
  const limit = (index: number) => Math.max(0, Math.min(order().length - 1, index));
  const pick = () => {
    const current = active();
    return current ? order()[current.from] : undefined;
  };

  function Row(props: { row: SectionFixtureRow }) {
    const id = () => `${frame.id}-${props.row.sectionId}`;
    const index = () => indexOf(props.row.sectionId);
    const name = () => title(props.row, rtl) ?? "";
    const sortable: SidebarSectionSortable = {
      get isDragging() { return index() === active()?.from; },
      get isSorting() { return active() !== null; },
      get translate() {
        const current = active();
        const at = index();
        const y = !current ? 0
          : at === current.from ? (current.over - current.from) * height
          : at > current.from && at <= current.over ? -height
          : at < current.from && at >= current.over ? height
          : 0;
        return { x: 0, y };
      },
      get transition() {
        return active() ? transition : undefined;
      },
      register: ({ id, element }) => {
        nodes.set(id, element);
        return () => { nodes.delete(id); };
      },
      start: (source, input) => {
        const from = indexOf(source.sectionId);
        if (active() || from < 0 || !nodes.get(source.id)?.()) return false;
        active.set({ from, over: from, offset: 0 });
        probe(`start:${source.id}:${source.sortGroup}:${source.rowKey}:${input}`)();
        return true;
      },
      move: (_source, offset) => {
        const current = active();
        if (!current) return;
        const y = Math.max(-current.from * height, Math.min((order().length - 1 - current.from) * height, offset));
        active.set({ ...current, offset: y, over: limit(current.from + Math.round(y / height)) });
      },
      step: (_source, direction) => {
        const current = active();
        if (!current) return;
        const over = limit(current.over + direction);
        active.set({ ...current, over, offset: (over - current.from) * height });
      },
      finish: (source, commit) => {
        const current = active();
        active.set(null);
        if (!current) return;
        if (!commit) probe(`cancel:${source.id}`)();
        if (!commit || current.from === current.over) return;
        const over = order()[current.over];
        const next = [...order()];
        const [row] = next.splice(current.from, 1);
        if (!row || !over) return;
        next.splice(current.over, 0, row);
        order.set(next);
        probe(`reorder:${source.id}:${over.sectionId}`)();
      },
    };
    return (
      <SortableSidebarSection
        testID={id()}
        sectionId={props.row.sectionId}
        rowKey={props.row.rowKey}
        disabled={props.row.disabled}
        label={rtl
          ? formatTemplate(catalogText("sessions.sidebar.sections.handle", { name: "%{name}", locale: "ar" }), { name: name() })
          : t("sessions.sidebar.sections.handle", { name: name() })}
        sortable={sortable}
      >
        {props.row.empty ? null : <Caption id={id()} row={props.row} rtl={rtl} />}
      </SortableSidebarSection>
    );
  }

  return (
    <View testID={frame.id} class="relative" style={{ width: frame.width, direction: frame.direction }}>
      <Each of={order()} key={(row) => row.sectionId}>{(row) => <Row row={row()} />}</Each>
      {(() => {
        const row = pick();
        return row && !row.empty ? (
          <View testID={`${frame.id}-preview`} accessibilityElementsHidden
            class="pointer-events-none absolute inset-x-0 z-10 cursor-grabbing"
            style={{ top: (active()?.from ?? 0) * height + (active()?.offset ?? 0) }}>
            <Caption row={row} rtl={rtl} preview />
          </View>
        ) : null;
      })()}
    </View>
  );
}

export function SortableSidebarSectionFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const ready = signal(false);
  void loadEngineLocale("ar").then(() => ready.set(true));
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      <Each of={sortableSidebarSectionStates} key={(frame) => frame.id}>
        {(frame) => () => frame().direction !== "rtl" || ready() ? <SectionFrame {...frame()} /> : null}
      </Each>
    </View>
  );
}
