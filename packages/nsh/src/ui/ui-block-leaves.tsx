import { signal, Text, View } from "nsh";
import type { z } from "zod";

import { blockProps } from "@/components/chat/uiBlocks/catalog";

import { direction, t } from "../lib/i18n";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { display, historyCell, Markdown, numberSchema, StatsRowContext } from "./ui-block-context";
import { Box } from "./ui-block-frame";
import { formatNumber, InCardContext, parseProps, plotColor, type NodeProps } from "./ui-block-kit";
import { Sparkline } from "./ui-block-sparkline";
import { BADGE, badgeSize, badgeTone, inlineBadgeTone, META, MICRO, SurfaceContext, toneFill, toneText } from "./ui-block-tones";

export function BlockText(props: NodeProps) {
  return () => {
    const value = parseProps(blockProps.Text, props.props);
    return value ? <Markdown source={value.markdown} /> : null;
  };
}

export function Badge(props: NodeProps & { inline?: boolean }) {
  const surface = SurfaceContext();
  return () => {
    const value = parseProps(blockProps.Badge, props.props);
    if (!value) return null;
    if (props.inline) {
      return (
        <View class={cx("min-w-0 flex-row items-center gap-1.5", inlineBadgeTone[value.tone ?? "neutral"])}>
          <View class="size-1.5 shrink-0 rounded-full bg-current" />
          <Text class={cx("min-w-0 shrink [overflow-wrap:anywhere]", META)}>{value.label}</Text>
        </View>
      );
    }
    return (
      <View class={cx(BADGE, badgeSize[surface], badgeTone[value.tone ?? "neutral"])}>
        <Text>{value.label}</Text>
      </View>
    );
  };
}

export function Callout(props: NodeProps) {
  return () => {
    const value = parseProps(blockProps.Callout, props.props);
    if (!value) return null;
    const tone = value.tone ?? "neutral";
    const icon = tone === "error" || tone === "warning" ? "error-warning" : tone === "success" ? "checkbox-circle" : "information";
    const banner = tone === "error" || tone === "warning";
    return (
      <View class={cx("flex-row gap-2", banner ? cx("rounded-xl px-3 py-2", toneFill[tone]) : "px-1")}>
        <Icon name={icon} class={cx("mt-[3px] size-4 shrink-0", toneText[tone])} />
        <View class="min-w-0 flex-1 flex-row flex-wrap items-baseline gap-x-1.5">
          {value.title ? <Text class={cx("font-medium", banner && toneText[tone])}>{value.title}</Text> : null}
          <View class="min-w-0 max-w-full"><Markdown source={value.markdown} class="w-fit!" /></View>
        </View>
      </View>
    );
  };
}

export function KeyValue(props: NodeProps) {
  return () => {
    const value = parseProps(blockProps.KeyValue, props.props);
    if (!value) return null;
    return (
      <View class="max-w-lg grid items-baseline gap-x-6 gap-y-1.5" style={{ gridTemplateColumns: "fit-content(55%) minmax(0, 1fr)" }}>
        {value.items.map((item) => (
          <>
            <Text class={cx("min-w-0 text-muted-foreground [overflow-wrap:anywhere]", META)}>{item.label}</Text>
            <Text class={cx("min-w-0 font-medium tabular-nums [overflow-wrap:anywhere]", numberSchema.safeParse(item.value).success && "text-end", META)}>
              {display(item.value)}
            </Text>
          </>
        ))}
      </View>
    );
  };
}

const tableCell = (cell: string | number | undefined) =>
  cell === undefined ? ""
    : numberSchema.safeParse(cell).success
      ? display(cell)
      : String(cell)
          .replace(/(\\*)\|/g, (match, slashes: string) => (slashes.length % 2 ? match : `${slashes}\\|`))
          .replace(/\r?\n/g, " ");

type TableCell = z.infer<typeof blockProps.Table>["rows"][number][number];
const cellSource = (cell: TableCell | undefined) => (Array.isArray(cell) ? `\u200B${JSON.stringify(cell)}` : tableCell(cell));

