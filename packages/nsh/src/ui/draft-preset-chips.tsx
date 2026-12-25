import { computed, Image, PanResponder, signal, Text, View, windowSize } from "nsh";

import { countFittingStarters, moveToFrontTarget } from "@/components/chat/draftStarterFit";
import { useDraftStarters, type PinnableItem, type ResolvedStarter, type UseDraftStartersResult } from "@/components/chat/useDraftStarters";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { useHook } from "../state/hooks/use-hook";
import { cx } from "./class-names";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./dialog/dialog";
import { StarterPickerList, type OverflowActions } from "./draft-starter-picker-list";
import { Icon } from "./icon";
import { icons } from "./icons";
import { TooltipContent, TooltipPressable, TooltipView } from "./tooltip";

export type DraftPresetChipsProps = {
  onSubmit: (starter: ResolvedStarter) => void;
  class?: string;
  draftStarters?: UseDraftStartersResult;
  deviceIsMobile?: boolean;
  testID?: string;
};

type Box = { x: number; y: number; width: number; height: number };

const CHIP_CLASS = "group h-6 flex-row items-center gap-1.5 rounded-full px-2.5 text-[12.5px] leading-[18px] text-muted-foreground transition-colors hover:bg-interactive-hover hover:text-foreground max-[1025px]:pointer-coarse:h-auto max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:min-w-9 max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const CORNER_CLASS = "absolute -top-1.5 hidden h-4 w-4 items-center justify-center rounded-full border border-interactive-border bg-surface-elevated text-muted-foreground shadow-sm hover:text-foreground group-hover:flex";
const ROW_GAP = 6;
const iconSources = new Map(Object.entries(icons));

const NO_STARTERS: UseDraftStartersResult = {
  global: [],
  project: [],
  pinnable: [],
  hasProject: false,
  ensureLoaded: () => undefined,
  addStarter: () => undefined,
  removeStarter: () => undefined,
  reorder: () => undefined,
  shareStarter: () => undefined,
  unshareStarter: () => undefined,
};

const tip = (text: string) => <TooltipContent side="top" sideOffset={6}><Text>{text}</Text></TooltipContent>;
const contains = (box: Box, x: number, y: number) => x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;

export function DraftPresetChips(props: DraftPresetChipsProps) {
  const visible = select(useUIStore, (state) => state.draftStartersVisible);
  return () => (visible() ? (
    <DraftPresetChipsContent
      onSubmit={props.onSubmit}
      class={props.class}
      draftStarters={props.draftStarters}
      deviceIsMobile={props.deviceIsMobile}
      testID={props.testID}
    />
  ) : null);
}

