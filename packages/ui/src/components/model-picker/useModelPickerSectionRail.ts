import React from 'react';
import { isRightToLeft } from '@/lib/i18n';

const ROW_TOOLTIP_OFFSET = 20;
const RAIL_TOOLTIP_GAP = 16;
const RAIL_TOOLTIP_FALLBACK_EXTRA = 44;
export const TOOLTIP_COLLISION_PADDING = 8;

const findRowTooltipRail = (row: Element): Element | null => {
  let scope = row.parentElement;
  while (scope) {
    const rail = scope.querySelector('[data-model-picker-rail="true"]');
    if (rail) return rail;
    scope = scope.parentElement;
  }
  return null;
};

const measureRowTooltipMaxWidth = (): number => {
  const probe = document.createElement('div');
  probe.className = 'max-w-xs';
  probe.style.position = 'fixed';
  probe.style.visibility = 'hidden';
  probe.style.pointerEvents = 'none';
  document.body.appendChild(probe);
  try {
    const maxWidth = Number.parseFloat(window.getComputedStyle(probe).maxWidth);
    if (Number.isFinite(maxWidth) && maxWidth > 0) return maxWidth;
  } finally {
    probe.remove();
  }
  const rootFontRaw = window.getComputedStyle(document.documentElement).fontSize;
  const rootFontSize = Number.parseFloat(rootFontRaw);
  const baseFont = Number.isFinite(rootFontSize) && rootFontRaw.endsWith('px') ? rootFontSize : 16;
  return baseFont * 20;
};

export const getRowTooltipOffset = (side: string, row: Element | null, hasStartRail: boolean): number => {
  if (!row || !hasStartRail) return ROW_TOOLTIP_OFFSET;
  const rtl = isRightToLeft(row);
  const railSide = rtl ? 'right' : 'left';
  if (side !== railSide) return ROW_TOOLTIP_OFFSET;
  const rail = findRowTooltipRail(row);
  if (rail) {
    const rowRect = row.getBoundingClientRect();
    const railRect = rail.getBoundingClientRect();
    if (railRect.width > 0) {
      const clearance = rtl ? railRect.right - rowRect.right : rowRect.left - railRect.left;
      return Math.max(ROW_TOOLTIP_OFFSET, clearance + RAIL_TOOLTIP_GAP);
    }
  }
  return ROW_TOOLTIP_OFFSET + RAIL_TOOLTIP_FALLBACK_EXTRA;
};

export const pickRowTooltipPlacement = (row: Element | null, hasStartRail: boolean): { side: 'right' | 'left'; offset: number } | null => {
  if (!row) return null;
  const rect = row.getBoundingClientRect();
  const maxWidth = measureRowTooltipMaxWidth();
  const viewportWidth = document.documentElement.clientWidth || window.innerWidth;
  const rightOffset = getRowTooltipOffset('right', row, hasStartRail);
  const leftOffset = getRowTooltipOffset('left', row, hasStartRail);
  if (viewportWidth - rect.right >= maxWidth + rightOffset + TOOLTIP_COLLISION_PADDING) return { side: 'right', offset: rightOffset };
  if (rect.left >= maxWidth + leftOffset + TOOLTIP_COLLISION_PADDING) return { side: 'left', offset: leftOffset };
  return null;
};

export type ModelPickerRailSection = {
  sectionKey: string;
  label: string;
  rowIndex: number;
  providerId?: string;
};

type SectionRowLike =
  | { kind: 'header'; sectionKey: string; group: { label: string }; providerId?: string }
  | { kind: 'model'; navIndex: number }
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
      if (row.kind === 'header' && 'sectionKey' in row) {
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
        if (row && row.kind === 'header' && 'sectionKey' in row) {
          topSectionKey = row.sectionKey;
          break;
        }
      }
    }
    if (!topSectionKey && !includeNotSelected) {
      const firstHeader = rows.find((row): row is Extract<SectionRowLike, { kind: 'header' }> => row.kind === 'header' && 'sectionKey' in row);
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
      if (!row || row.kind === 'header') break;
      if (row.kind === 'model' && 'navIndex' in row) {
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
