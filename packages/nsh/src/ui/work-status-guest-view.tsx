import { Canvas, cleanup, context, effect, signal, Text, token, untracked, View } from "nsh";
import type { JSX } from "nsh";
import type {
  GuestStatusAction,
  GuestStatusActionEvent,
  GuestStatusChartUnit,
  GuestStatusChip,
  GuestStatusContent,
  GuestStatusRow,
  GuestStatusTone,
  GuestStatusView,
} from "@openchamber/sdk";
import { isGuestIconName } from "@/lib/guests/icon";
import type { GuestStatusControlBinding } from "@/lib/guests/status-controls";
import type { GuestStatusViewFailure } from "@/lib/guests/status-view";

import { BusyDots } from "./busy-dots";
import { Button } from "./button";
import { cx } from "./class-names";
import { DropdownMenu, DropdownMenuRadioGroup, DropdownMenuRadioItem } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { icons } from "./icons";
import type { IconName } from "./icons";
import { Switch } from "./switch";
import { toast } from "./toast";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";
import { WorkStatusPill } from "./work-status-primitives";
import { registerWorkStatusPopup } from "./work-status-toggles";
import { currentIntlLocale, t } from "../lib/i18n";
import { NumberFormat } from "../lib/i18n/intl";

export type GuestStatusActionResult = { ok: true } | { ok: false; message: string | null };

type SummaryListener = (summary: GuestStatusView["summary"]) => void;

export type GuestStatusViewBodyProps = {
  guestId: string;
  source: { path: string; interval: number };
  directory: string | null;
  sessionId: string | null;
  onStatusControls: (binding: GuestStatusControlBinding | null) => void;
  onSummary?: SummaryListener;
  view?: GuestStatusView | null;
  failure?: GuestStatusViewFailure | null;
  postAction?: (event: GuestStatusActionEvent) => Promise<GuestStatusActionResult>;
  refresh?: () => Promise<void>;
  openUrl?: (url: string) => void;
  touch?: boolean;
  testID?: string;
};

type ToneToken = "surface-muted-foreground" | "primary" | "status-success" | "status-warning" | "status-error" | "status-info";

const TONE_TOKEN = {
  default: undefined,
  muted: "surface-muted-foreground",
  accent: "primary",
  success: "status-success",
  warning: "status-warning",
  error: "status-error",
  info: "status-info",
} satisfies Record<GuestStatusTone, ToneToken | undefined>;

const STROKE_FILL = {
  default: "bg-surface-foreground",
  muted: "bg-surface-muted-foreground",
  accent: "bg-primary",
  success: "bg-status-success",
  warning: "bg-status-warning",
  error: "bg-status-error",
  info: "bg-status-info",
} satisfies Record<GuestStatusTone, string>;

const TONE_TEXT = {
  default: "",
  muted: "text-surface-muted-foreground",
  accent: "text-primary",
  success: "text-status-success",
  warning: "text-status-warning",
  error: "text-status-error",
  info: "text-status-info",
} satisfies Record<GuestStatusTone, string>;

const TONE_PILL = {
  default: "",
  muted: "",
  accent: "text-primary bg-primary/18",
  success: "text-status-success bg-status-success/18",
  warning: "text-status-warning bg-status-warning/18",
  error: "text-status-error bg-status-error/18",
  info: "text-status-info bg-status-info/18",
} satisfies Record<GuestStatusTone, string>;

const strokeToken = (tone: GuestStatusTone | undefined) => TONE_TOKEN[tone ?? "accent"] ?? "surface-foreground";

const strokeFill = (tone: GuestStatusTone | undefined) => STROKE_FILL[tone ?? "accent"];

const toneText = (tone: GuestStatusTone | undefined) => (tone ? TONE_TEXT[tone] : "");

const pillTone = (tone: GuestStatusTone | undefined) => (tone ? TONE_PILL[tone] : "");

const withAlpha = (color: string, alpha: number) => {
  const base = color.length >= 9 ? parseInt(color.slice(7, 9), 16) / 255 : 1;
  const channel = Math.round(base * alpha * 255).toString(16).padStart(2, "0");
  return `${color.slice(0, 7)}${channel}`;
};

