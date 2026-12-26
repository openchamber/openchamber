import React from 'react';

type FocusedControl = { rowKey: string; index: number; count: number };

const controlsOf = (row: Element): HTMLElement[] => [...row.querySelectorAll<HTMLElement>('button, [tabindex]')];

const isFocusLost = (list: HTMLElement): boolean => {
  const { activeElement, body } = list.ownerDocument;
  return !activeElement || activeElement === body;
};

export const useFocusAfterRemovedRow = <Row extends { key: string }>({ rows, isFile, scrollRef, onFocusedRow }: {
  rows: ReadonlyArray<Row>;
  isFile: (row: Row) => boolean;
  scrollRef: React.RefObject<HTMLElement | null>;
  onFocusedRow?: (rowKey: string | null) => void;
}) => {
  const focused = React.useRef<FocusedControl | null>(null);
  const owed = React.useRef<FocusedControl | null>(null);
  const usedKeyboard = React.useRef(false);
  const listedRows = React.useRef(rows);

  React.useLayoutEffect(() => {
    const before = listedRows.current;
    listedRows.current = rows;
    const lost = focused.current;
    const list = scrollRef.current;
    if (before === rows || !lost || rows.some((row) => row.key === lost.rowKey)) return;
    focused.current = null;
    if (!list || !usedKeyboard.current || !isFocusLost(list)) return;
    const files = new Set(rows.filter(isFile).map((row) => row.key));
    const lostIndex = before.findIndex((row) => row.key === lost.rowKey);
    const next = before.slice(lostIndex + 1).find((row) => files.has(row.key))
      ?? before.slice(0, Math.max(0, lostIndex)).reverse().find((row) => files.has(row.key));
    if (!next) return;
    owed.current = { ...lost, rowKey: next.key };
    onFocusedRow?.(next.key);
  }, [isFile, onFocusedRow, rows, scrollRef]);

  React.useLayoutEffect(() => {
    const target = owed.current;
    const list = scrollRef.current;
    if (!target || !list) return;
    const row = list.querySelector(`[data-index="${rows.findIndex((candidate) => candidate.key === target.rowKey)}"]`);
    if (!row) return;
    owed.current = null;
    if (!isFocusLost(list)) return;
    const controls = controlsOf(row);
    if (controls.length === target.count) controls[target.index]?.focus();
    if (isFocusLost(list)) controls[0]?.focus();
  });

  return {
    onKeyDownCapture: () => { usedKeyboard.current = true; },
    onPointerDownCapture: () => { usedKeyboard.current = false; },
    onFocus: (event: React.FocusEvent) => {
      const row = event.target.closest('[data-index]');
      const rowKey = row ? rows[Number(row.getAttribute('data-index'))]?.key ?? null : null;
      const controls = row ? controlsOf(row) : [];
      focused.current = rowKey === null ? null : { rowKey, index: controls.findIndex((control) => control === event.target), count: controls.length };
      onFocusedRow?.(rowKey);
    },
    onBlur: (event: React.FocusEvent) => {
      if (event.currentTarget.contains(event.relatedTarget)) return;
      focused.current = null;
      onFocusedRow?.(null);
    },
  };
};