export function Table(props: NodeProps) {
  const inCard = InCardContext();
  return () => {
    const value = parseProps(blockProps.Table, props.props);
    if (!value || value.columns.length === 0) return null;
    const numeric = value.columns.map((_, index) => value.rows.length > 0 && value.rows.every((row) => numberSchema.safeParse(row[index]).success));
    const lines = [
      `| ${value.columns.map((column) => tableCell(column)).join(" | ")} |`,
      `| ${numeric.map((isNumeric) => (isNumeric ? "---:" : "---")).join(" | ")} |`,
      ...value.rows.map((row) => `| ${value.columns.map((_, index) => cellSource(row[index])).join(" | ")} |`),
    ];
    return <Markdown source={lines.join("\n")} cardTables={inCard} tableCell={historyCell} />;
  };
}

const deltaDirection = (delta: string) => (/^\+/.test(delta) ? "up" : /^[-−]/.test(delta) ? "down" : null);

export function Stat(props: NodeProps) {
  const statsRow = StatsRowContext();
  const surface = SurfaceContext();
  const pointed = signal<number | null>(null);
  return () => {
    const value = parseProps(blockProps.Stat, props.props);
    if (!value) return null;
    const history = value.history;
    const shown = () => {
      const index = pointed();
      const current = history && index !== null && index < history.length ? history[index] : value.value;
      return current == null ? "–" : display(current);
    };
    const direction = value.delta ? deltaDirection(value.delta) : null;
    return (
      <Box class={cx("max-w-full flex-row items-center justify-between gap-3", statsRow ? "w-full" : history ? "w-80" : "w-fit min-w-40")}>
        <View class="min-w-0 shrink gap-1">
          <Text class={cx("text-muted-foreground", META)}>{value.label}</Text>
          <Text class="text-[26px] leading-[32px] font-semibold tracking-[-0.01em] tabular-nums [overflow-wrap:anywhere]">{shown}</Text>
          {value.delta ? (
            <View class={cx(BADGE, badgeSize[surface], "gap-0.5 tabular-nums", badgeTone[value.tone ?? "neutral"])}>
              {direction ? <Icon name={direction === "up" ? "arrow-up" : "arrow-down"} class="size-3" /> : null}
              <Text>{direction ? value.delta.slice(1) : value.delta}</Text>
            </View>
          ) : null}
        </View>
        {history ? <Sparkline values={history} onPoint={(index) => pointed.set(index)} /> : null}
      </Box>
    );
  };
}

export function Progress(props: NodeProps) {
  const surface = SurfaceContext();
  const width = signal(0);
  return () => {
    const value = parseProps(blockProps.Progress, props.props);
    if (!value) return null;
    const max = value.max ?? 100;
    const share = Math.max(0, Math.min(1, value.value / max));
    const done = share >= 1;
    const segmented = Number.isInteger(max) && max >= 2 && max <= 40 && Number.isInteger(value.value);
    const segment = width() / max;
    const solid = surface === "document" ? "#000000" : "#000000e6";
    const percent = done ? 100 : Math.max(0, Math.min(99, Math.floor((value.value * 100) / max)));
    return (
      <View class="gap-1.5">
        <View class="flex-row items-baseline justify-between gap-3">
          <Text class="min-w-0 shrink truncate">{value.label}</Text>
          <View class="shrink-0 flex-row items-baseline gap-2 tabular-nums">
            {max !== 100 ? (
              <Text class={cx("text-muted-foreground", META)}>{t("chat.uiBlock.progress.ofTotal", { value: formatNumber(value.value), max: formatNumber(max) })}</Text>
            ) : null}
            <View class={cx("flex-row items-center gap-0.5", done && "text-status-success")}>
              {done ? <Icon name="check" class="size-3.5" /> : null}
              <Text class="font-semibold">{`${percent}%`}</Text>
            </View>
          </View>
        </View>
        <View
          class={cx("overflow-hidden bg-foreground/6", segmented ? "h-3.5 rounded-sm" : "h-2 rounded-full")}
          style={segmented && segment > 2 ? { maskImage: `repeating-linear-gradient(to ${direction() === "rtl" ? "left" : "right"}, ${solid} 0px, ${solid} ${segment - 2}px, transparent ${segment - 2}px, transparent ${segment}px)` } : undefined}
          onLayout={(event) => width.set(event.bounds.size.width)}
          role="progressbar"
          accessibilityLabel={value.label}
          accessibilityValue={{ now: value.value, min: 0, max }}
        >
          <View class={cx("h-full", segmented ? "rounded-sm" : "rounded-full", done && "bg-status-success")} style={{ width: `${share * 100}%`, backgroundColor: done ? undefined : plotColor(0) }} />
        </View>
      </View>
    );
  };
}

