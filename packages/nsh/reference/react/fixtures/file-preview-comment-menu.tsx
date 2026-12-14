import * as React from "react";

import { FilePreviewCommentMenu } from "@/components/comments/FilePreviewCommentMenu";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { FILE_PREVIEW_CONTENT, FILE_PREVIEW_PATH, filePreviewCommentMenuState } from "../../../src/ui/file-preview-comment-menu.states";

const state = filePreviewCommentMenuState(new URLSearchParams(location.search).get("unit") ?? undefined);

export function FilePreviewCommentMenuFixture() {
  const containerRef = React.useRef<HTMLElement | null>(null);
  React.useLayoutEffect(() => {
    const pre = containerRef.current?.querySelector("pre");
    const text = pre?.firstChild;
    if (!state.selected || !text) return;
    const start = FILE_PREVIEW_CONTENT.indexOf(state.selected);
    const range = document.createRange();
    range.setStart(text, start);
    range.setEnd(text, start + state.selected.length);
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }, []);
  return (
    <I18nProvider>
      <TooltipProvider>
        <div dir={state.direction} style={{ width: state.frame.width, height: state.frame.height, padding: 16 }}>
          <div ref={(element) => { containerRef.current = element; }} data-testid={`${state.id}-content`}>
            <pre className="font-mono typography-meta">{FILE_PREVIEW_CONTENT}</pre>
          </div>
          <FilePreviewCommentMenu containerRef={containerRef} filePath={FILE_PREVIEW_PATH} fileContent={FILE_PREVIEW_CONTENT} />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
