import { Clipboard } from "nsh";
import type { TextViewRef } from "nsh/base";
import { useCallback, useLayoutEffect, useRef } from "react";

import { useUIStore } from "@/stores/useUIStore";

type MarkdownBlockWindow = {
  update(content: string): void;
};

export function useMarkdownContentDom(
  content: string,
  windowed: boolean,
  copyEnabled: boolean,
  nativeWindow?: MarkdownBlockWindow,
) {
  const container = useRef<TextViewRef | null>(null);
  const activeCopy = useRef<boolean>(false);
  const scope = useRef(0);
  const blockWindow = windowed ? nativeWindow ?? null : null;

  useLayoutEffect(() => {
    blockWindow?.update(content);
  }, [blockWindow, content]);

  useLayoutEffect(() => {
    activeCopy.current = copyEnabled;
    return () => {
      activeCopy.current = false;
      scope.current += 1;
    };
  }, [content, copyEnabled]);

  const bindContainer = useCallback((view: TextViewRef) => {
    container.current = view;
    scope.current += 1;
  }, []);

  const copySelection = useCallback(async () => {
    const view = container.current;
    if (!view || !activeCopy.current) return false;
    const generation = scope.current;
    const format = useUIStore.getState().copyMessagesAsPlainText ? "plain" : "markdown";
    const [text, html] = await Promise.all([
      view.selectedText({ format }),
      view.selectedText({ format: "html" }),
    ]);
    if (!text || generation !== scope.current) return false;
    const result = await Clipboard.write(html ? { text, html } : { text });
    return result !== "failed";
  }, []);

  return { container, blockWindow, bindContainer, copySelection };
}
