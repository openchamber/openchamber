import { effect, inputModality, Overlay, reduceMotion, signal, Text, untracked, View } from "nsh";
import type { Point, ScrollEvent, ViewRef } from "nsh";
import { areAllWorkStatusSectionsHidden, getWorkStatusPanelPresentation, isWorkStatusSectionVisible, resolveWorkStatusSectionOrder } from "@/components/chat/work-status/sections";
import type { WorkStatusSectionLayout } from "@/components/chat/work-status/useWorkStatusSectionLayout";
import { panelSpringDuration } from "@/lib/motion/panelSpring";
import { springCss } from "@/lib/motion/springs";
import { useUIStore } from "@/stores/useUIStore";

import { Button } from "./button";
import { dialogOpen } from "./dialog/open-dialogs";
import { FLOATING_SHADOW } from "./elevation";
import { Icon } from "./icon";
import { expectChatGrowth } from "./motion/chat-width";
import { panelSpringLayout, panelSpringTiming } from "./motion/panel-spring";
import { ScrollShadow } from "./scroll-shadow";
import { Tooltip, useKeyboardHint } from "./tooltip";
import { bindEscapeWithHint } from "./tooltip-escape";
import { TooltipPressable } from "./tooltip-hold";
import { unavailableWorkStatusSections } from "./unavailable-work-status-sections";
import { countPresentSections, WorkStatusPresence } from "./work-status-presence";
import { WorkStatusSectionList } from "./work-status-section-list";
import type { WorkStatusSectionListProps } from "./work-status-section-list";
import { WorkStatusSectionsDialog } from "./work-status-sections-dialog";
import { pressedWorkStatusPopup, pressedWorkStatusToggle } from "./work-status-toggles";
import { t } from "../lib/i18n";
import { WORK_STATUS_COLUMN_WIDTH } from "../ported/components/chat/work-status/useWorkStatusVisibility";
import { useRightSlotStore } from "../ported/components/layout/rightSlot";
import { activeThemeBackdrop } from "../state/theme-backdrop";

