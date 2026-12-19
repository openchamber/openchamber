import { Canvas, context, effect, signal, Text, token, untracked, View } from "nsh";
import type { JSX } from "nsh";
import type { z } from "zod";
import { z as zod } from "zod";
import {
  answeringFrame,
  blockDecisions,
  blockFields,
  blockName,
  blockNode,
  blockPath,
  blockProps,
  cardDecision,
  decisionOf,
  decisionTitles,
  DEFAULT_TIME,
  NO_EXTENSION_BLOCKS,
  noteSlot,
  parseUiBlock,
  sliderStart,
  tones,
} from "@/components/chat/uiBlocks/catalog";
import type { BlockPath, BlockValue, ExtensionBlocks } from "@/components/chat/uiBlocks/catalog";
import {
  answerFieldNotes,
  describeUiBlockAnswer,
  describeUiBlockReplyAnswer,
  pageAnswerNamesButton,
} from "@/components/chat/uiBlocks/answer";
import type { UiBlockAnswer, UiBlockAnswerData, UiBlockFieldValue, UiBlockReplyAnswerData } from "@/components/chat/uiBlocks/answer";
import { axisTicks } from "@/components/chat/uiBlocks/axisTicks";
import { localizedProblem } from "@/components/chat/uiBlocks/strayQuote";
import type { ReplyDraftStorage } from "@/hooks/useReplyDraftPersistence";

import { t, translate } from "../lib/i18n";
import { Button as UiButton } from "./button";
import { Choice } from "./choice-field";
import { cx } from "./class-names";
import { DatePicker, TimePill } from "./date-time/date-time";
import { calendarPreferences } from "./date-time/calendar-preferences";
import { ExtensionBlockFrame } from "./extension-block-frame";
import { Icon } from "./icon";
import { Input as FieldInput } from "./input/input";
import { MarkdownContent } from "./markdown-renderer";
import { NoteField, NoteOnlyButton, NoteToggle, ShortTextarea } from "./note-field";
import { SortableTabsStrip } from "./sortable-tabs-strip";
import { sparkline } from "./ui-block-sparkline";

export type UiBlockHost =
  | { kind: "page"; submit: ((answer: UiBlockAnswer) => Promise<void>) | null; answered: UiBlockAnswerData | null }
  | { kind: "reply"; submit: ((answer: UiBlockReplyAnswerData, text: string) => Promise<void>) | null; answered: UiBlockReplyAnswerData | null };

export type Chosen = ReadonlyMap<string, string | null>;
export type Notes = ReadonlyMap<string, string>;

export type FormState = {
  values: Record<string, UiBlockFieldValue>;
  setValue: (name: string, value: UiBlockFieldValue) => void;
  press: (button: string, value?: string) => void;
  disabled: boolean;
  chosen: Chosen;
  folds: boolean;
  titles: ReadonlySet<string>;
  notes: Notes;
  setNote: (decision: string, note: string) => void;
  answerWithNote: (decision: string) => void;
  reopen: (decision: string) => void;
  fieldNotes: Notes;
  setFieldNote: (name: string, note: string) => void;
};

const EMPTY_FORM: FormState = {
  values: {},
  setValue: () => undefined,
  press: () => undefined,
  disabled: true,
  chosen: new Map(),
  folds: false,
  titles: new Set(),
  notes: new Map(),
  setNote: () => undefined,
  answerWithNote: () => undefined,
  reopen: () => undefined,
  fieldNotes: new Map(),
  setFieldNote: () => undefined,
};

export const FormContext = context<() => FormState>(() => EMPTY_FORM);

const noHost: UiBlockHost = { kind: "reply", submit: null, answered: null };

const chosenFrom = (host: UiBlockHost): Chosen => {
  if (!host.answered) return new Map();
  if (host.kind === "page") return host.answered.button === undefined ? new Map() : new Map([[host.answered.value ?? "", host.answered.button]]);
  return new Map(host.answered.picks.map((pick) => [pick.value ?? "", pick.button ?? null]));
};

const notesFrom = (host: UiBlockHost): Notes =>
  host.kind === "reply" && host.answered ? new Map(host.answered.picks.flatMap((pick) => (pick.note ? [[pick.value ?? "", pick.note]] : []))) : new Map();

const fieldNotesFrom = (host: UiBlockHost): Notes => new Map(Object.entries(host.answered?.notes ?? {}));

type Tone = (typeof tones)[number];

const toneText = {
  neutral: "text-muted-foreground",
  info: "text-status-info",
  success: "text-status-success",
  warning: "text-status-warning",
  error: "text-status-error",
} satisfies Record<Tone, string>;

const toneFill = {
  neutral: "bg-oc-tile",
  info: "bg-status-info-background",
  success: "bg-status-success-background",
  warning: "bg-status-warning-background",
  error: "bg-status-error-background",
} satisfies Record<Tone, string>;

const badgeTone = {
  neutral: "bg-foreground/6 text-muted-foreground",
  info: "bg-status-info/15 text-status-info",
  success: "bg-status-success/15 text-status-success",
  warning: "bg-status-warning/15 text-status-warning",
  error: "bg-status-error/15 text-status-error",
} satisfies Record<Tone, string>;

const META = "text-[12.5px] leading-[18px]";
const MICRO = "text-[12px] leading-[17px]";
const BADGE = "w-fit self-start flex-row items-center rounded-full px-[7px] py-px text-[11.375px] leading-[16.5px] font-medium whitespace-nowrap";

