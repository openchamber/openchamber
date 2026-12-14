import { Canvas, cleanup, computed, createAnimatedValue, effect, Image, lifecycle, reduceMotion, signal, Text, token, View } from "nsh";
import type { CanvasPaint, CanvasRenderingContext2D, JSX } from "nsh";

import { buildHeartbeatTrace, HEARTBEAT_COLUMNS, HEARTBEAT_ROWS } from "@/apps/connectionHeartbeatTrace";
import type { HeartbeatPing } from "@/apps/connectionHeartbeatTrace";

import { t } from "../lib/i18n";
import { formatNumberToLocaleString } from "../lib/i18n/intl";
import { clockStep } from "./clock";
import { icons } from "./icons";

export type MobileConnectionHeartbeatProps = {
  status: JSX.Element;
  active?: boolean;
  pingServer?: (signal: AbortSignal) => Promise<number | null>;
  testID?: string;
};

const PITCH = 10;
const RADIUS = 3;
const MARGIN_ROWS = 3;
const WIDTH = HEARTBEAT_COLUMNS * PITCH;
const GRID_ROWS = HEARTBEAT_ROWS + MARGIN_ROWS * 2;
const HEIGHT = GRID_ROWS * PITCH;
const META = "text-[12.5px] leading-[18px]";
const REEL_HEIGHT = 15.625;
const DIGITS = "0123456789".split("");
const NUMBER_SLOT = "\u0000";
const EMPTY_PINGS: readonly HeartbeatPing[] = [];

function dot(ctx: CanvasRenderingContext2D, column: number, row: number) {
  const x = (column + 0.5) * PITCH;
  const y = (row + 0.5) * PITCH;
  ctx.moveTo(x + RADIUS, y);
  ctx.arc(x, y, RADIUS, 0, Math.PI * 2);
}

function fade(ctx: CanvasRenderingContext2D, axis: "x" | "y", start: number, end: number) {
  const gradient = axis === "x" ? ctx.createLinearGradient(0, 0, WIDTH, 0) : ctx.createLinearGradient(0, 0, 0, HEIGHT);
  gradient.addColorStop(0, "transparent");
  gradient.addColorStop(start, token("foreground"));
  gradient.addColorStop(end, token("foreground"));
  gradient.addColorStop(1, "transparent");
  ctx.globalCompositeOperation = "destination-in";
  ctx.globalAlpha = 1;
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
}

function drawGrid(ctx: CanvasRenderingContext2D) {
  ctx.beginPath();
  for (let row = 0; row < GRID_ROWS; row += 1) {
    for (let column = 0; column < HEARTBEAT_COLUMNS; column += 1) dot(ctx, column, row);
  }
  ctx.fillStyle = token("foreground");
  ctx.globalAlpha = 0.09;
  ctx.fill();
  fade(ctx, "y", 0.3, 0.7);
  fade(ctx, "x", 0.25, 0.85);
}

function drawTrace(ctx: CanvasRenderingContext2D, beat: number, pings: readonly HeartbeatPing[], color: CanvasPaint) {
  const trace = buildHeartbeatTrace(beat, pings);
  const lit = new Set(trace.map(({ column, row }) => `${column}:${row}`));
  const halo = new Set<string>();
  ctx.fillStyle = color;
  ctx.beginPath();
  for (const { column, row } of trace) {
    for (const neighbor of [row - 1, row + 1]) {
      const key = `${column}:${neighbor}`;
      if (neighbor < 0 || neighbor >= HEARTBEAT_ROWS || lit.has(key) || halo.has(key)) continue;
      halo.add(key);
      dot(ctx, column, neighbor + MARGIN_ROWS);
    }
  }
  ctx.globalAlpha = 0.28;
  ctx.fill();
  ctx.beginPath();
  for (const { column, row } of trace) dot(ctx, column, row + MARGIN_ROWS);
  ctx.globalAlpha = 1;
  ctx.fill();
  fade(ctx, "x", 0.25, 0.85);
}

function RollingDigit(props: { digit: string; testID?: string }) {
  const position = createAnimatedValue(-Number(props.digit) * REEL_HEIGHT);
  const rolling = signal(false);
  let previous = props.digit;

  effect(() => {
    const digit = props.digit;
    const reduced = reduceMotion();
    if (digit === previous && !reduced) return;
    previous = digit;
    const target = -Number(digit) * REEL_HEIGHT;
    if (reduced) {
      position.set(target);
      rolling.set(false);
      return;
    }
    rolling.set(true);
    void position.timing(target, { duration: 300, easing: [0.22, 1, 0.36, 1] });
    const timer = setTimeout(() => rolling.set(false), 300);
    return () => clearTimeout(timer);
  });
  cleanup(() => { void position.stop(); });

  return (
    <View class="overflow-hidden" style={{ height: REEL_HEIGHT }}>
      <Text testID={props.testID} class={`tabular-nums ${META}`} style={{ lineHeight: REEL_HEIGHT, opacity: rolling() ? 0 : 1 }}>
        {props.digit}
      </Text>
      {rolling() ? (
        <View class="absolute inset-x-0 top-0" style={{ transform: [{ translateY: position }] }}>
          {DIGITS.map((digit) => <Text class={`tabular-nums ${META}`} style={{ lineHeight: REEL_HEIGHT }}>{digit}</Text>)}
        </View>
      ) : null}
    </View>
  );
}

