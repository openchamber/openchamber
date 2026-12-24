import { cleanup, effect, keymap, PanResponder, platform, Scroll, signal, Text, View } from "nsh";
import type { ViewRef } from "nsh";

import type { ModelPickerRailSection } from "@/components/model-picker/useModelPickerSectionRail";

import { cx } from "./class-names";
import { Icon } from "./icon";
import { ProviderLogo } from "./provider-logo";

export type ModelPickerSectionRailProps = {
  sections: readonly ModelPickerRailSection[];
  activeSectionKey: string | null;
  ariaLabel: string;
  onJump: (sectionKey: string) => void;
  onReorderProvider?: (fromProviderId: string, toProviderId: string) => void;
  testID?: string;
};

type ProviderSection = ModelPickerRailSection & { providerId: string };
type Box = { y: number; height: number };
type Drag = { id: string; dy: number };

const RAIL_GAP = 4;
const touch = platform.idiom === "phone" || platform.idiom === "pad";

const computeRailSubLabels = (sections: readonly ModelPickerRailSection[]): Map<string, string> => {
  const map = new Map<string, string>();
  const byFirstWord = new Map<string, Array<{ sectionKey: string; tokens: string[] }>>();
  for (const section of sections) {
    if (!section.providerId) continue;
    const tokens = section.label.replace(/[()]/g, " ").trim().split(/[\s\-_/]+/).filter(Boolean);
    const first = (tokens[0] ?? section.providerId).toLowerCase();
    const bucket = byFirstWord.get(first);
    if (bucket) bucket.push({ sectionKey: section.sectionKey, tokens });
    else byFirstWord.set(first, [{ sectionKey: section.sectionKey, tokens }]);
  }
  for (const bucket of byFirstWord.values()) {
    if (bucket.length < 2) continue;
    const candidates = bucket.map((item) => {
      const uniqueToken = item.tokens.slice(1).find((token, idx) => (
        bucket.some((other) => other !== item && other.tokens[idx + 1]?.toLowerCase() !== token.toLowerCase())
      ));
      const raw = uniqueToken ?? item.tokens[item.tokens.length - 1] ?? "";
      return { sectionKey: item.sectionKey, raw };
    });
    const used = new Map<string, number>();
    for (const candidate of candidates) {
      const key = candidate.raw.slice(0, 4).toLowerCase();
      used.set(key, (used.get(key) ?? 0) + 1);
    }
    for (const candidate of candidates) {
      const short = candidate.raw.slice(0, 4);
      const label = (used.get(short.toLowerCase()) ?? 0) > 1 ? candidate.raw.slice(-4) : short;
      if (label) map.set(candidate.sectionKey, label);
    }
  }
  return map;
};

function RailButtonGlyph(props: { section: ModelPickerRailSection; isActive: boolean; subLabel?: string }) {
  return () => (
    <>
      {props.section.sectionKey === "favorites" ? (
        <Icon name="star-fill" class="size-4" />
      ) : props.section.sectionKey === "recent" ? (
        <Icon name="time" class="size-4" />
      ) : props.section.providerId ? (
        <ProviderLogo
          providerId={props.section.providerId}
          alt=""
          class={cx("size-4 transition-opacity", props.isActive ? "opacity-100" : "opacity-70 group-hover:opacity-100")}
        />
      ) : null}
      {props.subLabel ? (
        <Text class="max-w-full truncate px-0.5 text-[8.5px] leading-none font-medium tracking-tight">{props.subLabel}</Text>
      ) : null}
    </>
  );
}

function focusedButtonKeys(press: () => void) {
  let remove: (() => void) | undefined;
  const release = () => {
    remove?.();
    remove = undefined;
  };
  const take = () => {
    release();
    remove = keymap.bind({ enter: press, space: press }, { forFocus: true, overFocused: true });
  };
  cleanup(release);
  return {
    onFocus: () => {
      take();
      queueMicrotask(() => {
        if (remove) take();
      });
    },
    onBlur: release,
  };
}

