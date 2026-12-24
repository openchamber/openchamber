import { computed, context, effect, signal, Text, untracked, View } from "nsh";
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
  NO_EXTENSION_BLOCKS,
  noteSlot,
  parseUiBlock,
} from "@/components/chat/uiBlocks/catalog";
import type { BlockPath, BlockValue, ExtensionBlocks } from "@/components/chat/uiBlocks/catalog";
import {
  answerFieldNotes,
  describeUiBlockAnswer,
  describeUiBlockReplyAnswer,
  pageAnswerNamesButton,
} from "@/components/chat/uiBlocks/answer";
import type { Chosen, FormState, Notes } from "@/components/chat/uiBlocks/blockForm";
import type { UiBlockAnswer, UiBlockAnswerData, UiBlockFieldValue, UiBlockReplyAnswerData } from "@/components/chat/uiBlocks/answer";
import { localizedProblem } from "@/components/chat/uiBlocks/strayQuote";
import type { ReplyDraftStorage } from "@/hooks/useReplyDraftPersistence";

import { direction, t, translate } from "../lib/i18n";
import { memo } from "../state/bind";
import { Button as UiButton } from "./button";
import { cx } from "./class-names";
import { ExtensionBlockFrame } from "./extension-block-frame";
import { Icon } from "./icon";
import { MarkdownContent } from "./markdown-renderer";
import { NoteField, NoteOnlyButton, NoteToggle } from "./note-field";
import { SortableTabsStrip } from "./sortable-tabs-strip";
import { BarChart } from "./ui-block-bars";
import { BlockChoice, DateInput, Input, Slider } from "./ui-block-fields";
import { FormContext, TestIDContext } from "./ui-block-form";
import { Box } from "./ui-block-frame";
import { formatNumber, formatWithUnit, InCardContext, parseProps, plotColor } from "./ui-block-kit";
import type { NodeProps } from "./ui-block-kit";
import { LineChart } from "./ui-block-line";
import { Gantt, Heatmap, Waterfall } from "./ui-block-ranges";
import { Sparkline } from "./ui-block-sparkline";
import { BADGE, badgeSize, badgeTone, blockSurface, inlineBadgeTone, META, MICRO, SurfaceContext, surroundingText, toneFill, toneText } from "./ui-block-tones";

export type UiBlockHost =
  | { kind: "page"; submit: ((answer: UiBlockAnswer) => Promise<void>) | null; answered: UiBlockAnswerData | null }
  | { kind: "reply"; submit: ((answer: UiBlockReplyAnswerData, text: string) => Promise<void>) | null; answered: UiBlockReplyAnswerData | null };

const noHost: UiBlockHost = { kind: "reply", submit: null, answered: null };

const chosenFrom = (host: UiBlockHost): Chosen => {
  if (!host.answered) return new Map();
  if (host.kind === "page") return host.answered.button === undefined ? new Map() : new Map([[host.answered.value ?? "", host.answered.button]]);
  return new Map(host.answered.picks.map((pick) => [pick.value ?? "", pick.button ?? null]));
};

const notesFrom = (host: UiBlockHost): Notes =>
  host.kind === "reply" && host.answered ? new Map(host.answered.picks.flatMap((pick) => (pick.note ? [[pick.value ?? "", pick.note]] : []))) : new Map();

const fieldNotesFrom = (host: UiBlockHost): Notes => new Map(Object.entries(host.answered?.notes ?? {}));

