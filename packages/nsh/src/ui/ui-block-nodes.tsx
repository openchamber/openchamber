import { computed, context, effect, signal, Text, untracked, View, type JSX } from "nsh";

import {
  blockName,
  blockNode,
  blockPath,
  blockProps,
  cardDecision,
  decisionOf,
  noteSlot,
  type BlockPath,
  type BlockValue,
} from "@/components/chat/uiBlocks/catalog";

import { t } from "../lib/i18n";
import { memo } from "../state/bind";
import { Button as UiButton } from "./button";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { NoteField, NoteOnlyButton } from "./note-field";
import { rem } from "./root-size";
import { SortableTabsStrip } from "./sortable-tabs-strip";
import { BarChart } from "./ui-block-bars";
import { Markdown, StatsRowContext } from "./ui-block-context";
import { BlockChoice, DateInput, Input, Slider } from "./ui-block-fields";
import { FormContext, TestIDContext } from "./ui-block-form";
import { Box } from "./ui-block-frame";
import { InCardContext, parseProps, type NodeProps } from "./ui-block-kit";
import { Badge, BlockText, Callout, KeyValue, Progress, Stat, Steps, Table } from "./ui-block-leaves";
import { LineChart } from "./ui-block-line";
import { extensionPage, ExtensionPage } from "./ui-block-pages";
import { Gantt, Heatmap, Waterfall } from "./ui-block-ranges";
import { META } from "./ui-block-tones";

const isButtonNode = (value: BlockValue) => blockNode.safeParse(value).data?.typeName === "Button";

const PathContext = context<BlockPath>("");
export type Slot = {
  parent: BlockPath;
  index: number;
  element?: () => JSX.Element | null;
  hasTrailing: () => boolean;
  trailing: () => JSX.Element | null;
};
export const samePlace = (a: { parent: BlockPath; index: number } | null, b: { parent: BlockPath; index: number } | null) =>
  a === b || (a !== null && b !== null && a.parent === b.parent && a.index === b.index);
const NO_SLOT = () => null;
export const SlotContext = context<() => Slot | null>(NO_SLOT);
const RowTrailingContext = context<() => Slot | null>(NO_SLOT);
const CardTitleContext = context<string>("");
export type WaitingForm = { waits: () => boolean; endPath: () => BlockPath | null; end: () => JSX.Element };
export const WaitingFormContext = context<WaitingForm | null>(null);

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

function AnsweredCard(props: { title: string; decision: string }) {
  const form = FormContext();
  const width = signal(0);
  const wide = memo(() => width() >= rem(32));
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
          class="w-fit self-start flex-row items-center gap-1 font-medium text-foreground/80 transition-colors hover:text-foreground"
        >
          <Icon name="arrow-right-s" class={cx("size-4 shrink-0 text-muted-foreground transition-transform duration-150", open() && "rotate-90 rtl:-rotate-90")} />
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

export function BlockButton(props: NodeProps) {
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

export const OfflineContext = context<() => boolean>(() => false);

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

export function Node(props: { value: BlockValue }) {
  const page = extensionPage(() => props.value);
  return () => {
    const extension = page();
    if (extension) return <ExtensionPage block={extension} value={props.value} />;
    const node = blockNode.safeParse(props.value);
    const name = drawn.safeParse(node.data?.typeName);
    if (!node.success || !name.success) return null;
    const Renderer = renderers[name.data];
    return <Renderer props={node.data.props} />;
  };
}
