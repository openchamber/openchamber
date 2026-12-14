import * as React from "react";

import { StackedDiffWindow } from "@/components/views/diffView/StackedDiffWindow";
import type { StackedEntryHandles } from "@/components/views/diffView/StackedDiffWindow";
import type { FileEntry } from "@/components/views/diffView/types";
import { I18nProvider } from "@/lib/i18n";

import { stackedDiffWindowStates } from "../../../src/ui/stacked-diff-window.states";
import type { StackedDiffWindowState } from "../../../src/ui/stacked-diff-window.states";
import { Tagger } from "./tag";

function tagRows(root: HTMLElement) {
  for (const { id } of stackedDiffWindowStates) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    const rows = frame?.querySelectorAll("[data-stacked-diff-path]") ?? [];
    rows.forEach((row, index) => {
      row.setAttribute("data-testid", `${id}-row-${index}`);
      const button = row.querySelector(":scope > button");
      button?.setAttribute("data-testid", `${id}-row-${index}-placeholder`);
      if (button?.nextElementSibling) button.nextElementSibling.setAttribute("data-testid", `${id}-row-${index}-spacer`);
    });
  }
}

const noScroll: React.RefObject<HTMLElement | null> = { current: null };

function Case({ state }: { state: StackedDiffWindowState }) {
  const { id, files, windowed, near } = state;
  const scroller = React.useRef<HTMLDivElement | null>(null);
  const [expanded, setExpanded] = React.useState<ReadonlySet<string>>(() => new Set(state.expanded));
  const pinned = React.useMemo<ReadonlySet<string>>(() => new Set(state.pinned), [state.pinned]);
  const onActivate = React.useCallback((path: string, open: boolean) => {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (open) next.add(path);
      else next.delete(path);
      return next;
    });
  }, []);
  const registerPlaceholder = React.useCallback(() => undefined, []);
  const renderEntry = React.useCallback((file: FileEntry, handles: StackedEntryHandles) => (
    <div
      ref={handles.headerRef}
      tabIndex={-1}
      data-testid={`${id}-entry-${files.indexOf(file)}`}
      className="flex h-9 w-full items-center px-3"
    >
      <span className="min-w-0 flex-1 truncate typography-ui-label text-foreground">{file.path}</span>
    </div>
  ), [files, id]);

  const content = (
    <StackedDiffWindow
      files={files}
      windowed={windowed}
      scrollRef={near ? scroller : noScroll}
      expandedFiles={expanded}
      pinnedFiles={pinned}
      registerPlaceholder={registerPlaceholder}
      onActivate={onActivate}
      renderEntry={renderEntry}
    />
  );

  return (
    <div dir={state.direction} data-testid={`${id}-frame`} style={{ width: state.width }}>
      {near ? <div ref={scroller} style={{ height: files.length * 36, overflow: "hidden" }}>{content}</div> : content}
    </div>
  );
}

export function StackedDiffWindowFixture() {
  return (
    <I18nProvider>
      <Tagger apply={tagRows} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {stackedDiffWindowStates.map((state) => <Case key={state.id} state={state} />)}
      </div>
    </I18nProvider>
  );
}
