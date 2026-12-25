import { computed, Text, View } from "nsh";
import type { TextStyle } from "nsh";
import type * as ReactToolRenderers from "@/components/chat/message/toolRenderers";
import type { HighlightedLinesResult } from "@/components/code/useHighlightedLines";

import { t } from "../lib/i18n";
import { parseDiffToUnified } from "./tool-renderers";
import { TOOL_SURFACE_META_TEXT } from "./tool-row-text";

type UnifiedDiff = ReturnType<typeof ReactToolRenderers.parseDiffToUnified>;
type DiffLine = UnifiedDiff[number]["lines"][number];

type PreviewProps = {
  filePath?: string;
  highlighted?: HighlightedLinesResult;
  syntaxVars?: Readonly<Record<string, string>>;
  testID?: string;
};

export type DiffPreviewProps = PreviewProps & { diff: string };
export type WritePreviewProps = PreviewProps & { content: string };

const HEADER = `bg-muted/20 px-2 py-1 ${TOOL_SURFACE_META_TEXT} font-medium text-muted-foreground border-edge-muted`;
const ROW = "flex-row px-2 py-0.5 font-mono text-[12px] leading-[18px] max-[1025px]:pointer-coarse:text-[14px] max-[1025px]:pointer-coarse:leading-[21px]";
const CODE = "whitespace-pre-wrap break-all";
const DIFF_FILL = {
  context: "bg-transparent",
  removed: "bg-tools-edit-removed-bg",
  added: "bg-tools-edit-added-bg",
} satisfies Record<DiffLine["type"], string>;

function syntaxClass(variable: string) {
  if (!variable) return "";
  switch (variable) {
    case "--md-syntax-inserted": return "text-status-success";
    case "--md-syntax-deleted": return "text-status-error";
    case "--md-syntax-property": return "text-syntax-variable-property";
    case "--md-foreground": return "text-syntax-foreground";
    default: {
      const name = variable.replace(/^--md-(syntax|token)-/, "").replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
      return `text-syntax-${name}`;
    }
  }
}

function highlightedRuns(html: string, syntaxVars: PreviewProps["syntaxVars"]) {
  return Array.from(html.matchAll(/<span(?: style="([^"]*)")?>([^<]*)<\/span>/g), ([, css = "", content]) => {
    const color = css.match(/(?:^|;)color:var\((--md-[\w-]+)/)?.[1] ?? "";
    const style: TextStyle = {
      color: syntaxVars?.[color] ?? (color === "--md-foreground" ? syntaxVars?.["--md-syntax-foreground"] : undefined),
      fontStyle: css.includes("font-style:italic") ? "italic" : undefined,
      fontWeight: css.includes("font-weight:bold") ? "bold" : undefined,
      textDecorationLine: css.includes("text-decoration:underline") ? "underline" : undefined,
    };
    const text = content.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");
    return { text, className: syntaxClass(color), style };
  });
}

type CodeLineProps = Pick<PreviewProps, "highlighted" | "syntaxVars"> & {
  index: number;
  content: string;
};

function CodeLineContent(props: CodeLineProps) {
  return () => {
    const highlighted = props.highlighted;
    const html = highlighted?.status === "loading"
      ? highlighted.carriedLines[props.index]
      : highlighted?.lines?.[props.index];

    if (html !== undefined) {
      const runs = highlightedRuns(html, props.syntaxVars);
      if (runs.length === 0) return html === "" ? null : <Text class={CODE}>{props.content}</Text>;
      if (runs.length === 1) {
        const [run] = runs;
        return <Text class={`${CODE} ${run.className}`} style={run.style}>{run.text}</Text>;
      }
      return (
        <Text class={CODE}>
          {runs.map((run) => <Text class={run.className} style={run.style}>{run.text}</Text>)}
        </Text>
      );
    }

    if (!props.content) return null;
    const loading = highlighted?.status === "loading";
    return (
      <Text class={CODE} style={{ visibility: loading ? "hidden" : "visible" }} accessibilityElementsHidden={loading}>
        {props.content}
      </Text>
    );
  };
}

function PreviewRow(props: CodeLineProps & { lineNumber: number | null; type?: DiffLine["type"]; testID?: string }) {
  return (
    <View testID={props.testID} class={`${ROW} ${props.type ? `-mx-2 ${DIFF_FILL[props.type]}` : "-mx-1"}`}>
      <View testID={props.testID && `${props.testID}-number`} class="w-10 shrink-0 border-e border-tools-border me-3 -my-0.5 py-0.5 pe-3">
        {props.lineNumber ? (
          <Text class="text-end select-none text-tools-edit-line-number">
            {String(props.lineNumber)}
          </Text>
        ) : null}
      </View>
      <View testID={props.testID && `${props.testID}-code`} class="flex-1 min-w-0">
        <CodeLineContent index={props.index} content={props.content} highlighted={props.highlighted} syntaxVars={props.syntaxVars} />
      </View>
    </View>
  );
}

export function DiffPreview(props: DiffPreviewProps) {
  const hunks = computed<UnifiedDiff>(() => parseDiffToUnified(props.diff));
  const indexed = computed(() => {
    let offset = 0;
    return hunks().map((hunk) => {
      const start = offset;
      offset += hunk.lines.length;
      return { hunk, start };
    });
  });

  return (
    <View testID={props.testID} selectable class="px-1 pb-1 pt-0">
      {indexed().map(({ hunk, start }, hunkIndex, all) => {
        const id = props.testID && `${props.testID}-hunk-${hunkIndex + 1}`;
        return (
          <View testID={id} class={`-mx-1 px-1 border-edge-muted ${hunkIndex < all.length - 1 ? "border-b" : ""}`}>
            <Text testID={id && `${id}-header`} class={`${HEADER} border-b break-words -mx-1`}>
              {`${hunk.file || props.filePath?.split("/").pop() || t("chat.chatInput.fileFallback")} (${t("goToLineDialog.field.linePlaceholderShort").toLowerCase()} ${hunk.oldStart})`}
            </Text>
            <View>
              {hunk.lines.map((line, index) => (
                <PreviewRow
                  testID={id && `${id}-row-${index + 1}`}
                  type={line.type}
                  lineNumber={line.lineNumber}
                  content={line.content}
                  index={start + index}
                  highlighted={props.highlighted}
                  syntaxVars={props.syntaxVars}
                />
              ))}
            </View>
          </View>
        );
      })}
    </View>
  );
}

export function WritePreview(props: WritePreviewProps) {
  const lines = computed(() => props.content.split("\n"));
  const header = () => {
    const file = props.filePath?.split("/").pop() || t("diffView.change.new");
    const count = lines().length;
    const range = count === 1
      ? `${t("goToLineDialog.field.linePlaceholderShort").toLowerCase()} 1`
      : t("inlineComment.range.lines", { start: 1, end: count }).toLowerCase();
    return `${file} (${range})`;
  };

  return (
    <View testID={props.testID} selectable class="w-full min-w-0">
      <Text testID={props.testID && `${props.testID}-header`} class={`${HEADER} border rounded-[9px] mb-1`}>
        {header()}
      </Text>
      <View>
        {lines().map((line, index) => (
          <PreviewRow
            testID={props.testID && `${props.testID}-row-${index + 1}`}
            lineNumber={index + 1}
            content={line || " "}
            index={index}
            highlighted={props.highlighted}
            syntaxVars={props.syntaxVars}
          />
        ))}
      </View>
    </View>
  );
}
