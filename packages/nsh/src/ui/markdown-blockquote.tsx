import { Text, View } from "nsh";
import type { JSX, ViewProps } from "nsh";
import type { ComponentProps } from "react";

import type { MarkdownBlockquote as ReactMarkdownBlockquote } from "@/components/chat/markdown/MarkdownBlockquote";
import { alertIconName, alertTitleKey } from "@/components/chat/markdown/markdownAlertPresentation";
import { markdownAlertKind } from "@/components/chat/markdown/remarkAlerts";
import type { MarkdownAlertKind } from "@/components/chat/markdown/remarkAlerts";
import { hasRightToLeftText } from "@/lib/i18n/textDirection";

import { t } from "../lib/i18n";
import { Icon } from "./icon";

type ReactQuoteProps = ComponentProps<Exclude<typeof ReactMarkdownBlockquote, string>>;
type QuoteChild = NonNullable<ReactQuoteProps["node"]>["children"][number];

export type MarkdownBlockquoteProps = Pick<ReactQuoteProps, "node" | "dir" | "className" | "cite" | "aria-label" | "aria-hidden"> & {
  children?: JSX.Element;
  "data-oc-alert"?: string;
  style?: ViewProps["style"];
  testID?: string;
};

const alertColors = {
  note: { edge: "border-status-info", title: "text-status-info" },
  tip: { edge: "border-status-success", title: "text-status-success" },
  important: { edge: "border-status-info", title: "text-status-info" },
  warning: { edge: "border-status-warning", title: "text-status-warning" },
  caution: { edge: "border-status-error", title: "text-status-error" },
} satisfies Record<MarkdownAlertKind, { edge: string; title: string }>;

function firstStrongDirection(text: string): "ltr" | "rtl" | undefined {
  const first = text.match(/[\p{L}\u061c\u200e\u200f]/u)?.[0];
  if (!first) return undefined;
  return first === "\u061c" || first === "\u200f" || hasRightToLeftText(first) ? "rtl" : "ltr";
}

function nodeDirection(children: readonly QuoteChild[]): "ltr" | "rtl" | undefined {
  for (const child of children) {
    if (child.type === "element" && (child.properties.dir != null ||
        ["bdi", "script", "style", "textarea"].includes(child.tagName))) continue;
    const direction = child.type === "text" ? firstStrongDirection(child.value)
      : child.type === "element" ? nodeDirection(child.children) : undefined;
    if (direction) return direction;
  }
}

export function MarkdownBlockquote(props: MarkdownBlockquoteProps) {
  return () => {
    const { node, children, dir } = props;
    const kind = markdownAlertKind(node?.properties.dataOcAlert);
    const alert = props["data-oc-alert"];
    const colors = alert === undefined ? undefined : alertColors[markdownAlertKind(alert) ?? "note"];
    const title = kind ? t(alertTitleKey[kind]) : undefined;
    const plainText = children != null && children !== true && children !== false && Object(children) !== children
      ? String(children) : undefined;
    const direction = dir === "ltr" || dir === "rtl" ? dir
      : dir === undefined || dir === "auto"
        ? firstStrongDirection(title ?? plainText ?? "") ?? nodeDirection(node?.children ?? [])
        : undefined;

    return (
      <View
        testID={props.testID}
        web={{ element: "blockquote" }}
        selectable
        accessibilityLabel={props["aria-label"]}
        accessibilityElementsHidden={props["aria-hidden"] === true || props["aria-hidden"] === "true"}
        class={`min-w-0 gap-[0.65rem] border-s-2 ps-[0.8rem] text-[14px] leading-[23px] ${colors ? `${colors.edge} text-foreground` : "border-markdown-blockquote-border text-markdown-blockquote"} ${props.className ?? ""}`}
        style={[{ direction }, props.style]}
      >
        {kind ? (
          <View web={{ element: "p" }} class={colors ? `flex-row items-center gap-1.5 font-medium ${colors.title}` : undefined}>
            <Icon name={alertIconName[kind]} class="size-4 shrink-0" />
            <Text class="min-w-0 shrink">{title}</Text>
          </View>
        ) : null}
        {plainText === undefined ? children : <Text style={{ writingDirection: direction ?? "auto" }}>{plainText}</Text>}
      </View>
    );
  };
}
