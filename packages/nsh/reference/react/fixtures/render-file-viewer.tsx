import * as React from "react";

import { renderFileViewer } from "@/components/views/files/view/renderFileViewer";

import { renderFileViewerStates, renderFileViewerText, type RenderFileViewerFixtureState } from "../../../src/ui/render-file-viewer.states";

const TEXT = "text-[13px] leading-[18px] text-foreground";

function Viewer({ state }: { state: RenderFileViewerFixtureState }) {
  return renderFileViewer({
    commentPanel: state.commentPanel ? (
      <div data-testid={`${state.id}-comment-panel`} className="shrink-0 border-b border-edge-muted px-3 py-2">
        <span className={TEXT}>{renderFileViewerText.commentPanel}</span>
      </div>
    ) : null,
    content: (
      <div data-testid={`${state.id}-file`} className="h-full w-full p-3">
        <span className={TEXT}>{renderFileViewerText.content}</span>
      </div>
    ),
    discardDialog: null,
    extensionNotice: state.extensionNotice ? (
      <div data-testid={`${state.id}-notice`} className="shrink-0 px-3 py-2">
        <span className={TEXT}>{renderFileViewerText.extensionNotice}</span>
      </div>
    ) : null,
    hasFile: state.hasFile,
    isLargeFile: state.isLargeFile === true,
    previewScroller: () => undefined,
    toolbar: <span className={TEXT}>{renderFileViewerText.toolbar}</span>,
  });
}

// React's renderFileViewer takes no test id: tag the root, the toolbar row and the content box
// with the ids the NSH unit gives them.
function tag(root: HTMLElement) {
  for (const state of renderFileViewerStates) {
    const viewer = root.querySelector(`[data-testid="${state.id}-frame"]`)?.firstElementChild;
    if (!viewer) continue;
    viewer.setAttribute("data-testid", state.id);
    const toolbar = viewer.firstElementChild?.firstElementChild;
    if (toolbar) toolbar.setAttribute("data-testid", `${state.id}-toolbar`);
    viewer.lastElementChild?.setAttribute("data-testid", `${state.id}-content`);
  }
}

function Tagger() {
  React.useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    const run = () => {
      observer.disconnect();
      tag(root);
      observer.observe(root, { childList: true, subtree: true });
    };
    const observer = new MutationObserver(run);
    run();
    return () => observer.disconnect();
  }, []);
  return null;
}

export function RenderFileViewerFixture() {
  return (
    <>
      <Tagger />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 16, padding: 16 }}>
        {renderFileViewerStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, height: state.height }}>
            <Viewer state={state} />
          </div>
        ))}
      </div>
    </>
  );
}