type StepItems = z.infer<typeof blockProps.Steps>["items"];
type StepStatus = StepItems[number]["status"];

function StepMark(props: { status: StepStatus; index: number }) {
  const base = "size-[18px] shrink-0 items-center justify-center rounded-full";
  if (props.status === "done") {
    return (
      <View class={cx(base, "bg-status-success-background text-status-success-text")}>
        <Icon name="check" class="size-3" />
      </View>
    );
  }
  if (props.status === "blocked") {
    return (
      <View class={cx(base, "bg-status-error")}>
        <Text class="text-[11px] font-bold text-background">!</Text>
      </View>
    );
  }
  if (props.status === "current") {
    return (
      <View class={cx(base, "bg-status-info-background")}>
        <View class="size-2 rounded-full bg-status-info" />
      </View>
    );
  }
  return (
    <View class={cx(base, "border-[1.5px] border-foreground/22")}>
      <Text class={cx(MICRO, "tabular-nums", props.status === "todo" ? "text-muted-foreground" : "text-foreground")}>{String(props.index + 1)}</Text>
    </View>
  );
}

const stepTitleTone = {
  done: "",
  current: "text-status-info-text",
  blocked: "text-status-error-text",
  todo: "text-muted-foreground",
} satisfies Record<NonNullable<StepStatus>, string>;

const STEP_MIN_WIDTH = 112;

function StepText(props: { item: StepItems[number] }) {
  return (
    <>
      <View class="flex-row flex-wrap items-baseline justify-between gap-x-2">
        <Text class={cx("min-w-0 font-medium", props.item.status ? stepTitleTone[props.item.status] : "")}>{props.item.title}</Text>
        {props.item.duration ? <Text class={cx("tabular-nums text-muted-foreground", META)}>{props.item.duration}</Text> : null}
      </View>
      <Markdown source={props.item.markdown} class={cx("text-muted-foreground", META)} />
    </>
  );
}

export function Steps(props: NodeProps) {
  const width = signal(0);
  return () => {
    const value = parseProps(blockProps.Steps, props.props);
    if (!value) return null;
    const items = value.items;
    const row = value.direction === "row" && width() >= items.length * STEP_MIN_WIDTH;
    return (
      <View class="ps-[3px] pt-[3px]" onLayout={(event) => width.set(event.bounds.size.width)}>
        {row ? (
          <View class="flex-row" role="list">
            {items.map((item, index) => (
              <View class="min-w-0 flex-1 gap-1.5">
                <View class="flex-row items-center">
                  <StepMark status={item.status} index={index} />
                  {index < items.length - 1 ? <View class="mx-1.5 h-px flex-1 bg-edge" /> : null}
                </View>
                <View class="min-w-0 pe-3">
                  <StepText item={item} />
                </View>
              </View>
            ))}
          </View>
        ) : (
          <View role="list">
            {items.map((item, index) => (
              <View class="flex-row gap-2.5">
                <View class={cx("items-center pt-[3px]", index < items.length - 1 && "min-h-[2.5625rem]")}>
                  <StepMark status={item.status} index={index} />
                  {index < items.length - 1 ? <View class="my-1 min-h-3 w-px flex-1 bg-edge" /> : null}
                </View>
                <View class={cx("min-w-0 flex-1", index < items.length - 1 && "pb-3")}>
                  <StepText item={item} />
                </View>
              </View>
            ))}
          </View>
        )}
      </View>
    );
  };
}
