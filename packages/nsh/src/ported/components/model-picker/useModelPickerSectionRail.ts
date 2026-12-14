import { windowSize } from "nsh";
import React from "react";

const ROW_TOOLTIP_OFFSET = 20;
const RAIL_TOOLTIP_EXTRA = 44;
const TOOLTIP_WIDTH = 320;

export type RowTooltipAnchor = {
  readonly left: number;
  readonly right: number;
  readonly rightToLeft: boolean;
};

export const pickRowTooltipPlacement = (
  row: RowTooltipAnchor | null,
  hasStartRail: boolean,
  viewportWidth: number = windowSize().width,
): { side: "right" | "left"; offset: number } | null => {
  if (!row) return null;
  const railSide = hasStartRail ? (row.rightToLeft ? "right" : "left") : null;
  const rightOffset = ROW_TOOLTIP_OFFSET + (railSide === "right" ? RAIL_TOOLTIP_EXTRA : 0);
  if (viewportWidth - row.right >= TOOLTIP_WIDTH + rightOffset) return { side: "right", offset: rightOffset };
  const leftOffset = ROW_TOOLTIP_OFFSET + (railSide === "left" ? RAIL_TOOLTIP_EXTRA : 0);
  if (row.left >= TOOLTIP_WIDTH + leftOffset) return { side: "left", offset: leftOffset };
  return null;
};

export type ModelPickerRailSection = {
  sectionKey: string;
  label: string;
  rowIndex: number;
  providerId?: string;
};

type SectionRowLike =
  | { kind: "header"; sectionKey: string; group: { label: string }; providerId?: string }
  | { kind: "model"; navIndex: number }
  | { kind: string };

export const useModelPickerSectionRail = ({
  rows,
  virtualItems,
  scrollOffset,
  scrollMargin,
  includeNotSelected,
  stickyHeaders,
  sectionRail,
  searchQuery,
  isSectionCollapsed,
  toggleSection,
  scrollToRow,
  selectNavIndex,
}: {
  rows: readonly SectionRowLike[];
  virtualItems: ReadonlyArray<{ index: number; end: number }>;
  scrollOffset: number;
  scrollMargin: number;
  includeNotSelected: boolean;
  stickyHeaders: boolean;
  sectionRail: boolean;
  searchQuery: string;
  isSectionCollapsed: (key: string) => boolean;
  toggleSection: (key: string) => void;
  scrollToRow: (rowIndex: number) => void;
  selectNavIndex: (navIndex: number) => void;
}) => {
  const [pinned, setPinned] = React.useState<{ key: string; query: string } | null>(null);

  const sections = React.useMemo<ModelPickerRailSection[]>(() => {
    if (!sectionRail) return [];
    const list: ModelPickerRailSection[] = [];
    rows.forEach((row, rowIndex) => {
      if (row.kind === "header" && "sectionKey" in row) {
        list.push({ sectionKey: row.sectionKey, label: row.group.label, rowIndex, providerId: row.providerId });
      }
    });
    return list;
  }, [rows, sectionRail]);

  let topSectionKey: string | null = null;
  if (stickyHeaders || sectionRail) {
    const offset = scrollOffset - scrollMargin;
    const topItem = virtualItems.find((item) => item.end - scrollMargin > offset + 1);
    if (topItem) {
      for (let index = topItem.index; index >= 0; index -= 1) {
        const row = rows[index];
        if (row && row.kind === "header" && "sectionKey" in row) {
          topSectionKey = row.sectionKey;
          break;
        }
      }
    }
    if (!topSectionKey && !includeNotSelected) {
      const firstHeader = rows.find((row): row is Extract<SectionRowLike, { kind: "header" }> => row.kind === "header" && "sectionKey" in row);
      topSectionKey = firstHeader?.sectionKey ?? null;
    }
  }

  const activeSectionKey = sectionRail
    ? (pinned && pinned.query === searchQuery && sections.some((section) => section.sectionKey === pinned.key)
      ? pinned.key
      : topSectionKey)
    : null;

  const jumpToSection = React.useCallback((sectionKey: string) => {
    const target = sections.find((section) => section.sectionKey === sectionKey);
    if (!target) return;
    if (isSectionCollapsed(sectionKey)) toggleSection(sectionKey);
    setPinned({ key: sectionKey, query: searchQuery });
    scrollToRow(target.rowIndex);
    for (let index = target.rowIndex + 1; index < rows.length; index += 1) {
      const row = rows[index];
      if (!row || row.kind === "header") break;
      if (row.kind === "model" && "navIndex" in row) {
        selectNavIndex(row.navIndex);
        break;
      }
    }
  }, [isSectionCollapsed, rows, scrollToRow, searchQuery, sections, selectNavIndex, toggleSection]);

  const clearPinned = React.useCallback(() => {
    setPinned((current) => (current ? null : current));
  }, []);

  return {
    sections,
    stuckSectionKey: stickyHeaders ? topSectionKey : null,
    activeSectionKey,
    jumpToSection,
    clearPinned,
  };
};
