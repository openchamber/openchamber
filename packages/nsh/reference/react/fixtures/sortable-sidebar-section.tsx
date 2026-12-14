import { useState } from "react";
import { closestCenter, DndContext, DragOverlay, type DragEndEvent } from "@dnd-kit/core";
import { arrayMove, SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";

import { SortableSidebarSection } from "@/components/session/sidebar/projects/SortableSidebarSection";
import { sectionDragId } from "@/components/session/sidebar/projects/sectionDrag";
import { useRowDragSensors } from "@/components/session/sidebar/rowDrag";
import { formatMessage } from "@/lib/i18n";
import { dict as ar } from "@/lib/i18n/messages/ar";
import { dict as en } from "@/lib/i18n/messages/en";

import { sectionFixtureRowHeight, sortableSidebarSectionStates, type SectionFixtureRow } from "../../../src/ui/sortable-sidebar-section.states";
import { Tag } from "./tag";

type Frame = (typeof sortableSidebarSectionStates)[number];

function title(row: SectionFixtureRow, dictionary: typeof ar | typeof en) {
  return row.titleKey ? formatMessage(dictionary, row.titleKey) : row.title;
}

function Caption({ row, dictionary, id }: { row: SectionFixtureRow; dictionary: typeof ar | typeof en; id?: string }) {
  const [expanded, setExpanded] = useState(true);
  const name = title(row, dictionary);
  return (
    <div className="flex items-center justify-between gap-2 ps-2 pe-2" style={{ height: sectionFixtureRowHeight }}>
      <span className="min-w-0 shrink truncate text-start text-[13px] leading-[18px] text-muted-foreground">{name}</span>
      {row.action ? (
        <button type="button" data-testid={id ? `${id}-action` : undefined}
          aria-label={formatMessage(dictionary, expanded ? "sessions.sidebar.group.collapseAria" : "sessions.sidebar.group.expandAria", { label: name ?? "" })}
          aria-expanded={expanded} tabIndex={id ? undefined : -1}
          className="flex size-6 shrink-0 items-center justify-center text-[13px] leading-[18px] text-muted-foreground"
          onClick={() => setExpanded((value) => !value)}
        >{expanded ? "−" : "+"}</button>
      ) : null}
    </div>
  );
}

function SectionFrame(frame: Frame) {
  const sensors = useRowDragSensors({ keyboard: true });
  const [rows, setRows] = useState(frame.rows);
  const [active, setActive] = useState<string | null>(null);
  const dictionary = frame.direction === "rtl" ? ar : en;
  const idOf = (row: SectionFixtureRow) => sectionDragId(row.sectionId);
  const picked = rows.find((row) => idOf(row) === active);
  const drop = ({ active, over }: DragEndEvent) => {
    setActive(null);
    if (!over || active.id === over.id) return;
    setRows((current) => {
      const from = current.findIndex((row) => idOf(row) === active.id);
      const to = current.findIndex((row) => idOf(row) === over.id);
      return from < 0 || to < 0 ? current : arrayMove([...current], from, to);
    });
  };
  return (
    <div data-testid={frame.id} dir={frame.direction} style={{ position: "relative", width: frame.width }}>
      <DndContext sensors={sensors} collisionDetection={closestCenter}
        onDragStart={({ active }) => setActive(String(active.id))} onDragEnd={drop} onDragCancel={() => setActive(null)}>
        <SortableContext items={rows.map(idOf)} strategy={verticalListSortingStrategy}>
          {rows.map((row) => {
            const id = `${frame.id}-${row.sectionId}`;
            return (
              <Tag key={row.sectionId} id={id}>
                <SortableSidebarSection sectionId={row.sectionId} rowKey={row.rowKey} disabled={row.disabled}
                  label={formatMessage(dictionary, "sessions.sidebar.sections.handle", { name: title(row, dictionary) ?? "" })}>
                  {row.empty ? null : <Caption row={row} dictionary={dictionary} id={id} />}
                </SortableSidebarSection>
              </Tag>
            );
          })}
        </SortableContext>
        <DragOverlay adjustScale={false} dropAnimation={null} className="pointer-events-none cursor-grabbing">
          {picked && !picked.empty ? (
            <div data-testid={`${frame.id}-preview`} aria-hidden="true"><Caption row={picked} dictionary={dictionary} /></div>
          ) : null}
        </DragOverlay>
      </DndContext>
    </div>
  );
}

export function SortableSidebarSectionFixture() {
  return (
    <div className="flex flex-col items-start gap-3 bg-background p-4 text-foreground antialiased">
      {sortableSidebarSectionStates.map((frame) => <SectionFrame key={frame.id} {...frame} />)}
    </div>
  );
}
