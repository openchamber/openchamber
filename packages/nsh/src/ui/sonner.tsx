import { Canvas, createAnimatedValue, effect, Image, Overlay, signal, Text, token, View } from "nsh";
import type { JSX } from "nsh";
import { Toast, ToastStack } from "nsh/base";
import type { ToastEntry } from "nsh/base";

import { oneLine } from "../lib/one-line";
import { Button } from "./button";
import { Edge, HairlineRing } from "./edge";
import type { ToastPosition } from "./sonner.states";
import { Spinner } from "./spinner";
import { descriptionLines, dismissToast, setToasterExpanded, toasterOf, toastTimeLeft } from "./toast";
import type { ToastContent } from "./toast";
import closeGlyph from "./toast-icons/close.svg";
import errorIcon from "./toast-icons/error.svg";
import infoIcon from "./toast-icons/info.svg";
import successIcon from "./toast-icons/success.svg";
import warningIcon from "./toast-icons/warning.svg";
import { scaled } from "./root-size";

const MIRRORED = {
  "top-left": "top-right",
  "top-right": "top-left",
  "bottom-left": "bottom-right",
  "bottom-right": "bottom-left",
  "top-center": "top-center",
  "bottom-center": "bottom-center",
} satisfies Record<ToastPosition, ToastPosition>;

const ANCHOR = {
  "top-left": "topLeft",
  "top-center": "topCenter",
  "top-right": "topRight",
  "bottom-left": "bottomLeft",
  "bottom-center": "bottomCenter",
  "bottom-right": "bottomRight",
} as const;

const OFFSET = 24;
const WIDTH = 356;
const RING_CHECK_MS = 200;

const ICONS = {
  success: { src: successIcon, class: "text-status-success" },
  info: { src: infoIcon, class: "text-status-info" },
  warning: { src: warningIcon, class: "text-status-warning" },
  error: { src: errorIcon, class: "text-status-error" },
};

export type ToastLayout = "corner" | "banner";

function Countdown(props: { content: ToastContent; timeLeft: () => number; paused: boolean; large: boolean }) {
  const progress = createAnimatedValue(0);
  effect(() => {
    if (!props.content.timed || props.paused) return;
    const { duration } = props.content;
    let last = 0;
    const run = () => {
      const left = props.timeLeft();
      last = performance.now();
      progress.set(1 - left / duration);
      void progress.timing(1, { duration: left, easing: "linear" });
    };
    run();
    const watch = setInterval(() => {
      if (performance.now() - last > RING_CHECK_MS * 2) run();
      last = performance.now();
    }, RING_CHECK_MS);
    return () => {
      clearInterval(watch);
      void progress.stop();
    };
  });
  const end = progress.interpolate({ inputRange: [0, 1], outputRange: [(3 * Math.PI) / 2, -Math.PI / 2] });
  const size = () => (props.large ? 24 : 20);
  return (
    <Canvas
      class="absolute inset-0 opacity-55"
      draw={(cx, canvas) => {
        const scale = canvas.width / 24;
        cx.clearRect(0, 0, canvas.width, canvas.height);
        cx.lineWidth = 1.5 * scale;
        cx.strokeStyle = String(token("foreground"));
        cx.beginPath();
        cx.arc(canvas.width / 2, canvas.height / 2, 10.5 * scale, -Math.PI / 2, end);
        cx.stroke();
      }}
      style={{ width: size(), height: size() }}
    />
  );
}

function CloseMark(props: { content: ToastContent; timeLeft: () => number; paused: boolean; large: boolean }) {
  return (
    <View class={`relative items-center justify-center rounded-full bg-surface-background text-foreground dark:bg-surface-elevated ${props.large ? "size-6" : "size-5"}`}>
      <HairlineRing radius={props.large ? 12 : 10} class="inset-ring-foreground/16 dark:inset-ring-foreground/14" />
      {props.content.timed ? <Countdown content={props.content} timeLeft={props.timeLeft} paused={props.paused} large={props.large} /> : null}
      <Image src={closeGlyph} class={`tint-current ${props.large ? "size-6" : "size-5"}`} />
    </View>
  );
}