type PillColors = { color?: string; background?: string };

const pillStyle = (tone: GuestStatusTone | undefined): PillColors => {
  const name = tone ? TONE_TOKEN[tone] : undefined;
  if (!name || tone === "muted") return {};
  const color = token(name);
  return { color, background: withAlpha(color, 0.18) };
};

const BYTE_UNITS = ["B", "KB", "MB", "GB", "TB"] as const;

const formatNumber = (value: number, digits: number): string =>
  new NumberFormat(currentIntlLocale(), { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);

const formatPoint = (value: number, unit: GuestStatusChartUnit | undefined): string => {
  if (unit === "percent") return `${formatNumber(value, value < 10 ? 1 : 0)}%`;
  if (unit === "bytes") {
    let size = value;
    let index = 0;
    while (size >= 1024 && index < BYTE_UNITS.length - 1) {
      size /= 1024;
      index += 1;
    }
    return `${formatNumber(size, index === 0 ? 0 : 1)} ${BYTE_UNITS[index]}`;
  }
  return new NumberFormat(currentIntlLocale(), { maximumFractionDigits: 1 }).format(value);
};

type ActionState = {
  busy: () => ReadonlySet<string>;
  chosen: () => ReadonlyMap<string, string>;
  act: (event: GuestStatusActionEvent) => void;
  openUrl: (url: string) => void;
  touch: () => boolean;
};

const EMPTY_SET: ReadonlySet<string> = new Set();
const EMPTY_CHOICES: ReadonlyMap<string, string> = new Map();

const Actions = context<ActionState>({
  busy: () => EMPTY_SET,
  chosen: () => EMPTY_CHOICES,
  act: () => undefined,
  openUrl: () => undefined,
  touch: () => false,
});

const TOUCH_CONTROL_CLASS = "h-9 max-w-[8rem] px-3";

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

function Bar(props: { value: number; tone?: GuestStatusTone; testID?: string }) {
  const shown = () => Math.max(0, Math.min(100, props.value));
  return (
    <View testID={props.testID} class="h-1 min-w-0 flex-1 flex-row overflow-hidden rounded-full bg-chat-divider">
      <View class={`h-full rounded-full ${strokeFill(props.tone)}`} style={{ width: `${shown()}%` }} />
    </View>
  );
}

const CHART_WIDTH = 100;
const CHART_HEIGHT = 16;

type ChartContent = Extract<GuestStatusContent, { kind: "chart" }>;

function Chart(props: ChartContent & { testID?: string }) {
  const hovered = signal<number | null>(null);
  let width = 0;
  const top = () => props.max ?? Math.max(1, ...props.values);
  const label = () => {
    const index = hovered();
    const point = index === null ? undefined : props.values[index];
    if (index === null || point === undefined) return null;
    const ago = Math.round((props.values.length - 1 - index) * (props.step ?? 0));
    return ago === 0
      ? t("chat.workStatus.guestView.pointNow", { value: formatPoint(point, props.unit) })
      : t("chat.workStatus.guestView.pointAgo", { value: formatPoint(point, props.unit), seconds: String(ago) });
  };
  return (
    <Tooltip
      triggerTestID={props.testID}
      triggerClass="h-4 min-w-0 flex-1"
      open={label() !== null}
      side="top"
      sideOffset={4}
      testID={part(props.testID, "tooltip")}
      content={<Text class="tabular-nums">{label() ?? ""}</Text>}
    >
      <Canvas
        class="size-full"
        accessibilityElementsHidden
        onLayout={(event) => {
          width = event.bounds.size.width;
        }}
        onMouseMove={(event) => {
          const count = untracked(() => props.values.length);
          if (count === 0) return;
          const share = width > 0 ? event.position.x / width : 1;
          hovered.set(Math.max(0, Math.min(count - 1, Math.round(share * (count - 1)))));
        }}
        onMouseLeave={() => hovered.set(null)}
        draw={(cx, size) => {
          const values = props.values;
          if (values.length === 0) return;
          const peak = top();
          const color = token(strokeToken(props.tone));
          const sx = size.width / CHART_WIDTH;
          const sy = size.height / CHART_HEIGHT;
          const x = (index: number) => (values.length < 2 ? CHART_WIDTH : (index / (values.length - 1)) * CHART_WIDTH) * sx;
          const y = (value: number) => (CHART_HEIGHT - 1 - (Math.min(value, peak) / peak) * (CHART_HEIGHT - 2)) * sy;
          const line = () => {
            values.forEach((value, index) => {
              if (index === 0) cx.moveTo(x(index), y(value));
              else cx.lineTo(x(index), y(value));
            });
          };
          cx.beginPath();
          line();
          cx.lineTo(CHART_WIDTH * sx, CHART_HEIGHT * sy);
          cx.lineTo(x(0), CHART_HEIGHT * sy);
          cx.closePath();
          cx.fillStyle = withAlpha(color, 0.18);
          cx.fill();
          cx.beginPath();
          line();
          cx.strokeStyle = color;
          cx.lineWidth = 1.5;
          cx.lineJoin = "round";
          cx.stroke();
        }}
      />
    </Tooltip>
  );
}

const CHIP_CLASS = "shrink-0 rounded-full px-1.5 py-px text-[11px] font-medium leading-4 tabular-nums";

function Chip(props: { chip: GuestStatusChip; testID?: string }) {
  const actions = Actions();
  const fallback = () => !props.chip.tone || props.chip.tone === "default" || props.chip.tone === "muted";
  return () => {
    const url = props.chip.url;
    if (!url) {
      return (
        <Text
          testID={props.testID}
          class={cx(CHIP_CLASS, fallback() ? "bg-interactive-hover text-muted-foreground" : pillTone(props.chip.tone))}
        >
          {props.chip.label}
        </Text>
      );
    }
    return (
      <Tooltip
        side="top"
        sideOffset={6}
        content={
          <View style={{ direction: "ltr" }}>
            <Text>{url}</Text>
          </View>
        }
      >
        <TooltipPressable
          testID={props.testID}
          role="button"
          accessibilityLabel={props.chip.label}
          onPress={() => actions.openUrl(url)}
          class={cx(
            CHIP_CLASS,
            "transition-opacity hover:opacity-80",
            fallback() ? "bg-interactive-hover text-muted-foreground hover:text-foreground" : pillTone(props.chip.tone),
          )}
        >
          <Text>{props.chip.label}</Text>
        </TooltipPressable>
      </Tooltip>
    );
  };
}

type SegmentedContent = Extract<GuestStatusContent, { kind: "segmented" }>;

function Segmented(props: SegmentedContent & { testID?: string }) {
  const actions = Actions();
  const current = () => actions.chosen().get(props.id) ?? props.value;
  return (
    <View testID={props.testID} role="group" accessibilityLabel={props.label} class="min-w-0 flex-1 flex-row items-center gap-1">
      {props.options.map((option) => (
        <Button
          testID={part(props.testID, `option-${option.value}`)}
          variant="chip"
          size="xs"
          pressed={option.value === current()}
          disabled={props.disabled === true || actions.busy().has(props.id)}
          onPress={() => {
            if (option.value !== current()) actions.act({ id: props.id, value: option.value });
          }}
          class={actions.touch() ? TOUCH_CONTROL_CLASS : undefined}
          label={option.label}
        />
      ))}
    </View>
  );
}

function Content(props: { content: GuestStatusContent; testID?: string; chipID: (chip: GuestStatusChip) => string | undefined }) {
  return () => {
    const content = props.content;
    switch (content.kind) {
      case "bar":
        return <Bar testID={props.testID} value={content.value} tone={content.tone} />;
      case "chart":
        return <Chart testID={props.testID} {...content} />;
      case "chips":
        return (
          <View testID={props.testID} class="min-w-0 flex-1 flex-row flex-wrap items-center gap-1">
            {content.chips.map((chip) => <Chip testID={props.chipID(chip)} chip={chip} />)}
          </View>
        );
      case "text":
        return (
          <Text testID={props.testID} class={cx("min-w-0 flex-1 truncate", toneText(content.tone))}>
            {content.text}
          </Text>
        );
      case "segmented":
        return <Segmented testID={props.testID} {...content} />;
    }
  };
}

const CONFIRM_MS = 4_000;

type ButtonAction = Extract<GuestStatusAction, { kind: "button" }>;

function ActionButton(props: ButtonAction & { testID?: string }) {
  const actions = Actions();
  const armed = signal(false);
  effect(() => {
    if (!armed()) return;
    const timer = setTimeout(() => armed.set(false), CONFIRM_MS);
    return () => clearTimeout(timer);
  });
  const shown = () => (armed() && props.confirm ? props.confirm : props.label);
  const busy = () => actions.busy().has(props.id);
  return (
    <Tooltip
      triggerClass="flex-row"
      side="top"
      sideOffset={6}
      testID={part(props.testID, "tooltip")}
      content={<Text>{shown()}</Text>}
    >
      <Button
        testID={props.testID}
        variant={props.variant === "outline" ? "outline" : props.variant === "destructive" ? "destructive" : "ghost"}
        size="xs"
        disabled={props.disabled === true || busy()}
        accessibilityLabel={shown()}
        onPress={() => {
          if (props.confirm && !armed()) {
            armed.set(true);
            return;
          }
          armed.set(false);
          actions.act({ id: props.id });
        }}
        class={cx("max-w-[8rem]", actions.touch() && TOUCH_CONTROL_CLASS)}
      >
        <Text class="truncate">{shown()}</Text>
      </Button>
    </Tooltip>
  );
}

type SwitchAction = Extract<GuestStatusAction, { kind: "switch" }>;

function ActionSwitch(props: SwitchAction & { testID?: string }) {
  const actions = Actions();
  const current = () => {
    const choice = actions.chosen().get(props.id);
    return choice === undefined ? props.checked : choice === "on";
  };
  const busy = () => actions.busy().has(props.id);
  return (
    <Tooltip triggerClass="flex-row" side="top" sideOffset={6} content={<Text>{props.label}</Text>}>
      <Switch
        testID={props.testID}
        label={props.label}
        checked={current()}
        disabled={props.disabled === true || busy()}
        loading={busy()}
        onChange={(next) => actions.act({ id: props.id, value: next ? "on" : "off" })}
      />
    </Tooltip>
  );
}

type SelectAction = Extract<GuestStatusAction, { kind: "select" }>;

function ActionSelect(props: SelectAction & { testID?: string }) {
  const actions = Actions();
  const current = () => actions.chosen().get(props.id) ?? props.value;
  const selected = () => props.options.find((option) => option.value === current())?.label ?? current();
  const open = signal(false);
  // The menu is a popup the card opened: a press anywhere in its box keeps the card open.
  const popup = registerWorkStatusPopup(open);
  cleanup(popup.remove);
  return (
    <DropdownMenu
      align="end"
      onOpenChange={(next) => open.set(next)}
      onPosition={({ bounds }) => popup.setBounds(bounds)}
      contentClass="min-w-32"
      testID={part(props.testID, "menu")}
      trigger={
        <Tooltip triggerClass="flex-row" side="top" sideOffset={6} content={<Text>{props.label}</Text>}>
          <Button
            testID={props.testID}
            variant="ghost"
            size="xs"
            accessibilityLabel={`${props.label}: ${selected()}`}
            disabled={props.disabled === true || actions.busy().has(props.id)}
            class={cx("max-w-[8rem] gap-1", actions.touch() && TOUCH_CONTROL_CLASS)}
          >
            <Text class="min-w-0 truncate">{selected()}</Text>
            <Icon name="arrow-down-s" class="size-3 shrink-0" />
          </Button>
        </Tooltip>
      }
    >
      <DropdownMenuRadioGroup
        value={current()}
        onValueChange={(next) => {
          if (next !== current()) actions.act({ id: props.id, value: next });
        }}
      >
        {props.options.map((option) => (
          <DropdownMenuRadioItem testID={part(props.testID, `option-${option.value}`)} value={option.value} label={option.label} truncate />
        ))}
      </DropdownMenuRadioGroup>
    </DropdownMenu>
  );
}

function Action(props: { action: GuestStatusAction; testID?: string }) {
  return () => {
    const action = props.action;
    switch (action.kind) {
      case "button":
        return <ActionButton testID={props.testID} {...action} />;
      case "switch":
        return <ActionSwitch testID={props.testID} {...action} />;
      case "select":
        return <ActionSelect testID={props.testID} {...action} />;
    }
  };
}

const NOTE_TONE = {
  info: "text-status-info bg-status-info-background",
  warning: "text-status-warning bg-status-warning-background",
  error: "text-status-error bg-status-error-background",
} satisfies Record<"info" | "warning" | "error", string>;

function Note(props: { text: string; tone?: "muted" | "info" | "warning" | "error"; testID?: string }) {
  return () => {
    const tone = props.tone ?? "muted";
    return tone === "muted" ? (
      <View testID={props.testID} class="px-1 py-1 text-[12px] leading-4 text-muted-foreground">
        <Text>{props.text}</Text>
      </View>
    ) : (
      <View testID={props.testID} class={`mx-1 mb-1 rounded-md px-2 py-1.5 text-[12px] leading-4 ${NOTE_TONE[tone]}`}>
        <Text>{props.text}</Text>
      </View>
    );
  };
}

const ROW_TOOLTIP_CLASS = "max-w-[320px] whitespace-normal text-start";

type LineRow = Extract<GuestStatusRow, { kind: "line" }>;

const isIconName = (name: string): name is IconName => Object.hasOwn(icons, name);

const rowIcon = (name: string | undefined): IconName | null => (name && isGuestIconName(name) && isIconName(name) ? name : null);

function Line(props: { row: LineRow; testID?: string }) {
  const actions = Actions();
  return () => {
    const row = props.row;
    const icon = rowIcon(row.icon);
    const labelTooltip = row.tooltip && row.content?.kind === "chart" ? row.tooltip : null;
    const rowTooltip = labelTooltip ? null : row.tooltip ?? null;
    const labelClass = cx("min-w-0", row.content ? "w-24 shrink-0" : "flex-1");
    const label = labelTooltip ? (
      <Tooltip
        triggerClass={labelClass}
        triggerTestID={part(props.testID, "label")}
        delay={300}
        side="top"
        sideOffset={4}
        class={ROW_TOOLTIP_CLASS}
        content={<Text>{labelTooltip}</Text>}
      >
        <Text class="truncate">{row.label}</Text>
      </Tooltip>
    ) : (
      <Text testID={part(props.testID, "label")} class={cx(labelClass, "truncate")}>
        {row.label}
      </Text>
    );
    const body = (
      <View
        testID={props.testID}
        class={cx(
          "min-h-7 w-full flex-row items-center gap-2 rounded-md text-start text-[13px] leading-[19.5px] text-muted-foreground",
          actions.touch() ? "px-2.5" : "px-1",
        )}
      >
        {row.dot ? (
          <View testID={part(props.testID, "dot")} accessibilityElementsHidden class={`size-1.5 shrink-0 rounded-full ${strokeFill(row.dot)}`} />
        ) : null}
        {icon ? <Icon testID={part(props.testID, "icon")} name={icon} class="size-[0.8125rem] shrink-0 text-muted-foreground" /> : null}
        {label}
        {row.content ? (
          <Content
            testID={part(props.testID, "content")}
            content={row.content}
            chipID={(chip) => part(props.testID, `chip-${chip.id}`)}
          />
        ) : null}
        {row.badge ? (
          <WorkStatusPill testID={part(props.testID, "badge")} touch={actions.touch()} {...pillStyle(row.badge.tone)}>
            {row.badge.label}
          </WorkStatusPill>
        ) : null}
        {row.value ? (
          <Text testID={part(props.testID, "value")} class={cx("shrink-0 tabular-nums", toneText(row.valueTone))}>
            {row.value}
          </Text>
        ) : null}
        {row.actions?.map((action) => <Action testID={part(props.testID, `action-${action.id}`)} action={action} />)}
      </View>
    );
    return rowTooltip ? (
      <Tooltip delay={300} side="top" sideOffset={4} class={ROW_TOOLTIP_CLASS} content={<Text>{rowTooltip}</Text>}>
        {body}
      </Tooltip>
    ) : (
      body
    );
  };
}

function Row(props: { row: GuestStatusRow; testID?: string }) {
  return () => {
    const row = props.row;
    return row.kind === "note" ? <Note testID={props.testID} text={row.text} tone={row.tone} /> : <Line testID={props.testID} row={row} />;
  };
}

const failureText = (failure: GuestStatusViewFailure) =>
  t(failure === "invalid" ? "chat.workStatus.guestView.invalid" : "chat.workStatus.guestView.unreachable");

export function GuestStatusViewBody(props: GuestStatusViewBodyProps) {
  const busy = signal<ReadonlySet<string>>(EMPTY_SET);
  const chosen = signal<ReadonlyMap<string, string>>(EMPTY_CHOICES);
  const refresh = () => props.refresh?.() ?? Promise.resolve();

  const act = (event: GuestStatusActionEvent) => {
    busy.set(new Set(busy()).add(event.id));
    if (event.value !== undefined) chosen.set(new Map(chosen()).set(event.id, event.value));
    const forget = () => {
      const current = chosen();
      if (!current.has(event.id)) return;
      const next = new Map(current);
      next.delete(event.id);
      chosen.set(next);
    };
    const post = props.postAction ?? (() => Promise.resolve<GuestStatusActionResult>({ ok: true }));
    void post(event).then(async (result) => {
      const next = new Set(busy());
      next.delete(event.id);
      busy.set(next);
      if (!result.ok) {
        forget();
        toast.error(result.message ?? t("chat.workStatus.guestView.actionFailed"));
        void refresh();
        return;
      }
      await refresh();
      forget();
    });
  };

  const openUrl = (url: string) => props.openUrl?.(url);

  effect(() => {
    const view = props.view;
    if (view) untracked(() => props.onSummary?.(view.summary));
  });

  effect(() => {
    const viewControls = props.view?.controls;
    const held = busy();
    const picked = chosen();
    const controls = viewControls?.map((control) => {
      const disabled = control.disabled === true || held.has(control.id);
      return control.kind === "select" ? { ...control, value: picked.get(control.id) ?? control.value, disabled } : { ...control, disabled };
    });
    untracked(() => props.onStatusControls(controls && controls.length > 0 ? { controls, dispatch: act } : null));
  });
  cleanup(() => untracked(() => props.onStatusControls(null)));

  const state: ActionState = { busy, chosen, act, openUrl, touch: () => props.touch === true };

  return () => {
    const view = props.view ?? null;
    const failure = props.failure ?? null;
    if (!view) {
      return failure ? (
        <Note testID={props.testID} text={failureText(failure)} tone="error" />
      ) : (
        <View testID={props.testID} class="flex-row items-center px-1 py-1 text-[12px] leading-4 text-muted-foreground">
          <Text>{t("chat.workStatus.guestView.reading")}</Text>
          <BusyDots />
        </View>
      );
    }
    const rows: JSX.Element =
      view.rows.length === 0 ? (
        <Note testID={part(props.testID, "empty")} text={t("chat.workStatus.guestView.empty")} />
      ) : (
        view.rows.map((row) => <Row testID={part(props.testID, row.id)} row={row} />)
      );
    return (
      <Actions.Provider value={state}>
        <View class="w-full">
          {failure ? <Note testID={part(props.testID, "failure")} text={failureText(failure)} tone="error" /> : null}
          <View testID={props.testID} class={cx("w-full", failure && "opacity-60")}>
            {rows}
          </View>
        </View>
      </Actions.Provider>
    );
  };
}
