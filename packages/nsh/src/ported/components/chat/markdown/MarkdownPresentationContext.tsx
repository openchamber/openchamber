import { context } from "nsh";
import type { JSX } from "nsh";

import type {
  MarkdownPresentation as WebMarkdownPresentation,
  MermaidControls as WebMermaidControls,
} from "@/components/chat/markdown/MarkdownPresentationContext";

export type { FileReferenceSource } from "@/components/chat/markdown/MarkdownPresentationContext";

export interface MermaidControls extends Omit<WebMermaidControls, "toolbarSlot"> {
  toolbarSlot?: { set: (toolbar: JSX.Element | null) => void } | null;
}

export interface MarkdownPresentation extends Omit<WebMarkdownPresentation, "mermaidControls"> {
  mermaidControls: MermaidControls;
}

export const MarkdownSvgFailureContext = context<(() => void) | null>(null);
export const MarkdownPresentationContext = context<MarkdownPresentation | null>(null);

export function useMarkdownPresentation(): MarkdownPresentation {
  const value = MarkdownPresentationContext();
  if (!value) throw new Error("Markdown components require MarkdownContent");
  return value;
}
