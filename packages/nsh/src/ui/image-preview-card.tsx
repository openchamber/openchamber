import { announce, cleanup, computed, effect, Image, keymap, PanResponder, platform, reduceMotion, safeAreaInsets, signal, Text, untracked, View } from "nsh";
import type { GestureResponderEvent, PinchEvent, PressEvent, WheelEvent } from "nsh";
import { Dialog as BaseDialog } from "nsh/base";
import { getCardLayout, stripHeight, titleRowFitsScaleControls } from "@/components/chat/message/imagePreviewLayout";
import { exceedsPreviewLimits, imageLoader, type GalleryItem } from "@/components/chat/message/imagePreviewSource";
import {
  clampOffset,
  clampScale,
  classifyDrag,
  doubleTapView,
  fitScale,
  frameCenterPoint,
  isAtFit,
  reanchorView,
  releaseDrag,
  resistScale,
  resizeView,
  stepIndex,
  stepScale,
  zoomAround,
  zoomRange,
  type ImageView,
  type Insets,
  type Point,
  type Rect,
  type Size,
} from "@/components/chat/message/imageViewerMath";
import type { ToolPopupContent } from "@/components/chat/message/types";
import { registerBackLayer } from "@/lib/mobileBackLayers";
import { springEase } from "@/lib/motion/springs";
import { pictureDisplayName, savedPictureName } from "@/lib/pictureActions";
import { getEffectiveShortcutCombo } from "@/lib/shortcuts";
import { claimZoomCommands, type ZoomCommand } from "@/lib/zoomCommands";
import { useUIStore } from "@/stores/useUIStore";

import { registerCloseTab } from "../host/close-tab-place";
import { canSaveImages, saveImageFile } from "../host/save-image";
import { direction, t } from "../lib/i18n";
import { shortcutKeystroke } from "../ported/components/chat/column/useChatSearch";
import { select } from "../state/bind";
import { ToolbarTooltipButton, TooltipLabelWithShortcut } from "./action-toolbar/action-toolbar";
import { Button } from "./button";
import { Checkerboard } from "./checkerboard";
import { cx } from "./class-names";
import { ContentLoadingState, ContentState } from "./content-state";
import { DIALOG_BACKDROP } from "./dialog/dialog";
import { holdDialogOpen } from "./dialog/open-dialogs";
import { Icon } from "./icon";
import { ImagePreviewStrip, type StripFocus } from "./image-preview-strip";
import { createPictureBytes, drawsFromBytes } from "./picture-bytes";
import { toast } from "./toast";
import { Tooltip, TooltipContent } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";
import { typography } from "./typography";

const DEFAULT_HEADER_HEIGHT = 32;
const CHECKER_SQUARE = 12;
const STRIP_SPACE = stripHeight("card") + 16;
const ARROW_REACH = 60;
const KEY_PAN_SHARE = 0.15;
const DRAG_SLOP = 6;
const WHEEL_QUIET_MS = 160;
const WHEEL_LINE_PIXELS = 16;
const WHEEL_MAX_ZOOM_DELTA = 30;
const PRESS_AFTER_DRAG_MS = 80;
const SETTLE_MS = 320;
const PHONE_WIDTH_GAIN = 0.86 / 0.75;
const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

const settleEase = springEase({ duration: 0.32, bounce: 0 });
const percentLabel = (scale: number) => `${Math.round(scale * 100)}%`;

export type ImagePreviewCardProps = {
  popup: ToolPopupContent;
  onOpenChange: (open: boolean) => void;
  onOpenChangeComplete?: (open: boolean) => void;
  downloadImage?: (item: GalleryItem) => (() => Promise<void>) | null;
  isMobile: boolean;
  testID?: string;
};

const galleryOf = (image: ToolPopupContent["image"]): GalleryItem[] => {
  if (!image) return [];
  const listed = Array.isArray(image.gallery) ? image.gallery.filter((item) => Boolean(item?.url)) : [];
  if (listed.length > 0) return listed;
  return [{ url: image.url, blob: image.blob, mimeType: image.mimeType, filename: image.filename, size: image.size, load: image.load }];
};

