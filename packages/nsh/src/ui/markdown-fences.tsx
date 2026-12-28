import { context, Text, View } from "nsh";
import type { JSX } from "nsh";
import type { MarkdownExtension, TextViewCustomNode } from "nsh/base";

import { isSuggestionLanguage } from "@/components/chat/markdown/markdownSuggestion";
import type { ReviewCommentExcerpt } from "@/lib/api/types";

import { MarkdownCode } from "./markdown-code";
import { MarkdownSvg } from "./markdown-svg";
import { MarkdownUiBlock } from "./markdown-ui-block";
import { MermaidDiagram } from "./mermaid-diagram";
import { replyUiBlockRenderer } from "./reply-ui-block-renderer";

export const MarkdownSuggestionContext = context<{ excerpt: ReviewCommentExcerpt | null } | null>(null);

const FENCE_LANGUAGE = /^[ \t>]*(?:(?:[-*+]|\d+[.)])[ \t]+)*(?:`{3,}|~{3,})[ \t]*([^\s`]+)/gm;
const PROPOSAL = "proposal:";

export function fenceExtensions(props: { content: string; uiBlocks: boolean; svg: boolean; proposals: boolean }): MarkdownExtension[] {
  const named = [...props.content.matchAll(FENCE_LANGUAGE)].flatMap((match) => match[1] ?? []);
  const suggestion = MarkdownSuggestionContext();
  const proposals = props.proposals
    ? new Set(named.filter((language) => language.toLowerCase() === "diff" || (suggestion !== null && isSuggestionLanguage(language))))
    : [];
  return [
    { name: "mermaid", language: "mermaid" },
    ...(props.uiBlocks ? [{ name: "openui-lang", language: "openui-lang" }] : []),
    ...(props.svg ? [{ name: "svg", language: "svg" }] : []),
    ...[...proposals].map((language) => ({ name: `${PROPOSAL}${language}`, language })),
  ];
}

export function MarkdownProposal(props: { code: string; language: string; isIncomplete: boolean }) {
  return (
    <View class="-my-[0.65rem] w-full min-w-0">
      <MarkdownCode
        className={`language-${props.language}`}
        node={{ children: [{ type: "text", value: `${props.code}\n` }] }}
        incomplete={props.isIncomplete}
        suggestion={MarkdownSuggestionContext()}
      />
    </View>
  );
}

export function renderFence(node: TextViewCustomNode, isIncomplete: boolean, directory: string, diagram: () => Omit<Parameters<typeof MermaidDiagram>[0], "code" | "language" | "isIncomplete">): JSX.Element {
  const code = node.text ?? "";
  if (node.name.startsWith(PROPOSAL)) return <MarkdownProposal code={code} language={node.name.slice(PROPOSAL.length)} isIncomplete={isIncomplete} />;
  if (node.name === "mermaid") return <MermaidDiagram {...diagram()} code={code} language={node.name} isIncomplete={isIncomplete} />;
  if (node.name === "openui-lang") {
    return (
      <View class="-my-[0.65rem] w-full min-w-0">
        <MarkdownUiBlock code={code} language={node.name} isIncomplete={isIncomplete} directory={directory} replyUiBlockComponent={replyUiBlockRenderer()} />
      </View>
    );
  }
  if (node.name === "svg") return <MarkdownSvg code={code} language={node.name} isIncomplete={isIncomplete} />;
  return <Text>{code}</Text>;
}