function Latency(props: { ms: number; testID?: string }) {
  const label = computed(() => t("mobile.instances.heartbeat.latency", { ms: NUMBER_SLOT }).split(NUMBER_SLOT));
  const digits = computed(() => formatNumberToLocaleString(props.ms, "en", { useGrouping: false }).split(""));
  const places = computed(() => Array.from({ length: digits().length }, (_, index) => digits().length - index));
  return (
    <View
      class="flex-row items-center"
      accessibilityLabel={t("mobile.instances.heartbeat.latencyAria", { ms: props.ms })}
    >
      {label()[0] ? <Text accessibilityElementsHidden class={`whitespace-pre ${META}`}>{label()[0]}</Text> : null}
      <View class="flex-row text-foreground" style={{ direction: "ltr" }} accessibilityElementsHidden>
        <Each of={places()} key={(place) => place}>{(place) => {
          const index = () => digits().length - place();
          return <RollingDigit digit={digits()[index()]} testID={props.testID ? `${props.testID}-digit-${index()}` : undefined} />;
        }}</Each>
      </View>
      {label()[1] ? (
        <Text testID={props.testID ? `${props.testID}-unit` : undefined} accessibilityElementsHidden class={`whitespace-pre ${META}`}>
          {label()[1]}
        </Text>
      ) : null}
    </View>
  );
}

export function MobileConnectionHeartbeat(props: MobileConnectionHeartbeatProps) {
  const pings = signal(EMPTY_PINGS);
  const active = computed(() => props.active ?? (lifecycle() !== "background"));
  const beat = clockStep(() => active() && props.pingServer !== undefined, "beat");
  effect(() => {
    const pingServer = props.pingServer;
    pings.set(EMPTY_PINGS);
    if (!active() || !pingServer) return;
    let disposed = false;
    let next: number | undefined;
    let timeout: number | undefined;
    let request: AbortController | undefined;

    const ping = () => {
      const controller = new AbortController();
      request = controller;
      const finish = (latencyMs: number | null) => {
        if (disposed || request !== controller) return;
        clearTimeout(timeout);
        request = undefined;
        pings.update((current) => [...current.slice(-4), { beat: beat(), latencyMs }]);
        next = setTimeout(ping, 4_000);
      };
      timeout = setTimeout(() => {
        finish(null);
        controller.abort();
      }, 5_000);
      void Promise.resolve().then(() => {
        if (!controller.signal.aborted) return pingServer(controller.signal);
        return null;
      }).then(finish, () => finish(null));
    };

    ping();
    return () => {
      disposed = true;
      clearTimeout(next);
      clearTimeout(timeout);
      request?.abort();
    };
  });

  const latency = computed(() => pings().at(-1)?.latencyMs);
  const failed = computed(() => latency() === null);
  const hasLatency = computed(() => latency() !== undefined && latency() !== null);
  const traceColor = computed(() => token(latency() === undefined ? "muted-foreground" : failed() ? "status-error" : "status-success"));
  const traceTransition = createAnimatedValue(1);
  const tracePaint = signal<CanvasPaint>(traceColor());
  let previousColor = traceColor();
  effect(() => {
    const color = traceColor();
    if (color === previousColor) return;
    traceTransition.set(0);
    tracePaint.set(traceTransition.interpolate({ inputRange: [0, 1], outputRange: [previousColor, color] }));
    previousColor = color;
    void traceTransition.timing(1, { duration: 300, easing: "ease" });
  });
  cleanup(() => { void traceTransition.stop(); });
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;

  return (
    <>
      <View testID={props.testID} class="relative mt-3 w-full overflow-hidden rounded-[9px] bg-tile-inset" style={{ aspectRatio: WIDTH / HEIGHT }}>
        <Canvas
          accessibilityElementsHidden
          class="absolute inset-0"
          draw={(ctx, size) => {
            ctx.save();
            ctx.scale(size.width / WIDTH, size.height / HEIGHT);
            drawGrid(ctx);
            ctx.restore();
          }}
        />
        <Canvas
          accessibilityElementsHidden
          class="absolute inset-0"
          draw={(ctx, size) => {
            ctx.save();
            ctx.scale(size.width / WIDTH, size.height / HEIGHT);
            drawTrace(ctx, beat(), pings(), tracePaint());
            ctx.restore();
          }}
        />
      </View>
      <View class="h-9 flex-row items-center gap-3 pt-3">
        <View class="min-w-0 flex-1">
          {Object(props.status) !== props.status && props.status !== null && props.status !== undefined && props.status !== false && props.status !== true
            ? <Text>{props.status}</Text>
            : props.status}
        </View>
        <View class={`flex-row shrink-0 items-center gap-1.5 ${failed() ? "text-status-error-text" : "text-muted-foreground"}`}>
          <Image testID={part("pulse")} class="size-4 shrink-0 tint-current" src={icons.pulse} accessibilityElementsHidden />
          {failed() ? <Text testID={part("no-answer")} class={META}>{t("mobile.instances.heartbeat.noAnswer")}</Text> : null}
          {hasLatency() ? <Latency ms={latency() ?? 0} testID={props.testID} /> : null}
        </View>
      </View>
    </>
  );
}
