import { context, signal, Text, token, View } from "nsh";

import {
  RESULT_TEXT_FOLD,
  resultTone,
  type ResultColumn,
  type ResultNode,
  type ResultRow,
  type ResultScalar,
  type ResultTally,
  type ResultTone,
} from "@/lib/workflows/resultModel";

import { t } from "../lib/i18n";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { SimpleMarkdownRenderer } from "./markdown-renderer";

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const MICRO = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

const toneColor = (tone: ResultTone): string | null => {
  switch (tone) {
    case "success": return String(token("status-success"));
    case "warning": return String(token("status-warning"));
    case "error": return String(token("status-error"));
    default: return null;
  }
};

const toneStyle = (text: string) => {
  const color = toneColor(resultTone(text));
  return color ? { color } : undefined;
};

const Narrow = context(false);
const InTable = context(false);
const ResultTestID = context<string | undefined>(undefined);

const sub = (testID: string | undefined, part: string) => (testID ? `${testID}-${part}` : undefined);

function ResultBadge(props: { text: string }) {
  return (
    <Text class={`max-w-full truncate ${META} text-foreground`} style={toneStyle(props.text)}>
      {props.text}
    </Text>
  );
}

function ScalarText(props: { node: ResultScalar; class?: string }) {
  return (
    <Text class={cx("break-words", props.class, props.node.type === "string" ? "text-foreground" : "font-mono text-muted-foreground")}>
      {props.node.text}
    </Text>
  );
}

function FoldedText(props: { text: string; compact?: boolean; testID?: string }) {
  const open = signal(false);
  const long = () => props.text.length > RESULT_TEXT_FOLD;
  const shown = () => (long() && !open() ? `${props.text.slice(0, RESULT_TEXT_FOLD).trimEnd()}…` : props.text);
  return (
    <View class="min-w-0 flex-col gap-1">
      <SimpleMarkdownRenderer
        content={shown()}
        singleTilde={false}
        className={props.compact ? META : "text-[14px] leading-[22px]"}
        enableFileReferences={false}
      />
      {long() ? (
        <View
          testID={sub(props.testID, "fold")}
          role="button"
          focusable
          onPress={() => open.set(!open())}
          class={`max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:min-w-9 self-start justify-center ${MICRO} text-muted-foreground hover:text-foreground`}
        >
          <Text>{t(open() ? "workflows.panel.result.showLess" : "workflows.panel.result.showAll")}</Text>
        </View>
      ) : null}
    </View>
  );
}

function Cell(props: { column: ResultColumn; value: ResultScalar | null }) {
  if (!props.value) return props.column.badges ? null : <Text class="text-muted-foreground">—</Text>;
  if (props.column.badges) return <ResultBadge text={props.value.text} />;
  return <ScalarText node={props.value} />;
}

