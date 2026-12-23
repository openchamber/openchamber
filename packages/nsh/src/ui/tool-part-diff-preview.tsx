import { Text, View, computed } from "nsh";
import { PatchDiff } from "openchamber-native";

import { getRenderablePatchInfo } from "@/components/chat/message/parts/toolDiffUtils";

import { NumberFormat } from "../lib/i18n/intl";
import type { DiffViewMode } from "./diff-view-toggle";
import { PlainDiffFallback } from "./plain-diff-fallback";

type DiffColumn = "unified" | "before" | "after";
type LineKind = "context" | "deletion" | "addition";

type DiffRun = {
  text: string;
  color?: string;
  weight?: number;
  italic?: boolean;
  underline?: boolean;
  emphasis?: boolean;
};

type DiffCell = {
  kind: LineKind;
  number?: number;
} & ({ text: string; runs?: never } | { text?: never; runs: readonly DiffRun[] });

type DiffRow =
  | { kind: "separator"; label: string }
  | { kind: "line"; cells: readonly (DiffCell | null)[] };

type DiffLayout = {
  columns: readonly [DiffColumn] | readonly ["before", "after"];
  rows: readonly DiffRow[];
};

export type ToolPatchDiff = {
  patch: string;
  layouts: Partial<Record<DiffViewMode, DiffLayout>>;
};

export interface ToolPartDiffPreviewProps {
  diff: string;
  diffViewMode: DiffViewMode;
  editorCodeMetrics?: { fontSize: number; lineHeight: number } | null;
  patchDiff?: ToolPatchDiff;
  testID?: string;
}

const lineNumber = new NumberFormat("en-US", { useGrouping: false });
const lineStyle = {
  context: ["bg-tool-diff-bg text-tool-diff-number", "bg-tool-diff-bg", undefined],
  deletion: ["bg-tool-diff-deletion-gutter text-tool-diff-deletion", "bg-tool-diff-deletion-row", "bg-tool-diff-deletion-emphasis"],
  addition: ["bg-tool-diff-addition-gutter text-tool-diff-addition", "bg-tool-diff-addition-row", "bg-tool-diff-addition-emphasis"],
} as const;

