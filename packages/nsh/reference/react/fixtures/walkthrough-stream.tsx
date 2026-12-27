import { OpenCode } from "@opencode/client";
import * as React from "react";

import { TooltipProvider } from "@/components/ui/tooltip";
import { WalkthroughStream } from "@/components/views/walkthrough/WalkthroughStream";
import { I18nProvider } from "@/lib/i18n";
import { groupHunksByFile } from "@/lib/walkthrough/model";
import { SyncProvider } from "@/sync/sync-context";

import { FIRST_RUN_REVEAL, FRAME_HEIGHT, TAIL_REVEAL, streamView, walkthroughStreamStates } from "../../../src/ui/walkthrough-stream.states";
import { Tagger } from "./tag";

const sdk = OpenCode.make({ baseUrl: "http://walkthrough.test", fetch: () => new Promise<Response>(() => undefined) });
const tag = (element: Element | null | undefined, id: string) => element?.setAttribute("data-testid", id);

function tagFiles(prefix: string, files: Element[], hunks: Parameters<typeof groupHunksByFile>[0]) {
  const runs = groupHunksByFile(hunks);
  files.forEach((file) => {
    const toggle = file.querySelector('[role="button"][aria-expanded]');
    const index = runs.findIndex(({ path }) => toggle?.textContent?.includes(path));
    if (index < 0) return;
    const id = `${prefix}-file-${index}`;
    tag(file, id);
    tag(toggle, `${id}-toggle`);
    const buttons = toggle?.querySelectorAll("button");
    tag(buttons?.[0], `${id}-comment`);
    tag(buttons?.[1], `${id}-review`);
    tag(file.querySelector(":scope > p"), `${id}-note`);
  });
}

function apply(root: HTMLElement) {
  for (const { id, sample } of walkthroughStreamStates) {
    const view = streamView(sample);
    const stream = root.querySelector(`[data-testid="${id}"] [data-diff-virtual-root]`);
    if (!stream) continue;
    for (const section of stream.querySelectorAll(":scope > section")) {
      const stop = section.getAttribute("data-stop-id");
      if (stop) {
        const prefix = `${id}-walkthrough-stop-${stop}`;
        const header = section.firstElementChild;
        tag(section, prefix);
        tag(header?.querySelector("button"), `${prefix}-toggle`);
        tag(header?.querySelector('[data-slot="tooltip-trigger"]'), `${prefix}-importance`);
        tag(header?.querySelector(":scope > p"), `${prefix}-prose`);
        tag(header?.querySelector(".text-status-warning"), `${prefix}-stale`);
        for (const [index, row] of [...(header?.querySelectorAll("li") ?? [])].entries()) {
          tag(row, `${prefix}-observation-${index}`);
          tag(row.firstElementChild, `${prefix}-observation-${index}-hint`);
        }
        tagFiles(prefix, [...section.children].slice(1).filter((child) => child.tagName === "DIV"), view.stops.find((entry) => entry.stop.id === stop)?.hunks ?? []);
      } else {
        tag(section, `${id}-uncovered`);
        tag(section.firstElementChild, `${id}-uncovered-toggle`);
        tagFiles(`${id}-uncovered`, [...section.children].slice(1).filter((child) => child.tagName === "DIV"), view.uncoveredHunks);
      }
    }
  }
}

function StreamState({ state }: { state: typeof walkthroughStreamStates[number] }) {
  const view = React.useMemo(() => streamView(state.sample), [state.sample]);
  const [reviewed, setReviewed] = React.useState(() => new Set(state.reviewed));
  const [reveal, setReveal] = React.useState(state.reveal === "__uncovered__" ? TAIL_REVEAL : null);
  const [filter, setFilter] = React.useState(state.filter ?? false);
  return (
    <div dir={state.direction} data-testid={`${state.id}-frame`} style={{ display: "flex", flexDirection: "column", width: state.width, height: FRAME_HEIGHT }}>
      {state.id === "walkthrough-stream-base" ? (
        <div style={{ display: "flex", height: 24 }}>
          <button data-testid={`${state.id}-find`} type="button" onClick={() => setReveal((prev) => ({ ...FIRST_RUN_REVEAL, nonce: (prev?.nonce ?? 0) + 1 }))}>Reveal match</button>
          <button data-testid={`${state.id}-filter`} type="button" onClick={() => setFilter((value) => !value)}>Toggle filter</button>
        </div>
      ) : null}
      <div data-testid={state.id} style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
        <WalkthroughStream
          view={view}
          activeStopId={state.sample === "empty" ? null : "first"}
          scrollToStopId={null}
          onActiveStopChange={() => undefined}
          onScrollHandled={() => undefined}
          renderSideBySide={false}
          wrapLines={state.width < 300}
          reviewedPaths={reviewed}
          unreviewedOnly={filter}
          allFilesReviewed={view.stops.flatMap((stop) => stop.hunks).concat(view.uncoveredHunks).every((hunk) => reviewed.has(hunk.path))}
          collapsedStopIds={state.collapsed ? new Set(["first"]) : undefined}
          revealRequest={reveal}
          summary={state.withSummary ? view.walkthrough.focus : undefined}
          onToggleFileReviewed={(path) => setReviewed((previous) => {
            const next = new Set(previous);
            if (next.has(path)) next.delete(path);
            else next.add(path);
            return next;
          })}
        />
      </div>
    </div>
  );
}

export function WalkthroughStreamFixture() {
  return (
    <SyncProvider sdk={sdk} directory="/repo">
      <I18nProvider>
        <TooltipProvider>
          <Tagger apply={apply} />
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
            {walkthroughStreamStates.map((state) => <StreamState key={state.id} state={state} />)}
          </div>
        </TooltipProvider>
      </I18nProvider>
    </SyncProvider>
  );
}
