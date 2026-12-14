import type { MarkdownContentProps, MarkdownRendererProps } from "@/components/chat/MarkdownRendererImpl";

type Frame = {
  id: `markdown-renderer-${string}`;
  width: number;
  direction: "ltr" | "rtl";
};

type MarkdownState = Frame & (
  | { kind: "renderer"; props: MarkdownRendererProps }
  | { kind: "content"; props: MarkdownContentProps }
  | { kind: "simple"; props: { content: string; variant?: MarkdownContentProps["variant"]; frontmatter?: "hide" } }
);

type PendingState = MarkdownState & {
  mobile?: boolean;
  fallback?: string;
};

export const markdownRendererReadyText = "Markdown preview ready.";

export const markdownRendererStates: readonly MarkdownState[] = [
  { id: "markdown-renderer-assistant", kind: "renderer", width: 320, direction: "ltr", props: { messageId: "assistant", content: markdownRendererReadyText } },
  { id: "markdown-renderer-tool", kind: "renderer", width: 320, direction: "ltr", props: { messageId: "tool", content: "Tool output.", variant: "tool" } },
  { id: "markdown-renderer-reasoning", kind: "renderer", width: 320, direction: "ltr", props: { messageId: "reasoning", content: "Reasoning summary.", variant: "reasoning" } },
  { id: "markdown-renderer-streaming", kind: "renderer", width: 320, direction: "ltr", props: { messageId: "stream", content: "Streaming reply", isStreaming: true, isAnimated: false } },
  { id: "markdown-renderer-content-empty", kind: "content", width: 320, direction: "ltr", props: { content: "" } },
  { id: "markdown-renderer-content-narrow", kind: "content", width: 185, direction: "ltr", props: { content: "Ce document explique comment préparer les fichiers avant de publier une nouvelle version." } },
  { id: "markdown-renderer-content-rtl", kind: "content", width: 320, direction: "rtl", props: { content: "هذه معاينة للمستند باللغة العربية." } },
  { id: "markdown-renderer-simple-frontmatter", kind: "simple", width: 320, direction: "ltr", props: { content: "---\ntitle: Notes\n---\n\nPublished notes.", frontmatter: "hide" } },
];

export const markdownRendererPendingStates: readonly PendingState[] = [
  { id: "markdown-renderer-pending-desktop", kind: "renderer", width: 320, direction: "ltr", props: { messageId: "desktop", content: "Hidden until ready." } },
  { id: "markdown-renderer-pending-assistant", kind: "renderer", width: 320, direction: "ltr", mobile: true, props: { messageId: "mobile", content: "**Pending**\nSecond line." } },
  { id: "markdown-renderer-pending-assistant-empty", kind: "renderer", width: 320, direction: "ltr", mobile: true, props: { messageId: "empty-mobile", content: "" } },
  { id: "markdown-renderer-pending-tool", kind: "renderer", width: 320, direction: "ltr", mobile: true, props: { messageId: "tool-mobile", content: "Pending tool output.", variant: "tool" } },
  { id: "markdown-renderer-pending-reasoning", kind: "renderer", width: 320, direction: "rtl", mobile: true, props: { messageId: "reasoning-mobile", content: "جارٍ تحميل المحتوى.", variant: "reasoning" } },
  { id: "markdown-renderer-pending-content", kind: "content", width: 320, direction: "ltr", mobile: true, props: { content: "Still hidden on mobile." } },
  { id: "markdown-renderer-pending-empty", kind: "simple", width: 320, direction: "ltr", mobile: true, props: { content: "" } },
  { id: "markdown-renderer-pending-simple", kind: "simple", width: 320, direction: "ltr", mobile: true, props: { content: "**Pending preview**" } },
  { id: "markdown-renderer-pending-simple-desktop", kind: "simple", width: 320, direction: "ltr", props: { content: "Preview waits for the renderer." } },
  { id: "markdown-renderer-pending-custom", kind: "simple", width: 320, direction: "ltr", fallback: "Préparation de l’aperçu.", props: { content: "Preview source." } },
];
