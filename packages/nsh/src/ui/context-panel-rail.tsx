import { cleanup, computed, PanResponder, platform, signal, Text, untracked, View, windowSize } from "nsh";
import type { Point, ViewRef } from "nsh";

import { changeRequestCopy } from "@/lib/source-control/changeRequestCopy";
import type { SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import { PROVIDER_FALLBACK_ICON, providerIconSrc, providerSpriteName } from "@/components/sourceControl/providerIconSprite";
import {
  contextSurfaceGroup,
  getVisibleContextRailSurfaces,
  sortContextSurfaces,
  type ContextSurfaceDescriptor,
} from "@/lib/surfaces/registry";
import { isPluginContextPanelMode, pluginIdFromMode, type ContextPanelMode } from "@/lib/surfaces/modes";
import { railDockOf, shownContextModes, zoneOfMode, type ContextZonePlacement, type ZonedPanel } from "@/lib/workspace/zones";
import { touchType } from "../host/touch-type";
import { direction, t, translate } from "../lib/i18n";
import { TooltipLabelWithShortcut } from "./action-toolbar/action-toolbar";
import { cx } from "./class-names";
import { ContextMenu } from "./context-menu";
import { ContextRailSurfacesDialog } from "./context-rail-surfaces-dialog";
import { ContextRailTooltipDetails, type ContextRailTooltipDetailsProps } from "./context-rail-usage";
import { GuestIcon } from "./guest-rail-icon";
import { Icon } from "./icon";
import { TooltipContent, TooltipView } from "./tooltip";
import { WaitingReceivedPagesBadge } from "./waiting-received-pages-badge";
import { ZoneDragContext } from "./zone-drag";
import type { ZoneDragHandle } from "./zone-drag";
import { ZoneMoveMenuItems } from "./zone-move-menu-items";

const RAIL_TOOLTIP_DELAY_MS = 150;
const RAIL_DRAG_DISTANCE = 8;
const RAIL_DRAG_OUT = 16;
const RAIL_TOUCH_HOLD_MS = 200;
const RAIL_TOUCH_SLACK = 6;
const railPitch = () => touchType() ? 44 : 36;
const touch = platform.idiom === "phone" || platform.idiom === "pad";

type RailTab = { id: string; mode: ContextPanelMode; touchedAt: number; targetPath?: string | null };

export type RailContextUsage = Pick<ContextRailTooltipDetailsProps, "contextReading"> & { totalCost?: number | null };

export type ContextPanelRailProps = {
  directoryKey?: string;
  contextSurfaceZones?: ContextZonePlacement;
  panelState?: ZonedPanel<RailTab>;
  railOrder?: readonly string[];
  hiddenSurfaces?: readonly string[];
  browserOffered?: boolean;
  isVSCode?: boolean;
  sourceControlConnected?: boolean;
  workflowsShown?: boolean;
  receivedPagesShown?: boolean;
  subagentsShown?: boolean;
  lead?: { waiting: number } | null;
  guestSurfaces?: readonly ContextSurfaceDescriptor[];
  trackerDescriptor?: SourceControlProviderDescriptor | null;
  changedFilesCount?: number;
  guestBadges?: Readonly<Partial<Record<string, number>>>;
  guestListening?: Readonly<Partial<Record<string, number>>>;
  waitingPagesCount?: number;
  revealNumbers?: boolean;
  surfaceShortcut?: (orderNumber: number) => string | undefined;
  terminalShortcut?: string;
  contextUsage?: RailContextUsage;
  onOpenSurface?: (directoryKey: string, mode: ContextPanelMode) => void;
  onReorder?: (order: ContextSurfaceDescriptor["id"][]) => void;
  onClearGuestBadge?: (pluginId: string) => void;
  detachAvailable?: boolean;
  onDetach?: () => void;
  inContextWindow?: boolean;
  onReturnToOwner?: () => void;
  testID?: string;
};

type RailIcon = { icon: ContextSurfaceDescriptor["icon"]; iconSrc?: string };

const trackerRailIcon = (descriptor: SourceControlProviderDescriptor | null): RailIcon => {
  if (!descriptor) return { icon: "ticket-2" };
  const sprite = providerSpriteName(descriptor, "line");
  return sprite ? { icon: sprite } : { icon: PROVIDER_FALLBACK_ICON, iconSrc: providerIconSrc(descriptor) };
};

const ICON_BUTTON = "flex h-7 w-7 items-center justify-center rounded-md transition-colors max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:min-w-9";
const QUIET_ICON = "text-oc-quiet-icon hover:text-foreground";

type RailItemDrag = {
  offset: () => number;
  dragging: () => boolean;
  start: () => void;
  move: (from: Point, point: Point) => void;
  end: (commit: boolean) => void;
};

type RailItemProps = {
  surface: ContextSurfaceDescriptor;
  isActive: boolean;
  label: string;
  description: string;
  badgeCount: number | null;
  badgeAriaLabel: string | null;
  badgeDescription: string | null;
  listening: boolean;
  orderNumber: number;
  showOrderNumber: boolean;
  tooltipSide: "left" | "top";
  shortcut: string | undefined;
  contextUsage: RailContextUsage | undefined;
  onSelect: (surface: ContextSurfaceDescriptor) => void;
  drag: RailItemDrag;
  inContextWindow?: boolean;
  testID?: string;
};

function ContextPanelRailItem(props: RailItemProps) {
  const hasBadge = () => props.badgeCount != null && props.badgeCount > 0;
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const marker = () => {
    if (props.showOrderNumber && props.orderNumber <= 10) return "number";
    if (props.listening) return "listening";
    if (hasBadge() && (props.surface.id === "pages" || props.surface.id === "subagents")) return "count";
    if (hasBadge()) return "badge";
    return null;
  };
  let downAt = 0;
  let down: Point = { x: 0, y: 0 };
  let movedEarly = false;
  const pan = PanResponder.create({
    onMoveShouldSetPanResponder: (_event, gesture) => {
      const distance = Math.hypot(gesture.dx, gesture.dy);
      if (!touch) return distance >= RAIL_DRAG_DISTANCE;
      const held = Date.now() - downAt >= RAIL_TOUCH_HOLD_MS;
      if (!held && distance > RAIL_TOUCH_SLACK) movedEarly = true;
      return held && !movedEarly && distance > 0;
    },
    onPanResponderGrant: () => props.drag.start(),
    onPanResponderMove: (_event, gesture) => props.drag.move(down, { x: gesture.moveX, y: gesture.moveY }),
    onPanResponderRelease: () => props.drag.end(true),
    onPanResponderTerminate: () => props.drag.end(false),
  });
  const offset = () => props.drag.offset();
  const across = () => props.tooltipSide === "top";
  return (
    <View
      class={cx("relative", props.drag.dragging() && "z-10 opacity-70")}
      style={{ transform: offset() ? [across() ? { translateX: offset() } : { translateY: offset() }] : undefined }}
      {...pan.panHandlers}
      onTouchStart={(event) => {
        downAt = Date.now();
        down = { x: event.pageX, y: event.pageY };
        movedEarly = false;
      }}
    >
      <ContextMenu
        trigger={
          <View
            testID={props.testID}
            role="button"
            onPress={() => props.onSelect(props.surface)}
            accessibilityLabel={props.badgeAriaLabel ?? props.label}
            accessibilityState={{ pressed: props.isActive }}
            class={cx(ICON_BUTTON, "select-none", props.isActive ? "bg-oc-chat-background bg-linear-to-b from-interactive-selection to-interactive-selection text-interactive-selection-foreground" : QUIET_ICON)}
            tooltip={props.drag.dragging() ? undefined : (
              <TooltipContent side={props.tooltipSide} sideOffset={8} delay={RAIL_TOOLTIP_DELAY_MS} class="max-w-72">
                <View class="flex flex-col gap-0.5">
                  <TooltipLabelWithShortcut label={props.label} shortcut={props.shortcut} />
                  <Text class="text-[12px] leading-[17px] text-muted-foreground">{props.description}</Text>
                  <If when={props.badgeDescription}>
                    <Text class="text-[12px] leading-[17px] text-muted-foreground">{props.badgeDescription ?? ""}</Text>
                  </If>
                  <If when={props.surface.id === "context"}>
                    <ContextRailTooltipDetails testID={part("usage")} contextReading={props.contextUsage?.contextReading}
                      costRollup={{ totalCost: props.contextUsage?.totalCost ?? null, ownCost: 0, subagentCost: 0 }} />
                  </If>
                </View>
              </TooltipContent>
            )}
          >
            <GuestIcon icon={props.surface.icon} iconSrc={props.surface.iconSrc} class="size-[1.0625rem]" />
            <If when={marker() === "number"}>
              <View
                testID={part("number")}
                accessibilityElementsHidden
                class="absolute end-0 top-0 flex h-4 min-w-4 items-center justify-center rounded-full bg-surface-muted px-1 text-[10px] font-medium leading-none text-muted-foreground"
              >
                <Text>{props.orderNumber === 10 ? "0" : String(props.orderNumber)}</Text>
              </View>
            </If>
            <If when={marker() === "listening"}>
              <View testID={part("listening")} accessibilityElementsHidden class="absolute end-1 top-1 h-1.5 w-1.5 rounded-full bg-status-error" />
            </If>
            <If when={marker() === "count"}>
              <WaitingReceivedPagesBadge testID={part("pages")} count={props.badgeCount ?? 0} class="end-0 top-0" />
            </If>
            <If when={marker() === "badge"}>
              <View testID={part("badge")} accessibilityElementsHidden class="absolute end-1 top-1 h-1.5 w-1.5 rounded-full bg-status-info" />
            </If>
          </View>
        }
      >
        <ZoneMoveMenuItems testID={part("move")} mode={props.surface.mode} isContextWindow={props.inContextWindow} />
      </ContextMenu>
    </View>
  );
}

export const contextRailSurfaces = (props: ContextPanelRailProps): ContextSurfaceDescriptor[] => getVisibleContextRailSurfaces({
  railOrder: props.railOrder ?? [],
  hiddenSurfaces: props.browserOffered === false ? [...props.hiddenSurfaces ?? [], "browser"] : props.hiddenSurfaces ?? [],
  isVSCode: props.isVSCode ?? false,
  screenWidth: windowSize().width,
  tabs: props.panelState?.tabs ?? [],
  sourceControlConnected: props.sourceControlConnected ?? false,
  workflowsShown: props.workflowsShown ?? false,
  receivedPagesShown: props.receivedPagesShown,
  subagentsShown: props.subagentsShown,
  extras: props.guestSurfaces ?? [],
});

export function ContextPanelRail(props: ContextPanelRailProps) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const zones = () => props.contextSurfaceZones ?? {};
  const horizontal = () => railDockOf(zones()) === "bottom";
  const tooltipSide = () => (horizontal() ? "top" : "left");
  const directoryKey = () => props.directoryKey ?? "";
  const tracker = () => props.trackerDescriptor ?? null;
  const changeRequestTerm = () => tracker()?.terminology.changeRequest ?? "pullRequest";
  const isSurfacesDialogOpen = signal(false);

  const shownModes = computed(() => shownContextModes(props.panelState, zones()));
  const isLead = computed(() => Boolean(props.lead));
  const surfaces = computed(() =>
    contextRailSurfaces(props).map((surface) => {
      if (isLead() && surface.id === "subagents") return { ...surface, labelKey: "overview.title" as const, icon: "lead" as const };
      return surface.id === "pr" ? { ...surface, ...trackerRailIcon(tracker()) } : surface;
    }),
  );
  const groups = computed(() => {
    const runs: ContextSurfaceDescriptor[][] = [];
    for (const surface of surfaces()) {
      const last = runs.at(-1);
      if (last && contextSurfaceGroup(last[0]) === contextSurfaceGroup(surface)) last.push(surface);
      else runs.push([surface]);
    }
    return runs;
  });
  const orderOf = (surface: ContextSurfaceDescriptor) => surfaces().findIndex((entry) => entry.id === surface.id) + 1;

  const selectSurface = (selected: ContextSurfaceDescriptor) => {
    if (isPluginContextPanelMode(selected.mode)) props.onClearGuestBadge?.(pluginIdFromMode(selected.mode));
    props.onOpenSurface?.(directoryKey(), selected.mode);
  };

  const labelOf = (surface: ContextSurfaceDescriptor) => surface.label ?? translate(changeRequestCopy(surface.labelKey, changeRequestTerm()));

  const zoneDrag = ZoneDragContext();
  const drag = signal<{ id: string; offset: number } | null>(null);
  let rail: ViewRef | null = null;
  let gesture: ZoneDragHandle | null = null;
  let draggedFrom = "";
  let dragging = false;
  const groupOf = (id: string) => groups().find((group) => group.some((surface) => surface.id === id)) ?? [];
  const readingSign = () => (horizontal() && direction() === "rtl" ? -1 : 1);
  const landing = computed(() => {
    const held = drag();
    if (!held) return null;
    const group = groupOf(held.id);
    const from = group.findIndex((surface) => surface.id === held.id);
    if (from < 0) return null;
    const along = Math.max(-from * railPitch(), Math.min((group.length - 1 - from) * railPitch(), held.offset * readingSign()));
    return { group, from, along, to: from + Math.round(along / railPitch()) };
  });
  const offsetOf = (id: string) => {
    const place = landing();
    const index = place ? place.group.findIndex((surface) => surface.id === id) : -1;
    if (!place || index < 0) return 0;
    if (index === place.from) return place.along * readingSign();
    const shift = index > place.from && index <= place.to ? -railPitch() : index < place.from && index >= place.to ? railPitch() : 0;
    return shift * readingSign();
  };
  const startDrag = (surface: ContextSurfaceDescriptor) => {
    gesture?.cancel();
    gesture = null;
    draggedFrom = untracked(directoryKey);
    dragging = true;
    drag.set({ id: surface.id, offset: 0 });
    if (!zoneDrag) return;
    const across = horizontal();
    const leftRail = (rail?.measure() ?? Promise.resolve(null)).then((measured) => (point: Point) => {
      if (!measured) return false;
      const { x, y } = measured.pagePosition;
      const { width, height } = measured.bounds.size;
      return across
        ? point.y < y - RAIL_DRAG_OUT || point.y > y + height + RAIL_DRAG_OUT
        : point.x < x - RAIL_DRAG_OUT || point.x > x + width + RAIL_DRAG_OUT;
    });
    gesture = zoneDrag.start({ mode: surface.mode, label: labelOf(surface), icon: surface.icon, iconSrc: surface.iconSrc, from: zoneOfMode(zones(), surface.mode) }, leftRail);
  };
  const orderWith = (moved: ContextSurfaceDescriptor["id"], over: ContextSurfaceDescriptor["id"]) => {
    const order = sortContextSurfaces([...(props.railOrder ?? [])], [...(props.guestSurfaces ?? [])]).map((surface) => surface.id);
    const from = order.indexOf(moved);
    const to = order.indexOf(over);
    if (from < 0 || to < 0) return null;
    order.splice(from, 1);
    order.splice(to, 0, moved);
    return order;
  };
  const endDrag = async (commit: boolean) => {
    if (!dragging) return;
    dragging = false;
    const place = untracked(landing);
    const held = gesture;
    gesture = null;
    drag.set(null);
    if (!commit) {
      held?.cancel();
      return;
    }
    const order = place && place.to !== place.from ? orderWith(place.group[place.from].id, place.group[place.to].id) : null;
    if (await held?.finish(draggedFrom)) return;
    if (order) props.onReorder?.(order);
  };
  cleanup(() => {
    dragging = false;
    gesture?.cancel();
  });

  const renderItem = (surface: ContextSurfaceDescriptor) => {
    const label = () => labelOf(surface);
    const plugin = isPluginContextPanelMode(surface.mode) ? pluginIdFromMode(surface.mode) : null;
    const gitChangedCount = () => surface.id === "git" ? props.changedFilesCount ?? 0 : 0;
    const guestBadgeCount = () => plugin && !shownModes().has(surface.mode) ? props.guestBadges?.[plugin] ?? 0 : 0;
    const pagesBadgeCount = () => surface.id === "pages" ? props.waitingPagesCount ?? 0 : 0;
    const leadWaiting = () => surface.id === "subagents" ? props.lead?.waiting ?? 0 : 0;
    const badgeCount = () => gitChangedCount() || guestBadgeCount() || pagesBadgeCount() || leadWaiting() || null;
    const waitingDescription = () => {
      const waiting = leadWaiting();
      if (waiting > 0) return waiting === 1 ? t("chat.leadDigest.needsYouOne") : t("chat.leadDigest.needsYouMany", { count: waiting });
      return pagesBadgeCount() > 0 ? t("chat.sharedPage.list.waitingCount", { count: pagesBadgeCount() }) : null;
    };
    const listening = () => plugin !== null && (props.guestListening?.[plugin] ?? 0) > 0;
    const countKey = () => guestBadgeCount() > 0
      ? (badgeCount() === 1 ? "contextRail.surface.plugin.badgeAriaSingle" : "contextRail.surface.plugin.badgeAriaPlural")
      : (badgeCount() === 1 ? "contextRail.surface.git.changesCountAriaSingle" : "contextRail.surface.git.changesCountAriaPlural");
    const tooltipKey = () => guestBadgeCount() > 0
      ? (badgeCount() === 1 ? "contextRail.surface.plugin.badgeTooltipSingle" : "contextRail.surface.plugin.badgeTooltipPlural")
      : (badgeCount() === 1 ? "contextRail.surface.git.changesCountTooltipSingle" : "contextRail.surface.git.changesCountTooltipPlural");
    const badgeAriaLabel = () => {
      if (listening()) return t("contextRail.surface.plugin.listeningAria", { label: label() });
      const count = badgeCount();
      const waiting = waitingDescription();
      if (waiting) return `${label()} · ${waiting}`;
      return count === null ? null : translate(countKey(), { label: label(), count });
    };
    const badgeDescription = () => {
      if (listening()) return t("contextRail.surface.plugin.listeningTooltip");
      const count = badgeCount();
      return waitingDescription() ?? (count === null ? null : translate(tooltipKey(), { count }));
    };
    const orderNumber = orderOf(surface);
    return (
      <ContextPanelRailItem
        testID={id(`surface-${surface.id}`)}
        surface={surface}
        isActive={shownModes().has(surface.mode)}
        label={label()}
        description={translate(changeRequestCopy(surface.descriptionKey, changeRequestTerm()))}
        badgeCount={badgeCount()}
        listening={listening()}
        badgeAriaLabel={badgeAriaLabel()}
        badgeDescription={badgeDescription()}
        orderNumber={orderNumber}
        showOrderNumber={props.revealNumbers ?? false}
        tooltipSide={tooltipSide()}
        shortcut={surface.id === "terminal" ? props.terminalShortcut : orderNumber <= 10 ? props.surfaceShortcut?.(orderNumber) : undefined}
        contextUsage={surface.id === "context" ? props.contextUsage : undefined}
        onSelect={selectSurface}
        inContextWindow={props.inContextWindow}
        drag={{
          offset: () => offsetOf(surface.id),
          dragging: () => drag()?.id === surface.id,
          start: () => startDrag(surface),
          move: (from, point) => {
            if (!dragging) return;
            drag.set({ id: surface.id, offset: untracked(horizontal) ? point.x - from.x : point.y - from.y });
            gesture?.move(point);
          },
          end: (commit) => void endDrag(commit),
        }}
      />
    );
  };

  const windowLabel = () => (props.inContextWindow ? t("contextPanel.window.return") : t("contextPanel.window.open"));

  return (
    <If when={directoryKey()}>
      <View
        ref={(ref) => { rail = ref; }}
        testID={props.testID}
        role="navigation"
        accessibilityLabel={t("contextRail.aria.rail")}
        class={cx("flex shrink-0 items-center gap-2", horizontal() ? "h-11 w-full flex-row pe-2" : "h-full w-10 flex-col pe-1 pb-2")}
      >
        <View class={cx("relative flex flex-1", horizontal() ? "h-full min-w-0 flex-row" : "min-h-0 w-full flex-col")}>
          <View
            testID={id("surfaces")}
            class={cx(
              "flex flex-1 items-center gap-2",
              horizontal() ? "h-full min-w-0 flex-row ps-2" : "min-h-0 w-full flex-col pt-2",
            )}
          >
            <Each of={groups()} key={(group) => contextSurfaceGroup(group[0])}>
              {(group, groupIndex) => (
                <>
                  <If when={groupIndex() > 0}>
                    <View accessibilityElementsHidden class={cx("shrink-0", horizontal() ? "w-1.5" : "h-1.5")} />
                  </If>
                  <View class={cx("flex items-center gap-2", horizontal() ? "flex-row" : "flex-col")}>
                    <Each of={group()} key={(surface) => surface.id}>
                      {(surface) => renderItem(surface())}
                    </Each>
                  </View>
                </>
              )}
            </Each>
          </View>
        </View>
        <If when={props.detachAvailable || props.inContextWindow}>
          <TooltipView
            testID={id("window")}
            role="button"
            accessibilityLabel={windowLabel()}
            onPress={() => (props.inContextWindow ? props.onReturnToOwner?.() : props.onDetach?.())}
            class={cx(ICON_BUTTON, QUIET_ICON)}
            tooltip={<TooltipContent side={tooltipSide()} sideOffset={8} delay={RAIL_TOOLTIP_DELAY_MS}><Text>{windowLabel()}</Text></TooltipContent>}
          >
            <Icon name={props.inContextWindow ? "picture-in-picture-2" : "external-link"} class="size-[1.0625rem]" />
          </TooltipView>
        </If>
        <TooltipView
          testID={id("configure")}
          role="button"
          accessibilityLabel={t("contextRail.configure.open")}
          onPress={() => isSurfacesDialogOpen.set(true)}
          class={cx(ICON_BUTTON, QUIET_ICON)}
          tooltip={<TooltipContent side={tooltipSide()} sideOffset={8} delay={RAIL_TOOLTIP_DELAY_MS}><Text>{t("contextRail.configure.open")}</Text></TooltipContent>}
        >
          <Icon name="list-settings" class="size-[1.0625rem]" />
        </TooltipView>
        <ContextRailSurfacesDialog browserOffered={props.browserOffered} open={isSurfacesDialogOpen()} onOpenChange={(open: boolean) => isSurfacesDialogOpen.set(open)} />
      </View>
    </If>
  );
}