function DraftPresetChipsContent(props: DraftPresetChipsProps) {
  const live = props.draftStarters ? null : useHook(() => useDraftStarters());
  const deviceIsMobile = select(useUIStore, (state) => state.isMobile);
  const boxes = signal<ReadonlyMap<string, Box>>(new Map());
  const rowWidth = signal(0);
  const addWidth = signal(0);
  const drag = signal<{ id: string; dx: number; dy: number } | null>(null);
  const addOpen = signal(false);
  let trashBox: Box | null = null;
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);

  const setBox = (id: string, box: Box) => {
    const current = boxes().get(id);
    if (current && current.x === box.x && current.y === box.y && current.width === box.width && current.height === box.height) return;
    const next = new Map(boxes());
    next.set(id, box);
    boxes.set(next);
  };

  const currentStarters = () => props.draftStarters ?? live?.() ?? NO_STARTERS;
  const isMobile = () => props.deviceIsMobile ?? deviceIsMobile();
  // Layout measurements update visibility without replacing the measured chips.
  const overflow = computed(() => {
    const starters = currentStarters();
    const all = [...starters.global, ...starters.project];
    const width = rowWidth();
    if (isMobile() || width === 0) return [];
    const measured = boxes();
    const fit = countFittingStarters(all.map((item) => measured.get(item.id)?.width ?? 0), width, ROW_GAP, addWidth());
    return fit === null ? [] : all.slice(fit);
  });
  const overflowed = computed(() => new Set(overflow().map((item) => item.id)));

  return () => {
    const starters = currentStarters();
    const mobile = isMobile();
    const actions: OverflowActions = {
      onRun: props.onSubmit,
      onRemove: (starter: ResolvedStarter) => starters.removeStarter(starter.group, starter.ref),
      onToggleShared: (starter: ResolvedStarter) => (starter.shared ? starters.unshareStarter(starter.ref) : starters.shareStarter(starter.ref)),
      moveToFrontTarget: (starter: ResolvedStarter) => moveToFrontTarget(starter, starter.group === "project" ? starters.project : starters.global),
      onMoveToFront: (starter: ResolvedStarter, targetId: string) => starters.reorder(starter.group, starter.id, targetId),
    };
    const byId = (id: string) => starters.global.find((item) => item.id === id) ?? starters.project.find((item) => item.id === id);

    const drop = (id: string, dx: number, dy: number) => {
      drag.set(null);
      const chip = byId(id);
      const from = boxes().get(id);
      if (!chip || !from) return;
      const x = from.x + from.width / 2 + dx;
      const y = from.y + from.height / 2 + dy;
      if (mobile && trashBox && contains(trashBox, x, y)) {
        starters.removeStarter(chip.group, chip.ref);
        return;
      }
      const group = chip.group === "project" ? starters.project : starters.global;
      const over = group.find((item) => {
        const box = boxes().get(item.id);
        return item.id !== id && !overflowed().has(item.id) && box !== undefined && contains(box, x, y);
      });
      if (over) starters.reorder(chip.group, id, over.id);
    };

    const chip = (item: ResolvedStarter, index: number, hideRemove: boolean, toggleShared?: () => void, remove?: () => void) => {
      let downAt = 0;
      let touchMoved = false;
      const pan = PanResponder.create({
        onStartShouldSetPanResponder: () => {
          downAt = Date.now();
          touchMoved = false;
          return false;
        },
        onMoveShouldSetPanResponder: (_event, gesture) => {
          if (overflowed().has(item.id)) return false;
          const distance = Math.hypot(gesture.dx, gesture.dy);
          if (!mobile) return distance >= 8;
          if (Date.now() - downAt < 200 && distance > 6) touchMoved = true;
          return !touchMoved && Date.now() - downAt >= 200 && distance > 0;
        },
        onPanResponderGrant: (_event, gesture) => drag.set({ id: item.id, dx: gesture.dx, dy: gesture.dy }),
        onPanResponderMove: (_event, gesture) => drag.set({ id: item.id, dx: gesture.dx, dy: gesture.dy }),
        onPanResponderRelease: (_event, gesture) => drop(item.id, gesture.dx, gesture.dy),
        onPanResponderTerminate: () => drag.set(null),
      });
      const offset = () => {
        const current = drag();
        return current?.id === item.id ? current : null;
      };
      const hidden = () => overflowed().has(item.id);
      return (
        <View
          {...pan.panHandlers}
          testID={part(`chip-${index}`)}
          onLayout={({ bounds }) => setBox(item.id, { x: bounds.origin.x, y: bounds.origin.y, width: bounds.size.width, height: bounds.size.height })}
          accessibilityElementsHidden={hidden() ? true : undefined}
          class={cx("group relative shrink-0 pb-0.5 max-[1025px]:pointer-coarse:pb-0", offset() && "z-10 opacity-60", hidden() && "pointer-events-none absolute opacity-0")}
          style={offset() ? { transform: [{ translateX: offset()?.dx ?? 0 }, { translateY: offset()?.dy ?? 0 }] } : undefined}
        >
          <TooltipView
            testID={part(`chip-${index}-run`)}
            role="button"
            focusable={!hidden()}
            disabled={hidden()}
            onPress={() => props.onSubmit(item)}
            tooltip={item.shared ? tip(t("chat.draftStarters.sharedTitle")) : undefined}
            class={CHIP_CLASS}
          >
            <Image src={iconSources.get(item.icon)} accessibilityElementsHidden class="size-4 shrink-0 tint-current" />
            <Text class="whitespace-nowrap">{item.label}</Text>
          </TooltipView>
          {toggleShared && !hideRemove ? (
            <TooltipView
              testID={part(`chip-${index}-share`)}
              role="button"
              accessibilityLabel={t(item.shared ? "chat.draftStarters.makePersonal" : "chat.draftStarters.share")}
              tooltip={tip(t(item.shared ? "chat.draftStarters.makePersonal" : "chat.draftStarters.share"))}
              onPress={toggleShared}
              class={cx(CORNER_CLASS, "-start-1.5")}
            >
              <Icon name={item.shared ? "user" : "team"} class="h-2.5 w-2.5" />
            </TooltipView>
          ) : null}
          {hideRemove || item.shared || !remove ? null : (
            <TooltipView
              testID={part(`chip-${index}-remove`)}
              role="button"
              accessibilityLabel={t("chat.draftStarters.remove")}
              tooltip={tip(t("chat.draftStarters.remove"))}
              onPress={remove}
              class={cx(CORNER_CLASS, "-end-1.5")}
            >
              <Icon name="close" class="h-2.5 w-2.5" />
            </TooltipView>
          )}
        </View>
      );
    };

    const addPicker = (
      <TooltipView
        onLayout={({ bounds }) => addWidth.set(bounds.size.width)}
        class="shrink-0 flex-row"
        tooltip={tip(t("chat.draftStarters.add"))}
      >
        <TooltipPressable
          testID={part("add")}
          role="button"
          focusable
          accessibilityLabel={t("chat.draftStarters.add")}
          onPress={() => {
            addOpen.set(true);
            starters.ensureLoaded();
          }}
          class={CHIP_CLASS}
        >
          <Icon name="add" class="size-4 shrink-0" />
        </TooltipPressable>
        <Dialog open={addOpen()} onOpenChange={(next) => {
          addOpen.set(next);
          if (next) starters.ensureLoaded();
        }}>
          <DialogContent
            testID={part("add-dialog")}
            sheet={mobile}
            accessibilityLabel={mobile ? t("chat.draftStarters.add") : undefined}
            class={cx("gap-0 overflow-hidden", mobile ? "p-4" : "max-w-sm p-0")}
          >
            <DialogHeader class="px-4 pb-2 pt-4 text-start">
              {mobile ? (
                <Text role="header" class="text-[16px] leading-[23px] font-semibold">{t("chat.draftStarters.add")}</Text>
              ) : <DialogTitle>{t("chat.draftStarters.add")}</DialogTitle>}
            </DialogHeader>
            <StarterPickerList
              pinnable={starters.pinnable}
              onPick={(item: PinnableItem) => {
                starters.addStarter(item);
                addOpen.set(false);
              }}
              overflow={overflow()}
              actions={{ ...actions, onRun: (starter: ResolvedStarter) => {
                addOpen.set(false);
                actions.onRun(starter);
              } }}
              className="max-h-[60vh] flex-col"
              maxHeight={Math.round(windowSize().height * 0.6)}
              mobile={mobile}
            />
          </DialogContent>
        </Dialog>
      </TooltipView>
    );

    const trash = (
      <View
        testID={part("trash")}
        onLayout={({ bounds }) => { trashBox = { x: bounds.origin.x, y: bounds.origin.y, width: bounds.size.width, height: bounds.size.height }; }}
        role="button"
        accessibilityLabel={t("chat.draftStarters.remove")}
        tooltip={tip(t("chat.draftStarters.remove"))}
        class="h-6 w-6 shrink-0 items-center justify-center rounded-full border border-interactive-border bg-surface-elevated text-muted-foreground"
      >
        <Icon name="delete-bin" class="h-3.5 w-3.5" />
      </View>
    );

    return (
      <View testID={props.testID} class="w-full min-w-0">
        <View class={cx("mx-auto w-full", props.class)}>
          <View
            testID={part("row")}
            onLayout={({ bounds }) => rowWidth.set(bounds.size.width)}
            class={cx("relative w-full flex-row items-center justify-center gap-1.5", mobile ? "flex-wrap" : "flex-nowrap")}
          >
            {starters.global.map((item, index) => chip(item, index, mobile, undefined, () => starters.removeStarter("global", item.ref)))}
            {starters.project.map((item, index) => chip(
              item,
              starters.global.length + index,
              mobile,
              () => (item.shared ? starters.unshareStarter(item.ref) : starters.shareStarter(item.ref)),
              () => starters.removeStarter("project", item.ref),
            ))}
            {() => (mobile && drag() ? trash : addPicker)}
          </View>
        </View>
      </View>
    );
  };
}
