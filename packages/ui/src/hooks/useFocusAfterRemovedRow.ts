import React from 'react';

type FocusedControl = { rowKey: string; index: number; count: number; name?: string };
const RETRIES_FOR_LATE_CONTROL = 2;

const controlsOf = (row: Element): HTMLElement[] => [...row.querySelectorAll<HTMLElement>('button, [tabindex]')];
const sameControlIn = (row: HTMLElement, { index, count, name }: FocusedControl): HTMLElement | undefined => {
  if (name !== undefined) {
    const named = [...row.querySelectorAll<HTMLElement>('[data-row-control]')].find((part) => part.dataset.rowControl === name);
    return named && controlsOf(named)[0];
  }
  const controls = controlsOf(row);
  return controls.length === count ? controls[index] : undefined;
};

const isFocusLost = (list: HTMLElement): boolean => {
  const { activeElement, body } = list.ownerDocument;
  return !activeElement || activeElement === body;
};

export const useFocusAfterRemovedRow = <Row extends { key: string }>({ rows, isFile, scrollRef, onFocusedRow, onNextRow }: {
  rows: ReadonlyArray<Row>;
  isFile: (row: Row) => boolean;
  scrollRef: React.RefObject<HTMLElement | null>;
  onFocusedRow?: (rowKey: string | null) => void;
  onNextRow?: (rowKey: string) => void;
}) => {
  const focused = React.useRef<FocusedControl | null>(null);
  const owed = React.useRef<FocusedControl & { retries: number } | null>(null);
  const [, retry] = React.useReducer((count: number) => count + 1, 0);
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
    owed.current = { ...lost, rowKey: next.key, retries: RETRIES_FOR_LATE_CONTROL };
    onFocusedRow?.(next.key);
    onNextRow?.(next.key);
  }, [isFile, onFocusedRow, onNextRow, rows, scrollRef]);

  React.useLayoutEffect(() => {
    const target = owed.current;
    const list = scrollRef.current;
    if (!target || !list) return;
    const row = [...list.querySelectorAll<HTMLElement>('[data-row-key]')].find((candidate) => candidate.dataset.rowKey === target.rowKey);
    if (!row) return;
    owed.current = null;
    const first = controlsOf(row)[0];
    if (!isFocusLost(list) && list.ownerDocument.activeElement !== first) return;
    const same = sameControlIn(row, target);
    same?.focus();
    if (isFocusLost(list)) first?.focus();
    if (same || target.name === undefined || target.retries === 0) return;
    owed.current = { ...target, retries: target.retries - 1 };
    retry();
  });

  return {
    onKeyDownCapture: () => { usedKeyboard.current = true; },
    onPointerDownCapture: () => { usedKeyboard.current = false; },
    onFocus: (event: React.FocusEvent) => {
      const row = event.target.closest<HTMLElement>('[data-row-key]');
      const rowKey = row?.dataset.rowKey ?? null;
      const name = event.target.closest<HTMLElement>('[data-row-control]')?.dataset.rowControl;
      const controls = row ? controlsOf(row) : [];
      focused.current = rowKey === null ? null : { rowKey, index: controls.findIndex((control) => control === event.target), count: controls.length, name };
      onFocusedRow?.(rowKey);
    },
    onBlur: (event: React.FocusEvent) => {
      if (event.currentTarget.contains(event.relatedTarget)) return;
      focused.current = null;
      onFocusedRow?.(null);
    },
  };
};
