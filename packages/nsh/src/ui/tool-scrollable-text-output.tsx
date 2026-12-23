import { View } from "nsh";
import type { TextStyle } from "nsh";
import type { ComponentProps } from "react";
import { guestToolTableRows, resolveGuestToolCard } from "@/lib/guests/tool-presentation";
import { isShellTool } from "@/lib/opencode/tools";
import type { ToolScrollableTextOutput as ReactToolScrollableTextOutput } from "@/components/chat/message/parts/toolRow/ToolScrollableTextOutput";

import { CommandOutput } from "./command-output";
import { GuestToolCard } from "./guest-tool-card";
import type { GuestCardOpener } from "./guest-tool-card";
import { GuestToolTable } from "./guest-tool-table";
import { HighlightedCode } from "./highlighted-code";
import { JsonToolOutput } from "./json-tool-output";
import { SimpleMarkdownRenderer } from "./markdown-renderer";
import { StreamingPlainTextOutput } from "./streaming-plain-text-output";
import { tryParseJsonOutput } from "./tool-renderers";

type ReactProps = ComponentProps<typeof ReactToolScrollableTextOutput>;

export type ToolScrollableTextOutputProps = Omit<ReactProps, "onShowPopup"> & {
  renderedOutput?: string;
  outputLanguage?: string;
  onShowPopup?: ReactProps["onShowPopup"];
  opener?: GuestCardOpener | null;
  testID?: string;
};

const CODE = "font-mono text-[12px] leading-[18px] text-muted-foreground";
const COLLAPSED_CODE: TextStyle = { backgroundColor: "transparent", padding: 0, lineHeight: 22 };

export function ToolScrollableTextOutput(props: ToolScrollableTextOutputProps) {
  return () => {
    const output = props.renderedOutput ?? props.output;
    const shell = isShellTool(props.part.tool);
    const presentation = props.presentation;
    const mode = presentation?.output;
    if (shell && props.isStreaming) {
      return <View testID={props.testID} class={CODE}><StreamingPlainTextOutput output={output} /></View>;
    }
    if (mode === "markdown") {
      return (
        <View testID={props.testID} class="w-full min-w-0">
          <SimpleMarkdownRenderer content={output} singleTilde={false} variant="tool" onShowPopup={props.onShowPopup} />
        </View>
      );
    }
    const code = (language: string) =>
      output === "" ? null : (
        <HighlightedCode
          code={output}
          language={language}
          style={{ backgroundColor: "transparent" }}
          codeStyle={COLLAPSED_CODE}
          wrap
        />
      );
    if (mode === "text" || mode === "code") {
      return <View testID={props.testID}>{code(mode === "code" ? presentation?.language ?? "text" : "text")}</View>;
    }
    const jsonResult = tryParseJsonOutput(output);
    if (mode === "table" && presentation?.columns?.length && jsonResult.isJson) {
      const rows = guestToolTableRows(jsonResult.data);
      if (rows) return <View testID={props.testID}><GuestToolTable rows={rows} columns={presentation.columns} /></View>;
    }
    if (presentation?.output === "card" && jsonResult.isJson) {
      const card = resolveGuestToolCard(presentation, jsonResult.data);
      if (card) return <GuestToolCard testID={props.testID} result={card} guestId={presentation.guestId} tool={props.part.tool} opener={props.opener} />;
    }
    if (jsonResult.isJson) return <JsonToolOutput testID={props.testID} jsonResult={jsonResult} renderedOutput={output} />;
    const language = props.outputLanguage ?? (shell ? "bash" : "text");
    if (shell) return <View testID={props.testID}><CommandOutput output={output} language={language} /></View>;
    return <View testID={props.testID}>{code(language)}</View>;
  };
}
