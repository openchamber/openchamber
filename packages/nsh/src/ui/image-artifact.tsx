import { effect, Image, keymap, signal, Text, untracked, View } from "nsh";
import type { JSX, MouseEvent, PinchEvent, PressEvent, ScrollRef, WheelEvent } from "nsh";

import { formatArtifactDimensions, formatArtifactSize } from "@/components/views/files/previews/artifactMeta";
import {
  IMAGE_VIEWPORT_PADDING,
  clampImageScale,
  fitImageScale,
  stepImageScale,
  wheelZoomFactor,
} from "@/components/views/files/previews/imageZoom";

import { focusedField } from "../host/focus";
import { direction, t } from "../lib/i18n";
import { ArrowKeyRegion, arrowKeyRegion, arrowKeyRegionPressed, pressArrowKeyRegion } from "./arrow-key-region";
import { ArtifactMetaBar } from "./artifact-meta-bar";
import { Button } from "./button";
import { cx } from "./class-names";
import { ContentLoadingState, ContentState } from "./content-state";
import { dialogOpen } from "./dialog/open-dialogs";
import { Icon } from "./icon";
import { ScrollableOverlay } from "./scrollable-overlay";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";

type Size = { width: number; height: number };

type Point = { x: number; y: number };

type DragState = { page: Point; offset: Point };

type Box = { x: number; y: number; width: number; height: number };

export type ImageNeighbor = { name: string; open: () => void };

export type ImageFullscreenToggle = { active: boolean; toggle: () => void };

const IMAGE_BORDER = 2;
const WHEEL_LINE_PIXELS = 16;

const NEIGHBOR_PLACE_CLASS = "absolute top-1/2 -mt-5 z-10";

const NEIGHBOR_BUTTON_CLASS =
  "h-10 w-10 items-center justify-center rounded-full bg-surface-elevated/90 text-surface-elevated-foreground hover:bg-surface-elevated focus:ring-2 focus:ring-ring";

export function ImageFullscreenButton(props: ImageFullscreenToggle & { testID?: string }) {
  const label = () => (props.active ? t("filesView.editor.exitFullscreen") : t("filesView.editor.fullscreen"));
  return (
    <Tooltip side="bottom" sideOffset={6} content={<Text>{label()}</Text>}>
      <Button testID={props.testID} variant="ghost" size="xs" accessibilityLabel={label()} onPress={() => props.toggle()}>
        <Icon name={props.active ? "fullscreen-exit" : "fullscreen"} class="size-3.5" />
      </Button>
    </Tooltip>
  );
}

export type ImageArtifactProps = {
  src: string;
  name: string;
  sizeBytes: number | null;
  neighbors?: { previous: ImageNeighbor; next: ImageNeighbor } | null;
  onRetry?: () => void;
  download?: JSX.Element;
  fullscreen?: ImageFullscreenToggle;
  lead?: string;
  barClassName?: string;
  decodedImage?: (src: string) => Size | "failed" | undefined;
  testID?: string;
};