function ToastItem(props: {
  entry: ToastEntry;
  content: ToastContent;
  layout: ToastLayout;
  top: boolean;
  front: boolean;
  paused: boolean;
  closeLabel: string;
  toasterId: string;
  testID?: string;
}) {
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const content = () => props.content;
  const banner = () => props.layout === "banner";
  const buttons = () => Boolean(content().action || content().cancel);
  const hasIcon = () => Boolean(content().icon) || content().kind !== "default";
  const textWidth = () => {
    if (banner()) return "flex-1";
    const iconPlace = hasIcon() ? "ps-[1.875rem]" : "";
    if (hasIcon() && !buttons()) return `flex-1 ${iconPlace}`;
    return `max-w-full ${content().cancel ? "w-full" : "shrink"} ${iconPlace}`;
  };
  const timeLeft = () => toastTimeLeft(props.entry.id, props.toasterId);
  const close = () => {
    dismissToast(props.entry.id, props.toasterId);
  };
  const swiped = signal(false);
  const outward = () => (props.top ? "-translate-y-full" : "translate-y-full");
  const leaving = () => {
    if (swiped()) return "opacity-0";
    return props.front || props.paused ? `opacity-0 ${outward()}` : "opacity-0 translate-y-[40%] duration-[200ms]";
  };
  const iconGlyph = (): JSX.Element | null => {
    const kind = content().kind;
    if (content().icon) return content().icon;
    if (kind === "loading") return <Spinner class="size-5" />;
    if (kind === "default") return null;
    return <Image src={ICONS[kind].src} class={`size-5 tint-current ${ICONS[kind].class}`} />;
  };
  const lines = () => descriptionLines(content()).map(oneLine);
  const icon = (): JSX.Element => {
    if (!hasIcon()) return null;
    return (
      <View
        testID={part("icon")}
        class={`w-5 shrink-0 items-center justify-center text-muted-foreground ${banner() ? "relative me-0.5 h-9" : "absolute start-3.5 top-3 h-6 max-[1025px]:pointer-coarse:h-9"}`}
      >
        {iconGlyph()}
      </View>
    );
  };
  return (
    <Toast
      testID={props.testID}
      transitionStatus={props.entry.status}
      accessibilityLabel={[content().title, ...descriptionLines(content())].filter(Boolean).join(". ")}
      onDismissRequest={() => {
        if (content().pinned) return;
        swiped.set(true);
        close();
      }}
      swipeDirection={content().pinned ? undefined : "right"}
      class={`relative w-full flex-row items-start gap-2 rounded-xl bg-surface-elevated text-foreground antialiased transition duration-[400ms] ease-[cubic-bezier(0.25,0.1,0.25,1)] motion-reduce:transition-none ${
        banner() ? "py-2.5 ps-3.5 pe-2" : "flex-wrap px-3.5 py-3"
      } shadow-[0_1px_2px_-0.5px_rgba(0,0,0,0.08),0_4px_8px_-2px_rgba(0,0,0,0.08),0_12px_20px_-4px_rgba(0,0,0,0.08)] dark:shadow-[0_1px_1px_-0.5px_rgba(0,0,0,0.22),0_3px_3px_-1.5px_rgba(0,0,0,0.20),0_6px_6px_-3px_rgba(0,0,0,0.16)]`}
      startingClass={`opacity-0 ${outward()}`}
      endingClass={leaving()}
      swipingClass="transition-none"
    >
      <View class="pointer-events-none absolute top-0 h-px bg-white/80 dark:bg-white/12" style={{ left: 12, right: 12 }} />
      <Edge radius={12} class="border-[1px] border-black/4 dark:border-white/8" />
      <View class="pointer-events-none absolute -inset-px rounded-[13px] border border-black/10 dark:border-black/36" />
      {icon()}
      <View class={`min-w-0 flex-col ${textWidth()}`}>
        <View testID={part("title")} class={banner() ? "py-2 max-[1025px]:pointer-coarse:py-[6.5px]" : "py-0.5 max-[1025px]:pointer-coarse:py-[6.5px]"}>
          <Text class="self-start text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-medium text-foreground">{content().title}</Text>
        </View>
        {lines().length > 0 ? (
          <View testID={part("description")} class="flex-col gap-0.5">
            {lines().map((line) => <Text class="self-start text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{line}</Text>)}
          </View>
        ) : null}
        {content().body?.() ?? null}
      </View>
      {content().cancel ? (
        <Button
          testID={part("cancel")}
          variant="secondary"
          size="xs"
          class={`self-center rounded-[7px] ${banner() ? "shrink-0" : "ms-auto"}`}
          label={content().cancel?.label}
          onPress={() => {
            content().cancel?.onClick();
            close();
          }}
        />
      ) : null}
      {content().action ? (
        <Button
          testID={part("action")}
          size="xs"
          class={`self-center rounded-[7px] ${banner() ? "shrink-0" : content().cancel ? "" : "ms-auto"}`}
          label={content().action?.label}
          onPress={() => {
            content().action?.onClick();
            close();
          }}
        />
      ) : null}
      {content().kind !== "loading" && !content().pinned ? (
        <View
          testID={part("close")}
          role="button"
          accessibilityLabel={props.closeLabel}
          onPress={close}
          class={
            banner()
              ? "-me-1 size-9 shrink-0 items-center justify-center self-center rounded-full text-muted-foreground transition-colors hover:text-foreground"
              : "absolute -top-1.5 -start-1.5 max-[1025px]:pointer-coarse:-top-3.5 max-[1025px]:pointer-coarse:-start-3.5 z-[1] size-5 max-[1025px]:pointer-coarse:size-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground"
          }
        >
          <CloseMark content={content()} timeLeft={timeLeft} paused={props.paused} large={banner()} />
        </View>
      ) : null}
    </Toast>
  );
}

export type ToasterProps = {
  id?: string;
  position?: ToastPosition;
  layout?: ToastLayout;
  rtl?: boolean;
  offset?: number;
  closeLabel?: string;
  testIDs?: Record<string, string>;
};

export function Toaster(props: ToasterProps) {
  const toaster = toasterOf(props.id);
  const position = () => {
    const requested = props.position ?? "bottom-right";
    return props.rtl ? MIRRORED[requested] : requested;
  };
  const top = () => position().startsWith("top");
  const align = () => (position().endsWith("left") ? "flex-start" : position().endsWith("right") ? "flex-end" : "center");
  const offset = () => props.offset ?? OFFSET;
  return (
    <Overlay
      layer="top"
      style={{
        pointerEvents: "box-none",
        left: offset(),
        right: offset(),
        ...(top() ? { top: offset() } : { bottom: offset() }),
        alignItems: align(),
        direction: props.rtl ? "rtl" : "ltr",
      }}
    >
      <ToastStack
        placement={ANCHOR[position()]}
        style={{ width: scaled(WIDTH), maxWidth: "100%" }}
        onExpandedChange={({ expanded }) => setToasterExpanded(toaster, expanded)}
        closeOnEscape={false}
      >
        <Each of={toaster.shown()} key={(entry: ToastEntry) => entry.id}>
          {(entry) => {
            const content = () => toaster.contents()[entry().id];
            return (
              <If when={content()}>
                {(current) => (
                  <ToastItem
                    entry={entry()}
                    content={current()}
                    layout={props.layout ?? "corner"}
                    top={top()}
                    front={toaster.shown().at(-1)?.id === entry().id}
                    paused={toaster.expanded()}
                    closeLabel={props.closeLabel ?? "Close"}
                    toasterId={props.id ?? "default"}
                    testID={props.testIDs?.[entry().id] ?? entry().id}
                  />
                )}
              </If>
            );
          }}
        </Each>
      </ToastStack>
    </Overlay>
  );
}
