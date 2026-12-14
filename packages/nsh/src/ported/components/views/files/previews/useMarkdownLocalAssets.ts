import React from "react";
import type { Modifiers } from "nsh";

import type { MarkdownDocumentAssets } from "@/components/chat/markdown/MarkdownMediaContext";
import { toAbsoluteFilePath } from "@/lib/path-utils";

export const isMarkdownDocumentReference = (value: string): boolean => (
  Boolean(value.trim()) && !value.startsWith("#") && !value.startsWith("//")
  && !/^[a-z][a-z\d+.-]*:/i.test(value)
);

const decodeReference = (value: string): string => {
  try { return decodeURIComponent(value); } catch { return value; }
};

export const resolveMarkdownDocumentReference = (filePath: string, reference: string): string => (
  toAbsoluteFilePath(filePath.slice(0, filePath.lastIndexOf("/") + 1) || "/", decodeReference(reference.split(/[?#]/, 1)[0] ?? ""))
);

// A heading of the preview the link was pressed in. React walks its own
// `[data-markdown-content]` container; the native preview hands its headings over.
export type MarkdownDocumentHeading = {
  readonly id?: string;
  readonly text: string;
  reveal(): void;
};

// React's MouseEvent<HTMLAnchorElement> becomes the press the native text view
// reports (`{ url, modifiers }`), with the press's own preview's headings for a
// fragment. `defaultPrevented` and `button` keep React's guards where a caller
// has them; a native link press is a primary press.
export type MarkdownDocumentLinkPress = {
  readonly url: string;
  readonly modifiers: Modifiers;
  readonly button?: number;
  readonly defaultPrevented?: boolean;
  readonly headings?: () => readonly MarkdownDocumentHeading[];
};

export const markdownHeadingSlug = (text: string): string => (
  text.trim().toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, "").replace(/\s+/g, "-")
);

export const openMarkdownDocumentLink = (
  event: MarkdownDocumentLinkPress,
  assets: MarkdownDocumentAssets | undefined,
): boolean => {
  const { modifiers } = event;
  if (!assets || event.defaultPrevented || (event.button ?? 0) !== 0
    || modifiers.platform || modifiers.control || modifiers.shift || modifiers.alt) return false;
  const href = event.url ?? "";
  if (href.startsWith("#")) {
    const wanted = decodeReference(href.slice(1)).toLowerCase();
    for (const heading of event.headings?.() ?? []) {
      if (wanted && (heading.id === wanted || markdownHeadingSlug(heading.text) === wanted)) {
        heading.reveal();
        break;
      }
    }
    return true;
  }
  if (!isMarkdownDocumentReference(href)) return false;
  assets.onOpenFile(resolveMarkdownDocumentReference(assets.filePath, href));
  return true;
};

export const useMarkdownLocalAssets = ({ filePath, workspaceRoot, onOpenFile, enabled, colorScheme }: {
  filePath: string | null;
  workspaceRoot: string | null;
  onOpenFile: (absolutePath: string) => void;
  enabled: boolean;
  colorScheme: "light" | "dark";
}): MarkdownDocumentAssets | undefined => React.useMemo(
  () => enabled && filePath ? { filePath, workspaceRoot, onOpenFile, colorScheme } : undefined,
  [enabled, filePath, workspaceRoot, onOpenFile, colorScheme],
);