const formatNumber = (value: number) => {
  const fixed = Number.isInteger(value) ? String(value) : String(Number(value.toPrecision(15)));
  const [whole = "", fraction] = fixed.replace("-", "").split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${value < 0 ? "-" : ""}${grouped}${fraction ? `.${fraction}` : ""}`;
};
const unitSuffix = (unit?: string) => (!unit ? "" : /^[%°]/.test(unit) ? unit : ` ${unit}`);
const unitLeads = (unit?: string) => unit === "$" || unit === "£";
const formatWithUnit = (value: number, unit?: string) => (unitLeads(unit) ? `${unit}${formatNumber(value)}` : `${formatNumber(value)}${unitSuffix(unit)}`);
const numberSchema = zod.number();
const display = (value: string | number) => {
  const parsed = numberSchema.safeParse(value);
  return parsed.success ? formatNumber(parsed.data) : String(value);
};

const parseProps = <S extends z.ZodType>(schema: S, props: BlockValue): z.infer<S> | null => {
  const parsed = schema.safeParse(props);
  return parsed.success ? parsed.data : null;
};

const DirectoryContext = context<string>("");

function Markdown(props: { source?: string; class?: string }) {
  const directory = DirectoryContext();
  return () =>
    props.source ? (
      <MarkdownContent content={props.source} singleTilde={false} mode="static" settled directory={directory} className={cx("oc-ui-block-text", props.class)} />
    ) : null;
}

const isButtonNode = (value: BlockValue) => blockNode.safeParse(value).data?.typeName === "Button";

const PathContext = context<BlockPath>("");
type Slot = { parent: BlockPath; index: number; element: JSX.Element | null; trailing?: JSX.Element | null };
const SlotContext = context<Slot | null>(null);
const RowTrailingContext = context<JSX.Element | null>(null);
const StatsRowContext = context<boolean>(false);
const BoxDepth = context<number>(0);
const InCardContext = context<boolean>(false);
const CardTitleContext = context<string>("");
const WaitingFormContext = context<{ endPath: BlockPath | null; end: JSX.Element | null } | null>(null);

type ExtensionContextValue = {
  blocks: ExtensionBlocks;
  complete: boolean;
  answered: (name: string) => string | null;
  answer: (name: string, text: string) => Promise<void>;
};

const ExtensionBlocksContext = context<() => ExtensionContextValue>(() => ({
  blocks: NO_EXTENSION_BLOCKS,
  complete: false,
  answered: () => null,
  answer: () => Promise.reject(new Error("This block cannot take an answer.")),
}));

function Box(props: { class?: string; testID?: string; children?: JSX.Element }) {
  const depth = BoxDepth();
  return (
    <View testID={props.testID} class={cx("rounded-xl px-3 py-2.5", depth > 0 ? "bg-tile-inset" : "bg-oc-tile", props.class)}>
      <BoxDepth.Provider value={depth + 1}>{props.children}</BoxDepth.Provider>
    </View>
  );
}

function Children(props: { nodes: BlockValue[]; skip?: number }) {
  const path = PathContext();
  const slot = SlotContext();
  const groups = () => {
    const out: Array<Array<{ node: BlockValue; index: number }>> = [];
    props.nodes.forEach((node, index) => {
      if (index < (props.skip ?? 0)) return;
      const last = out.at(-1);
      const first = last?.[0];
      if (last && first && isButtonNode(node) && isButtonNode(first.node)) last.push({ node, index });
      else out.push([{ node, index }]);
    });
    return out;
  };
  const child = ({ node, index }: { node: BlockValue; index: number }) => (
    <PathContext.Provider value={blockPath(path, index)}>
      <Node value={node} />
    </PathContext.Provider>
  );
  return (
    <>
      {groups().map((group) => {
        const first = group[0];
        if (!first) return null;
        const here = slot && slot.parent === path && slot.index === first.index ? slot : null;
        const trailing = here?.trailing ?? null;
        const drawn =
          group.length > 1 || (trailing && isButtonNode(first.node)) ? (
            <View class="flex-row flex-wrap items-center gap-2">
              {group.map(child)}
              {trailing}
            </View>
          ) : trailing ? (
            <RowTrailingContext.Provider value={trailing}>{child(first)}</RowTrailingContext.Provider>
          ) : (
            child(first)
          );
        return (
          <>
            {here?.element ?? null}
            {drawn}
          </>
        );
      })}
    </>
  );
}

type NodeProps = { props: BlockValue };

function Stack(props: NodeProps) {
  return () => {
    const value = parseProps(blockProps.Stack, props.props);
    return value ? (
      <View class="gap-3">
        <Children nodes={value.children} />
      </View>
    ) : null;
  };
}

const rowNodeType = (node: BlockValue) => blockNode.safeParse(node).data?.typeName ?? "";

function Row(props: NodeProps) {
  const trailing = RowTrailingContext();
  const path = PathContext();
  return () => {
    const value = parseProps(blockProps.Row, props.props);
    if (!value) return null;
    const stats = value.children.length > 0 && value.children.every((child) => rowNodeType(child) === "Stat");
    const groups = () => {
      const out: Array<Array<{ node: BlockValue; index: number }>> = [];
      value.children.forEach((node, index) => {
        const last = out.at(-1);
        const first = last?.[0];
        if (last && first && isButtonNode(node) && isButtonNode(first.node)) last.push({ node, index });
        else out.push([{ node, index }]);
      });
      return out;
    };
    if (stats) {
      return (
        <View class="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(10rem, 1fr))" }}>
          <StatsRowContext.Provider value={true}>
            <RowTrailingContext.Provider value={null}>
              {value.children.map((node, index) => (
                <PathContext.Provider value={blockPath(path, index)}>
                  <Node value={node} />
                </PathContext.Provider>
              ))}
            </RowTrailingContext.Provider>
          </StatsRowContext.Provider>
        </View>
      );
    }
    const child = ({ node, index }: { node: BlockValue; index: number }) => (
      <PathContext.Provider value={blockPath(path, index)}>
        <Node value={node} />
      </PathContext.Provider>
    );
    return (
      <View class="flex-row flex-wrap items-stretch gap-3">
        <RowTrailingContext.Provider value={null}>
          {groups().map((group) => {
            const first = group[0];
            if (!first) return null;
            if (group.length > 1) {
              return (
                <View class="min-w-48 flex-1 flex-row flex-wrap items-center gap-2">
                  {group.map(child)}
                </View>
              );
            }
            const kind = rowNodeType(first.node);
            const wrapper = kind === "Button" || kind === "Badge" ? "self-center" : kind === "KeyValue" || kind === "Input" || kind === "Slider" ? "" : "min-w-48 flex-1";
            return wrapper ? <View class={wrapper}>{child(first)}</View> : child(first);
          })}
        </RowTrailingContext.Provider>
        {!trailing ? null : <View class="self-center">{trailing}</View>}
      </View>
    );
  };
}

const isBadgeNode = (value: BlockValue) => blockNode.safeParse(value).data?.typeName === "Badge";

function CardTitle(props: { title: string; class?: string }) {
  return <Markdown source={props.title} class={cx("oc-ui-block-title font-medium", props.class)} />;
}

function Card(props: NodeProps) {
  const form = FormContext();
  const path = PathContext();
  return () => {
    const value = parseProps(blockProps.Card, props.props);
    if (!value) return null;
    const card: BlockValue = { type: "element", typeName: "Card", props: { title: value.title, children: value.children } };
    const state = form();
    const decision = state.folds ? cardDecision(card, state.titles) : null;
    if (decision !== null && state.chosen.has(decision)) return <AnsweredCard title={value.title} decision={decision} />;
    const badges = value.title ? value.children.findIndex((child) => !isBadgeNode(child)) : 0;
    const headerBadges = badges === -1 ? value.children.length : badges;
    const body = () => <Children nodes={value.children} skip={headerBadges} />;
    return (
      <Box class="gap-2">
        {value.title ? (
          <View class="flex-row items-start gap-2">
            <CardTitle title={value.title} class="min-w-0 flex-1" />
            {headerBadges > 0 ? (
              <View class="shrink-0 flex-row flex-wrap justify-end gap-1">
                {value.children.slice(0, headerBadges).map((child, index) => (
                  <PathContext.Provider value={blockPath(path, index)}>
                    <Node value={child} />
                  </PathContext.Provider>
                ))}
              </View>
            ) : null}
          </View>
        ) : null}
        <InCardContext.Provider value={true}>
          <CardTitleContext.Provider value={value.title}>
            {decision === null ? body() : <CardNoteSlot decision={decision} card={card}>{body()}</CardNoteSlot>}
          </CardTitleContext.Provider>
        </InCardContext.Provider>
      </Box>
    );
  };
}

function CardNoteSlot(props: { decision: string; card: BlockValue; children: JSX.Element }) {
  const form = FormContext();
  const path = PathContext();
  const open = signal(untracked(() => (form().notes.get(props.decision) ?? "") !== ""));
  const opened = signal(false);
  return () => {
    const state = form();
    const note = state.notes.get(props.decision) ?? "";
    const place = noteSlot(props.card);
    if (!place || (state.disabled && !note)) return props.children;
    const element = open() ? (
      <NoteField value={note} disabled={state.disabled} onChange={(value: string) => state.setNote(props.decision, value)} rows={1} autoFocus={opened()} />
    ) : null;
    const trailing = state.disabled ? null : !open() ? (
      <UiButton
        variant="ghost"
        size="icon"
        class="text-muted-foreground hover:bg-transparent hover:text-foreground"
        accessibilityLabel={t("chat.uiBlock.note.add")}
        onPress={() => {
          open.set(true);
          opened.set(true);
        }}
      >
        <Icon name="sticky-note" class="size-4" />
      </UiButton>
    ) : (
      <NoteOnlyButton note={note} onAnswer={() => state.answerWithNote(props.decision)} />
    );
    const slot: Slot = { parent: place.parent ? `${path}/${place.parent}` : path, index: place.index, element, trailing };
    return <SlotContext.Provider value={slot}>{props.children}</SlotContext.Provider>;
  };
}

const ANSWERED_ROW_WIDE = 512;

function AnsweredCard(props: { title: string; decision: string }) {
  const form = FormContext();
  const width = signal(0);
  return () => {
    const state = form();
    const button = state.chosen.get(props.decision) ?? null;
    const note = state.notes.get(props.decision)?.trim() ?? "";
    const wide = width() >= ANSWERED_ROW_WIDE;
    const icon = <Icon name="checkbox-circle" class="size-4 shrink-0 text-status-success" />;
    const answer = (
      <Text class={cx("min-w-0 truncate text-[13.5px] leading-[20px] font-medium text-primary-text", wide ? "max-w-[50%] flex-none" : "flex-1")}>
        {button ?? t("chat.uiBlock.note.label")}
      </Text>
    );
    const change = state.disabled ? null : (
      <UiButton
        variant="ghost"
        size="xs"
        class="shrink-0 text-muted-foreground hover:bg-transparent hover:text-foreground"
        label={t("chat.uiBlock.change")}
        onPress={() => state.reopen(props.decision)}
      />
    );
    return (
      <Box class="gap-0.5">
        <View
          class={cx("flex-row items-center gap-x-2 gap-y-0.5", wide ? "flex-nowrap" : "flex-wrap")}
          onLayout={(event) => width.set(event.bounds.size.width)}
        >
          {wide ? (
            <>
              {icon}
              <CardTitle title={props.title} class="min-w-0 flex-1 truncate" />
              {answer}
              {change}
            </>
          ) : (
            <>
              <CardTitle title={props.title} class="min-w-0 basis-full" />
              {icon}
              {answer}
              {change}
            </>
          )}
        </View>
        {note ? <Text class={cx("line-clamp-2 ps-6 text-muted-foreground", META)}>{note}</Text> : null}
      </Box>
    );
  };
}

function BlockText(props: NodeProps) {
  return () => {
    const value = parseProps(blockProps.Text, props.props);
    return value ? <Markdown source={value.markdown} /> : null;
  };
}

function Badge(props: NodeProps) {
  return () => {
    const value = parseProps(blockProps.Badge, props.props);
    if (!value) return null;
    return (
      <View class={cx(BADGE, badgeTone[value.tone ?? "neutral"])}>
        <Text>{value.label}</Text>
      </View>
    );
  };
}

function Callout(props: NodeProps) {
  return () => {
    const value = parseProps(blockProps.Callout, props.props);
    if (!value) return null;
    const tone = value.tone ?? "neutral";
    const icon = tone === "error" || tone === "warning" ? "error-warning" : tone === "success" ? "checkbox-circle" : "information";
    const banner = tone === "error" || tone === "warning";
    return (
      <View class={cx("flex-row gap-2", banner ? cx("rounded-xl px-3 py-2", toneFill[tone]) : "px-1")}>
        <Icon name={icon} class={cx("mt-[3px] size-4 shrink-0", toneText[tone])} />
        <View class="min-w-0 flex-1">
          {value.title ? <Text class={cx("font-medium", banner && toneText[tone])}>{value.title}</Text> : null}
          <Markdown source={value.markdown} />
        </View>
      </View>
    );
  };
}

function KeyValue(props: NodeProps) {
  return () => {
    const value = parseProps(blockProps.KeyValue, props.props);
    if (!value) return null;
    return (
      <View class="max-w-lg grid gap-y-0.5" style={{ gridTemplateColumns: "fit-content(55%) minmax(0, 1fr)" }}>
        {value.items.map((item) => (
          <>
            <View class="min-w-0 flex-row items-baseline gap-3 text-muted-foreground">
              <Text class="min-w-0 [overflow-wrap:anywhere]">{item.label}</Text>
              <View class="min-w-4 flex-1 self-center border-b border-dotted border-border" />
            </View>
            <View class="min-w-0 flex-row items-baseline">
              <View class="min-w-4 flex-1 self-center border-b border-dotted border-border" />
              <Text class="ps-3 text-end tabular-nums [overflow-wrap:anywhere]">{display(item.value)}</Text>
            </View>
          </>
        ))}
      </View>
    );
  };
}

const tableCell = (cell: string | number | (number | null)[] | undefined) =>
  cell === undefined ? ""
    : Array.isArray(cell) ? sparkline(cell) : numberSchema.safeParse(cell).success
      ? display(cell)
      : String(cell)
          .replace(/(\\*)\|/g, (match, slashes: string) => (slashes.length % 2 ? match : `${slashes}\\|`))
          .replace(/\r?\n/g, " ");

function Table(props: NodeProps) {
  return () => {
    const value = parseProps(blockProps.Table, props.props);
    if (!value || value.columns.length === 0) return null;
    const numeric = value.columns.map((_, index) => value.rows.length > 0 && value.rows.every((row) => numberSchema.safeParse(row[index]).success));
    const lines = [
      `| ${value.columns.map((column) => tableCell(column)).join(" | ")} |`,
      `| ${numeric.map((isNumeric) => (isNumeric ? "---:" : "---")).join(" | ")} |`,
      ...value.rows.map((row) => `| ${value.columns.map((_, index) => tableCell(row[index])).join(" | ")} |`),
    ];
    return <Markdown source={lines.join("\n")} />;
  };
}

const deltaDirection = (delta: string) => (/^\+/.test(delta) ? "up" : /^[-−]/.test(delta) ? "down" : null);

function Stat(props: NodeProps) {
  const statsRow = StatsRowContext();
  return () => {
    const value = parseProps(blockProps.Stat, props.props);
    if (!value) return null;
    const direction = value.delta ? deltaDirection(value.delta) : null;
    return (
      <Box class={cx("min-w-40 gap-1", statsRow ? "w-full" : "w-fit")}>
        <Text class={cx("text-muted-foreground", META)}>{value.label}</Text>
        <Text class="text-[26px] leading-[32px] font-semibold tracking-[-0.01em] tabular-nums">{display(value.value)}</Text>
        {value.delta ? (
          <View class={cx(BADGE, "gap-0.5 tabular-nums", badgeTone[value.tone ?? "neutral"])}>
            {direction ? <Icon name={direction === "up" ? "arrow-up" : "arrow-down"} class="size-3" /> : null}
            <Text>{direction ? value.delta.slice(1) : value.delta}</Text>
          </View>
        ) : null}
      </Box>
    );
  };
}

export type SeriesColors = (index: number) => string;

const SERIES_TOKENS = ["chart-1", "chart-2", "chart-3", "chart-4", "chart-5"] as const;
const defaultSeriesColor: SeriesColors = (index) => token(SERIES_TOKENS[index % SERIES_TOKENS.length] ?? "chart-1");
const SeriesColorContext = context<SeriesColors>(defaultSeriesColor);

function Progress(props: NodeProps) {
  const seriesColor = SeriesColorContext();
  return () => {
    const value = parseProps(blockProps.Progress, props.props);
    if (!value) return null;
    const max = value.max ?? 100;
    const share = Math.max(0, Math.min(1, value.value / max));
    const done = share >= 1;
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
          class="h-2 overflow-hidden rounded-full bg-foreground/6"
          role="progressbar"
          accessibilityLabel={value.label}
          accessibilityValue={{ now: value.value, min: 0, max }}
        >
          <View class={cx("h-full rounded-full", done && "bg-status-success")} style={{ width: `${share * 100}%`, backgroundColor: done ? undefined : seriesColor(0) }} />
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
      <View class={cx(base, "bg-status-success text-background")}>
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
      <View class={cx(base, "bg-primary ring-[3px] ring-primary/22")}>
        <View class="size-1.5 rounded-full bg-background" />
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
  current: "text-primary-text",
  blocked: "text-status-error-text",
  todo: "text-muted-foreground",
} satisfies Record<NonNullable<StepStatus>, string>;

const stepLine = (status: StepStatus) => (status === "done" ? "bg-status-success" : "bg-foreground/12");

const STEP_MIN_WIDTH = 112;

function StepText(props: { item: StepItems[number] }) {
  return (
    <>
      <Text class={cx("font-medium", props.item.status ? stepTitleTone[props.item.status] : "")}>{props.item.title}</Text>
      <Markdown source={props.item.markdown} class={cx("text-muted-foreground", META)} />
    </>
  );
}

function Steps(props: NodeProps) {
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
                  {index < items.length - 1 ? <View class={cx("mx-1.5 h-0.5 flex-1 rounded-full", stepLine(item.status))} /> : null}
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
                <View class="items-center pt-[3px]">
                  <StepMark status={item.status} index={index} />
                  {index < items.length - 1 ? <View class={cx("my-1 min-h-3 w-0.5 flex-1 rounded-full", stepLine(item.status))} /> : null}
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

type Series = z.infer<typeof blockProps.Series>;

const seriesOf = (nodes: BlockValue[]): Series[] =>
  nodes.flatMap((node) => {
    const series = blockProps.Series.safeParse(blockNode.safeParse(node).data?.props);
    return series.success ? [series.data] : [];
  });

const pointsOf = (series: Series[]) => series.flatMap((item) => item.values.filter((point): point is number => point !== null));

function ChartFrame(props: { class?: string; children?: JSX.Element }) {
  const inCard = InCardContext();
  return inCard ? <View class={props.class}>{props.children}</View> : <Box class={props.class}>{props.children}</Box>;
}

function ChartHeader(props: { series: Series[]; focused?: () => number | null; onToggle?: (index: number) => void; onHover?: (index: number | null) => void; picked?: () => number | null }) {
  const seriesColor = SeriesColorContext();
  return () =>
    props.series.length < 2 ? null : (
      <View class={cx("flex-row flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground", META)}>
        {props.series.map((item, index) => {
          const dimmed = props.focused ? props.focused() !== null && props.focused() !== index : false;
          const content = (
            <>
              <View class="size-2 shrink-0 rounded-full" style={{ backgroundColor: seriesColor(index) }} />
              <Text>{item.name}</Text>
            </>
          );
          if (!props.onToggle) return <View class="flex-row items-center gap-1.5">{content}</View>;
          return (
            <View
              role="button"
              accessibilityState={{ selected: props.picked?.() === index }}
              onMouseEnter={() => props.onHover?.(index)}
              onMouseMove={() => props.onHover?.(index)}
              onMouseLeave={() => props.onHover?.(null)}
              onPress={() => props.onToggle?.(index)}
              class={cx("flex-row items-center gap-1.5 hover:text-foreground", props.focused?.() === index && "text-foreground", dimmed && "opacity-40")}
            >
              {content}
            </View>
          );
        })}
      </View>
    );
}

function HeadlineUnit(props: { unit?: string; leading?: boolean }) {
  if (!props.unit || unitLeads(props.unit) !== (props.leading ?? false)) return null;
  if (props.leading) return <Text>{props.unit}</Text>;
  return <Text class={cx("font-normal text-muted-foreground", META)}>{unitSuffix(props.unit)}</Text>;
}

const formatShare = (share: number) => (share > 0 && share < 0.005 ? "<1%" : `${Math.round(share * 100)}%`);

function BarSummary(props: { points: number[]; unit?: string; total: number | null }) {
  const average = () => props.points.reduce((sum, point) => sum + point, 0) / props.points.length;
  const figure = (label: string, value: number) => (
    <View>
      <Text class={cx("text-muted-foreground", META)}>{label}</Text>
      <View class="flex-row items-baseline">
        <HeadlineUnit unit={props.unit} leading />
        <Text class="text-[20px] leading-[28px] font-semibold tabular-nums">{formatNumber(value)}</Text>
        <HeadlineUnit unit={props.unit} />
      </View>
    </View>
  );
  return () =>
    props.total !== null ? (
      <View class="flex-row items-start gap-5">
        {figure(t("chat.uiBlock.chart.total"), props.total)}
        {figure(t("chat.uiBlock.chart.largest"), Math.max(...props.points))}
      </View>
    ) : (
      <View class="flex-row items-start gap-5">
        {figure(t("chat.uiBlock.chart.largest"), Math.max(...props.points))}
        {figure(t("chat.uiBlock.chart.average"), Math.abs(average()) >= 1000 ? Math.round(average()) : Number(average().toPrecision(4)))}
      </View>
    );
}

function BarChart(props: NodeProps) {
  const seriesColor = SeriesColorContext();
  return () => {
    const value = parseProps(blockProps.BarChart, props.props);
    if (!value) return null;
    const series = seriesOf(value.series);
    const points = pointsOf(series);
    if (points.length === 0) return null;
    const ticks = axisTicks(0, Math.max(0, ...points));
    const scale = ticks[ticks.length - 1] || 1;
    const single = series.length === 1;
    const largest = Math.max(...points);
    const smallest = Math.min(...points);
    const width = (point: number): `${number}%` => `${Math.max(0, Math.min(1, point / scale)) * 100}%`;
    const strength = (point: number) => (largest === smallest ? 1 : Math.round(30 + (70 * (point - smallest)) / (largest - smallest)) / 100);
    const sum = points.reduce((total, point) => total + point, 0);
    const total = value.whole && single && smallest >= 0 && sum > 0 ? sum : null;
    const barWidth = (point: number): `${number}%` => (total === null ? width(point) : `${(point / total) * 100}%`);
    return (
      <ChartFrame class="gap-3">
        {single ? <BarSummary points={points} unit={value.unit} total={total} /> : <ChartHeader series={series} />}
        <View class="gap-3">
          {value.labels.map((label, labelIndex) => {
            const values = series.map((item) => item.values[labelIndex] ?? null);
            const top = single && values[0] === largest;
            return (
              <View class="group gap-1.5">
                <View class={cx("flex-row items-baseline justify-between gap-3", META)}>
                  <Text class={cx("min-w-0 shrink truncate", top ? "font-semibold text-foreground" : "text-muted-foreground group-hover:text-foreground")}>{label}</Text>
                  <View class="shrink-0 flex-row items-baseline gap-2.5 tabular-nums">
                    {values.map((point, seriesIndex) => (
                      <Text class={cx(top && "font-semibold")} style={single ? undefined : { color: seriesColor(seriesIndex) }}>
                        {point === null ? "–" : formatWithUnit(point, value.unit)}
                      </Text>
                    ))}
                    {total !== null && values[0] !== null && values[0] !== undefined ? (
                      <Text class="min-w-[2.5em] text-end font-normal text-muted-foreground">{formatShare(values[0] / total)}</Text>
                    ) : null}
                  </View>
                </View>
                {values.map((point, seriesIndex) => (
                  <View class="h-1.5 rounded-full bg-foreground/6">
                    {point !== null ? (
                      <View
                        class="h-full rounded-full group-hover:brightness-125"
                        style={{
                          width: barWidth(point),
                          backgroundColor: seriesColor(single ? 0 : seriesIndex),
                          opacity: single ? strength(point) : 1,
                        }}
                      />
                    ) : null}
                  </View>
                ))}
              </View>
            );
          })}
        </View>
      </ChartFrame>
    );
  };
}

const segmentsOf = (values: Array<number | null>): Array<Array<{ index: number; point: number }>> => {
  const segments: Array<Array<{ index: number; point: number }>> = [];
  let current: Array<{ index: number; point: number }> = [];
  values.forEach((point, index) => {
    if (point === null) {
      if (current.length) segments.push(current);
      current = [];
    } else {
      current.push({ index, point });
    }
  });
  if (current.length) segments.push(current);
  return segments;
};

const MAX_DOTTED_POINTS = 12;
const CHART_HEIGHT = 140;

const lastPoint = (values: Array<number | null>) => {
  for (let index = values.length - 1; index >= 0; index--) {
    const point = values[index];
    if (point !== null && point !== undefined) return { index, point };
  }
  return null;
};

function TrendHeader(props: { series: Series; labels: string[]; unit?: string }) {
  return () => {
    const values = props.series.values.slice(0, props.labels.length);
    const first = values.findIndex((point) => point !== null);
    const last = lastPoint(values);
    if (first < 0 || !last) return null;
    const start = values[first] ?? 0;
    const change = start === 0 || last.index === first ? null : ((last.point - start) / Math.abs(start)) * 100;
    return (
      <View class="flex-row flex-wrap items-baseline gap-x-2">
        <View class="flex-row items-baseline">
          <HeadlineUnit unit={props.unit} leading />
          <Text class="text-[24px] leading-[32px] font-semibold tabular-nums">{formatNumber(last.point)}</Text>
          <HeadlineUnit unit={props.unit} />
        </View>
        {change !== null ? (
          <Text class={cx("tabular-nums text-muted-foreground", META)}>
            {t("chat.uiBlock.chart.changeSince", { change: `${change > 0 ? "+" : ""}${formatNumber(Math.round(change))}%`, label: props.labels[first] ?? "" })}
          </Text>
        ) : null}
      </View>
    );
  };
}

function LineChart(props: NodeProps) {
  const seriesColor = SeriesColorContext();
  const pointed = signal<number | null>(null);
  const picked = signal<number | null>(null);
  const hoveredSeries = signal<number | null>(null);
  const plotWidth = signal(0);
  return () => {
    const value = parseProps(blockProps.LineChart, props.props);
    if (!value) return null;
    const labels = value.labels;
    const series = seriesOf(value.series);
    const area = series.length === 1;
    const points = pointsOf(series);
    if (points.length === 0) return null;
    const ticks = area ? axisTicks(Math.min(...points), Math.max(...points)) : axisTicks(Math.min(...points, 0), Math.max(...points, 0));
    const end = area ? lastPoint(series[0]?.values.slice(0, labels.length) ?? []) : null;
    const low = ticks[0] ?? 0;
    const span = (ticks[ticks.length - 1] ?? 0) - low || 1;
    const xShare = (index: number) => (labels.length < 2 ? 0.5 : index / (labels.length - 1));
    const yShare = (point: number) => 1 - (point - low) / span;
    const step = Math.max(1, Math.ceil((labels.length - 1) / 5));
    const axisLabels = labels.map((label, index) => ({ label, index })).filter(({ index }) => index % step === 0 || index === labels.length - 1);
    const dotted = labels.length <= MAX_DOTTED_POINTS;
    const focused = () => {
      const inRange = (index: number | null) => (index !== null && index < series.length ? index : null);
      return inRange(hoveredSeries()) ?? inRange(picked());
    };
    const hovered = () => {
      const index = pointed();
      return index !== null && index < labels.length ? index : null;
    };
    const dimmedSeries = (index: number) => !area && focused() !== null && focused() !== index;
    const tickLabel = (tick: number) => (!area && tick === ticks[ticks.length - 1] ? formatWithUnit(tick, value.unit) : formatNumber(tick));
    const pointAt = (x: number) => {
      const widthNow = untracked(plotWidth);
      if (widthNow <= 0 || labels.length === 0) return;
      const share = Math.min(1, Math.max(0, x / widthNow));
      pointed.set(labels.length < 2 ? 0 : Math.round(share * (labels.length - 1)));
    };
    const focusAt = (x: number, y: number) => {
      if (area) return;
      const widthNow = untracked(plotWidth);
      if (widthNow <= 0 || labels.length === 0) return;
      const share = Math.min(1, Math.max(0, x / widthNow));
      const at = labels.length < 2 ? 0 : share * (labels.length - 1);
      const first = Math.floor(at);
      const index = Math.min(labels.length - 2, Math.max(0, first));
      const fraction = labels.length < 2 ? 0 : Math.min(0.5, Math.max(0, at - first));
      let best: number | null = null;
      let bestDistance = 14;
      series.forEach((item, seriesIndex) => {
        const a = item.values[index];
        const b = item.values[index + 1] ?? a;
        if (a === null || a === undefined || b === null || b === undefined) return;
        const point = a + (b - a) * fraction;
        const distance = Math.abs(y - yShare(point) * CHART_HEIGHT);
        if (distance < bestDistance) {
          bestDistance = distance;
          best = seriesIndex;
        }
      });
      hoveredSeries.set(best);
    };
    return (
      <ChartFrame class="gap-2">
        {area && series[0] ? (
          <TrendHeader series={series[0]} labels={labels} unit={value.unit} />
        ) : (
          <ChartHeader
            series={series}
            focused={focused}
            picked={() => picked()}
            onHover={(index) => hoveredSeries.set(index)}
            onToggle={(index) => picked.set(untracked(picked) === index ? null : index)}
          />
        )}
        <View class="flex-row gap-x-2 pt-2" style={{ direction: "ltr" }}>
          <View class={cx("relative h-[140px] tabular-nums text-muted-foreground", META)}>
            {ticks.map((tick) => (
              <Text class="whitespace-nowrap text-end opacity-0">{tickLabel(tick)}</Text>
            ))}
            {ticks.map((tick) => (
              <Text class="absolute end-0 -translate-y-1/2 whitespace-nowrap leading-none" style={{ top: `${yShare(tick) * 100}%` }}>
                {tickLabel(tick)}
              </Text>
            ))}
          </View>
          <View
            class="relative h-[140px] min-w-0 flex-1"
            onLayout={(event) => plotWidth.set(event.bounds.size.width)}
            onMouseMove={(event) => {
              pointAt(event.position.x);
              focusAt(event.position.x, event.position.y);
            }}
            onMouseLeave={() => {
              pointed.set(null);
              hoveredSeries.set(null);
            }}
            onPress={(event) => pointAt(event.position.x)}
          >
            <Canvas
              class="absolute inset-0"
              accessibilityElementsHidden
              draw={(cx2, size) => {
                const width = size.width;
                const height = size.height;
                cx2.lineWidth = 1;
                for (const tick of ticks) {
                  cx2.strokeStyle = token("interactive-border");
                  cx2.globalAlpha = tick === 0 && !area ? 1 : 0.5;
                  cx2.beginPath();
                  cx2.moveTo(0, yShare(tick) * height);
                  cx2.lineTo(width, yShare(tick) * height);
                  cx2.stroke();
                }
                cx2.globalAlpha = 1;
                const only = series[0];
                if (area && only) {
                  const gradient = cx2.createLinearGradient(0, 0, 0, height);
                  gradient.addColorStop(0, seriesColor(0));
                  gradient.addColorStop(1, "transparent");
                  for (const segment of segmentsOf(only.values.slice(0, labels.length))) {
                    const firstPoint = segment[0];
                    const lastOfSegment = segment[segment.length - 1];
                    if (!firstPoint || !lastOfSegment) continue;
                    cx2.globalAlpha = 0.28;
                    cx2.fillStyle = gradient;
                    cx2.beginPath();
                    cx2.moveTo(xShare(firstPoint.index) * width, height);
                    for (const { index, point } of segment) cx2.lineTo(xShare(index) * width, yShare(point) * height);
                    cx2.lineTo(xShare(lastOfSegment.index) * width, height);
                    cx2.closePath();
                    cx2.fill();
                  }
                  cx2.globalAlpha = 1;
                }
                const hoverIndex = hovered();
                if (hoverIndex !== null) {
                  cx2.strokeStyle = token("muted-foreground");
                  cx2.globalAlpha = 0.6;
                  cx2.beginPath();
                  cx2.moveTo(xShare(hoverIndex) * width, 0);
                  cx2.lineTo(xShare(hoverIndex) * width, height);
                  cx2.stroke();
                  cx2.globalAlpha = 1;
                }
                series.forEach((item, seriesIndex) => {
                  cx2.globalAlpha = dimmedSeries(seriesIndex) ? 0.15 : 1;
                  cx2.strokeStyle = seriesColor(seriesIndex);
                  cx2.lineWidth = area ? 2.5 : 2;
                  cx2.lineJoin = "round";
                  cx2.lineCap = "round";
                  for (const segment of segmentsOf(item.values.slice(0, labels.length))) {
                    cx2.beginPath();
                    segment.forEach(({ index, point }, at) => {
                      const x = xShare(index) * width;
                      const y = yShare(point) * height;
                      if (at === 0) cx2.moveTo(x, y);
                      else cx2.lineTo(x, y);
                    });
                    cx2.stroke();
                  }
                  item.values.slice(0, labels.length).forEach((point, index) => {
                    if (point === null) return;
                    const alone = (item.values[index - 1] ?? null) === null && (item.values[index + 1] ?? null) === null;
                    const isEnd = end?.index === index;
                    if (!dotted && !alone && !isEnd && hoverIndex !== index) return;
                    const hollow = area && !isEnd && hoverIndex !== index;
                    const ring = hoverIndex === index || isEnd;
                    const radius = ring ? 5 : hollow ? 4 : 3;
                    const px = xShare(index) * width;
                    const py = yShare(point) * height;
                    if (ring) {
                      cx2.beginPath();
                      cx2.arc(px, py, radius + 2, 0, Math.PI * 2);
                      cx2.fillStyle = token("surface-elevated");
                      cx2.fill();
                    }
                    cx2.beginPath();
                    cx2.arc(px, py, radius, 0, Math.PI * 2);
                    cx2.fillStyle = hollow ? token("surface-elevated") : seriesColor(seriesIndex);
                    cx2.fill();
                    if (hollow) {
                      cx2.lineWidth = 1.5;
                      cx2.strokeStyle = seriesColor(seriesIndex);
                      cx2.stroke();
                    }
                  });
                });
                cx2.globalAlpha = 1;
              }}
            />
            {end && hovered() === null ? (
              <Text
                class={cx(
                  "pointer-events-none absolute whitespace-nowrap font-semibold tabular-nums",
                  yShare(end.point) < 0.2 ? "pt-2" : "-translate-y-full pb-2",
                  xShare(end.index) > 0.9 ? "-translate-x-full" : "-translate-x-1/2",
                  META,
                )}
                style={{ left: `${xShare(end.index) * 100}%`, top: `${yShare(end.point) * 100}%` }}
              >
                {formatWithUnit(end.point, value.unit)}
              </Text>
            ) : null}
            {hovered() !== null ? (
              <View
                class={cx(
                  "pointer-events-none absolute top-0 z-10 gap-0.5 rounded-lg border border-interactive-border bg-surface-elevated px-2 py-1.5 shadow-md",
                  (hovered() ?? 0) / Math.max(1, labels.length - 1) > 0.5 ? "-translate-x-full -ms-2" : "ms-2",
                  META,
                )}
                style={{
                  left: `${xShare(hovered() ?? 0) * 100}%`,
                  width: "max-content",
                  maxWidth: Math.max(0, plotWidth() * Math.max((hovered() ?? 0) / Math.max(1, labels.length - 1), 1 - (hovered() ?? 0) / Math.max(1, labels.length - 1)) - 8),
                }}
              >
                <Text class="font-medium">{labels[hovered() ?? 0] ?? ""}</Text>
                {series.map((item, seriesIndex) => {
                  const point = item.values[hovered() ?? 0];
                  return (
                    <View class={cx("flex-row items-center gap-1.5", dimmedSeries(seriesIndex) && "opacity-40")}>
                      <View class="size-2 shrink-0 rounded-full" style={{ backgroundColor: seriesColor(seriesIndex) }} />
                      {series.length > 1 ? <Text class="min-w-0 truncate text-muted-foreground">{item.name}</Text> : null}
                      <Text class="ms-auto ps-2 tabular-nums">{point === null || point === undefined ? "–" : formatWithUnit(point, value.unit)}</Text>
                    </View>
                  );
                })}
              </View>
            ) : null}
          </View>
        </View>
        <View class={cx("relative h-4 text-muted-foreground", META)} style={{ direction: "ltr" }}>
          {axisLabels.map(({ label, index }) => (
            <Text
              class={cx(
                "absolute top-0 whitespace-nowrap",
                index === 0 ? "translate-x-0" : index === labels.length - 1 ? "-translate-x-full" : "-translate-x-1/2",
              )}
              style={{ left: `${xShare(index) * 100}%` }}
            >
              {label}
            </Text>
          ))}
        </View>
      </ChartFrame>
    );
  };
}

function Tabs(props: NodeProps) {
  const waiting = WaitingFormContext();
  const path = PathContext();
  const slot = SlotContext();
  const active = signal("0");
  return () => {
    const value = parseProps(blockProps.Tabs, props.props);
    if (!value) return null;
    const tabs = value.tabs.flatMap((node) => {
      const tab = blockProps.Tab.safeParse(blockNode.safeParse(node).data?.props);
      return tab.success ? [{ ...tab.data, node }] : [];
    });
    const activeIndex = Number(active()) < tabs.length ? Number(active()) : 0;
    const current = tabs[activeIndex];
    const next =
      !waiting || activeIndex >= tabs.length - 1 ? null : (
        <UiButton variant="outline" class="w-fit" label={t("chat.questionCard.next")} onPress={() => active.set(String(activeIndex + 1))} />
      );
    const run = next && current ? noteSlot(current.node) : null;
    const tabSlot: Slot | null = run?.parent === "" ? { parent: path, index: run.index, element: null, trailing: next } : null;
    const footer = tabSlot ? null : (next ?? (waiting?.endPath === path ? waiting.end : null));
    return (
      <View class="gap-2">
        <SortableTabsStrip
          items={tabs.map((tab, index) => ({ id: String(index), label: tab.label }))}
          activeId={current ? String(activeIndex) : null}
          label={tabs.map((tab) => tab.label).join(", ")}
          closeLabel={(label) => label}
          onSelect={(id) => active.set(id)}
          variant="active-pill"
          layoutMode="scrollable"
          intrinsicWidth
          pillSize="toolbar"
          class="h-7 max-w-full flex-none self-start"
        />
        {current || footer ? (
          <Box class="gap-3">
            {current ? (
              <InCardContext.Provider value={true}>
                <SlotContext.Provider value={tabSlot ?? slot}>
                  <Children nodes={current.children} />
                </SlotContext.Provider>
              </InCardContext.Provider>
            ) : null}
            {footer}
          </Box>
        ) : null}
      </View>
    );
  };
}

function BlockChoice(props: NodeProps) {
  const form = FormContext();
  const testID = TestIDContext();
  return <Choice props={props.props} form={form()} testID={testID ? `${testID}-choice` : undefined} />;
}

function Input(props: NodeProps) {
  const form = FormContext();
  return () => {
    const value = parseProps(blockProps.Input, props.props);
    if (!value) return null;
    const state = form();
    const current = state.values[value.name];
    const text = Array.isArray(current) ? current.join(", ") : (current ?? "");
    const onChange = (next: string) => state.setValue(value.name, next);
    return (
      <View class="gap-1">
        {value.label ? <Text class={cx("font-medium text-foreground", META)}>{value.label}</Text> : null}
        {value.multiline ? (
          <ShortTextarea rows={2} value={text} placeholder={value.placeholder} disabled={state.disabled} onChange={(event) => onChange(event.target.value)} />
        ) : (
          <FieldInput value={text} placeholder={value.placeholder} disabled={state.disabled} label={value.label || value.name} onChange={onChange} />
        )}
      </View>
    );
  };
}

function DateInput(props: NodeProps) {
  const form = FormContext();
  const pendingTime = signal(DEFAULT_TIME);
  const { use24Hour } = calendarPreferences();
  return () => {
    const value = parseProps(blockProps.DateInput, props.props);
    if (!value) return null;
    const state = form();
    const current = state.values[value.name];
    const text = Array.isArray(current) ? "" : (current ?? "");
    const date = text.slice(0, 10);
    const time = text.slice(11, 16) || pendingTime();
    const set = (nextDate: string, nextTime: string) => {
      if (!state.disabled) state.setValue(value.name, value.time ? `${nextDate}T${nextTime}` : nextDate);
    };
    return (
      <View class="gap-1">
        {value.label ? <Text class={cx("font-medium text-foreground", META)}>{value.label}</Text> : null}
        <View class="min-w-0 flex-row flex-wrap items-center gap-2">
          <DatePicker
            value={date}
            onChange={(nextDate) => set(nextDate, time)}
            placeholder={t("sessions.scheduledTasks.editor.date.placeholder")}
            ariaLabel={value.label || value.name}
            disabled={state.disabled}
          />
          {value.time ? (
            <TimePill
              value={time}
              use24Hour={use24Hour}
              hourAriaLabel={t("sessions.scheduledTasks.editor.time.hourAria")}
              minuteAriaLabel={t("sessions.scheduledTasks.editor.time.minuteAria")}
              periodAriaLabel={t("sessions.scheduledTasks.editor.time.periodAria")}
              amLabel={t("sessions.scheduledTasks.editor.time.period.am")}
              pmLabel={t("sessions.scheduledTasks.editor.time.period.pm")}
              onChange={(nextTime) => {
                pendingTime.set(nextTime);
                if (date) set(date, nextTime);
              }}
            />
          ) : null}
        </View>
      </View>
    );
  };
}

function Slider(props: NodeProps) {
  const form = FormContext();
  const width = signal(0);
  return () => {
    const value = parseProps(blockProps.Slider, props.props);
    if (!value) return null;
    const state = form();
    const stored = Number(state.values[value.name]);
    const position = Number.isFinite(stored) ? stored : sliderStart(value);
    const stepSize = value.step ?? 1;
    const share = value.max === value.min ? 0 : (position - value.min) / (value.max - value.min);
    const setAt = (x: number) => {
      const widthNow = untracked(width);
      if (state.disabled || widthNow <= 0) return;
      const raw = value.min + Math.min(1, Math.max(0, x / widthNow)) * (value.max - value.min);
      const snapped = Math.round((raw - value.min) / stepSize) * stepSize + value.min;
      state.setValue(value.name, String(Number(snapped.toPrecision(12))));
    };
    return (
      <View class="max-w-md gap-1.5">
        <View class={cx("flex-row items-baseline justify-between gap-3", META)}>
          <Text class="font-medium text-foreground">{value.label || value.name}</Text>
          <Text class="font-semibold tabular-nums text-foreground">{formatWithUnit(position, value.unit)}</Text>
        </View>
        <View
          role="adjustable"
          accessibilityLabel={value.label || value.name}
          accessibilityValue={{ now: position, min: value.min, max: value.max }}
          accessibilityState={{ disabled: state.disabled }}
          accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
          onAccessibilityAction={(event) => {
            const next = event.actionName === "increment" ? position + stepSize : position - stepSize;
            if (!state.disabled) state.setValue(value.name, String(Math.min(value.max, Math.max(value.min, next))));
          }}
          onLayout={(event) => width.set(event.bounds.size.width)}
          onPress={(event) => setAt(event.position.x)}
          class={cx("h-4 justify-center", state.disabled && "opacity-50")}
        >
          <View class="h-1.5 w-full rounded-full bg-interactive-border" />
          <View class="absolute size-4 rounded-full bg-primary-base" style={{ left: share * Math.max(0, width() - 16) }} />
        </View>
        <View class={cx("flex-row justify-between tabular-nums text-muted-foreground", MICRO)}>
          <Text>{formatWithUnit(value.min, value.unit)}</Text>
          <Text>{formatWithUnit(value.max, value.unit)}</Text>
        </View>
      </View>
    );
  };
}

function Details(props: NodeProps) {
  const open = signal(false);
  return () => {
    const value = parseProps(blockProps.Details, props.props);
    if (!value || value.children.length === 0) return null;
    return (
      <View class="gap-2">
        <View
          role="button"
          accessibilityState={{ expanded: open() }}
          onPress={() => open.set(!untracked(open))}
          class="w-fit self-start flex-row items-center gap-1 font-medium text-foreground/80 hover:text-foreground"
        >
          <Icon name="arrow-right-s" class={cx("size-4 shrink-0 text-muted-foreground", open() && "rotate-90 rtl:-rotate-90")} />
          <Markdown source={value.title} class="oc-ui-block-title" />
        </View>
        {open() ? (
          <View class="gap-3 ps-5">
            <Children nodes={value.children} />
          </View>
        ) : null}
      </View>
    );
  };
}

function BlockButton(props: NodeProps) {
  const testID = TestIDContext();
  const form = FormContext();
  const inCard = InCardContext();
  const cardTitle = CardTitleContext();
  const offline = OfflineContext();
  return () => {
    const value = parseProps(blockProps.Button, props.props);
    if (!value) return null;
    const state = form();
    const decision = state.folds ? decisionOf(state.titles, cardTitle, value.value) : (value.value ?? "");
    const chosen = state.chosen.get(decision) === value.label;
    const recommended = value.variant === "primary" && !state.chosen.has(decision);
    return (
      <UiButton
        testID={testID ? `${testID}-button-${value.label}` : undefined}
        variant={chosen || recommended ? "default" : "outline"}
        class="w-fit"
        pressed={chosen}
        accessibilityLabel={value.label}
        disabled={state.disabled || (offline() && !state.folds)}
        onPress={() => state.press(value.label, state.folds ? decision : value.value)}
      >
        {chosen ? <Icon name="check" class="size-3.5" /> : null}
        <Text class={inCard && state.folds ? "font-sans" : undefined}>{value.label}</Text>
      </UiButton>
    );
  };
}

const OfflineContext = context<() => boolean>(() => false);
const TestIDContext = context<string | undefined>(undefined);

const renderers = {
  Stack,
  Row,
  Card,
  Tabs,
  Details,
  Text: BlockText,
  Badge,
  Callout,
  KeyValue,
  Table,
  Stat,
  Progress,
  Steps,
  BarChart,
  LineChart,
  Choice: BlockChoice,
  Input,
  DateInput,
  Slider,
  Button: BlockButton,
};

const drawn = blockName.extract([
  "Stack", "Row", "Card", "Tabs", "Details", "Text", "Badge", "Callout", "KeyValue", "Table", "Stat", "Progress", "Steps", "BarChart",
  "LineChart", "Choice", "Input", "DateInput", "Slider", "Button",
]);

const stringEntry = zod.string();

const extensionArgs = (props: Record<string, BlockValue>): Record<string, string> =>
  Object.fromEntries(Object.entries(props).flatMap(([key, value]) => {
    const text = stringEntry.safeParse(value);
    return text.success ? [[key, text.data]] : [];
  }));

function Node(props: { value: BlockValue }) {
  const extensions = ExtensionBlocksContext();
  return () => {
    const node = blockNode.safeParse(props.value);
    const current = extensions();
    const extension = node.data ? current.blocks.get(node.data.typeName) : undefined;
    const nodeProps = node.data?.props;
    if (extension && nodeProps) {
      return (
        <ExtensionBlockFrame
          block={extension}
          args={extensionArgs(nodeProps)}
          complete={current.complete}
          answered={current.answered(extension.name)}
          answer={current.answer}
        />
      );
    }
    const name = drawn.safeParse(node.data?.typeName);
    if (!node.success || !name.success) return null;
    const Renderer = renderers[name.data];
    return <Renderer props={node.data.props} />;
  };
}

function NotDrawn(props: { source: string; errors: string[]; partial?: boolean; testID?: string }) {
  const open = signal(false);
  return () => {
    const shown = [...new Set(props.errors.map((error) => localizedProblem(error, translate)))];
    return (
      <View testID={props.testID} class={cx("gap-1", META)}>
        <Text class={props.partial ? "text-muted-foreground" : "text-status-error"}>{t(props.partial ? "chat.uiBlock.partial" : "chat.uiBlock.invalid")}</Text>
        {shown.map((error) => (
          <Text class="text-muted-foreground">{error}</Text>
        ))}
        <View
          testID={props.testID ? `${props.testID}-source` : undefined}
          role="button"
          accessibilityState={{ expanded: open() }}
          onPress={() => open.set(!untracked(open))}
          class="w-fit self-start flex-row items-center gap-1 text-muted-foreground hover:text-foreground"
        >
          <Icon name="arrow-right-s" class={cx("size-4 shrink-0", open() && "rotate-90 rtl:-rotate-90")} />
          <Text>{t("chat.uiBlock.source")}</Text>
        </View>
        {open() ? (
          <Text class="font-mono" style={{ direction: "ltr" }}>
            {props.source}
          </Text>
        ) : null}
      </View>
    );
  };
}

export type UiBlockProps = {
  source: string;
  complete: boolean;
  host?: UiBlockHost;
  draft?: ReplyDraftStorage;
  actions?: JSX.Element;
  onNotDrawn?: (errors: string[]) => void;
  offline?: boolean;
  extensionBlocks?: ExtensionBlocks;
  directory?: string;
  seriesColors?: SeriesColors;
  testID?: string;
};

export function UiBlock(props: UiBlockProps) {
  const host = () => props.host ?? noHost;
  const extensionBlocks = () => props.extensionBlocks ?? NO_EXTENSION_BLOCKS;
  const parsed = () => parseUiBlock(props.source, props.complete, host().kind === "reply", extensionBlocks());
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);

  const initialHost = untracked(host);
  const initialDraft = initialHost.answered ? undefined : props.draft?.load();
  const values = signal<Record<string, UiBlockFieldValue>>(initialHost.answered?.values ?? initialDraft?.values ?? {});
  const chosen = signal<Chosen>(initialDraft ? new Map(initialDraft.chosen) : chosenFrom(initialHost));
  const notes = signal<Notes>(initialDraft ? new Map(initialDraft.notes) : notesFrom(initialHost));
  const fieldNotes = signal<Notes>(initialDraft ? new Map(initialDraft.fieldNotes) : fieldNotesFrom(initialHost));
  const pageNote = (answer: UiBlockHost["answered"]) => (answer && "note" in answer ? (answer.note ?? "") : "");
  const note = signal(initialDraft?.note ?? pageNote(initialHost.answered));
  const noteOpen = signal(untracked(note) !== "");
  const noteOpened = signal(false);
  const sending = signal(false);
  const sent = signal(initialHost.answered !== null);
  const failed = signal(false);
  let delivering = false;
  const offline = () => props.offline === true;

  let shownAnswer = initialHost.answered;
  effect(() => {
    const current = host();
    if (current.answered === shownAnswer) return;
    shownAnswer = current.answered;
    if (!current.answered) return;
    untracked(() => {
      values.set(current.answered?.values ?? {});
      chosen.set(chosenFrom(current));
      notes.set(notesFrom(current));
      fieldNotes.set(fieldNotesFrom(current));
      note.set(pageNote(current.answered));
      noteOpen.set(pageNote(current.answered) !== "");
      sent.set(true);
    });
  });

  effect(() => {
    const parsedNow = parsed();
    if (parsedNow.kind === "invalid") untracked(() => props.onNotDrawn?.(parsedNow.errors));
  });

  effect(() => {
    const draft = props.draft;
    const state = { values: values(), chosen: chosen(), notes: notes(), fieldNotes: fieldNotes(), note: note() };
    const answered = host().answered !== null;
    const isSent = sent();
    if (!draft) return;
    untracked(() => {
      const empty = !state.chosen.size && !state.notes.size && !state.fieldNotes.size && !state.note && !Object.keys(state.values).length;
      if (answered || empty) draft.save(null);
      else if (!isSent) draft.save({ chosen: [...state.chosen], notes: [...state.notes], fieldNotes: [...state.fieldNotes], note: state.note, values: state.values });
    });
  });

  const deliver = (send: () => Promise<void>) => {
    if (delivering) return Promise.resolve(false);
    delivering = true;
    sending.set(true);
    failed.set(false);
    return send()
      .then(
        () => {
          props.draft?.save(null);
          sent.set(true);
          return true;
        },
        () => {
          delivering = false;
          failed.set(true);
          return false;
        },
      )
      .finally(() => sending.set(false));
  };

  const root = () => {
    const current = parsed();
    return current.kind === "ready" ? current.root : null;
  };
  const frameName = () => {
    const current = root();
    return current ? answeringFrame(current, extensionBlocks()) : null;
  };
  const trimmedNote = () => note().trim();
  const fields = () => {
    const current = root();
    return current && props.complete ? blockFields(current) : [];
  };
  const decisions = () => {
    const current = root();
    return current ? blockDecisions(current) : [];
  };
  const titles = () => {
    const current = root();
    return current ? decisionTitles(current) : new Set<string>();
  };
  const answerValues = () => ({
    ...Object.fromEntries(fields().flatMap((field) => (field.initial === undefined ? [] : [[field.name, field.initial]]))),
    ...values(),
  });
  const answerNotes = () => answerFieldNotes(fields(), fieldNotes());
  const disabled = () => !host().submit || !props.complete || sending() || sent();

  const pageData = (button: string | undefined, value: string | undefined): UiBlockAnswerData => {
    const data: UiBlockAnswerData = { values: answerValues() };
    if (button !== undefined) data.button = button;
    if (value) data.value = value;
    const notesNow = answerNotes();
    if (notesNow) data.notes = notesNow;
    if (trimmedNote()) data.note = trimmedNote();
    return data;
  };

  const replyAnswer = (choices: Chosen) => {
    const answer: UiBlockReplyAnswerData = { picks: [], values: answerValues(), skipped: [] };
    const notesNow = answerNotes();
    if (notesNow) answer.notes = notesNow;
    for (const decision of decisions()) {
      const pick: UiBlockReplyAnswerData["picks"][number] = {};
      const button = choices.get(decision);
      const decisionNote = notes().get(decision)?.trim();
      if (button) pick.button = button;
      if (decision) pick.value = decision;
      if (decisionNote) pick.note = decisionNote;
      if (pick.button || pick.note) answer.picks.push(pick);
      else answer.skipped.push(decision);
    }
    const frame = frameName();
    if (frame && trimmedNote()) answer.picks.unshift({ value: frame, note: trimmedNote() });
    return answer;
  };

  const sendReply = (choices: Chosen) => {
    const current = untracked(host);
    if (offline() || current.kind !== "reply" || !current.submit) return;
    const submit = current.submit;
    const answer = untracked(() => replyAnswer(choices));
    const text = untracked(() => describeUiBlockReplyAnswer(fields(), answer));
    void deliver(() => submit(answer, text));
  };

  const answerFromFrame = async (name: string, text: string) => {
    if (offline()) throw new Error(t("connection.unavailable.reconnectToSubmit"));
    const current = untracked(host);
    if (untracked(disabled) || delivering || !current.submit) throw new Error("This block cannot take an answer now.");
    const send = async () => {
      if (current.kind === "reply") {
        const answer = untracked(() => replyAnswer(chosen()));
        const others = answer.picks.filter((pick) => pick.value !== name);
        const noteNow = untracked(trimmedNote);
        const pick: UiBlockReplyAnswerData["picks"][number] = { button: text, value: name };
        if (noteNow) pick.note = noteNow;
        answer.picks = [pick, ...others];
        await current.submit?.(answer, untracked(() => describeUiBlockReplyAnswer(fields(), answer)));
      } else {
        const data = untracked(() => pageData(text, name));
        await current.submit?.({ summary: untracked(() => describeUiBlockAnswer(fields(), data, t("chat.uiBlock.note.label"))), data });
      }
      chosen.set(new Map(untracked(chosen)).set(name, text));
    };
    if (!(await deliver(send))) throw new Error("The answer did not reach the agent.");
  };

  const sendPage = (button: string | undefined, value: string | undefined) => {
    const current = untracked(host);
    if (untracked(disabled) || offline() || current.kind !== "page" || !current.submit) return;
    const submit = current.submit;
    const data = untracked(() => pageData(button, value));
    if (button !== undefined) chosen.set(new Map([[value ?? "", button]]));
    const namesButton = button !== undefined && untracked(() => pageAnswerNamesButton(decisions().length, fields().length));
    const summary = untracked(() => describeUiBlockAnswer(fields(), data, t("chat.uiBlock.note.label"), namesButton));
    void deliver(() => submit({ summary, data }));
  };

  const extensionContext = (): ExtensionContextValue => ({
    blocks: extensionBlocks(),
    complete: props.complete,
    answered: (name: string) => chosen().get(name) ?? notes().get(name) ?? (sent() && trimmedNote() ? trimmedNote() : null),
    answer: answerFromFrame,
  });

  const form = (): FormState => ({
    values: answerValues(),
    disabled: disabled(),
    chosen: chosen(),
    folds: host().kind === "reply",
    titles: titles(),
    notes: notes(),
    fieldNotes: fieldNotes(),
    setFieldNote: (name, text) => fieldNotes.set(new Map(untracked(fieldNotes)).set(name, text)),
    setValue: (name, value) => values.set({ ...untracked(values), [name]: value }),
    setNote: (decision, text) => notes.set(new Map(untracked(notes)).set(decision, text)),
    answerWithNote: (decision) => {
      if (untracked(disabled)) return;
      const next = new Map(untracked(chosen)).set(decision, null);
      chosen.set(next);
      if (untracked(decisions).every((item) => next.has(item))) sendReply(next);
    },
    reopen: (decision) => {
      if (untracked(disabled)) return;
      const next = new Map(untracked(chosen));
      next.delete(decision);
      chosen.set(next);
    },
    press: (button, value) => {
      if (untracked(disabled)) return;
      const decision = value ?? "";
      if (untracked(host).kind === "page") {
        sendPage(button, value);
        return;
      }
      const next = new Map(untracked(chosen));
      if (next.get(decision) === button) next.delete(decision);
      else next.set(decision, button);
      chosen.set(next);
      if (untracked(decisions).every((item) => next.has(item))) sendReply(next);
    },
  });

  return () => {
    const parsedNow = parsed();
    if (parsedNow.kind === "invalid") return <NotDrawn testID={props.testID} source={props.source} errors={parsedNow.errors} />;
    if (parsedNow.kind === "empty") return null;
    const currentHost = host();
    const frame = frameName();
    const savedFrameNote = frame ? (notes().get(frame) ?? "") : "";
    const shownNote = note() || savedFrameNote;
    const showNote = (currentHost.kind === "page" || frame !== null) && Boolean(currentHost.submit || shownNote);
    const currentRoot = root();
    const slotPlace = currentRoot && showNote ? noteSlot(currentRoot) : null;
    const sendButton =
      currentHost.kind === "page" &&
      props.complete &&
      decisions().length === 0 &&
      (!frame || (trimmedNote() !== "" && !chosen().has(frame))) &&
      Boolean(currentHost.submit || sent())
        ? { type: "element", typeName: "Button", props: { label: currentHost.answered?.button ?? t("chat.uiBlock.send"), variant: "primary" } }
        : null;
    const sendProps = sendButton?.props ?? null;
    const noteElement = !showNote ? null : noteOpen() || savedFrameNote ? (
      <NoteField
        value={shownNote}
        disabled={disabled()}
        onChange={(value: string) => note.set(value)}
        onSubmit={() => {
          if (sendProps && !offline()) form().press(sendProps.label, undefined);
        }}
        rows={2}
        autoFocus={noteOpened() && !sent()}
      />
    ) : !disabled() ? (
      <NoteToggle
        onOpen={() => {
          noteOpen.set(true);
          noteOpened.set(true);
        }}
      />
    ) : null;
    const noteOnly =
      currentHost.kind === "page" && decisions().length > 0 && !frame && noteOpen() && !disabled() ? (
        <NoteOnlyButton note={note()} disabled={offline()} onAnswer={() => sendPage(undefined, undefined)} />
      ) : null;
    const slot: Slot | null = slotPlace && noteElement ? { ...slotPlace, element: noteElement, trailing: noteOnly } : null;
    const canSendChosen = currentHost.kind === "reply" && !sent() && chosen().size > 0;
    const replyForm = currentHost.kind === "reply" && props.complete && decisions().length === 0 && fields().length > 0 && Boolean(currentHost.submit || sent());
    const notesNow = answerNotes();
    const hasValue = notesNow !== undefined || Object.values(answerValues()).some((value) => (Array.isArray(value) ? value.length > 0 : value.trim() !== ""));
    const rootChildren = blockProps.Stack.safeParse(blockNode.safeParse(currentRoot).data?.props).data?.children ?? [];
    const endsWithTabs = blockNode.safeParse(rootChildren.at(-1)).data?.typeName === "Tabs";
    const sendInTabs = sendButton !== null && !frame && endsWithTabs;
    const sendBelow = sendInTabs ? null : sendButton;
    const waitingForm =
      currentHost.kind === "page" && Boolean(currentHost.submit || sent())
        ? {
            endPath: sendInTabs ? blockPath("", rootChildren.length - 1) : null,
            end: sendInTabs && sendButton ? (
              <View class="gap-2">
                {noteElement}
                <BlockButton props={sendButton} />
              </View>
            ) : null,
          }
        : null;
    const decisionCount = decisions().length;
    return (
      <View testID={props.testID} class="my-3">
        {offline() && !disabled() ? <Text class={cx("text-muted-foreground", META)}>{t("connection.unavailable.reconnectToSubmit")}</Text> : null}
        <TestIDContext.Provider value={props.testID}>
        <DirectoryContext.Provider value={props.directory ?? ""}>
          <SeriesColorContext.Provider value={props.seriesColors ?? defaultSeriesColor}>
            <OfflineContext.Provider value={offline}>
              <FormContext.Provider value={form}>
                <SlotContext.Provider value={slot}>
                  <ExtensionBlocksContext.Provider value={extensionContext}>
                    <WaitingFormContext.Provider value={waitingForm}>
                      <Node value={parsedNow.root} />
                    </WaitingFormContext.Provider>
                  </ExtensionBlocksContext.Provider>
                </SlotContext.Provider>
              </FormContext.Provider>
              {showNote && !slot && noteElement && !sendInTabs ? (
                <View class="mt-2 gap-2">
                  {noteElement}
                  {noteOnly ? <View>{noteOnly}</View> : null}
                </View>
              ) : null}
              {sendBelow || props.actions ? (
                <View class="mt-2 flex-row flex-wrap items-center gap-2">
                  {sendBelow ? (
                    <FormContext.Provider value={form}>
                      <BlockButton props={sendBelow} />
                    </FormContext.Provider>
                  ) : null}
                  {props.actions ? <View class={cx("flex-row items-center", (disabled() || offline()) && "opacity-50")}>{props.actions}</View> : null}
                </View>
              ) : null}
              {replyForm && !sent() ? (
                <View class="mt-2">
                  <UiButton
                    testID={part("send")}
                    class="w-fit"
                    label={t("chat.uiBlock.send")}
                    disabled={disabled() || offline() || (!hasValue && !(frame && trimmedNote()))}
                    onPress={() => sendReply(untracked(chosen))}
                  />
                </View>
              ) : null}
              {currentHost.kind === "reply" && frame && trimmedNote() && !sent() && !replyForm ? (
                <View class="mt-2">
                  <UiButton class="w-fit" label={t("chat.uiBlock.send")} disabled={disabled() || offline()} onPress={() => sendReply(untracked(chosen))} />
                </View>
              ) : null}
              {replyForm || ((decisionCount > 0 || frame) && currentHost.kind === "reply" && (currentHost.submit || sent())) ? (
                <View testID={part("status")} accessibilityLiveRegion="polite" class={cx("mt-1 min-h-6 flex-row items-center gap-2 text-muted-foreground", META)}>
                  {failed() && (!replyForm || hasValue || frame) ? (
                    <Text class="text-status-error">{t("chat.uiBlock.sendFailed")}</Text>
                  ) : sent() ? (
                    <Text>{t("chat.uiBlock.sent")}</Text>
                  ) : chosen().size > 0 && decisionCount > 1 ? (
                    <Text>{t("chat.uiBlock.chosenCount", { count: chosen().size, total: decisionCount })}</Text>
                  ) : null}
                  {canSendChosen ? (
                    <UiButton
                      variant="ghost"
                      size="xs"
                      class="text-foreground/80 hover:bg-transparent hover:text-foreground"
                      label={t("chat.uiBlock.sendChosen")}
                      disabled={disabled() || offline()}
                      onPress={() => sendReply(untracked(chosen))}
                    />
                  ) : null}
                </View>
              ) : null}
              {parsedNow.dropped.length > 0 ? (
                <View class="mt-2">
                  <NotDrawn source={props.source} errors={parsedNow.dropped} partial />
                </View>
              ) : null}
              {parsedNow.unused.length > 0 ? (
                <Text class={cx("mt-2 text-muted-foreground", META)}>{t("chat.uiBlock.unusedNames", { names: parsedNow.unused.join(", ") })}</Text>
              ) : null}
            </OfflineContext.Provider>
          </SeriesColorContext.Provider>
        </DirectoryContext.Provider>
        </TestIDContext.Provider>
      </View>
    );
  };
}
