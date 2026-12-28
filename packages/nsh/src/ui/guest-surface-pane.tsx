import { cleanup, Clipboard, Image, pixelRatio, platform, signal, Text, View } from "nsh";
import type { KeyEvent, Modifiers, MouseEvent, PressEvent, ViewRef, WheelEvent } from "nsh";
import type { SurfaceInputEvent, SurfaceModifiers } from "@openchamber/sdk";

import { useGuestsStore } from "@/lib/guests/store";
import type { SurfaceConnectionState, SurfaceControlState } from "@/lib/guests/surface-client";
import { pluginIdFromMode, type PluginContextPanelMode } from "@/lib/surfaces/modes";

import { reportLettersTaken } from "../host/focus";
import { t } from "../lib/i18n";
import { memo, select } from "../state/bind";
import { Button } from "./button";
import { cx } from "./class-names";
import { Tooltip, TooltipContent } from "./tooltip";

export type GuestSurfaceFrame = {
  src: string;
  width: number;
  height: number;
  title?: string;
  agentActive: boolean;
};

export type GuestSurfacePaneProps = {
  mode: PluginContextPanelMode;
  guestActive?: boolean;
  touch?: boolean;
  connection?: SurfaceConnectionState;
  control?: SurfaceControlState;
  frame?: GuestSurfaceFrame | null;
  onFrameSettled?: (frame: GuestSurfaceFrame) => void;
  onInput?: (events: SurfaceInputEvent[]) => void;
  onRequestClipboard?: (id: string) => void;
  onRelease?: () => void;
  onRetry?: () => void;
  onResize?: (width: number, height: number) => void;
  testID?: string;
};

const RESIZE_DEBOUNCE_MS = 250;
const CONNECTING: SurfaceConnectionState = { status: "connecting" };
const NO_CONTROL: SurfaceControlState = { controller: "none", mine: false };

const coarsePointer = platform.idiom === "phone" || platform.idiom === "pad";

const modifiersOf = (modifiers: Modifiers): SurfaceModifiers => ({
  alt: modifiers.alt,
  ctrl: modifiers.control,
  meta: modifiers.platform,
  shift: modifiers.shift,
});

const isChord = (event: KeyEvent, key: string): boolean =>
  (event.modifiers.platform || event.modifiers.control) && !event.modifiers.alt && event.key.toLowerCase() === key;

const BUTTON_NUMBER = { left: 0, middle: 1, right: 2, back: 3, forward: 4 } as const;
const BUTTON_MASK = { left: 1, right: 2, middle: 4, back: 8, forward: 16 } as const;

type Size = { width: number; height: number };