const buttonTone = (selected: boolean) => selected
  ? "bg-interactive-selection focus-visible:bg-interactive-selection-focus text-interactive-selection-foreground"
  : "text-muted-foreground hover:bg-interactive-hover/50 hover:text-foreground focus-visible:bg-interactive-hover";

export function ModelPickerSectionRail(props: ModelPickerSectionRailProps) {
  const drag = signal<Drag | null>(null);
  const boxes = signal(new Map<string, Box>());
  const groupHeight = signal(0);
  const nodes = new Map<string, ViewRef>();
  let lastScrolledActive: string | null = null;
  let suppressClick = false;

  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const pinnedSections = () => props.sections.filter((section) => !section.providerId);
  const providerSections = () => props.sections.filter((section): section is ProviderSection => Boolean(section.providerId));
  const subLabels = () => computeRailSubLabels(props.sections);
  const canReorder = () => Boolean(props.onReorderProvider) && providerSections().length > 1;

  effect(() => {
    const key = props.activeSectionKey;
    if (!key || key === lastScrolledActive) return;
    queueMicrotask(() => {
      const node = nodes.get(key);
      if (!node || props.activeSectionKey !== key || lastScrolledActive === key) return;
      lastScrolledActive = key;
      node.reveal({ vertical: "nearest", animated: false });
    });
  });

  const closestProvider = (id: string, dy: number) => {
    const measured = boxes();
    const source = measured.get(id);
    if (!source) return id;
    const center = source.y + source.height / 2 + dy;
    let closest = id;
    let distance = Math.abs(dy);
    for (const section of providerSections()) {
      const box = measured.get(section.providerId);
      if (!box) continue;
      const next = Math.abs(center - box.y - box.height / 2);
      if (next < distance) {
        distance = next;
        closest = section.providerId;
      }
    }
    return closest;
  };

  const clampOffset = (id: string, dy: number) => {
    const box = boxes().get(id);
    if (!box || !groupHeight()) return dy;
    return Math.min(Math.max(dy, -box.y), groupHeight() - box.y - box.height);
  };

  const shiftOf = (providerId: string) => {
    const moving = drag();
    if (!moving || moving.id === providerId) return 0;
    const ids = providerSections().map((section) => section.providerId);
    const from = ids.indexOf(moving.id);
    const to = ids.indexOf(closestProvider(moving.id, moving.dy));
    const index = ids.indexOf(providerId);
    const step = (boxes().get(moving.id)?.height ?? 0) + RAIL_GAP;
    if (from < to && index > from && index <= to) return -step;
    if (from > to && index >= to && index < from) return step;
    return 0;
  };

  const finishDrag = (id: string, commit: boolean) => {
    const moved = drag();
    drag.set(null);
    suppressClick = true;
    setTimeout(() => { suppressClick = false; }, 0);
    if (!commit || !moved || moved.id !== id || !props.onReorderProvider) return;
    const over = closestProvider(id, moved.dy);
    if (over !== id) props.onReorderProvider(id, over);
  };

  function PinnedButton(buttonProps: { section: ModelPickerRailSection }) {
    const key = () => buttonProps.section.sectionKey;
    const isActive = () => props.activeSectionKey === key();
    const jump = () => props.onJump(key());
    const keys = focusedButtonKeys(jump);
    return () => (
      <View
        ref={(node) => { if (node) nodes.set(key(), node); else nodes.delete(key()); }}
        testID={part(key())}
        role="button"
        accessibilityLabel={buttonProps.section.label}
        accessibilityState={{ current: isActive() || undefined }}
        tooltip={buttonProps.section.label}
        onPress={jump}
        onFocus={keys.onFocus}
        onBlur={keys.onBlur}
        class={cx(
          "group h-8 w-8 shrink-0 flex-col items-center justify-center rounded-md cursor-pointer select-none transition-colors",
          buttonTone(isActive()),
        )}
      >
        <RailButtonGlyph section={buttonProps.section} isActive={isActive()} />
      </View>
    );
  }

  function ProviderButton(buttonProps: { section: ProviderSection }) {
    const key = () => buttonProps.section.sectionKey;
    const providerId = () => buttonProps.section.providerId;
    const isActive = () => props.activeSectionKey === key();
    const isDragging = () => drag()?.id === providerId();
    const subLabel = () => subLabels().get(key());
    const jump = () => {
      if (!suppressClick) props.onJump(key());
    };
    const keys = focusedButtonKeys(jump);
    let downAt = 0;
    let touchMoved = false;
    let activationDy = 0;
    const displacement = (dy: number) => clampOffset(providerId(), activationDy + dy);

    const pan = PanResponder.create({
      onMoveShouldSetPanResponder: (_event, gesture) => {
        const distance = Math.hypot(gesture.dx, gesture.dy);
        activationDy = gesture.dy;
        if (!touch) return distance >= 8;
        if (Date.now() - downAt < 200 && distance > 6) touchMoved = true;
        return !touchMoved && Date.now() - downAt >= 200 && distance > 0;
      },
      onPanResponderGrant: (_event, gesture) => drag.set({ id: providerId(), dy: displacement(gesture.dy) }),
      onPanResponderMove: (_event, gesture) => drag.set({ id: providerId(), dy: displacement(gesture.dy) }),
      onPanResponderRelease: () => finishDrag(providerId(), true),
      onPanResponderTerminate: () => finishDrag(providerId(), false),
    });

    return () => {
      const dragging = isDragging();
      const offset = dragging ? drag()?.dy ?? 0 : shiftOf(providerId());
      return (
        <View
          class={cx("shrink-0", dragging && "z-10")}
          style={{ transform: offset ? [{ translateY: offset }] : undefined }}
          onLayout={({ bounds }) => {
            const { y } = bounds.origin;
            const { height } = bounds.size;
            const current = boxes().get(providerId());
            if (current?.y !== y || current.height !== height) boxes.set(new Map(boxes()).set(providerId(), { y, height }));
          }}
          {...(canReorder() ? pan.panHandlers : {})}
          onTouchStart={() => {
            downAt = Date.now();
            touchMoved = false;
          }}
        >
          <View
            ref={(node) => { if (node) nodes.set(key(), node); else nodes.delete(key()); }}
            testID={part(key())}
            role="button"
            accessibilityLabel={buttonProps.section.label}
            accessibilityState={{ current: isActive() || undefined }}
            tooltip={buttonProps.section.label}
            onPress={jump}
            onFocus={keys.onFocus}
            onBlur={keys.onBlur}
            class={cx(
              "group relative w-8 shrink-0 flex-col items-center justify-center rounded-md cursor-pointer select-none transition-colors",
              subLabel() ? "h-9 gap-0.5" : "h-8",
              buttonTone(isActive()),
              dragging && "bg-interactive-selection text-interactive-selection-foreground opacity-85 cursor-grabbing",
            )}
          >
            <RailButtonGlyph section={buttonProps.section} isActive={isActive() || dragging} subLabel={subLabel()} />
          </View>
        </View>
      );
    };
  }

  const providerButtons = () => (
    <Each of={providerSections()} key={(section) => section.sectionKey}>
      {(section) => <ProviderButton section={section()} />}
    </Each>
  );

  return () => (
    <Scroll
      testID={props.testID}
      role="navigation"
      accessibilityLabel={props.ariaLabel}
      scrollbar={false}
      class="w-11 shrink-0 border-e border-edge-muted select-none"
      contentClass="flex-col items-center gap-1 px-1 py-2"
    >
      <Each of={pinnedSections()} key={(section) => section.sectionKey}>
        {(section) => <PinnedButton section={section()} />}
      </Each>
      {pinnedSections().length > 0 && providerSections().length > 0 ? (
        <View testID={part("separator")} class="my-0.5 h-px w-5 shrink-0 bg-edge-muted" accessibilityElementsHidden />
      ) : null}
      {canReorder() ? (
        <View
          testID={part("providers")}
          class="flex-col items-center gap-1"
          onLayout={({ bounds }) => groupHeight.set(bounds.size.height)}
        >
          {providerButtons()}
        </View>
      ) : providerButtons()}
    </Scroll>
  );
}
