import { announce, computed, effect, keymap, PanResponder, platform, signal, Text, View } from "nsh";

import {
  WORK_STATUS_SECTION_LABEL_KEYS,
  areAllWorkStatusSectionsHidden,
  isExtensionSectionId,
  isWorkStatusSectionVisible,
  resolveWorkStatusSectionOrder,
} from "@/components/chat/work-status/sections";
import type { WorkStatusPanelSectionId, WorkStatusSectionId } from "@/components/chat/work-status/sections";
import type { WorkStatusExtensionSections } from "@/components/chat/work-status/useWorkStatusExtensionSections";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { select, snapshot } from "../state/bind";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./dialog/dialog";
import { SettingsCheckboxRow } from "./settings-section";

export type WorkStatusSectionsDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  extensionSections?: WorkStatusExtensionSections;
  unavailableSections?: readonly WorkStatusSectionId[];
  testID?: string;
};

type RowBox = { y: number; height: number };
type Drag = { id: WorkStatusPanelSectionId; offset: number; over: number; keyboard: boolean };

const NO_EXTENSIONS: WorkStatusExtensionSections = { ids: [], byId: new Map() };
const NO_SECTIONS: readonly WorkStatusSectionId[] = [];
const MOUSE_DISTANCE = 8;
const TOUCH_DELAY_MS = 200;
const TOUCH_TOLERANCE = 6;
const touch = platform.idiom === "phone" || platform.idiom === "pad";

function arrayMove<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

