import { useLayoutEffect, useRef, useState } from "react";

import { RowDragPreview } from "@/components/session/sidebar/RowDragPreview";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { rowDragPreviewHeight, rowDragPreviewStates, rowDragPreviewUntitledKey } from "../../../src/ui/row-drag-preview.states";
import type { RowDragPreviewState } from "../../../src/ui/row-drag-preview.states";

function PreviewFrame({ id, width, direction, copy }: RowDragPreviewState) {
  const { t } = useI18n();
  const source = useRef<HTMLDivElement>(null);
  const [snapshot, setSnapshot] = useState<Element | null>(null);
  const title = copy?.title ?? t(rowDragPreviewUntitledKey);
  useLayoutEffect(() => {
    const row = source.current?.cloneNode(true);
    if (!(row instanceof Element)) return;
    row.setAttribute("data-testid", `${id}-copy`);
    row.firstElementChild?.setAttribute("data-testid", `${id}-mark`);
    row.lastElementChild?.setAttribute("data-testid", `${id}-label`);
    setSnapshot(row);
  }, [id, title]);

  return (
    <div dir={direction} data-testid={`${id}-frame`} className="oc-workspace" style={{ width, height: rowDragPreviewHeight }}>
      <div hidden>
        {copy === null ? <div ref={source} /> : (
          <div ref={source} className={`flex h-7 items-center gap-2 px-2 ${copy.selected ? "bg-interactive-selection" : ""}`}>
            <div className="size-2 shrink-0 rounded-full bg-muted-foreground" />
            <span className="min-w-0 truncate text-start text-[13.5px] leading-5">{title}</span>
          </div>
        )}
      </div>
      {snapshot && (
        <div
          style={{ display: "contents" }}
          ref={(node) => {
            node?.firstElementChild?.setAttribute("data-testid", id);
            node?.firstElementChild?.lastElementChild?.setAttribute("data-testid", `${id}-tint`);
          }}
        >
          <RowDragPreview copy={snapshot} />
        </div>
      )}
    </div>
  );
}

export function RowDragPreviewFixture() {
  return (
    <I18nProvider>
      <div className="flex flex-col items-start gap-3 bg-background p-4 text-foreground">
        {rowDragPreviewStates.map((state) => <PreviewFrame key={state.id} {...state} />)}
      </div>
    </I18nProvider>
  );
}
