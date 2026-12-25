import { colorScheme, computed, Scroll, Text, View } from "nsh";
import { useContext } from "react";

import { getMarkdownSyntaxVars } from "@/components/chat/markdown/markdownSyntaxVars";
import type { HighlightedLinesResult } from "@/components/code/useHighlightedLines";
import { ThemeSystemContext } from "@/contexts/theme-system-context";
import { getDefaultTheme } from "@/lib/theme/themes";
import type { JsonNode, WorkflowRun, WorkflowRunDetail } from "@/lib/workflows/model";
import { readResult } from "@/lib/workflows/resultModel";

import { currentIntlLocale, t } from "../lib/i18n";
import { DateTimeFormat } from "../lib/i18n/intl";
import { useHook } from "../state/hooks/use-hook";
import { BusyDots } from "./busy-dots";
import { Icon } from "./icon";
import { rowTooltip } from "./row-tooltip";
import { CopyValueButton } from "./workflow-result-view";
import { WorkflowStructuredResult } from "./workflow-structured-result";

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const MICRO = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const BARE = "text-[16px] leading-[24px]";
const CODE = "font-mono text-[12px] leading-[18px] max-[1025px]:pointer-coarse:text-[14px] max-[1025px]:pointer-coarse:leading-[21px]";

const SAVED_STATUS = {
  same: null,
  changed: "workflows.panel.script.changedSince",
  missing: "workflows.panel.script.missing",
} as const;

export type WorkflowScriptViewProps = {
  detail: WorkflowRunDetail | null;
  failed: boolean;
  liveLogs: WorkflowRun["logs"] | null;
  highlightedLines?: HighlightedLinesResult;
  highlightLines?: (source: string) => HighlightedLinesResult;
  testID?: string;
};

const part = (id: string | undefined, suffix: string) => id ? `${id}-${suffix}` : undefined;

function ArgValue(props: { node: JsonNode; bare?: boolean; testID?: string }) {
  const node = props.node;
  const size = props.bare ? BARE : META;
  if (node.kind === "scalar" && node.tone === "boolean") {
    return <Text class={`${size} text-foreground`}>{t(node.text === "true" ? "workflows.panel.args.yes" : "workflows.panel.args.no")}</Text>;
  }
  if (node.kind === "scalar") {
    return <Text class={`${size} whitespace-pre-wrap text-foreground`} style={{ writingDirection: "auto" }}>{node.text}</Text>;
  }
  if (node.kind === "list" && node.items.every((item) => item.kind === "scalar")) {
    return (
      <View class="flex-row flex-wrap gap-1">
        {node.items.map((item, index) => item.kind === "scalar" ? (
          <Text testID={part(props.testID, `chip-${index}`)} class={`${MICRO} rounded-full bg-tile-inset px-2 font-mono text-foreground`} style={{ writingDirection: "auto" }}>
            {item.text}
          </Text>
        ) : null)}
      </View>
    );
  }
  return <WorkflowStructuredResult node={readResult(node)} narrow />;
}