export function WorkStatusSectionsDialog(props: WorkStatusSectionsDialogProps) {
  const isMobile = select(useUIStore, (state) => state.isMobile);
  const hidden = select(useUIStore, (state) => (state.isMobile ? state.mobileWorkStatusHiddenSections : state.workStatusHiddenSections));
  const storedOrder = select(useUIStore, (state) => state.workStatusSectionOrder);
  const extensions = () => props.extensionSections ?? NO_EXTENSIONS;
  const unavailable = () => props.unavailableSections ?? NO_SECTIONS;
  const sectionOrder = computed(() => resolveWorkStatusSectionOrder(storedOrder(), extensions().ids, unavailable()));

  const setSectionVisible = (sectionId: WorkStatusPanelSectionId, visible: boolean) => {
    const state = snapshot(useUIStore);
    if (isMobile()) state.setMobileWorkStatusSectionVisible(sectionId, visible);
    else state.setWorkStatusSectionVisible(sectionId, visible);
  };
  const setHiddenSections = (sectionIds: WorkStatusPanelSectionId[]) => {
    const state = snapshot(useUIStore);
    if (isMobile()) state.setMobileWorkStatusHiddenSections(sectionIds);
    else state.setWorkStatusHiddenSections(sectionIds);
  };

  const sectionLabel = (sectionId: WorkStatusPanelSectionId): string => {
    if (!isExtensionSectionId(sectionId)) return t(WORK_STATUS_SECTION_LABEL_KEYS[sectionId]);
    const guest = extensions().byId.get(sectionId);
    return guest ? guest.statusTitle ?? guest.name : sectionId;
  };
  const position = (sectionId: WorkStatusPanelSectionId, over: number) =>
    t("chat.workStatus.sections.position", { label: sectionLabel(sectionId), position: over + 1, count: sectionOrder().length });

  const boxes = signal(new Map<string, RowBox>());
  const drag = signal<Drag | null>(null);
  const dragging = () => drag() !== null;

  const overIndexAt = (sectionId: WorkStatusPanelSectionId, offset: number) => {
    const order = sectionOrder();
    const from = order.indexOf(sectionId);
    const source = boxes().get(sectionId);
    if (from < 0 || !source) return from;
    const center = source.y + source.height / 2 + offset;
    let over = from;
    let distance = Math.abs(offset);
    order.forEach((id, index) => {
      const box = boxes().get(id);
      if (!box) return;
      const next = Math.abs(center - box.y - box.height / 2);
      if (next < distance) {
        distance = next;
        over = index;
      }
    });
    return over;
  };

  const commit = (sectionId: WorkStatusPanelSectionId, to: number) => {
    const order = sectionOrder();
    const from = order.indexOf(sectionId);
    if (from < 0 || to < 0 || from === to) return;
    const next = arrayMove(order, from, to);
    const shown = new Set<string>(next);
    snapshot(useUIStore).setWorkStatusSectionOrder([...next, ...storedOrder().filter((id) => !shown.has(id))]);
  };

  const start = (sectionId: WorkStatusPanelSectionId, keyboard: boolean) => {
    const over = sectionOrder().indexOf(sectionId);
    drag.set({ id: sectionId, offset: 0, over, keyboard });
    announce(position(sectionId, over));
  };
  const finish = (commitDrop: boolean) => {
    const current = drag();
    drag.set(null);
    if (!current) return;
    if (!commitDrop) {
      announce(t("chat.workStatus.sections.dragCancelled"));
      return;
    }
    announce(position(current.id, current.over));
    commit(current.id, current.over);
  };
  const moveBy = (step: number) => {
    const current = drag();
    if (!current) return;
    const over = Math.max(0, Math.min(sectionOrder().length - 1, current.over + step));
    drag.set({ ...current, over });
    announce(position(current.id, over));
  };

  effect(() => {
    if (!dragging()) return;
    const options = { when: "always", overFocused: true } as const;
    return keymap.bind({ escape: () => finish(false), up: () => moveBy(-1), down: () => moveBy(1) }, options);
  });
  effect(() => {
    if (!props.open) drag.set(null);
  });

  const shiftOf = (sectionId: WorkStatusPanelSectionId) => {
    const current = drag();
    if (!current) return 0;
    const order = sectionOrder();
    const index = order.indexOf(sectionId);
    const from = order.indexOf(current.id);
    const box = boxes().get(sectionId);
    const moved = boxes().get(current.id);
    if (sectionId === current.id) {
      if (!current.keyboard) return current.offset;
      const target = boxes().get(order[current.over]);
      return target && box ? target.y - box.y : 0;
    }
    if (!box || !moved) return 0;
    if (from < index && index <= current.over) return -moved.height;
    if (current.over <= index && index < from) return moved.height;
    return 0;
  };

  function Row(rowProps: { sectionId: WorkStatusPanelSectionId }) {
    const sectionId = rowProps.sectionId;
    const extension = isExtensionSectionId(sectionId);
    const label = () => sectionLabel(sectionId);
    const isDragged = () => drag()?.id === sectionId;
    let downAt = 0;
    let touchMoved = false;
    let handleFocused = false;
    let unbindSpace: (() => void) | undefined;

    const pan = PanResponder.create({
      onMoveShouldSetPanResponder: (_event, gesture) => {
        const distance = Math.hypot(gesture.dx, gesture.dy);
        if (!touch) return distance >= MOUSE_DISTANCE;
        if (Date.now() - downAt < TOUCH_DELAY_MS && distance > TOUCH_TOLERANCE) touchMoved = true;
        return !touchMoved && Date.now() - downAt >= TOUCH_DELAY_MS && distance > 0;
      },
      onPanResponderGrant: () => start(sectionId, false),
      onPanResponderMove: (_event, gesture) => {
        const current = drag();
        if (current?.id !== sectionId) return;
        drag.set({ ...current, offset: gesture.dy, over: overIndexAt(sectionId, gesture.dy) });
      },
      onPanResponderRelease: () => finish(true),
      onPanResponderTerminate: () => finish(false),
    });

    const bindSpace = () => {
      handleFocused = true;
      unbindSpace ??= keymap.bind("space", () => {
        if (drag()?.id === sectionId) finish(true);
        else if (!dragging()) start(sectionId, true);
      }, { forFocus: true });
    };
    const unbind = () => {
      handleFocused = false;
      unbindSpace?.();
      unbindSpace = undefined;
    };

    return (
      <View
        testID={props.testID ? `${props.testID}-row-${sectionId}` : undefined}
        class={`relative flex-row items-center gap-2 ${isDragged() ? "z-10 opacity-60" : ""}`}
        style={{ transform: [{ translateY: shiftOf(sectionId) }] }}
        onLayout={({ bounds }) => {
          const current = boxes().get(sectionId);
          if (current?.y === bounds.origin.y && current.height === bounds.size.height) return;
          boxes.set(new Map(boxes()).set(sectionId, { y: bounds.origin.y, height: bounds.size.height }));
        }}
      >
        <View
          class="shrink-0"
          accessibilityHint={t("chat.workStatus.sections.dragInstructions")}
          {...pan.panHandlers}
          onTouchStart={() => {
            downAt = Date.now();
            touchMoved = false;
          }}
          onFocusIn={bindSpace}
          onFocusOut={() => {
            if (handleFocused) unbind();
          }}
        >
          <Button
            testID={props.testID ? `${props.testID}-handle-${sectionId}` : undefined}
            variant="ghost"
            size="icon"
            focusable
            accessibilityLabel={t("chat.workStatus.sections.reorder", { label: label() })}
            class="shrink-0 text-muted-foreground hover:bg-transparent"
          >
            <View accessibilityElementsHidden class="pointer-events-none h-[0.6666875rem] flex-col justify-between">
              {[0, 1, 2].map(() => (
                <View class="flex-row gap-[0.1666875rem]">
                  <View class="size-0.5 rounded-full bg-muted-foreground" />
                  <View class="size-0.5 rounded-full bg-muted-foreground" />
                </View>
              ))}
            </View>
          </Button>
        </View>
        <SettingsCheckboxRow
          settingsItem={extension ? undefined : `chat.work-status.section.${sectionId}`}
          checked={isWorkStatusSectionVisible(hidden(), sectionId)}
          onChange={(checked: boolean) => setSectionVisible(sectionId, checked)}
          label={label()}
          ariaLabel={label()}
          class="min-w-0 flex-1"
        />
        {extension ? (
          <Text class="shrink-0 text-[12px] leading-[16px] text-muted-foreground">{t("chat.workStatus.sections.extensionBadge")}</Text>
        ) : null}
      </View>
    );
  }

  const allVisible = () => sectionOrder().every((id) => isWorkStatusSectionVisible(hidden(), id));
  const noneVisible = () => areAllWorkStatusSectionsHidden(hidden(), extensions().ids, unavailable());

  return (
    <Dialog
      open={props.open}
      onOpenChange={(nextOpen) => {
        drag.set(null);
        props.onOpenChange(nextOpen);
      }}
    >
      <DialogContent testID={props.testID} class="max-w-md" closeOnEscape={!dragging()}>
        <DialogHeader>
          <DialogTitle>{t("chat.workStatus.sections.dialogTitle")}</DialogTitle>
          <DialogDescription>{t("chat.workStatus.sections.dialogDescription")}</DialogDescription>
        </DialogHeader>

        <View testID={props.testID ? `${props.testID}-list` : undefined} class="flex-col">
          <Each of={sectionOrder()}>{(sectionId) => <Row sectionId={sectionId()} />}</Each>
        </View>

        {!allVisible() ? (
          <View testID={props.testID ? `${props.testID}-footer` : undefined} class="flex-row items-center justify-between border-t border-border pt-3">
            {noneVisible() ? (
              <Text class="text-[12px] leading-[16px] text-destructive">{t("chat.workStatus.sections.noneWarning")}</Text>
            ) : <View />}
            <Button
              testID={props.testID ? `${props.testID}-show-all` : undefined}
              variant="link"
              size="xs"
              onPress={() => setHiddenSections([])}
              class="normal-case text-muted-foreground hover:text-foreground"
              label={t("chat.workStatus.sections.showAll")}
            />
          </View>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