function DiffLine(props: {
  cell: DiffCell | null;
  testID?: string;
  gutterWidth: number;
  ch: number;
  fontSize: number;
  lineHeight: number;
  divider?: "before" | "after";
}) {
  const classes = () => props.cell ? lineStyle[props.cell.kind] : undefined;
  const contents = () => props.cell?.text ?? props.cell?.runs?.map((run) => (
    <Text
      class={`${run.color ? "" : "text-syntax-foreground"} ${run.emphasis ? classes()?.[2] ?? "" : ""}`}
      style={{
        color: run.color,
        fontWeight: run.weight,
        fontStyle: run.italic ? "italic" : undefined,
        textDecorationLine: run.underline ? "underline" : undefined,
        borderRadius: run.emphasis ? 3 : undefined,
      }}
    >
      {run.text}
    </Text>
  ));
  const number = () => props.cell?.number;
  const typography = () => ({ fontSize: props.fontSize, lineHeight: props.lineHeight });
  return (
    <View class="min-w-0 grow flex-row" style={{ minHeight: props.lineHeight }}>
      <View
        testID={props.testID && `${props.testID}-number`}
        class={`shrink-0 border-r-2 border-tool-diff-bg ${classes()?.[0] ?? "bg-tool-diff-buffer-gutter"}`}
        style={{ width: props.gutterWidth, paddingLeft: 2 * props.ch, paddingRight: props.ch }}
      >
        {number() === undefined ? null : (
          <Text style={{ ...typography(), userSelect: "none", textAlign: "right", writingDirection: "ltr" }}>
            {lineNumber.format(number() ?? 0)}
          </Text>
        )}
      </View>
      <View
        testID={props.testID && `${props.testID}-code`}
        class={`flex-1 min-w-0 ${classes()?.[1] ?? ""}`}
        style={{
          paddingStart: props.ch,
          paddingEnd: props.ch,
          borderRightWidth: props.divider === "before" ? 1 : 0,
          borderLeftWidth: props.divider === "after" ? 1 : 0,
          borderColor: "var(--tool-diff-bg)",
          backgroundImage: props.cell ? undefined : "repeating-linear-gradient(-45deg, transparent 0px, transparent 4.24px, var(--tool-diff-buffer) 4.24px, var(--tool-diff-buffer) 5.66px)",
        }}
      >
        {props.cell ? (
          <Text
            class={number() === undefined ? "opacity-60" : undefined}
            style={{
              ...typography(),
              color: props.cell.runs?.[0]?.color,
              userSelect: number() === undefined ? "none" : "text",
            }}
          >
            {contents()}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

export default function ToolPartDiffPreview(props: ToolPartDiffPreviewProps) {
  const layout = computed(() => props.patchDiff?.patch === props.diff
    ? props.patchDiff.layouts[props.diffViewMode]
    : undefined);
  const drawable = computed(() => !layout() && getRenderablePatchInfo(props.diff) !== null);
  const fontSize = () => props.editorCodeMetrics?.fontSize ?? 12;
  const lineHeight = () => props.editorCodeMetrics?.lineHeight ?? (props.editorCodeMetrics === null ? 24 : 20);
  const ch = () => 0.602 * fontSize();
  const gutters = computed(() => {
    const data = layout();
    return data?.columns.map((_, column) => {
      let digits = 1;
      for (const row of data.rows) {
        const number = row.kind === "line" ? row.cells[column]?.number : undefined;
        if (number !== undefined) digits = Math.max(digits, String(number).length);
      }
      return (digits + 3) * ch() + 2;
    }) ?? [];
  });

  return (
    <View testID={props.testID} class="min-w-0 overflow-hidden rounded-md">
      {layout() ? (
        <View
          testID={props.testID && `${props.testID}-renderer`}
          selectable
          class={`font-mono text-syntax-foreground ${layout()?.rows.length ? "bg-tool-diff-bg" : "bg-tool-diff-empty"}`}
          style={{
            paddingTop: layout()?.rows.length ? 8 : 0,
            paddingBottom: layout()?.rows.length ? 8 : 0,
          }}
        >
          {layout()?.rows.map((row, index) => {
            const id = props.testID && `${props.testID}-row-${index + 1}`;
            if (row.kind === "separator") {
              return (
                <View class="h-6 items-start" style={{ paddingStart: (gutters()[0] ?? 0) + ch() + 2 + 12 * 0.602 }}>
                  <View class="group h-full self-start">
                    <Text
                      testID={id && `${id}-separator`}
                      class="whitespace-nowrap font-sans text-[12px] leading-[12px] text-tool-diff-number group-hover:text-syntax-foreground"
                      style={{ userSelect: "none" }}
                    >
                      {row.label}
                    </Text>
                  </View>
                </View>
              );
            }

            const split = layout()?.columns.length === 2;
            return (
              <View class="flex-row items-stretch">
                {layout()?.columns.map((column, columnIndex) => (
                  <View class="min-w-0 grow" style={{ flexBasis: gutters()[columnIndex] ?? 0 }}>
                    <DiffLine
                      cell={row.cells[columnIndex] ?? null}
                      divider={split && column !== "unified" ? column : undefined}
                      testID={id && `${id}-${column}`}
                      gutterWidth={gutters()[columnIndex] ?? 0}
                      ch={ch()}
                      fontSize={fontSize()}
                      lineHeight={lineHeight()}
                    />
                  </View>
                ))}
              </View>
            );
          })}
        </View>
      ) : drawable() ? (
        <PatchDiff patch={props.diff} split={props.diffViewMode === "side-by-side"} />
      ) : (
        <PlainDiffFallback diff={props.diff} testID={props.testID && `${props.testID}-fallback`} />
      )}
    </View>
  );
}