export function GuestSurfacePane(props: GuestSurfacePaneProps) {
  const guestId = () => pluginIdFromMode(props.mode);
  const guest = select(useGuestsStore, (state) => state.guests.find((entry) => entry.id === guestId()) ?? null);
  const active = () => {
    const current = guest();
    return current !== null && props.guestActive === true && current.service?.surface === true;
  };
  const connection = () => props.connection ?? CONNECTING;
  const control = () => props.control ?? NO_CONTROL;
  const frame = () => props.frame ?? null;
  const hasFrame = () => frame() !== null;
  const mine = () => control().controller === "user" && control().mine;
  const focused = signal(false);
  reportLettersTaken(() => hasFrame() && focused());
  const canvasSize = signal<Size | null>(null);
  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);

  let pane: ViewRef | undefined;
  let batch: SurfaceInputEvent[] = [];
  let flush: number | null = null;
  let clipboardRequests = 0;
  let clipboardAfterFlush = false;
  let resizeTimer: ReturnType<typeof setTimeout> | null = null;
  let alive = true;
  cleanup(() => {
    alive = false;
    if (flush !== null) cancelAnimationFrame(flush);
    if (resizeTimer !== null) clearTimeout(resizeTimer);
  });

  const queue = (event: SurfaceInputEvent) => {
    if (!alive) return;
    batch.push(event);
    if (flush !== null) return;
    flush = requestAnimationFrame(() => {
      flush = null;
      const events = batch;
      batch = [];
      props.onInput?.(events);
      if (clipboardAfterFlush) {
        clipboardAfterFlush = false;
        clipboardRequests += 1;
        props.onRequestClipboard?.(`copy-${clipboardRequests}`);
      }
    });
  };

  const framePoint = (position: { x: number; y: number }): { x: number; y: number } | null => {
    const size = canvasSize();
    const current = frame();
    if (!size || !current || size.width === 0 || size.height === 0) return null;
    return {
      x: Math.round((position.x / size.width) * current.width),
      y: Math.round((position.y / size.height) * current.height),
    };
  };

  const pointer = (
    action: "down" | "up" | "move",
    position: { x: number; y: number },
    modifiers: Modifiers,
    button: number,
    buttons: number,
  ) => {
    if (!hasFrame()) return;
    if (action === "move" && buttons === 0 && !mine()) return;
    const point = framePoint(position);
    if (!point) return;
    if (action === "down") pane?.focus();
    queue({ type: "pointer", action, x: point.x, y: point.y, button, buttons, modifiers: modifiersOf(modifiers) });
  };

  const onPressDown = (event: PressEvent) => pointer("down", event.position, event.modifiers, 0, 1);
  const onPressUp = (event: PressEvent) => pointer("up", event.position, event.modifiers, 0, 0);
  const onMouseMove = (event: MouseEvent) =>
    pointer("move", event.position, event.modifiers, -1, event.pressedButton ? BUTTON_MASK[event.pressedButton] : 0);
  const onMouseUp = (event: MouseEvent) => {
    if (event.button === null || event.button === "left") return;
    pointer("up", event.position, event.modifiers, BUTTON_NUMBER[event.button], 0);
  };

  const onWheel = (event: WheelEvent) => {
    if (!hasFrame()) return;
    const point = framePoint(event.position);
    if (!point) return;
    queue({ type: "wheel", x: point.x, y: point.y, deltaX: event.delta.x, deltaY: event.delta.y, modifiers: modifiersOf(event.modifiers) });
  };

  const onKey = (action: "down" | "up") => (event: KeyEvent) => {
    if (!hasFrame()) return;
    if (isChord(event, "v")) {
      if (action === "down") {
        void Clipboard.readText().then(
          (text) => {
            if (text) queue({ type: "text", text });
          },
          () => undefined,
        );
      }
      return;
    }
    if (action === "down" && isChord(event, "c")) clipboardAfterFlush = true;
    queue({ type: "key", action, key: event.key, code: event.code, modifiers: modifiersOf(event.modifiers) });
  };

  const onPaneLayout = (size: Size) => {
    if (!active()) return;
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      resizeTimer = null;
      const scale = pixelRatio() || 1;
      const width = Math.round(size.width * scale);
      const height = Math.round(size.height * scale);
      if (width > 0 && height > 0) props.onResize?.(width, height);
    }, RESIZE_DEBOUNCE_MS);
  };

  const statusKey = () => {
    const current = connection();
    if (current.status === "connecting") return "contextPanel.surface.status.connecting" as const;
    if (current.status === "reconnecting") return "contextPanel.surface.status.reconnecting" as const;
    if (current.status === "ended") return `contextPanel.surface.ended.${current.reason}` as const;
    if (control().controller === "user") return control().mine ? "contextPanel.surface.status.youControl" as const : "contextPanel.surface.status.otherControls" as const;
    if (control().controller === "agent" || frame()?.agentActive === true) return "contextPanel.surface.status.agentWorking" as const;
    if (props.touch === true) return "contextPanel.surface.status.readyTouch" as const;
    return focused() ? "contextPanel.surface.status.readyFocused" as const : "contextPanel.surface.status.ready" as const;
  };

  const overlayKey = () => {
    const current = connection();
    if (current.status === "ended") return `contextPanel.surface.ended.${current.reason}` as const;
    if (current.status === "reconnecting") return "contextPanel.surface.status.reconnecting" as const;
    return "contextPanel.surface.status.connecting" as const;
  };

  const name = () => {
    const current = frame();
    return current?.title ? current.title : guest()?.name ?? "";
  };

  const image = () => {
    const current = frame();
    if (!current) return null;
    const settled = () => props.onFrameSettled?.(current);
    return <Image src={current.src} class="size-full" accessibilityElementsHidden onLoad={settled} onError={settled} />;
  };

  const unavailable = () => (
    <View testID={props.testID} class="h-full items-center justify-center px-6 text-sm text-muted-foreground">
      <Text>{t("contextPanel.surface.unavailable")}</Text>
    </View>
  );

  const surface = () => (
    <View testID={props.testID} class="h-full flex-col bg-surface-background">
      <View
        testID={part("header")}
        class={cx("shrink-0 flex-row items-center gap-2 border-b border-border px-3", coarsePointer ? "h-11" : "h-8")}
      >
        <Text
          testID={part("title")}
          class="min-w-0 flex-1 truncate whitespace-nowrap text-[12.5px] leading-[18px] text-foreground"
          tooltip={<TooltipContent>{name()}</TooltipContent>}
        >
          {name()}
        </Text>
        <Text
          testID={part("status")}
          class={cx(
            "shrink-0 truncate whitespace-nowrap text-[12.5px] leading-[18px]",
            mine() ? "text-foreground" : "text-muted-foreground",
          )}
          accessibilityLiveRegion="polite"
        >
          {t(statusKey())}
        </Text>
        {mine() ? (
          <Tooltip side="bottom" sideOffset={6} content={<Text>{t("contextTooltips.panel.releaseSurface")}</Text>}>
            <Button
              testID={part("hand-back")}
              size="xs"
              variant="outline"
              onPress={() => props.onRelease?.()}
              label={t("contextPanel.surface.handBack")}
            />
          </Tooltip>
        ) : null}
        {connection().status === "ended" ? (
          <Tooltip side="bottom" sideOffset={6} content={<Text>{t("contextTooltips.panel.reconnectSurface")}</Text>}>
            <Button
              testID={part("retry")}
              size="xs"
              variant="outline"
              onPress={() => props.onRetry?.()}
              label={t("contextPanel.surface.retry")}
            />
          </Tooltip>
        ) : null}
      </View>
      <View
        testID={part("pane")}
        ref={(ref: ViewRef) => {
          pane = ref;
        }}
        focusable
        captureKeys={hasFrame() ? "all" : "none"}
        role="group"
        accessibilityLabel={t("contextPanel.surface.canvasAria", { name: guest()?.name ?? "" })}
        class="relative min-h-0 flex-1 items-center justify-center overflow-hidden"
        onLayout={({ bounds }) => onPaneLayout(bounds.size)}
        onPressDown={() => pane?.focus()}
        onFocus={() => focused.set(true)}
        onBlur={() => focused.set(false)}
        onKeyDown={onKey("down")}
        onKeyUp={onKey("up")}
      >
        {frame() ? (
          <View
            testID={part("canvas")}
            class={cx("max-h-full max-w-full", control().controller === "user" && !control().mine ? "cursor-not-allowed" : "cursor-default")}
            style={{ width: frame()?.width, aspectRatio: (frame()?.width ?? 1) / (frame()?.height ?? 1) }}
            onLayout={({ bounds }) => canvasSize.set(bounds.size)}
            onPressDown={onPressDown}
            onPressUp={onPressUp}
            onMouseMove={onMouseMove}
            onMouseUp={onMouseUp}
            onWheel={onWheel}
            onContextMenu={() => undefined}
            focusable={false}
          >
            {image()}
          </View>
        ) : null}
        {!hasFrame() || connection().status !== "open" ? (
          <View testID={part("overlay")} class="absolute inset-0 items-center justify-center px-6">
            <Text class="text-center text-sm text-muted-foreground">{t(overlayKey())}</Text>
          </View>
        ) : null}
      </View>
    </View>
  );

  const present = memo(() => guest() !== null);
  const shown = memo(active);
  return () => {
    if (!present()) return null;
    return shown() ? surface() : unavailable();
  };
}
