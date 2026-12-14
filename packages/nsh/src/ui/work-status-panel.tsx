import { effect, keymap, Overlay, signal, Text, untracked, View } from "nsh";
import type { Point, ScrollEvent, ViewRef } from "nsh";
import { areAllWorkStatusSectionsHidden, getWorkStatusPanelPresentation, isWorkStatusSectionVisible, resolveWorkStatusSectionOrder } from "@/components/chat/work-status/sections";
import type { WorkStatusSectionId } from "@/components/chat/work-status/sections";
import type { WorkStatusSectionLayout } from "@/components/chat/work-status/useWorkStatusSectionLayout";
import { selectWorkflowsShown } from "@/lib/workflows/availability";
import { selectSessionTodosOn, useSessionTodosStore } from "@/stores/useSessionTodosStore";
import { useUIStore } from "@/stores/useUIStore";

import { Button } from "./button";
import { Edge, TopLight } from "./edge";
import { FLOATING_SHADOW, RAISED_SHADOW } from "./elevation";
import { Icon } from "./icon";
import { ScrollShadow } from "./scroll-shadow";
import { Tooltip } from "./tooltip";
import { WorkStatusSectionList } from "./work-status-section-list";
import type { WorkStatusSectionListProps } from "./work-status-section-list";
import { WorkStatusSectionsDialog } from "./work-status-sections-dialog";
import { pressedWorkStatusPopup, pressedWorkStatusToggle } from "./work-status-toggles";
import { t } from "../lib/i18n";
import { memo } from "../state/bind";

const NO_EXTENSIONS: WorkStatusSectionLayout["extensionSections"] = { ids: [], byId: new Map() };
const sameIds = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id, index) => id === b[index]);

export type WorkStatusPanelProps = {
  sessionId: string | null;
  directory: string | null;
  repositoryEnabled?: boolean;
  visible: boolean;
  reserved?: boolean;
  besidePanel?: boolean;
  overlay?: boolean;
  sectionLayout?: WorkStatusSectionLayout;
  sections?: WorkStatusSectionListProps["sections"];
  renderedSections?: number;
  availableHeight?: () => number | null;
  onColumnChange?: (reserved: boolean, besidePanel: boolean) => void;
  onTodoDemand?: (sessionId: string | null, directory: string | null) => void | (() => void);
  observeOutsidePress?: (dismiss: () => void) => () => void;
  onOverlayDismiss?: () => void;
  testID?: string;
};