function Tallies(props: { tallies: ResultTally[] }) {
  const groups = () => {
    const map = new Map<string, ResultTally[]>();
    for (const tally of props.tallies) map.set(tally.key, [...(map.get(tally.key) ?? []), tally]);
    return [...map];
  };
  return (
    <View class={`mb-2 flex-col gap-1 ${MICRO}`}>
      {groups().map(([key, group]) => (
        <View class="min-w-0 flex-row flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <Text class="text-muted-foreground">{key}</Text>
          {group.map((tally) => (
            <View class="flex-row items-baseline gap-1">
              <Text class="text-foreground">{tally.value}</Text>
              <Text class="text-muted-foreground">{String(tally.count)}</Text>
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

function Chevron(props: { expanded: boolean }) {
  return <Icon name="arrow-right-s" class={cx("size-3.5 transition-transform", props.expanded && "rotate-90 rtl:-rotate-90")} />;
}

function toggled(current: ReadonlySet<number>, index: number) {
  const next = new Set(current);
  if (next.has(index)) next.delete(index);
  else next.add(index);
  return next;
}

function TableRows(props: { columns: ResultColumn[]; rows: ResultRow[]; testID?: string }) {
  const open = signal<ReadonlySet<number>>(new Set());
  const toggle = (index: number) => open.set(toggled(open(), index));
  return (
    <View testID={props.testID} class={`min-w-0 ${META}`}>
      <View class="flex-row border-b border-oc-edge">
        {props.columns.map((column, index) => (
          <View class={cx("min-w-0 flex-1 px-2 py-1.5", index === 0 && "ps-6", index > 0 && column.numeric && "items-end")}>
            <Text class={`${MICRO} font-medium text-muted-foreground`}>{column.key}</Text>
          </View>
        ))}
      </View>
      {props.rows.map((row, index) => {
        const expanded = () => open().has(index);
        const detail = row.detail;
        return (
          <>
            <View
              testID={sub(props.testID, `row-${index}`)}
              class={cx("flex-row items-start border-b border-oc-edge-muted", detail && "cursor-pointer hover:bg-interactive-hover/40")}
              onPress={detail ? () => toggle(index) : undefined}
            >
              {props.columns.map((column, columnIndex) => (
                <View class={cx("min-w-0 flex-1 px-2 py-1.5", column.numeric && columnIndex > 0 && "items-end", columnIndex > 0 && column.badges && row.cells[column.key] && "pb-[0.6875rem]")}>
                  {columnIndex === 0 ? (
                    <View class="min-w-0 flex-row items-start gap-1">
                      {detail ? (
                        <View
                          testID={sub(props.testID, `row-${index}-toggle`)}
                          role="button"
                          focusable
                          accessibilityLabel={t("workflows.panel.result.details")}
                          accessibilityState={{ expanded: expanded() }}
                          onPress={() => toggle(index)}
                          class="max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:min-w-9 items-center justify-center mt-0.5 shrink-0 rounded-sm text-muted-foreground hover:text-foreground"
                        >
                          <Chevron expanded={expanded()} />
                        </View>
                      ) : <View class="w-3.5 shrink-0" />}
                      <Cell column={column} value={row.cells[column.key] ?? null} />
                    </View>
                  ) : <Cell column={column} value={row.cells[column.key] ?? null} />}
                </View>
              ))}
            </View>
            {expanded() && detail ? (
              <View testID={sub(props.testID, `row-${index}-detail`)} class="border-b border-oc-edge-muted bg-oc-tile px-3 py-2.5 ps-6">
                <InTable.Provider value={true}><ResultTree node={detail} compact /></InTable.Provider>
              </View>
            ) : null}
          </>
        );
      })}
    </View>
  );
}

function TableCards(props: { columns: ResultColumn[]; rows: ResultRow[]; testID?: string }) {
  const open = signal<ReadonlySet<number>>(new Set());
  const lead = () => props.columns[0];
  const rest = () => props.columns.slice(1);
  return (
    <View testID={props.testID} class="flex-col gap-1.5">
      {props.rows.map((row, index) => {
        const expanded = () => open().has(index);
        const facts = () => rest().flatMap((column) => {
          const value = row.cells[column.key];
          return value ? [{ column, value }] : [];
        });
        const detail = row.detail;
        return (
          <View testID={sub(props.testID, `card-${index}`)} class="min-w-0 flex-col gap-1 rounded-lg bg-oc-tile px-3 py-2">
            <View class="min-w-0 flex-row items-center gap-2">
              {detail ? (
                <View
                  testID={sub(props.testID, `card-${index}-toggle`)}
                  role="button"
                  focusable
                  accessibilityLabel={t("workflows.panel.result.details")}
                  accessibilityState={{ expanded: expanded() }}
                  onPress={() => open.set(toggled(open(), index))}
                  class="max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:min-w-9 items-center justify-center -ms-1 shrink-0 rounded-sm text-muted-foreground hover:text-foreground"
                >
                  <Chevron expanded={expanded()} />
                </View>
              ) : null}
              {lead() ? (
                <View class={`min-w-0 flex-1 ${META} font-medium`}>
                  <Cell column={lead()} value={row.cells[lead().key] ?? null} />
                </View>
              ) : null}
            </View>
            {facts().length > 0 ? (
              <View class={`grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-0.5 ${MICRO}`}>
                {facts().map(({ column, value }) => (
                  <>
                    <Text class="text-muted-foreground">{column.key}</Text>
                    <Text
                      testID={sub(props.testID, `card-${index}-${column.key}`)}
                      class={cx("min-w-0 truncate", value.type === "string" ? "text-foreground" : "font-mono leading-[18px] max-[1025px]:pointer-coarse:leading-[21px] text-muted-foreground")}
                      style={column.badges ? toneStyle(value.text) : undefined}
                    >
                      {value.text}
                    </Text>
                  </>
                ))}
              </View>
            ) : null}
            {expanded() && detail ? (
              <View class="mt-1 rounded-md bg-tile-inset px-2.5 py-2">
                <ResultTree node={detail} compact />
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

function ResultTree(props: { node: ResultNode; compact?: boolean; path?: readonly string[]; section?: string }) {
  const narrow = Narrow();
  const inTable = InTable();
  const testID = ResultTestID();
  const path = props.path ?? [];
  const node = props.node;
  switch (node.kind) {
    case "text":
      return <FoldedText text={node.text} compact={props.compact} testID={testID} />;
    case "scalar":
      return <View class={META}><ScalarText node={node} /></View>;
    case "empty":
      return <Text class="text-muted-foreground">—</Text>;
    case "list":
      return node.items.every((item) => item.kind === "scalar" || item.kind === "text") ? (
        <View class={`flex-col gap-0.5 ps-4 ${META}`}>
          {node.items.map((item) => (
            <View class="relative min-w-0">
              <View class="absolute start-[-0.875rem] top-[0.4375rem] size-[0.25rem] rounded-full bg-foreground" />
              <ResultTree node={item} compact />
            </View>
          ))}
        </View>
      ) : (
        <View class="flex-col gap-1.5">
          {node.items.map((item) => (
            <View class="rounded-lg bg-oc-tile px-3 py-2">
              {item.kind === "scalar" && !inTable
                ? <ScalarText node={item} class="top-px text-[12.5px] leading-[24px]" />
                : <ResultTree node={item} compact />}
            </View>
          ))}
        </View>
      );
    case "table":
      return (
        <View class="min-w-0">
          {node.tallies.length > 0 && !props.compact ? <Tallies tallies={node.tallies} /> : null}
          {narrow
            ? <TableCards testID={sub(testID, `table-${props.section ?? "root"}`)} columns={node.columns} rows={node.rows} />
            : <TableRows testID={sub(testID, `table-${props.section ?? "root"}`)} columns={node.columns} rows={node.rows} />}
        </View>
      );
    case "record":
      return (
        <View class="min-w-0 flex-col gap-3">
          {node.facts.length > 0 ? (
            <View class={`grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 ${META}`}>
              {node.facts.map(([key, value]) => (
                <>
                  <Text class={`${MICRO} text-muted-foreground`}>{key}</Text>
                  <View class="min-w-0"><ScalarText node={value} /></View>
                </>
              ))}
            </View>
          ) : null}
          {node.sections.map(([key, value], index) => {
            const count = value.kind === "table" ? value.rows.length : value.kind === "list" ? value.items.length : null;
            const grouping = value.kind === "record" && value.sections.length > 0;
            const top = path.length === 0 && !props.compact;
            return (
              <View
                testID={sub(testID, `section-${[...path, key].join("/")}`)}
                class={cx("min-w-0 flex-col", top && grouping ? cx("gap-3", index > 0 && "border-t border-oc-edge-muted pt-3") : "gap-1")}
              >
                <View
                  role="header"
                  class={cx("min-w-0 flex-row items-baseline gap-1.5", top && grouping ? "text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-semibold text-foreground" : `${MICRO} font-medium text-muted-foreground`)}
                >
                  {path.length > 0 && !props.compact ? <Text class="font-normal text-muted-foreground/70">{`${path.join(" / ")} /`}</Text> : null}
                  <Text class={cx(!(top && grouping) && "text-foreground")}>{key}</Text>
                  {count !== null ? <Text class="font-normal text-muted-foreground">{`· ${count}`}</Text> : null}
                </View>
                <ResultTree node={value} compact={props.compact} path={grouping || path.length > 0 ? [...path, key] : path} section={[...path, key].join("/")} />
              </View>
            );
          })}
        </View>
      );
  }
}

export function WorkflowStructuredResult(props: { node: ResultNode; narrow: boolean; testID?: string }) {
  return (
    <ResultTestID.Provider value={props.testID}>
      <Narrow.Provider value={props.narrow}>
        <View testID={props.testID} class="min-w-0">
          <ResultTree node={props.node} />
        </View>
      </Narrow.Provider>
    </ResultTestID.Provider>
  );
}
