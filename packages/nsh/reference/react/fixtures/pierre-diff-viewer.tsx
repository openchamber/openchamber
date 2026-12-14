import { useCallback } from "react";
import type { ReactNode } from "react";

import { PierreDiffViewer, type PierreDiffViewerHandle } from "@/components/views/PierreDiffViewer";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { HUNK_ACTION_ANCHORS, pierreDiffViewerStates } from "../../../src/ui/pierre-diff-viewer.states";
import { Tag } from "./tag";

function GapsHandle({ children }: { children: (ref: (handle: PierreDiffViewerHandle | null) => void) => ReactNode }) {
  const ref = useCallback((handle: PierreDiffViewerHandle | null) => {
    if (!handle) return;
    setTimeout(() => {
      handle.setFindHighlights([{ lineNumber: 20, side: "additions", spanStart: 8, spanLength: 9 }], 0);
      handle.scrollToLine({ lineNumber: 30, side: "additions" });
    }, 0);
  }, []);
  return <>{children(ref)}</>;
}

export function PierreDiffViewerFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {pierreDiffViewerStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, height: state.height }}>
              <Tag id={state.id}>
                <GapsHandle>
                  {(ref) => (
                    <PierreDiffViewer
                      ref={state.id === "pierre-diff-viewer-gaps" ? ref : undefined}
                      original={state.original}
                      modified={state.modified}
                      language="typescript"
                      fileName="example.ts"
                      renderSideBySide={state.renderSideBySide}
                      wrapLines={state.wrapLines}
                      layout={state.layout}
                      hideWhitespace={state.hideWhitespace}
                      enableComments={false}
                      hunkActions={state.hunkActions ? {
                        anchors: HUNK_ACTION_ANCHORS,
                        render: (index, revealed) => (
                          <button
                            type="button"
                            data-testid={`${state.id}-hunk-action-${index}`}
                            className={`h-5 rounded bg-muted px-1.5 text-[12px] leading-[16px] text-foreground ${revealed ? "opacity-100" : "opacity-0"}`}
                          >
                            Revert
                          </button>
                        ),
                      } : undefined}
                    />
                  )}
                </GapsHandle>
              </Tag>
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