const numberSchema = zod.number();
const display = (value: string | number) => {
  const parsed = numberSchema.safeParse(value);
  return parsed.success ? formatNumber(parsed.data) : String(value);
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
type Slot = {
  parent: BlockPath;
  index: number;
  element?: () => JSX.Element | null;
  hasTrailing: () => boolean;
  trailing: () => JSX.Element | null;
};
const samePlace = (a: { parent: BlockPath; index: number } | null, b: { parent: BlockPath; index: number } | null) =>
  a === b || (a !== null && b !== null && a.parent === b.parent && a.index === b.index);
const NO_SLOT = () => null;
const SlotContext = context<() => Slot | null>(NO_SLOT);
const RowTrailingContext = context<() => Slot | null>(NO_SLOT);
const StatsRowContext = context<boolean>(false);
const CardTitleContext = context<string>("");
type WaitingForm = { waits: () => boolean; endPath: () => BlockPath | null; end: () => JSX.Element };
const WaitingFormContext = context<WaitingForm | null>(null);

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

function Children(props: { nodes: BlockValue[]; skip?: number }) {
  const groups = () => {
    const out: ChildGroup[] = [];
    props.nodes.forEach((node, index) => {
      if (index < (props.skip ?? 0)) return;
      const last = out.at(-1);
      const first = last?.[0];
      if (last && first && isButtonNode(node) && isButtonNode(first.node)) last.push({ node, index });
      else out.push([{ node, index }]);
    });
    return out;
  };
  return <Each of={groups()}>{(group) => <ChildRun group={group()} />}</Each>;
}

type ChildGroup = Array<{ node: BlockValue; index: number }>;

function ChildRun(props: { group: ChildGroup }) {
  const path = PathContext();
  const slot = SlotContext();
  const group = untracked(() => props.group);
  const first = group[0];
  if (!first) return null;
  const here = memo(() => {
    const current = slot();
    return current && current.parent === path && current.index === first.index ? current : null;
  });
  const child = ({ node, index }: { node: BlockValue; index: number }) => (
    <PathContext.Provider value={blockPath(path, index)}>
      <Node value={node} />
    </PathContext.Provider>
  );
  const buttons = isButtonNode(first.node);
  const inRow = memo(() => group.length > 1 || (buttons && (here()?.hasTrailing() ?? false)));
  return (
    <>
      {() => here()?.element?.() ?? null}
      {() =>
        inRow() ? (
          <View class="flex-row flex-wrap items-center gap-2">
            {group.map(child)}
            {() => here()?.trailing() ?? null}
          </View>
        ) : (
          <RowTrailingContext.Provider value={here}>{child(first)}</RowTrailingContext.Provider>
        )}
    </>
  );
}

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
            <RowTrailingContext.Provider value={NO_SLOT}>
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
        <RowTrailingContext.Provider value={NO_SLOT}>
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
        {() => {
          const beside = trailing();
          return beside?.hasTrailing() ? <View class="self-center">{() => beside.trailing()}</View> : null;
        }}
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
  const parsed = computed(() => parseProps(blockProps.Card, props.props));
  const asNode = computed<BlockValue>(() => {
    const value = parsed();
    return value ? { type: "element", typeName: "Card", props: { title: value.title, children: value.children } } : null;
  });
  const decisionNow = memo(() => {
    const state = form();
    return state.folds ? cardDecision(asNode(), state.titles) : null;
  });
  const answered = memo(() => {
    const decision = decisionNow();
    return decision !== null && form().chosen.has(decision);
  });
  return () => {
    const value = parsed();
    if (!value) return null;
    const card = asNode();
    const decision = decisionNow();
    if (decision !== null && answered()) return <AnsweredCard title={value.title} decision={decision} />;
    const badges = value.title ? value.children.findIndex((child) => !isBadgeNode(child)) : 0;
    const headerBadges = badges === -1 ? value.children.length : badges;
    const body = () => <Children nodes={value.children} skip={headerBadges} />;
    return (
      <Box class="gap-2">
        {value.title ? (
          <View class="flex-row flex-wrap items-center gap-x-3 gap-y-1">
            <CardTitle title={value.title} class="min-w-0 w-fit! max-w-full" />
            {headerBadges > 0 ? (
              <View class="min-w-0 flex-row flex-wrap gap-2">
                {value.children.slice(0, headerBadges).map((child, index) => (
                  <PathContext.Provider value={blockPath(path, index)}>
                    <Badge props={blockNode.parse(child).props} inline />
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
  const outer = SlotContext();
  const note = () => form().notes.get(props.decision) ?? "";
  const disabled = memo(() => form().disabled);
  const open = signal(untracked(note) !== "");
  const opened = signal(false);
  effect(() => { if (note() !== "") open.set(true); });
  const place = untracked(() => noteSlot(props.card));
  const own: Slot | null = place && {
    parent: place.parent ? `${path}/${place.parent}` : path,
    index: place.index,
    element: () =>
      open() ? (
        <NoteField value={note()} disabled={disabled()} onChange={(value: string) => untracked(form).setNote(props.decision, value)} rows={1} autoFocus={untracked(opened)} />
      ) : null,
    hasTrailing: () => !disabled(),
    trailing: () =>
      disabled() ? null : open() ? (
        <NoteOnlyButton note={note()} onAnswer={() => untracked(form).answerWithNote(props.decision)} />
      ) : (
        <UiButton
          variant="ghost"
          size="icon"
          class="text-muted-foreground hover:bg-transparent hover:text-foreground"
          accessibilityLabel={t("chat.uiBlock.note.add")}
          onPress={() => {
            opened.set(true);
            open.set(true);
          }}
        >
          <Icon name="sticky-note" class="size-4" />
        </UiButton>
      ),
  };
  const slot = memo(() => (own && !(disabled() && !note()) ? own : outer()));
  return <SlotContext.Provider value={slot}>{props.children}</SlotContext.Provider>;
}

const ANSWERED_ROW_WIDE = 512;

function AnsweredCard(props: { title: string; decision: string }) {
  const form = FormContext();
  const width = signal(0);
  const wide = memo(() => width() >= ANSWERED_ROW_WIDE);
  const button = memo(() => form().chosen.get(props.decision) ?? null);
  const note = memo(() => form().notes.get(props.decision)?.trim() ?? "");
  const changes = memo(() => !form().disabled);
  const icon = () => <Icon name="checkbox-circle" class="size-4 shrink-0 text-status-success" />;
  const answer = () => (
    <Text class={cx("min-w-0 truncate text-[13.5px] leading-[20px] font-medium text-primary-text", wide() ? "max-w-[50%] flex-none" : "flex-1")}>
      {button() ?? t("chat.uiBlock.note.label")}
    </Text>
  );
  const change = () => (
    <If when={changes()}>
      <UiButton
        variant="ghost"
        size="xs"
        class="shrink-0 text-muted-foreground hover:bg-transparent hover:text-foreground"
        label={t("chat.uiBlock.change")}
        onPress={() => untracked(form).reopen(props.decision)}
      />
    </If>
  );
  return (
    <Box class="gap-0.5">
      <View
        class={cx("flex-row items-center gap-x-2 gap-y-0.5", wide() ? "flex-nowrap" : "flex-wrap")}
        onLayout={(event) => width.set(event.bounds.size.width)}
      >
        {() =>
          wide() ? (
            <>
              {icon()}
              <CardTitle title={props.title} class="min-w-0 flex-1 truncate" />
              {answer()}
              {change()}
            </>
          ) : (
            <>
              <CardTitle title={props.title} class="min-w-0 basis-full" />
              {icon()}
              {answer()}
              {change()}
            </>
          )}
      </View>
      <If when={note() !== ""}><Text class={cx("line-clamp-2 ps-6 text-muted-foreground", META)}>{note()}</Text></If>
    </Box>
  );
}

function BlockText(props: NodeProps) {
  return () => {
    const value = parseProps(blockProps.Text, props.props);
    return value ? <Markdown source={value.markdown} /> : null;
  };
}

function Badge(props: NodeProps & { inline?: boolean }) {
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
        <View class="min-w-0 flex-1 flex-row flex-wrap items-baseline gap-x-1.5">
          {value.title ? <Text class={cx("font-medium", banner && toneText[tone])}>{value.title}</Text> : null}
          <View class="min-w-0 max-w-full"><Markdown source={value.markdown} class="w-fit!" /></View>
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
const BLOCK_MARKER = /^(?:[-+>#=~<$|[]|[*_]+(?:\s|$)|```|\d+[.)])/;
const inlineCell = (cell: string | number | undefined) => {
  const text = cell === undefined ? "" : String(cell).replace(/\r?\n/g, " ").trim();
  return BLOCK_MARKER.test(text) ? `\u200B${text}` : text;
};
const textCell = (cell: TableCell | undefined) => (Array.isArray(cell) ? "" : tableCell(cell));

function HistoryTable(props: { columns: string[]; rows: TableCell[][]; numeric: boolean[] }) {
  const inCard = InCardContext();
  const last = props.columns.length - 1;
  const cell = (index: number, edge: string) =>
    cx("min-w-0 justify-center px-4 py-2.5", edge, inCard ? cx(index === 0 && "ps-0", index === last && "pe-0") : index < last && "border-e border-border/60");
  return (
    <View class={cx("max-w-full overflow-x-auto", inCard ? "w-full" : "self-start rounded-lg border border-border/80 bg-surface-elevated")}>
      <View class="grid" style={{ gridTemplateColumns: `repeat(${props.columns.length}, auto)` }}>
        {props.columns.map((column, index) => (
          <View role="columnheader" class={cell(index, "")}>
            <Markdown source={inlineCell(column)} class={cx("font-semibold", props.numeric[index] && "text-end")} />
          </View>
        ))}
        {props.rows.map((row) => props.columns.map((_, index) => {
          const value = row[index];
          return (
            <View role="cell" class={cell(index, "border-t border-border/60")}>
              {Array.isArray(value) ? <Sparkline values={value} />
                : props.numeric[index] ? <Text class="text-end tabular-nums">{textCell(value)}</Text>
                  : <Markdown source={inlineCell(value)} />}
            </View>
          );
        }))}
      </View>
    </View>
  );
}

function Table(props: NodeProps) {
  return () => {
    const value = parseProps(blockProps.Table, props.props);
    if (!value || value.columns.length === 0) return null;
    const numeric = value.columns.map((_, index) => value.rows.length > 0 && value.rows.every((row) => numberSchema.safeParse(row[index]).success));
    if (value.rows.some((row) => row.some((cell) => Array.isArray(cell)))) return <HistoryTable columns={value.columns} rows={value.rows} numeric={numeric} />;
    const lines = [
      `| ${value.columns.map((column) => tableCell(column)).join(" | ")} |`,
      `| ${numeric.map((isNumeric) => (isNumeric ? "---:" : "---")).join(" | ")} |`,
      ...value.rows.map((row) => `| ${value.columns.map((_, index) => textCell(row[index])).join(" | ")} |`),
    ];
    return <Markdown source={lines.join("\n")} />;
  };
}

const deltaDirection = (delta: string) => (/^\+/.test(delta) ? "up" : /^[-−]/.test(delta) ? "down" : null);

function Stat(props: NodeProps) {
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

function Progress(props: NodeProps) {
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
                <View class={cx("items-center pt-[3px]", index < items.length - 1 && "min-h-[41px]")}>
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

function Tabs(props: NodeProps) {
  const waiting = WaitingFormContext();
  const path = PathContext();
  const slot = SlotContext();
  const active = signal("0");
  const value = computed(() => parseProps(blockProps.Tabs, props.props));
  const tabs = computed(() =>
    (value()?.tabs ?? []).flatMap((node) => {
      const tab = blockProps.Tab.safeParse(blockNode.safeParse(node).data?.props);
      return tab.success ? [{ ...tab.data, node }] : [];
    }));
  const activeIndex = memo(() => (Number(active()) < tabs().length ? Number(active()) : 0));
  const current = memo(() => tabs()[activeIndex()]);
  const goesOn = memo(() => Boolean(waiting?.waits()) && activeIndex() < tabs().length - 1);
  const next = () =>
    goesOn() ? <UiButton variant="outline" class="w-fit" label={t("chat.questionCard.next")} onPress={() => active.set(String(untracked(activeIndex) + 1))} /> : null;
  const run = memo(() => {
    const tab = current();
    const found = goesOn() && tab ? noteSlot(tab.node) : null;
    return found?.parent === "" ? found : null;
  }, samePlace);
  const tabSlot = memo<Slot | null>(() => {
    const place = run();
    return place && { parent: path, index: place.index, hasTrailing: goesOn, trailing: next };
  });
  const footer = memo(() => (tabSlot() ? null : goesOn() ? "next" : waiting?.endPath() === path ? "end" : null));
  const contentSlot = () => tabSlot() ?? slot();
  return () => {
    if (!value()) return null;
    return (
      <View class="gap-2">
        <SortableTabsStrip
          items={tabs().map((tab, index) => ({ id: String(index), label: tab.label }))}
          activeId={current() ? String(activeIndex()) : null}
          label={tabs().map((tab) => tab.label).join(", ")}
          closeLabel={(label) => label}
          onSelect={(id) => active.set(id)}
          variant="active-pill"
          layoutMode="scrollable"
          intrinsicWidth
          pillSize="toolbar"
          class="h-7 max-w-full flex-none self-start"
        />
        <If when={Boolean(current()) || footer() !== null}>
          <Box class="gap-3">
            {() => {
              const tab = current();
              return tab ? (
                <InCardContext.Provider value={true}>
                  <SlotContext.Provider value={contentSlot}>
                    <Children nodes={tab.children} />
                  </SlotContext.Provider>
                </InCardContext.Provider>
              ) : null;
            }}
            {() => (footer() === "next" ? next() : footer() === "end" ? waiting?.end() ?? null : null)}
          </Box>
        </If>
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
  const parsed = computed(() => parseProps(blockProps.Button, props.props));
  const folds = memo(() => form().folds);
  const decision = memo(() => {
    const value = parsed()?.value;
    return folds() ? decisionOf(form().titles, cardTitle, value) : (value ?? "");
  });
  const picked = memo(() => form().chosen.get(decision()));
  const answered = memo(() => form().chosen.has(decision()));
  const disabled = memo(() => form().disabled || (offline() && !folds()));
  return () => {
    const value = parsed();
    if (!value) return null;
    const chosen = () => picked() === value.label;
    return (
      <UiButton
        testID={testID ? `${testID}-button-${value.label}` : undefined}
        variant={chosen() || (value.variant === "primary" && !answered()) ? "default" : "outline"}
        class="w-fit"
        pressed={chosen()}
        accessibilityLabel={value.label}
        disabled={disabled()}
        onPress={() => untracked(form).press(value.label, folds() ? decision() : value.value)}
      >
        <If when={chosen()}><Icon name="check" class="size-3.5" /></If>
        <Text class={inCard && folds() ? "font-sans" : undefined}>{value.label}</Text>
      </UiButton>
    );
  };
}

const OfflineContext = context<() => boolean>(() => false);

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
  Heatmap,
  Waterfall,
  Gantt,
  Choice: BlockChoice,
  Input,
  DateInput,
  Slider,
  Button: BlockButton,
};

const drawn = blockName.extract([
  "Stack", "Row", "Card", "Tabs", "Details", "Text", "Badge", "Callout", "KeyValue", "Table", "Stat", "Progress", "Steps", "BarChart",
  "LineChart", "Heatmap", "Waterfall", "Gantt", "Choice", "Input", "DateInput", "Slider", "Button",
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
  marginClass?: string;
  textClass?: string;
  testID?: string;
};

export function UiBlock(props: UiBlockProps) {
  const host = () => props.host ?? noHost;
  const surface = untracked(() => blockSurface(props.host?.kind));
  const extensionBlocks = () => props.extensionBlocks ?? NO_EXTENSION_BLOCKS;
  const inReply = memo(() => host().kind === "reply");
  const parsed = computed(() => parseUiBlock(props.source, props.complete, inReply(), extensionBlocks()));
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
  const isEmpty = () => !chosen().size && !notes().size && !fieldNotes().size && !note() && !Object.keys(values()).length;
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

  let draftRead = props.draft !== undefined;
  effect(() => {
    const draft = props.draft;
    if (!draft || draftRead) return;
    draftRead = true;
    untracked(() => {
      if (host().answered || !isEmpty()) return;
      const stored = draft.load();
      if (!stored) return;
      values.set(stored.values);
      chosen.set(new Map(stored.chosen));
      notes.set(new Map(stored.notes));
      fieldNotes.set(new Map(stored.fieldNotes));
      note.set(stored.note);
      noteOpen.set(stored.note !== "");
    });
  });

  effect(() => {
    const draft = props.draft;
    const state = { values: values(), chosen: chosen(), notes: notes(), fieldNotes: fieldNotes(), note: note() };
    const answered = host().answered !== null;
    const isSent = sent();
    if (!draft) return;
    untracked(() => {
      if (answered || isEmpty()) draft.save(null);
      else if (!isSent) draft.save({ chosen: [...state.chosen], notes: [...state.notes], fieldNotes: [...state.fieldNotes], note: state.note, values: state.values });
    });
  });

  const deliver = (send: () => Promise<void>) => {
    if (delivering) return Promise.resolve(false);
    const draft = untracked(() => props.draft);
    delivering = true;
    sending.set(true);
    failed.set(false);
    return send()
      .then(
        () => {
          draft?.save(null);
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

  const kind = memo(() => parsed().kind);
  const root = () => {
    const current = parsed();
    return current.kind === "ready" ? current.root : null;
  };
  const drawnRoot = memo(root, (a, b) => JSON.stringify(a) === JSON.stringify(b));
  const frameName = () => {
    const current = root();
    return current ? answeringFrame(current, extensionBlocks()) : null;
  };
  const trimmedNote = () => note().trim();
  const fields = computed(() => {
    const current = root();
    return current && props.complete ? blockFields(current) : [];
  });
  const decisions = computed(() => {
    const current = root();
    return current ? blockDecisions(current) : [];
  });
  const titles = computed(() => {
    const current = root();
    return current ? decisionTitles(current) : new Set<string>();
  });
  const answerValues = computed(() => ({
    ...Object.fromEntries(fields().flatMap((field) => (field.initial === undefined ? [] : [[field.name, field.initial]]))),
    ...values(),
  }));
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

  const form = computed((): FormState => ({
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
  }));

  const frame = memo(frameName);
  const submits = memo(() => Boolean(host().submit || sent()));
  const isPage = memo(() => host().kind === "page");
  const decisionCount = memo(() => decisions().length);
  const savedFrameNote = () => {
    const name = frame();
    return name ? (notes().get(name) ?? "") : "";
  };
  const shownNote = () => note() || savedFrameNote();
  const noteShows = memo(() => {
    if (!(isPage() || frame() !== null) || !(host().submit || shownNote())) return null;
    return noteOpen() || savedFrameNote() ? "field" : disabled() ? null : "toggle";
  });
  const sendLabel = memo(() => {
    const name = frame();
    const offered = isPage() && props.complete && decisionCount() === 0 && (!name || (trimmedNote() !== "" && !chosen().has(name))) && submits();
    if (!offered) return null;
    const current = host();
    return (current.kind === "page" ? current.answered?.button : undefined) ?? t("chat.uiBlock.send");
  });
  const sendButton = () => {
    const label = sendLabel();
    return label === null ? null : <BlockButton props={{ label, variant: "primary" }} />;
  };
  const submitNote = () => {
    const label = untracked(sendLabel);
    if (label !== null && !offline()) untracked(form).press(label, undefined);
  };
  const noteElement = () => {
    const shows = noteShows();
    if (shows === "field") {
      return <NoteField value={shownNote()} disabled={disabled()} onChange={(value: string) => note.set(value)} onSubmit={submitNote} rows={2} autoFocus={untracked(() => noteOpened() && !sent())} />;
    }
    if (shows !== "toggle") return null;
    return (
      <NoteToggle
        onOpen={() => {
          noteOpened.set(true);
          noteOpen.set(true);
        }}
      />
    );
  };
  const answersByNote = memo(() => isPage() && decisionCount() > 0 && !frame() && noteOpen() && !disabled());
  const noteOnly = () => (answersByNote() ? <NoteOnlyButton note={note()} disabled={offline()} onAnswer={() => sendPage(undefined, undefined)} /> : null);
  const place = memo(() => {
    const current = root();
    return current ? noteSlot(current) : null;
  }, samePlace);
  const slot = memo<Slot | null>(() => {
    const at = place();
    return at && noteShows() !== null ? { ...at, element: noteElement, hasTrailing: answersByNote, trailing: noteOnly } : null;
  });

  const lastTabs = memo(() => {
    const children = blockProps.Stack.safeParse(blockNode.safeParse(root()).data?.props).data?.children ?? [];
    return blockNode.safeParse(children.at(-1)).data?.typeName === "Tabs" ? blockPath("", children.length - 1) : null;
  });
  const sendInTabs = memo(() => sendLabel() !== null && !frame() && lastTabs() !== null);
  const waitingForm: WaitingForm = {
    waits: () => isPage() && submits(),
    endPath: () => (isPage() && submits() && sendInTabs() ? lastTabs() : null),
    end: () => (
      <View class="gap-2">
        {noteElement}
        {sendButton}
      </View>
    ),
  };

  const replyForm = memo(() => !isPage() && props.complete && decisionCount() === 0 && fields().length > 0 && submits());
  const hasValue = () => answerNotes() !== undefined || Object.values(answerValues()).some((value) => (Array.isArray(value) ? value.length > 0 : value.trim() !== ""));
  const sendChosen = () => sendReply(untracked(chosen));
  const noteBelow = memo(() => noteShows() !== null && !slot() && !sendInTabs());
  const sendBelow = memo(() => sendLabel() !== null && !sendInTabs());
  const replySend = memo(() => (isPage() || sent() ? null : replyForm() ? "form" : frame() && trimmedNote() ? "note" : null));
  const statusShows = memo(() => replyForm() || ((decisionCount() > 0 || frame() !== null) && !isPage() && submits()));
  const statusText = () => {
    if (failed() && (!replyForm() || hasValue() || frame())) return <Text class="text-status-error">{t("chat.uiBlock.sendFailed")}</Text>;
    if (sent()) return <Text>{t("chat.uiBlock.sent")}</Text>;
    if (chosen().size > 0 && decisionCount() > 1) return <Text>{t("chat.uiBlock.chosenCount", { count: chosen().size, total: decisionCount() })}</Text>;
    return null;
  };
  const problems = () => {
    const current = parsed();
    return current.kind === "ready" ? { dropped: current.dropped, unused: current.unused } : { dropped: [], unused: [] };
  };

  return () => {
    if (kind() === "invalid") {
      const current = parsed();
      return current.kind === "invalid" ? <NotDrawn testID={props.testID} source={props.source} errors={current.errors} /> : null;
    }
    if (kind() === "empty") return null;
    return (
      <View testID={props.testID} class={cx(props.textClass ?? surroundingText[surface], props.marginClass ?? "my-3")}>
        {() => (offline() && !disabled() ? <Text class={cx("text-muted-foreground", META)}>{t("connection.unavailable.reconnectToSubmit")}</Text> : null)}
        <TestIDContext.Provider value={props.testID}>
        <DirectoryContext.Provider value={props.directory ?? ""}>
          <SurfaceContext.Provider value={surface}>
            <OfflineContext.Provider value={offline}>
              <FormContext.Provider value={form}>
                <SlotContext.Provider value={slot}>
                  <ExtensionBlocksContext.Provider value={extensionContext}>
                    <WaitingFormContext.Provider value={waitingForm}>
                      <Node value={drawnRoot()} />
                    </WaitingFormContext.Provider>
                  </ExtensionBlocksContext.Provider>
                </SlotContext.Provider>
                <If when={noteBelow()}>
                  <View class="mt-2 gap-2">
                    {noteElement}
                    <If when={answersByNote()}><View>{noteOnly}</View></If>
                  </View>
                </If>
                <If when={sendBelow() || Boolean(props.actions)}>
                  <View class="mt-2 flex-row flex-wrap items-center gap-2">
                    {() => (sendBelow() ? sendButton() : null)}
                    <If when={Boolean(props.actions)}>
                      <View class={cx("flex-row items-center", (disabled() || offline()) && "opacity-50")}>{props.actions}</View>
                    </If>
                  </View>
                </If>
              </FormContext.Provider>
              <If when={replySend() !== null}>
                <View class="mt-2">
                  <UiButton
                    testID={part("send")}
                    class="w-fit"
                    label={t("chat.uiBlock.send")}
                    disabled={disabled() || offline() || (replySend() === "form" && !hasValue() && !(frame() && trimmedNote()))}
                    onPress={sendChosen}
                  />
                </View>
              </If>
              <If when={statusShows()}>
                <View testID={part("status")} accessibilityLiveRegion="polite" class={cx("mt-1 min-h-6 flex-row items-center gap-2 text-muted-foreground", META)}>
                  {statusText}
                  <If when={!isPage() && !sent() && chosen().size > 0}>
                    <UiButton
                      variant="ghost"
                      size="xs"
                      class="text-foreground/80 hover:bg-transparent hover:text-foreground"
                      label={t("chat.uiBlock.sendChosen")}
                      disabled={disabled() || offline()}
                      onPress={sendChosen}
                    />
                  </If>
                </View>
              </If>
              <If when={problems().dropped.length > 0}>
                <View class="mt-2">
                  <NotDrawn source={props.source} errors={problems().dropped} partial />
                </View>
              </If>
              <If when={problems().unused.length > 0}>
                <Text class={cx("mt-2 text-muted-foreground", META)}>{t("chat.uiBlock.unusedNames", { names: problems().unused.join(", ") })}</Text>
              </If>
            </OfflineContext.Provider>
          </SurfaceContext.Provider>
        </DirectoryContext.Provider>
        </TestIDContext.Provider>
      </View>
    );
  };
}