function highlightedRuns(html: string, source: string) {
  const spans = [...html.matchAll(/<span(?: style="([^"]*)")?>([^<]*)<\/span>/g)];
  if (spans.map(([span]) => span).join("") !== html) return null;
  const runs = spans.map(([, style = "", escaped = ""]) => ({
    text: escaped.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&"),
    color: /(?:^|;)color:var\((--md-[\w-]+)\)/.exec(style)?.[1],
    italic: style.includes("font-style:italic"),
    bold: style.includes("font-weight:bold"),
    underline: style.includes("text-decoration:underline"),
  }));
  return runs.map((run) => run.text).join("") === source ? runs : null;
}

function ScriptLines(props: { code: string; highlightedLines?: HighlightedLinesResult; highlightLines?: (source: string) => HighlightedLinesResult; testID?: string }) {
  const theme = useHook(() => useContext(ThemeSystemContext));
  const vars = computed(() => getMarkdownSyntaxVars(theme()?.currentTheme ?? getDefaultTheme(colorScheme() === "dark")));
  const normalized = computed(() => props.code.replace(/\r\n?/g, "\n"));
  const source = computed(() => normalized().split("\n"));
  const highlighted = useHook(() => props.highlightLines?.(normalized()) ?? null);
  const highlights = () => {
    const result = highlighted() ?? props.highlightedLines;
    return result?.status === "loading" ? result.carriedLines : result?.lines;
  };
  return (
    <View
      testID={props.testID}
      selectable
      class={`min-w-0 rounded-lg bg-syntax-background py-2.5 text-syntax-foreground ${CODE}`}
      style={{ direction: "ltr" }}
    >
      {source().map((text, index) => {
        const html = highlights()?.[index];
        const runs = html === undefined ? null : highlightedRuns(html, text);
        return (
          <View testID={part(props.testID, `line-${index}`)} class="w-full min-w-0 flex-row">
            <Text class="me-3 w-10 shrink-0 border-e border-interactive-border pe-3 text-end tabular-nums text-syntax-line-number" style={{ userSelect: "none" }}>
              {String(index + 1)}
            </Text>
            <Text class="min-w-0 flex-1 whitespace-pre-wrap pe-3" style={{ writingDirection: "ltr" }}>
              {runs ? runs.map((run) => (
                <Text style={{ color: run.color ? vars()[run.color] : undefined, fontWeight: run.bold ? "bold" : undefined, fontStyle: run.italic ? "italic" : undefined, textDecorationLine: run.underline ? "underline" : undefined }}>{run.text}</Text>
              )) : text}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

export function WorkflowScriptView(props: WorkflowScriptViewProps) {
  const id = (suffix: string) => part(props.testID, suffix);
  return () => {
    const detail = props.detail;
    if (!detail) {
      return (
        <Text testID={props.testID} class={`px-4 py-6 text-muted-foreground ${META}`}>
          {props.failed ? t("workflows.panel.detail.loadFailed") : <>{t("workflows.panel.agent.loading")}<BusyDots /></>}
        </Text>
      );
    }
    const logs = () => props.liveLogs ?? detail.logs;
    const tree = detail.argsTree;
    const args = tree?.kind === "record" ? tree.entries : [];
    const other = tree && tree.kind !== "record" && !(tree.kind === "scalar" && tree.tone === "null") ? tree : undefined;
    const status = detail.saved ? SAVED_STATUS[detail.saved.status] : null;
    const date = computed(() => new DateTimeFormat(currentIntlLocale(), { hour: "2-digit", minute: "2-digit", second: "2-digit" }));
    return (
      <View testID={props.testID} class="flex-col gap-3 px-3 py-3">
        <View class="min-w-0 flex-row items-center gap-1.5">
          <Icon name={detail.saved ? "file-list-2" : "code-sslash"} class="size-3.5 shrink-0 text-muted-foreground" />
          <Text class={`shrink-0 text-foreground ${META}`}>{t(detail.saved ? "workflows.panel.script.savedFile" : "workflows.panel.script.notSaved")}</Text>
          {detail.saved ? (
            <Text testID={id("path")} class={`min-w-0 shrink truncate font-mono text-muted-foreground ${MICRO}`} style={{ writingDirection: "ltr" }} tooltip={rowTooltip(detail.saved.path)}>
              {detail.saved.path}
            </Text>
          ) : null}
          <View class="flex-1" />
          <CopyValueButton testID={id("copy")} value={detail.script} label={t("workflows.panel.script.copy")} />
        </View>
        {status ? <Text testID={id("status")} class={`-mt-2 text-status-warning ${MICRO}`}>{t(status)}</Text> : null}
        <View class="gap-2" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(16rem, 1fr))" }}>
          <View testID={id("args")} class="min-w-0 rounded-lg bg-oc-tile px-3 py-2.5">
            <Text role="header" class={`mb-1.5 font-medium text-muted-foreground ${MICRO}`}>{t("workflows.panel.script.ranWith")}</Text>
            {args.length === 0 && other === undefined ? <Text class={`${META} text-muted-foreground`}>{t("workflows.panel.script.noArgs")}</Text> : null}
            {args.length ? (
              <View class="gap-x-4 gap-y-1.5" style={{ display: "grid", gridTemplateColumns: "auto minmax(0, 1fr)" }}>
                {args.flatMap(([key, value], index) => [
                  <Text testID={id(`key-${index}`)} class={`${MICRO} font-mono text-muted-foreground`} style={{ writingDirection: "ltr" }}>{key}</Text>,
                  <View testID={id(`arg-${index}`)} class="min-w-0"><ArgValue node={value} testID={id(`arg-${index}`)} /></View>,
                ])}
              </View>
            ) : null}
            {other ? <ArgValue node={other} bare testID={id("other-arg")} /> : null}
          </View>
          <View testID={id("logs")} class="min-w-0 rounded-lg bg-oc-tile px-3 py-2.5">
            <View class={`mb-1.5 flex-row items-center gap-2 font-medium text-muted-foreground ${MICRO}`}>
              <Text role="header">{t("workflows.panel.script.log")}</Text>
              <Text testID={id("log-count")} class="ms-auto font-normal tabular-nums" style={{ writingDirection: "auto" }}>{String(logs().length)}</Text>
            </View>
            {logs().length === 0 ? <Text class={`${META} text-muted-foreground`}>{t("workflows.panel.log.empty")}</Text> : (
              <Scroll role="list" class="max-h-48" contentClass="flex-col gap-0.5" testID={id("log-list")}>
                {logs().map((line, index) => (
                  <View testID={id(`log-${index}`)} class={`min-w-0 flex-row gap-2 ${MICRO}`}>
                    <Text class="shrink-0 tabular-nums text-muted-foreground" style={{ writingDirection: "ltr" }}>{date().format(line.at)}</Text>
                    <Text class="min-w-0 whitespace-pre-wrap text-foreground" style={{ writingDirection: "auto" }}>{line.message}</Text>
                  </View>
                ))}
              </Scroll>
            )}
          </View>
        </View>
        <ScriptLines testID={id("script")} code={detail.script} highlightedLines={props.highlightedLines} highlightLines={props.highlightLines} />
      </View>
    );
  };
}