const openedIndex = (image: NonNullable<ToolPopupContent["image"]>, items: readonly GalleryItem[]): number => {
  if (image.index !== undefined && image.index >= 0 && image.index < items.length) return image.index;
  return Math.max(0, items.findIndex((item) => item.url === image.url));
};

const saveLoaded = (item: GalleryItem) => {
  const load = canSaveImages ? imageLoader(item) : null;
  if (!load) return null;
  return async () => {
    const blob = await load();
    await saveImageFile(savedPictureName(item.filename, blob.type || item.mimeType || ""), blob);
  };
};
export function ImagePreviewCard(props: ImagePreviewCardProps) {
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const open = computed(() => props.popup.open);
  const image = computed(() => props.popup.image);
  const items = computed(() => galleryOf(image()));
  const chosen = signal(0);
  const index = () => Math.min(chosen(), Math.max(0, items().length - 1));
  const current = computed(() => items()[index()]);
  const count = () => items().length;
  const multiple = computed(() => count() > 1);
  const labelOf = (at: number) => pictureDisplayName(items()[at]?.filename) ?? t("chat.imageViewer.untitled", { number: at + 1 });
  const title = () => labelOf(index());

  const sizes = signal<ReadonlyMap<string, Size>>(new Map());
  const attempt = signal(0);
  const loadKey = () => `${current()?.url ?? ""}:${attempt()}`;
  const failedKey = signal<string | null>(null);
  const tooLargeKey = signal<string | null>(null);
  const bytes = createPictureBytes(() => {
    const item = open() ? current() : undefined;
    return item ? [item] : [];
  });
  const failed = () => failedKey() === loadKey() || bytes.failed(current()?.url);
  const tooLarge = () => tooLargeKey() === loadKey() || exceedsPreviewLimits(current()?.blob);
  const natural = computed(() => sizes().get(current()?.url ?? "") ?? null);
  const view = signal<ImageView | null>(null);
  const live = signal<ImageView | null>(null);
  const pageShift = signal(0);
  const dragging = signal(false);

  const safe = safeAreaInsets();
  const room = signal<Size | null>(null);
  const header = signal(DEFAULT_HEADER_HEIGHT);
  const area = computed((): Size | null => {
    const size = room();
    if (!size) return null;
    return { width: size.width, height: Math.max(1, size.height - safe().top - safe().bottom - (multiple() ? STRIP_SPACE : 0)) };
  });
  const layoutIn = (size: Size, zoomed: boolean) => getCardLayout(
    natural(),
    { width: size.width * (props.isMobile ? PHONE_WIDTH_GAIN : 1), height: size.height },
    { header: header(), strip: 0, safeTop: 0, safeBottom: 0 },
    zoomed && natural() !== null,
  );
  const isZoomed = () => view() !== null || live() !== null;
  const layout = computed(() => {
    const size = area();
    return size ? layoutIn(size, isZoomed()) : null;
  });
  const insetsFor = (size: Size, frame: Size): Insets => {
    const reach = multiple() ? Math.max(0, ARROW_REACH - (size.width - frame.width) / 2) : 0;
    return reach ? { ...NO_INSETS, left: reach, right: reach } : NO_INSETS;
  };
  const rectIn = (size: Size, zoomed: boolean): Rect => {
    const { frame, top } = layoutIn(size, zoomed);
    return { left: (size.width - frame.width) / 2, top: safe().top + top + header(), width: frame.width, height: frame.height };
  };
  const fit = () => {
    const size = natural();
    const placed = layout();
    return size && placed ? fitScale(size, placed.frame) : 1;
  };
  const shown = (): ImageView => live() ?? view() ?? { scale: fit(), x: pageShift(), y: 0 };
  const zoomSpace = () => {
    const size = area();
    const picture = natural();
    if (!size || !picture) return null;
    const rect = rectIn(size, true);
    const frame = { width: rect.width, height: rect.height };
    const scale = fitScale(picture, frame);
    return { size, picture, rect, frame, fit: scale, range: zoomRange(scale), insets: insetsFor(size, frame) };
  };
  type Space = NonNullable<ReturnType<typeof zoomSpace>>;
  const fittedView = (space: Space): ImageView => {
    const rect = rectIn(space.size, false);
    return reanchorView({ scale: fitScale(space.picture, rect), x: 0, y: 0 }, rect, space.rect);
  };

  let settling: ReturnType<typeof setTimeout> | undefined;
  let wheelEnd: ReturnType<typeof setTimeout> | undefined;
  let pinch: { base: ImageView; focal: Point; distance: number } | null = null;
  let drag: { kind: "pan"; base: ImageView; from: Point } | { kind: "page"; from: Point } | null = null;
  let draggedAt = 0;
  let pressedAt: Point | null = null;

  const stopSettling = () => {
    clearTimeout(settling);
    settling = undefined;
  };
  const settle = (step: (progress: number) => void, finish: () => void) => {
    stopSettling();
    if (reduceMotion()) return finish();
    const start = performance.now();
    const tick = () => {
      const progress = (performance.now() - start) / SETTLE_MS;
      if (progress >= 1) {
        settling = undefined;
        finish();
        return;
      }
      step(settleEase(progress));
      settling = setTimeout(tick, 16);
    };
    tick();
  };
  const reset = () => {
    stopSettling();
    clearTimeout(wheelEnd);
    pinch = null;
    drag = null;
    dragging.set(false);
    pageShift.set(0);
    live.set(null);
    view.set(null);
  };
  cleanup(() => {
    stopSettling();
    clearTimeout(wheelEnd);
  });

  effect(() => {
    if (!open()) return;
    const source = image();
    if (!source) return;
    untracked(() => {
      reset();
      failedKey.set(null);
      chosen.set(openedIndex(source, galleryOf(source)));
    });
  });

  let lastArea: Size | null = null;
  effect(() => {
    const to = area();
    untracked(() => {
      const from = lastArea;
      lastArea = to;
      const resting = view();
      const picture = natural();
      if (!from || !to || !resting || !picture) return;
      const before = layoutIn(from, true).frame;
      const after = layoutIn(to, true).frame;
      const resized = resizeView(resting, picture, before, after, insetsFor(to, after));
      live.set(null);
      view.set(isAtFit(resized.scale, fitScale(picture, after)) ? null : resized);
    });
  });

  const beginZoom = (): { space: Space; from: ImageView } | null => {
    const space = zoomSpace();
    if (!space) return null;
    stopSettling();
    pageShift.set(0);
    const from = live() ?? view() ?? fittedView(space);
    live.set(from);
    return { space, from };
  };
  const show = (space: Space, next: ImageView) => live.set(clampOffset(next, space.picture, space.frame, space.insets));
  const settleToFit = (animate: boolean) => {
    const space = zoomSpace();
    const from = live();
    if (!animate || !space || !from) return reset();
    const to = fittedView(space);
    settle((progress) => live.set({
      scale: from.scale + (to.scale - from.scale) * progress,
      x: from.x + (to.x - from.x) * progress,
      y: from.y + (to.y - from.y) * progress,
    }), reset);
  };
  const commit = (space: Space, next: ImageView) => {
    const small = fitScale(space.picture, rectIn(space.size, false));
    if (isAtFit(next.scale, Math.max(space.fit, small))) return reset();
    view.set(clampOffset(next, space.picture, space.frame, space.insets));
    live.set(null);
  };
  const commitLive = () => {
    const space = zoomSpace();
    const held = live();
    if (space && held) commit(space, held);
  };
  const zoomTo = (scale: number) => {
    const begun = beginZoom();
    if (!begun) return;
    commit(begun.space, zoomAround(begun.from, clampScale(scale, begun.space.range), { x: 0, y: 0 }));
  };
  const zoomStep = (step: 1 | -1) => {
    const space = zoomSpace();
    if (space) zoomTo(stepScale(shown().scale, step, space.range));
  };
  const runZoomCommand = (command: ZoomCommand) => untracked(() => {
    if (!natural()) return;
    if (command === "zoom-reset") reset();
    else zoomStep(command === "zoom-in" ? 1 : -1);
  });

  const stepTo = (delta: number) => untracked(() => {
    const next = stepIndex(index(), delta, count());
    if (next === null) return;
    reset();
    chosen.set(next);
  });
  const close = () => props.onOpenChange(false);
  const stepBack = () => untracked(() => {
    if (!isZoomed()) return false;
    reset();
    return true;
  });
  const back = () => {
    if (!stepBack()) close();
  };

  effect(() => (open() ? holdDialogOpen() : undefined));
  effect(() => (open() ? registerCloseTab(close, 2) : undefined));
  effect(() => (open() ? registerBackLayer(back, close) : undefined));
  effect(() => (open() ? claimZoomCommands(runZoomCommand) : undefined));

  const overrides = select(useUIStore, (state) => state.shortcutOverrides);
  const keystroke = (id: "zoom_in" | "zoom_out" | "zoom_reset") => shortcutKeystroke(getEffectiveShortcutCombo(id, overrides()));
  const shortcutLabel = (id: "zoom_in" | "zoom_out" | "zoom_reset") => {
    const keys = keystroke(id);
    return keys ? keymap.label(keys) : undefined;
  };
  effect(() => {
    if (!open() || platform.os !== "web") return;
    const commands = [["zoom_in", "zoom-in"], ["zoom_out", "zoom-out"], ["zoom_reset", "zoom-reset"]] as const;
    const unbind = commands.flatMap(([id, command]) => {
      const keys = keystroke(id);
      return keys ? [keymap.bind(keys, () => runZoomCommand(command), { when: "always", repeat: true })] : [];
    });
    return () => unbind.forEach((remove) => remove());
  });

  const stripFocused = signal(false);
  let strip: StripFocus | undefined;
  const pan = (x: number, y: number) => untracked(() => {
    const space = zoomSpace();
    const resting = live() ?? view();
    if (!space || !resting) return;
    stopSettling();
    commit(space, { ...resting, x: resting.x + x * space.frame.width * KEY_PAN_SHARE, y: resting.y + y * space.frame.height * KEY_PAN_SHARE });
  });
  const sideways = (toward: 1 | -1) => untracked(() => {
    const forward = (toward === 1) !== (direction() === "rtl");
    if (stripFocused()) strip?.move(forward ? "next" : "previous");
    else if (isZoomed()) pan(-toward, 0);
    else stepTo(forward ? 1 : -1);
  });
  effect(() => {
    if (!open()) return;
    return keymap.bind({ left: () => sideways(-1), right: () => sideways(1) }, { when: "always", repeat: true });
  });
  effect(() => {
    if (!open() || !isZoomed()) return;
    return keymap.bind({ up: () => pan(0, 1), down: () => pan(0, -1) }, { when: "always", repeat: true });
  });
  effect(() => {
    if (!open() || !stripFocused()) return;
    return keymap.bind({ home: () => strip?.move("first"), end: () => strip?.move("last") }, { when: "always" });
  });

  const focalOf = (space: Space, at: Point): Point => frameCenterPoint(at, space.rect);

  const onWheel = (event: WheelEvent) => untracked(() => {
    const factor = event.deltaMode === "lines" ? WHEEL_LINE_PIXELS : 1;
    const zooming = event.modifiers.control || event.modifiers.platform;
    if (!zooming && !isZoomed()) return;
    const begun = beginZoom();
    if (!begun) return;
    const { space, from } = begun;
    if (zooming) {
      const delta = Math.max(-WHEEL_MAX_ZOOM_DELTA, Math.min(WHEEL_MAX_ZOOM_DELTA, event.delta.y * factor));
      show(space, zoomAround(from, clampScale(from.scale * Math.exp(-delta / 100), space.range), focalOf(space, event.pagePosition)));
    } else {
      show(space, { ...from, x: from.x - event.delta.x * factor, y: from.y - event.delta.y * factor });
    }
    clearTimeout(wheelEnd);
    wheelEnd = setTimeout(() => untracked(commitLive), WHEEL_QUIET_MS);
  });

  const movePinch = (space: Space, base: ImageView, ratio: number, from: Point, to: Point) => {
    const scale = resistScale(base.scale * ratio, space.range);
    const moved = zoomAround(base, scale, from);
    const next = { scale, x: moved.x + to.x - from.x, y: moved.y + to.y - from.y };
    if (scale >= space.fit) show(space, next);
    else live.set(next);
  };
  const endPinch = () => {
    pinch = null;
    const space = zoomSpace();
    const held = live();
    if (!space || !held) return;
    if (isAtFit(held.scale, space.fit)) settleToFit(true);
    else commit(space, held);
  };
  let trackpad: { base: ImageView; focal: Point; ratio: number } | null = null;
  const onPinch = (event: PinchEvent) => untracked(() => {
    if (event.phase === "start" || !trackpad) {
      const begun = beginZoom();
      if (!begun) return;
      trackpad = { base: begun.from, focal: focalOf(begun.space, event.pagePosition), ratio: 1 };
    }
    const space = zoomSpace();
    if (!space) return;
    trackpad.ratio *= 1 + event.delta;
    movePinch(space, trackpad.base, trackpad.ratio, trackpad.focal, focalOf(space, event.pagePosition));
    if (event.phase !== "end") return;
    trackpad = null;
    endPinch();
  });

  const fingers = (event: GestureResponderEvent) => {
    const [first, second] = event.touches;
    if (!first || !second) return null;
    return {
      distance: Math.max(1, Math.hypot(first.pageX - second.pageX, first.pageY - second.pageY)),
      middle: { x: (first.pageX + second.pageX) / 2, y: (first.pageY + second.pageY) / 2 },
    };
  };
  const endDrag = (event: GestureResponderEvent, velocity: Point | null) => untracked(() => {
    draggedAt = performance.now();
    dragging.set(false);
    if (pinch) return endPinch();
    const held = drag;
    drag = null;
    if (held?.kind === "pan") return commitLive();
    const frame = layout()?.frame;
    if (held?.kind !== "page" || !frame) return;
    const rtl = direction() === "rtl";
    const can = { previous: index() > 0, next: index() < count() - 1 };
    const delta = { x: event.pageX - held.from.x, y: event.pageY - held.from.y };
    const outcome = velocity ? releaseDrag("page", delta, velocity, frame, rtl ? { previous: can.next, next: can.previous } : can) : "return";
    if (outcome === "next" || outcome === "previous") return stepTo((outcome === "next") !== rtl ? 1 : -1);
    const from = pageShift();
    settle((progress) => pageShift.set(from * (1 - progress)), () => pageShift.set(0));
  });
  const responder = PanResponder.create({
    onStartShouldSetPanResponder: (event) => {
      pressedAt = { x: event.pageX, y: event.pageY };
      return false;
    },
    onMoveShouldSetPanResponder: (event, gesture) => untracked(() => {
      if (!natural()) return false;
      if (event.touches.length > 1) return true;
      if (Math.hypot(gesture.dx, gesture.dy) < DRAG_SLOP) return false;
      return isZoomed() || (event.pointerType !== "mouse" && multiple());
    }),
    onPanResponderGrant: (event, gesture) => untracked(() => {
      if (event.touches.length > 1) return;
      const from = pressedAt ?? { x: event.pageX - gesture.dx, y: event.pageY - gesture.dy };
      if (!isZoomed()) {
        drag = { kind: "page", from };
        return;
      }
      const begun = beginZoom();
      if (!begun) return;
      drag = { kind: "pan", base: begun.from, from };
      dragging.set(true);
    }),
    onPanResponderMove: (event) => untracked(() => {
      const two = fingers(event);
      if (two) {
        if (!pinch) {
          drag = null;
          dragging.set(false);
          const begun = beginZoom();
          if (!begun) return;
          pinch = { base: begun.from, focal: focalOf(begun.space, two.middle), distance: two.distance };
        }
        const space = zoomSpace();
        if (space) movePinch(space, pinch.base, two.distance / pinch.distance, pinch.focal, focalOf(space, two.middle));
        return;
      }
      if (pinch || !drag) return;
      const delta = { x: event.pageX - drag.from.x, y: event.pageY - drag.from.y };
      if (drag.kind === "page") {
        if (classifyDrag(delta.x, delta.y, true) !== "dismiss") pageShift.set(delta.x);
        return;
      }
      const space = zoomSpace();
      if (space) show(space, { ...drag.base, x: drag.base.x + delta.x, y: drag.base.y + delta.y });
    }),
    onPanResponderRelease: (event, gesture) => endDrag(event, { x: gesture.vx / 1000, y: gesture.vy / 1000 }),
    onPanResponderTerminate: (event) => endDrag(event, null),
  });

  const onPress = (event: PressEvent) => untracked(() => {
    if (event.clickCount === 0 || performance.now() - draggedAt < PRESS_AFTER_DRAG_MS) return;
    const size = area();
    const placed = layout();
    if (!size || !placed) return;
    const at = event.pagePosition;
    const frame = rectIn(size, isZoomed());
    const titleLeft = (size.width - placed.columnWidth) / 2;
    const inFrame = at.x >= frame.left && at.x < frame.left + frame.width && at.y >= frame.top && at.y < frame.top + frame.height;
    const inTitle = at.x >= titleLeft && at.x < titleLeft + placed.columnWidth && at.y >= frame.top - header() && at.y < frame.top;
    if (!inFrame && !inTitle) return close();
    if (event.clickCount !== 2 || !natural()) return;
    if (isZoomed()) return reset();
    const begun = beginZoom();
    if (!begun) return;
    const { space, from } = begun;
    commit(space, doubleTapView(from, space.picture, space.frame, focalOf(space, at), space.insets));
  });

  const download = computed(() => {
    const item = current();
    if (!item) return null;
    return props.downloadImage ? props.downloadImage(item) : saveLoaded(item);
  });
  const save = () => {
    void download()?.().catch(() => toast.error(t("chat.image.downloadFailed")));
  };
  const retry = () => {
    failedKey.set(null);
    attempt.update((value) => value + 1);
    const item = current();
    if (item && drawsFromBytes(item)) bytes.retry(item);
  };

  const showsScaleControls = () => {
    const placed = layout();
    return !placed || titleRowFitsScaleControls(placed.columnWidth, download() ? 1 : 0);
  };
  const largest = () => {
    const space = zoomSpace();
    return space !== null && shown().scale >= space.range.max;
  };
  const announcement = () => {
    if (failed()) return t("common.image.loadFailed");
    if (tooLarge()) return t("chat.imageViewer.tooLarge");
    const resting = view();
    if (resting) return t("chat.imageViewer.zoomLevel", { percent: percentLabel(resting.scale) });
    return t("chat.imageViewer.position", { name: title(), position: index() + 1, count: count() });
  };

  const announced = computed(() => (open() ? announcement() : null));
  effect(() => {
    const message = announced();
    if (message) announce(message);
  });

  const pictureStyle = () => {
    const frame = layout()?.frame ?? { width: 0, height: 0 };
    const size = natural();
    if (!size) return { left: 0, top: 0, width: frame.width, height: frame.height };
    const { x, y, scale } = shown();
    return {
      left: (frame.width - size.width) / 2,
      top: (frame.height - size.height) / 2,
      width: size.width,
      height: size.height,
      transform: [{ translateX: x }, { translateY: y }, { scale }],
    };
  };
  const picture = () => {
    const item = current();
    const key = loadKey();
    const src = item && drawsFromBytes(item) ? bytes.src(item.url) : item?.url;
    if (!item || !src) return null;
    return untracked(() => (
      <Image
        testID={part("image")}
        src={src}
        role="image"
        accessibilityLabel={title()}
        class={cx("h-full w-full", !natural() && "opacity-0")}
        style={{ objectFit: natural() ? "fill" : "contain" }}
        onLoad={({ size }) => {
          if (size.width <= 0 || size.height <= 0) return;
          if (exceedsPreviewLimits(undefined, size)) tooLargeKey.set(key);
          else sizes.update((known) => new Map(known).set(item.url, { width: size.width, height: size.height }));
        }}
        onError={() => failedKey.set(key)}
      />
    ));
  };

  const arrow = (side: "previous" | "next") => {
    const label = () => t(side === "previous" ? "chat.toolOutputDialog.image.previousAria" : "chat.toolOutputDialog.image.nextAria");
    const ended = () => (side === "previous" ? index() === 0 : index() === count() - 1);
    return (
      <Tooltip side="top" sideOffset={6} content={<Text>{label()}</Text>} triggerClass={cx("absolute top-1/2 -mt-5 z-10", side === "previous" ? "start-3" : "end-3")}>
        <TooltipPressable
          testID={part(side)}
          role="button"
          accessibilityLabel={label()}
          disabled={ended()}
          onPress={() => stepTo(side === "previous" ? -1 : 1)}
          class={cx(
            "h-10 w-10 items-center justify-center rounded-full bg-surface-elevated/90 text-surface-elevated-foreground focus-visible:ring-2 focus-visible:ring-ring",
            ended() ? "opacity-40" : "hover:bg-surface-elevated",
          )}
        >
          <Icon name={side === "previous" ? "arrow-left-s" : "arrow-right-s"} class="h-6 w-6" />
        </TooltipPressable>
      </Tooltip>
    );
  };

  return (
    <BaseDialog
      open={open()}
      animation="fade"
      accessibilityLabel={title()}
      closeOnEscape={false}
      closeOnBackdropPress={false}
      onCancel={back}
      onOpenChange={({ open }) => props.onOpenChange(open)}
      onClose={() => props.onOpenChangeComplete?.(false)}
      onOpen={() => props.onOpenChangeComplete?.(true)}
      backdropClass={DIALOG_BACKDROP}
      class="flex-1"
    >
      <View testID={props.testID} class="absolute inset-0" onLayout={({ bounds }) => room.set({ width: bounds.size.width, height: bounds.size.height })}>
        <View
          testID={part("stage")}
          role="none"
          focusable={false}
          class="absolute inset-0"
          onWheel={onWheel}
          onPinch={onPinch}
          onPress={onPress}
          {...responder.panHandlers}
        >
          <View class="absolute inset-x-0" style={{ top: safe().top, height: area()?.height ?? 0 }}>
            <If when={multiple()}>
              {arrow("previous")}
              {arrow("next")}
            </If>
            <If when={layout() !== null}>
              <View
                class="absolute flex-col"
                style={{ left: Math.round(((area()?.width ?? 0) - (layout()?.columnWidth ?? 0)) / 2), top: layout()?.top ?? 0, width: layout()?.columnWidth ?? 0 }}
              >
                <View class="flex-row items-center justify-between gap-2 pb-2" onLayout={({ bounds }) => header.set(bounds.size.height)}>
                  <View class="min-w-0 flex-1" tooltip={<TooltipContent sideOffset={8}>{title()}</TooltipContent>}>
                    <Text testID={part("title")} class={`w-full truncate ${typography("ui-header")} font-semibold text-foreground`} style={{ writingDirection: "auto", textAlign: "auto" }}>
                      {title()}
                    </Text>
                  </View>
                  <View class="shrink-0 flex-row items-center gap-0.5">
                    <ToolbarTooltipButton id={part("zoom-out") ?? "zoom-out"} label={t("filesView.artifact.image.zoomOut")} shortcut={shortcutLabel("zoom_out")} icon="subtract" disabled={!natural() || isAtFit(shown().scale, fit())} onSelect={() => zoomStep(-1)} />
                    <If when={showsScaleControls()}>
                      <Tooltip side="bottom" sideOffset={6} content={<Text>{t("filesView.artifact.image.actualTitle")}</Text>}>
                        <Button testID={part("actual")} variant="ghost" size="xs" class="min-w-11 tabular-nums" accessibilityLabel={t("filesView.artifact.image.actualTitle")} disabled={!natural()} onPress={() => zoomTo(1)} label={percentLabel(shown().scale)} />
                      </Tooltip>
                    </If>
                    <ToolbarTooltipButton id={part("zoom-in") ?? "zoom-in"} label={t("filesView.artifact.image.zoomIn")} shortcut={shortcutLabel("zoom_in")} icon="add" disabled={!natural() || largest()} onSelect={() => zoomStep(1)} />
                    <If when={showsScaleControls()}>
                      <Tooltip side="bottom" sideOffset={6} content={<TooltipLabelWithShortcut label={t("filesView.artifact.image.fitTitle")} shortcut={shortcutLabel("zoom_reset")} />}>
                        <Button testID={part("fit")} variant="chip" size="xs" pressed={view() === null} accessibilityLabel={t("filesView.artifact.image.fitTitle")} disabled={!natural()} onPress={reset} label={t("filesView.artifact.image.fit")} />
                      </Tooltip>
                    </If>
                    <If when={download() !== null}>
                      <ToolbarTooltipButton id={part("download") ?? "download"} label={t("chat.image.download")} icon="download" onSelect={save} />
                    </If>
                    <ToolbarTooltipButton id={part("close") ?? "close"} label={t("chat.toolOutputDialog.image.closeAria")} icon="close" onSelect={close} />
                  </View>
                </View>
                <View
                  testID={part("frame")}
                  class={cx("relative self-center overflow-hidden", isZoomed() && (dragging() ? "cursor-grabbing" : "cursor-grab"))}
                  style={{ width: layout()?.frame.width ?? 0, height: layout()?.frame.height ?? 0 }}
                >
                  <If when={!failed() && !tooLarge()}>
                    <View class="absolute" style={pictureStyle()}>
                      <If when={natural() !== null}>
                        <Checkerboard width={(natural()?.width ?? 1) * fit()} height={(natural()?.height ?? 1) * fit()} square={CHECKER_SQUARE} />
                      </If>
                      {picture()}
                    </View>
                  </If>
                  <If when={!natural() && !failed() && !tooLarge()}>
                    <ContentLoadingState testID={part("loading")} label={t("common.image.loading")} class="pointer-events-none absolute inset-0" />
                  </If>
                  <If when={tooLarge() && !failed()}>
                    <ContentState
                      testID={part("too-large")}
                      icon={<Icon name="image" class="size-10 text-muted-foreground" />}
                      title={t("chat.imageViewer.tooLarge")}
                      actions={download() ? (
                        <Button variant="outline" size="sm" onPress={save}>
                          <Icon name="download" class="me-2 size-4" />
                          <Text>{t("chat.image.download")}</Text>
                        </Button>
                      ) : undefined}
                    />
                  </If>
                  <If when={failed()}>
                    <ContentState
                      testID={part("failed")}
                      icon={<Icon name="image" class="size-10 text-muted-foreground" />}
                      title={t("common.image.loadFailed")}
                      actions={(
                        <Button testID={part("retry")} variant="outline" size="sm" onPress={retry}>
                          <Icon name="refresh" class="me-2 size-4" />
                          <Text>{t("common.image.retry")}</Text>
                        </Button>
                      )}
                    />
                  </If>
                </View>
              </View>
            </If>
          </View>
        </View>
        <If when={multiple() && room() !== null}>
          <View class="pointer-events-none absolute inset-x-0 flex-row justify-center px-3 pb-2" style={{ bottom: safe().bottom }}>
            <ImagePreviewStrip
              testID={part("strip")}
              items={items()}
              index={index()}
              room={Math.max(0, (room()?.width ?? 0) - 24)}
              labelOf={labelOf}
              onSelect={(next) => stepTo(next - untracked(index))}
              onFocusChange={(focused) => stripFocused.set(focused)}
              controls={(next) => { strip = next; }}
            />
          </View>
        </If>
      </View>
    </BaseDialog>
  );
}