function ImageArtifactView(props: ImageArtifactProps) {
  const scale = signal<number | null>(null);
  const natural = signal<Size | null>(null);
  const failed = signal(false);
  const attempt = signal(0);
  const viewportWidth = signal<number | null>(null);
  const viewportHeight = signal<number | null>(null);
  const viewport = (): Size | null => {
    const width = viewportWidth();
    const height = viewportHeight();
    return width === null || height === null ? null : { width, height };
  };
  const dragging = signal(false);
  let scroller: ScrollRef | undefined;
  let offset: Point = { x: 0, y: 0 };
  let drag: DragState | null = null;
  effect(() => {
    attempt();
    const decoded = props.decodedImage?.(props.src);
    if (decoded === "failed") failed.set(true);
    else if (decoded) natural.set(decoded);
  });
  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);

  const fitScale = () => {
    const size = natural();
    const room = viewport();
    return size && room ? fitImageScale(size, room) : 1;
  };
  const shownScale = () => scale() ?? fitScale();
  const canPan = () => {
    const current = scale();
    const size = natural();
    const room = viewport();
    return current !== null && size !== null && room !== null && (
      size.width * current + IMAGE_VIEWPORT_PADDING * 2 > room.width
      || size.height * current + IMAGE_VIEWPORT_PADDING * 2 > room.height
    );
  };

  const imageBox = (zoom: number | null): Box | null => {
    const size = natural();
    const room = viewport();
    if (!size || !room) return null;
    let width = size.width * (zoom ?? 1);
    let height = size.height * (zoom ?? 1);
    if (zoom === null) {
      const inner = fitImageScale(size, { width: room.width - IMAGE_BORDER, height: room.height - IMAGE_BORDER });
      width = size.width * inner + IMAGE_BORDER;
      height = size.height * inner + IMAGE_BORDER;
    }
    const contentWidth = Math.max(room.width, width + IMAGE_VIEWPORT_PADDING * 2);
    const contentHeight = Math.max(room.height, height + IMAGE_VIEWPORT_PADDING * 2);
    return { x: (contentWidth - width) / 2, y: (contentHeight - height) / 2, width, height };
  };

  const zoomTo = (nextScale: number, point: Point) => {
    const size = natural();
    const before = imageBox(scale());
    if (!size || !before) return;
    const rendered = (before.width - IMAGE_BORDER) / size.width;
    if (rendered <= 0) return;
    const imageX = (offset.x + point.x - before.x - IMAGE_BORDER / 2) / rendered;
    const imageY = (offset.y + point.y - before.y - IMAGE_BORDER / 2) / rendered;
    const next = clampImageScale(nextScale, fitScale());
    scale.set(next);
    const after = imageBox(next);
    if (!after) return;
    const renderedAfter = (after.width - IMAGE_BORDER) / size.width;
    const target = {
      x: Math.max(0, after.x + IMAGE_BORDER / 2 + imageX * renderedAfter - point.x),
      y: Math.max(0, after.y + IMAGE_BORDER / 2 + imageY * renderedAfter - point.y),
    };
    setTimeout(() => scroller?.scrollTo({ ...target, animated: false }), 0);
  };

  const zoomAtCenter = (nextScale: number) => {
    const room = viewport();
    if (!room) return;
    zoomTo(nextScale, { x: room.width / 2, y: room.height / 2 });
  };

  const inViewport = (position: Point): Point => ({ x: position.x - offset.x, y: position.y - offset.y });

  const onWheel = (event: WheelEvent) => {
    const lines = event.deltaMode === "lines";
    if (event.modifiers.control || event.modifiers.platform) {
      zoomTo(shownScale() * wheelZoomFactor(event.delta.y, lines ? 1 : 0), inViewport(event.position));
      return;
    }
    const factor = lines ? WHEEL_LINE_PIXELS : 1;
    scroller?.scrollTo({ x: offset.x + event.delta.x * factor, y: offset.y + event.delta.y * factor, animated: false });
  };

  const onPinch = (event: PinchEvent) => {
    zoomTo(shownScale() * (1 + event.delta), inViewport(event.position));
  };

  const onPressDown = (event: PressEvent) => {
    if (!canPan()) return;
    drag = { page: event.pagePosition, offset };
    dragging.set(true);
  };

  const onMouseMove = (event: MouseEvent) => {
    if (!drag) return;
    if (event.pressedButton !== "left") {
      drag = null;
      dragging.set(false);
      return;
    }
    scroller?.scrollTo({
      x: drag.offset.x - (event.pagePosition.x - drag.page.x),
      y: drag.offset.y - (event.pagePosition.y - drag.page.y),
      animated: false,
    });
  };

  const endDrag = () => {
    if (!drag) return;
    drag = null;
    dragging.set(false);
  };

  const onPress = (event: PressEvent) => {
    if (event.clickCount !== 2) return;
    if (scale() === null) {
      zoomTo(1, inViewport(event.position));
      return;
    }
    scale.set(null);
  };

  const focusInside = signal(false);
  const panel = ArrowKeyRegion();
  const own = arrowKeyRegion();
  const region = () => props.fullscreen?.active ? own : panel ?? own;
  effect(() => {
    if (!props.neighbors || scale() !== null) return;
    if (!focusInside() && (!arrowKeyRegionPressed(region()) || focusedField() !== null)) return;
    if (dialogOpen() && !props.fullscreen?.active) return;
    const mirrored = direction() === "rtl";
    return keymap.bind({
      left: () => props.neighbors?.[mirrored ? "next" : "previous"].open(),
      right: () => props.neighbors?.[mirrored ? "previous" : "next"].open(),
    }, { when: "notEditing", repeat: true });
  });

  const retry = () => {
    failed.set(false);
    attempt.set(attempt() + 1);
    props.onRetry?.();
  };

  const contentStyle = () => {
    const box = imageBox(scale());
    const room = viewport();
    if (scale() === null || !box || !room) return undefined;
    return { width: Math.max(room.width, box.width + IMAGE_VIEWPORT_PADDING * 2) };
  };

  const imageStyle = () => {
    const box = imageBox(scale());
    return box ? { width: box.width, height: box.height } : undefined;
  };

  const image = () => {
    attempt();
    const src = props.src;
    if (!src) return null;
    return untracked(() => (
      <Image
        testID={natural() ? part("image") : undefined}
        src={src}
        accessibilityLabel={props.name}
        role="image"
        onLoad={({ size }) => natural.set({ width: size.width, height: size.height })}
        onError={() => failed.set(true)}
        style={imageStyle()}
        class={cx(
          "shrink-0 rounded-md border border-edge-muted bg-primary/10",
          !natural() && "opacity-0",
        )}
      />
    ));
  };

  const zoomButton = (key: "zoomOut" | "zoomIn", icon: "subtract" | "add", step: 1 | -1) => (
    <Tooltip side="bottom" sideOffset={6} content={<Text>{t(`filesView.artifact.image.${key}`)}</Text>}>
      <Button
        testID={part(step === 1 ? "zoom-in" : "zoom-out")}
        variant="ghost"
        size="xs"
        accessibilityLabel={t(`filesView.artifact.image.${key}`)}
        disabled={!natural()}
        onPress={() => zoomAtCenter(stepImageScale(shownScale(), step))}
      >
        <Icon name={icon} class="size-3.5" />
      </Button>
    </Tooltip>
  );

  const neighborButton = (side: "previous" | "next") => {
    const neighbor = () => props.neighbors?.[side];
    const label = () => t(`filesView.artifact.image.${side}`, { name: neighbor()?.name ?? "" });
    return (
      <Tooltip
        sideOffset={6}
        content={<Text>{label()}</Text>}
        triggerClass={cx(NEIGHBOR_PLACE_CLASS, side === "previous" ? "start-3" : "end-3")}
      >
        <TooltipPressable
          testID={part(side)}
          role="button"
          accessibilityLabel={label()}
          class={NEIGHBOR_BUTTON_CLASS}
          onPress={() => neighbor()?.open()}
        >
          <Icon name={side === "previous" ? "arrow-left-s" : "arrow-right-s"} class="h-6 w-6" />
        </TooltipPressable>
      </Tooltip>
    );
  };

  return (
    <View
      testID={props.testID}
      class="h-full min-h-0 flex-col"
      onFocusIn={() => focusInside.set(true)}
      onFocusOut={() => focusInside.set(false)}
      onTouchStartCapture={() => pressArrowKeyRegion(region())}
    >
      <ArtifactMetaBar
        testID={part("bar")}
        lead={props.lead}
        class={props.barClassName}
        items={[formatArtifactDimensions(natural()), formatArtifactSize(props.sizeBytes)]}
        actions={(
          <>
            {zoomButton("zoomOut", "subtract", -1)}
            <Tooltip side="bottom" sideOffset={6} content={<Text>{t("filesView.artifact.image.actualTitle")}</Text>}>
              <Button
                testID={part("actual")}
                variant="ghost"
                size="xs"
                class="min-w-11 tabular-nums"
                accessibilityLabel={t("filesView.artifact.image.actualTitle")}
                disabled={!natural()}
                onPress={() => zoomAtCenter(1)}
                label={`${Math.round(shownScale() * 100)}%`}
              />
            </Tooltip>
            {zoomButton("zoomIn", "add", 1)}
            <Tooltip side="bottom" sideOffset={6} content={<Text>{t("filesView.artifact.image.fitTitle")}</Text>}>
              <Button
                testID={part("fit")}
                variant="chip"
                size="xs"
                pressed={scale() === null}
                accessibilityLabel={t("filesView.artifact.image.fitTitle")}
                onPress={() => scale.set(null)}
                label={t("filesView.artifact.image.fit")}
              />
            </Tooltip>
            {props.fullscreen ? (
              <ImageFullscreenButton
                testID={part("fullscreen")}
                active={props.fullscreen.active}
                toggle={props.fullscreen.toggle}
              />
            ) : null}
          </>
        )}
      />
      <View
        testID={part("viewer")}
        class="relative min-h-0 flex-1 flex-col"
        onLayout={({ bounds }) => viewportHeight.set(bounds.size.height)}
      >
        {failed() ? (
          <ContentState
            testID={part("failed")}
            class={props.neighbors ? "px-16" : undefined}
            icon={<Icon name="image" class="size-10 text-muted-foreground" />}
            title={t("filesView.artifact.image.loadFailed")}
            description={t("filesView.artifact.image.loadFailedDescription")}
            actions={(
              <>
                <Tooltip sideOffset={6} content={<Text>{t("contextTooltips.files.retryImage")}</Text>}>
                  <Button testID={part("retry")} variant="outline" size="sm" onPress={retry}>
                    <Icon name="refresh" class="me-2 size-4" />
                    <Text>{t("filesView.artifact.state.retry")}</Text>
                  </Button>
                </Tooltip>
                {props.download}
              </>
            )}
          />
        ) : null}
        {!failed() && !natural() ? (
          <ContentLoadingState
            testID={part("loading")}
            label={t("filesView.artifact.state.loading")}
            class="pointer-events-none absolute inset-0"
          />
        ) : null}
        <ScrollableOverlay
          ref={(ref) => {
            scroller = ref;
          }}
          outerClass={cx("min-h-0 flex-1", failed() && "hidden")}
          contentClass="grow"
          class={cx(canPan() && (dragging() ? "cursor-grabbing" : "cursor-grab"))}
          onScroll={(event) => {
            offset = event.offset;
            viewportWidth.set(event.size.width);
          }}
        >
          <View
            testID={part("content")}
            focusable={props.neighbors ? true : undefined}
            class={cx("items-center justify-center p-3", scale() === null ? "h-full w-full" : "min-h-full min-w-full")}
            style={contentStyle()}
            onLayout={({ bounds }) => {
              if (scale() === null) viewportWidth.set(bounds.size.width);
            }}
            onWheel={onWheel}
            onPinch={onPinch}
            onPress={onPress}
            onPressDown={onPressDown}
            onPressUp={endDrag}
            onMouseUp={endDrag}
            onMouseMove={onMouseMove}
          >
            {image()}
          </View>
        </ScrollableOverlay>
        {props.neighbors ? (
          <>
            {neighborButton("previous")}
            {neighborButton("next")}
          </>
        ) : null}
      </View>
    </View>
  );
}

export function ImageArtifact(props: ImageArtifactProps) {
  return () => {
    const src = props.src;
    return untracked(() => <ImageArtifactView {...props} src={src} />);
  };
}