export function WorkStatusPanel(props: WorkStatusPanelProps) {
  const sectionsDialogOpen = signal(false);
  const mounted = signal(props.visible);
  const setScrollTop = useUIStore.getState().setWorkStatusScrollTop;
  const ms = () => useUIStore((state) => state.layoutAnimations) ? 180 : 0;
  const unavailable = memo((): WorkStatusSectionId[] => [
    ...(useUIStore((state) => state.isMobile) ? ["usage" as const] : []),
    ...(useUIStore(selectWorkflowsShown) ? [] : ["workflows" as const]),
    ...(useSessionTodosStore(selectSessionTodosOn(props.sessionId)) ? [] : ["tasks" as const]),
  ], sameIds);
  const layout = () => {
    if (props.sectionLayout) return props.sectionLayout;
    const mobile = useUIStore((state) => state.isMobile);
    const hiddenSections = useUIStore((state) => mobile ? state.mobileWorkStatusHiddenSections : state.workStatusHiddenSections);
    const order = useUIStore((state) => state.workStatusSectionOrder);
    const missing = unavailable();
    return {
      extensionSections: NO_EXTENSIONS,
      sectionOrder: resolveWorkStatusSectionOrder(order, NO_EXTENSIONS.ids, missing),
      hiddenSections,
      allSectionsHidden: areAllWorkStatusSectionsHidden(hiddenSections, NO_EXTENSIONS.ids, missing),
    };
  };
  const count = () => props.renderedSections ?? 1;
  const overlay = () => props.overlay === true;
  const present = () => getWorkStatusPanelPresentation({
    visible: props.visible,
    contentMounted: mounted(),
    renderedSections: count(),
    allSectionsHidden: layout().allSectionsHidden,
  });
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  const duration = () => ms() ? "duration-[180ms]" : "duration-0";
  const title = () => t("chat.workStatus.sections.open");
  const open = () => sectionsDialogOpen.set(true);
  const root = signal<ViewRef | null>(null);
  const dismiss = () => {
    if (props.onOverlayDismiss) props.onOverlayDismiss();
    else useUIStore.getState().setWorkStatusOverlayOpen(false);
  };
  // A press outside the floating card closes it, as React's pointerdown listener does,
  // except on a header toggle or in a popup the card opened.
  const watchesOutside = () => overlay() && props.visible && !sectionsDialogOpen() && !props.observeOutsidePress;
  const pressedOutside = ({ pagePosition }: { pagePosition: Point }) => {
    if (pressedWorkStatusPopup(pagePosition)) return;
    void pressedWorkStatusToggle(pagePosition).then((own) => {
      if (!own && untracked(watchesOutside)) dismiss();
    });
  };
  let frame: ReturnType<typeof requestAnimationFrame> | undefined;

  effect(() => {
    if (props.visible) {
      mounted.set(true);
      return;
    }
    const timer = setTimeout(() => mounted.set(false), ms());
    return () => clearTimeout(timer);
  });

  effect(() => {
    const publish = props.onColumnChange;
    if (overlay() || !publish) return;
    const empty = mounted() && count() === 0 && !layout().allSectionsHidden;
    const reserved = props.reserved === true && !empty;
    const besidePanel = reserved && props.besidePanel === true;
    untracked(() => publish(reserved, besidePanel));
    return () => publish(false, false);
  });

  effect(() => {
    const sessionId = props.sessionId;
    const directory = props.directory;
    const demand = props.onTodoDemand;
    if (sectionsDialogOpen() || (props.visible && isWorkStatusSectionVisible(layout().hiddenSections, "tasks"))) {
      return untracked(() => demand?.(sessionId, directory));
    }
  });

  effect(() => {
    void props.sessionId;
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
    setScrollTop(0);
    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = undefined;
    };
  });

  effect(() => {
    if (!overlay() || !props.visible || sectionsDialogOpen()) return;
    const stopKey = keymap.bind("escape", dismiss, { when: "always", overFocused: true });
    const stopOutside = props.observeOutsidePress?.(dismiss);
    return () => {
      stopKey();
      stopOutside?.();
    };
  });

  const recordScroll = (event: ScrollEvent) => {
    if (frame !== undefined) return;
    const top = event.offset.y;
    frame = requestAnimationFrame(() => {
      frame = undefined;
      setScrollTop(top);
    });
  };

  // React caps the card at the host height minus its own bottom margin when docked and minus
  // its top and bottom insets when floating. The host's percentage does not resolve here, so
  // the column measures its height and the cap is spent in points, React's arithmetic kept.
  const heightCap = () => {
    const height = props.availableHeight?.();
    if (height === undefined || height === null) return undefined;
    return Math.max(0, height - (overlay() ? 24 : 8));
  };
  return (
    <View
      ref={(node) => root.set(node)}
      testID={props.testID}
      role="group"
      accessibilityLabel={t("chat.workStatus.ariaLabel")}
      accessibilityElementsHidden={!present().interactive}
      style={{ maxHeight: heightCap() }}
      class={`relative w-[300px] shrink-0 self-start ease-[cubic-bezier(0.4,0,0.2,1)] motion-reduce:transition-none ${duration()} ${
        overlay()
          ? `absolute end-3 top-3 z-30 max-w-full origin-top-right rtl:origin-top-left overflow-hidden rounded-xl transition-transform ${props.visible ? "" : "-translate-y-1.5 scale-[0.98]"} ${present().interactive ? FLOATING_SHADOW : ""}`
          : `mb-2 ms-1 me-1.5 rounded-[10px] bg-oc-panel-card transition-opacity ${RAISED_SHADOW} ${present().interactive ? "" : "opacity-0"}`
      } ${present().interactive ? "" : "pointer-events-none"}`}
    >
      {/* Sized by its content and shrinking under the cap: NSH's flex-1 has a 0 basis, so in an
          auto-height card it gave the card no height and every section was clipped away. */}
      <View class={`relative min-h-0 shrink ${overlay() ? `rounded-xl bg-oc-glass-panel backdrop-blur-[22px] dark:backdrop-blur-[26px] transition-opacity ${duration()} ${present().interactive ? "" : "opacity-0"}` : "overflow-hidden rounded-[10px]"}`}>
        <Tooltip side="bottom" sideOffset={6} triggerClass="absolute end-2 top-2 z-10" disabled={!present().interactive} content={<Text>{title()}</Text>}>
          <View
            testID={part("choose")} role="button" accessibilityLabel={title()}
            disabled={!present().interactive} onPress={open}
            class="h-6 flex-row items-center rounded px-1 text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Icon name="list-settings" class="size-[0.8125rem]" />
          </View>
        </Tooltip>
        {mounted() ? (
          <ScrollShadow
            size={24}
            surfaceClass={overlay() ? undefined : "from-oc-panel-card"}
            frameClass="min-h-0 shrink"
            class="min-h-0 shrink"
            contentClass="p-2"
            onScroll={recordScroll}
            ref={(node) => {
              const stored = useUIStore.getState().workStatusScrollTop;
              if (stored > 0) node.scrollTo({ y: stored, animated: false });
            }}
          >
            <WorkStatusSectionList sessionId={props.sessionId} directory={props.directory} repositoryEnabled={props.repositoryEnabled ?? true}
              layout={layout()} visible={props.visible} sections={props.sections} testID={part("sections")} />
          </ScrollShadow>
        ) : null}
        {present().showEmptyState ? (
          <View class="items-center justify-center px-4 py-8">
            <Text testID={part("empty")} class="text-center text-sm text-muted-foreground">{t("chat.workStatus.sections.allHidden")}</Text>
            <Button testID={part("choose-empty")} variant="link" size="xs" disabled={!present().interactive}
              class="mt-2 normal-case text-muted-foreground hover:text-foreground" onPress={open} label={title()} />
          </View>
        ) : null}
      </View>
      {!overlay() ? (
        <>
          {/* React's panel hairline is a 0.5 px inset ring (.oc-panel-edge::after); a 0.5 px border
              snapped to a full dark pixel, so the edge read darker than React's. */}
          <View class="pointer-events-none absolute inset-0 rounded-[10px] ring-[0.5px] ring-oc-elevation-ring" />
          <View class="pointer-events-none absolute inset-0 hidden dark:flex">
            <TopLight testID={part("top-light")} radius={10} class="top-[0.5px] h-[0.5px] bg-white/6" />
          </View>
        </>
      ) : null}
      {watchesOutside() && root() ? (
        <Overlay anchor={root()} onPressOutside={pressedOutside} class="pointer-events-none size-0" />
      ) : null}
      <WorkStatusSectionsDialog open={sectionsDialogOpen()} unavailableSections={unavailable()} onOpenChange={(next: boolean) => sectionsDialogOpen.set(next)} />
    </View>
  );
}