const NO_EXTENSIONS: WorkStatusSectionLayout["extensionSections"] = { ids: [], byId: new Map() };
const COLUMN_TIMING = panelSpringTiming(WORK_STATUS_COLUMN_WIDTH);
const COLUMN_LAYOUT = panelSpringLayout(WORK_STATUS_COLUMN_WIDTH);
const COLUMN_MS = springCss({ duration: panelSpringDuration(WORK_STATUS_COLUMN_WIDTH), bounce: 0 }).durationMs;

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
  const ms = () => useUIStore((state) => state.layoutAnimations) ? (overlay() ? 180 : COLUMN_MS) : 0;
  const unavailable = unavailableWorkStatusSections(() => props.sessionId);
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
  const count = signal(1);
  const reportPresence = countPresentSections(count.set);
  const overlay = () => props.overlay === true;
  const present = () => getWorkStatusPanelPresentation({
    visible: props.visible,
    contentMounted: mounted(),
    renderedSections: count(),
    allSectionsHidden: layout().allSectionsHidden,
  });
  const wantsColumn = () => !overlay() && props.reserved === true && !(mounted() && count() === 0 && !layout().allSectionsHidden);
  const columnWidth = () => props.visible && wantsColumn() ? WORK_STATUS_COLUMN_WIDTH : 0;
  const moves = () => ms() > 0 && !reduceMotion();
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  const duration = () => ms() ? "duration-[180ms]" : "duration-0";
  const title = () => t("chat.workStatus.sections.open");
  const chooseHint = useKeyboardHint();
  const chooseFocused = signal(false);
  const chooseBox = "h-6 max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:min-w-9";
  const choosePlace = () => `absolute ${overlay() ? "end-2 top-2" : "end-3 top-3"}`;
  let opener: ViewRef | null = null;
  let tabStopUnderSections: ViewRef | null = null;
  let emptyButton: ViewRef | null = null;
  const openFrom = (button: ViewRef | null) => {
    opener = button;
    sectionsDialogOpen.set(true);
  };
  const changeSectionsDialog = (next: boolean) => {
    sectionsDialogOpen.set(next);
    if (!next) requestAnimationFrame(() => opener?.focus());
  };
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
      count.update((sections) => Math.max(sections, 1));
      return;
    }
    const timer = setTimeout(() => mounted.set(false), ms());
    return () => clearTimeout(timer);
  });

  let shownWidth = untracked(columnWidth);
  const columnMoves = signal(0);
  effect(() => {
    const width = columnWidth();
    if (width === shownWidth) return;
    const growth = shownWidth - width;
    untracked(() => {
      if (!overlay() && !useRightSlotStore.getState().chatCovered) expectChatGrowth(growth, moves() ? COLUMN_MS : 0);
    });
    shownWidth = width;
    if (untracked(() => !overlay() && moves())) columnMoves.set(untracked(columnMoves) + 1);
  });
  effect(() => {
    if (columnMoves()) untracked(root)?.animateLayout(COLUMN_LAYOUT);
  });

  effect(() => {
    const publish = props.onColumnChange;
    if (overlay() || !publish) return;
    const reserved = wantsColumn();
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
    return props.observeOutsidePress?.(dismiss);
  });

  effect(() => {
    if (!overlay() || !props.visible || sectionsDialogOpen() || dialogOpen()) return;
    return bindEscapeWithHint(dismiss, { when: "always", overFocused: true });
  });

  const recordScroll = (event: ScrollEvent) => {
    if (frame !== undefined) return;
    const top = event.offset.y;
    frame = requestAnimationFrame(() => {
      frame = undefined;
      setScrollTop(top);
    });
  };

  const heightCap = () => {
    const height = props.availableHeight?.();
    if (height === undefined || height === null) return undefined;
    return Math.max(0, height - 24);
  };
  return (
    <View
      ref={(node) => root.set(node)}
      testID={props.testID}
      role="group"
      accessibilityLabel={t("chat.workStatus.ariaLabel")}
      accessibilityElementsHidden={!present().interactive}
      style={overlay() ? { maxHeight: heightCap() } : {
        width: columnWidth(),
        opacity: present().interactive ? 1 : 0,
        transitionProperty: moves() ? "opacity" : "none",
        transitionTimingFunction: COLUMN_TIMING,
      }}
      class={`shrink-0 ${
        overlay()
          ? `w-[300px] self-start ease-[cubic-bezier(0.4,0,0.2,1)] motion-reduce:transition-none ${duration()} absolute end-3 top-3 z-30 max-w-full origin-top-right rtl:origin-top-left overflow-hidden rounded-xl transition-transform ${props.visible ? "" : "-translate-y-1.5 scale-[0.98]"} ${present().interactive ? FLOATING_SHADOW : ""}`
          : `relative min-h-0 self-stretch overflow-hidden ${activeThemeBackdrop() ? "bg-oc-status-column/40" : "bg-oc-status-column"}`
      } ${present().interactive ? "" : "pointer-events-none"}`}
    >
      {/* Sized by its content and shrinking under the cap: NSH's flex-1 has a 0 basis, so in an
          auto-height card it gave the card no height and every section was clipped away. */}
      <View class={`relative min-h-0 shrink ${overlay() ? `rounded-xl bg-oc-glass-panel backdrop-blur-[22px] dark:backdrop-blur-[26px] transition-opacity ${duration()} ${present().interactive ? "" : "opacity-0"}` : "grow border-s border-edge-muted"}`} style={overlay() ? undefined : { width: WORK_STATUS_COLUMN_WIDTH }}>
        <View
          ref={(node) => { tabStopUnderSections = node; }} testID={part("choose")} role="button" accessibilityLabel={title()}
          disabled={!present().interactive} onPress={() => openFrom(tabStopUnderSections)}
          onFocus={() => chooseFocused.set(inputModality() === "keyboard")} onBlur={() => chooseFocused.set(false)}
          onFocusIn={chooseHint.events.onFocusIn} onFocusOut={chooseHint.events.onFocusOut}
          class={`${choosePlace()} ${chooseBox} w-[1.3125rem]`}
        />
        <Tooltip side="bottom" sideOffset={6} triggerClass={`${choosePlace()} z-10`} open={chooseHint.open()} disabled={!present().interactive} content={<Text>{title()}</Text>}>
          <TooltipPressable
            testID={part("choose-icon")} accessibilityElementsHidden focusable={false}
            disabled={!present().interactive} onPress={() => openFrom(tabStopUnderSections)}
            onMouseEnter={chooseHint.events.onMouseEnter} onMouseLeave={chooseHint.events.onMouseLeave}
            class={`${chooseBox} cursor-pointer flex-row items-center rounded px-1 text-muted-foreground transition-colors hover:text-foreground ${chooseFocused() ? "bg-interactive-hover" : ""}`}
          >
            <Icon name="list-settings" class="size-[0.8125rem]" />
          </TooltipPressable>
        </Tooltip>
        {mounted() ? (
          <ScrollShadow
            size={24}
            surfaceClass={overlay() ? undefined : "from-oc-status-column"}
            frameClass={overlay() ? "min-h-0 shrink" : "min-h-0 shrink grow"}
            class={overlay() ? "min-h-0 shrink" : "min-h-0 shrink grow"}
            contentClass={overlay() ? "p-2" : "p-3"}
            onScroll={recordScroll}
            ref={(node) => {
              const stored = useUIStore.getState().workStatusScrollTop;
              if (stored > 0) node.scrollTo({ y: stored, animated: false });
            }}
          >
            <WorkStatusPresence.Provider value={reportPresence}><WorkStatusSectionList sessionId={props.sessionId} directory={props.directory} repositoryEnabled={props.repositoryEnabled ?? true}
              layout={layout()} visible={props.visible} sections={props.sections} testID={part("sections")} /></WorkStatusPresence.Provider>
          </ScrollShadow>
        ) : null}
        {present().showEmptyState ? (
          <View class="items-center justify-center px-4 py-8">
            <Text testID={part("empty")} class="text-center text-sm text-muted-foreground">{t("chat.workStatus.sections.allHidden")}</Text>
            <Button ref={(node) => { emptyButton = node; }} testID={part("choose-empty")} variant="link" size="xs" disabled={!present().interactive}
              class="mt-2 normal-case text-muted-foreground hover:text-foreground" onPress={() => openFrom(emptyButton)} label={title()} />
          </View>
        ) : null}
      </View>
      {watchesOutside() && root() ? (
        <Overlay anchor={root()} onPressOutside={pressedOutside} class="pointer-events-none size-0" />
      ) : null}
      <WorkStatusSectionsDialog open={sectionsDialogOpen()} unavailableSections={unavailable()} onOpenChange={changeSectionsDialog} />
    </View>
  );
}
