import type { ListRef, ViewRef } from "nsh";

import type { Row } from "./rows";

const READ_LINE_VIEWPORT_FACTOR = 0.5;
const BOTTOM_ANCHOR_MIN_PX = 48;
const BOTTOM_ANCHOR_VIEWPORT_FACTOR = 0.1;

export type ScrollPlace = { offset: number; content: number; viewport: number };

export const isNearEnd = ({ offset, content, viewport }: ScrollPlace): boolean =>
  content - offset - viewport <= Math.max(BOTTOM_ANCHOR_MIN_PX, viewport * BOTTOM_ANCHOR_VIEWPORT_FACTOR);

export async function readActiveTurn(input: {
  rows: readonly Row[];
  top: number;
  nearEnd: boolean;
  list: Pick<ListRef, "measure">;
  viewOf: (key: string) => Pick<ViewRef, "measure"> | undefined;
}): Promise<string | null> {
  const { rows, top, viewOf } = input;
  if (input.nearEnd) return rows.at(-1)?.turnId ?? null;
  const starts: { turnId: string; view: Pick<ViewRef, "measure"> }[] = [];
  for (let index = top + 1; index < rows.length; index += 1) {
    const view = viewOf(rows[index].key);
    if (!view) break;
    if (rows[index].turnId !== rows[index - 1].turnId) starts.push({ turnId: rows[index].turnId, view });
  }
  let active = rows[top]?.turnId ?? null;
  if (starts.length === 0) return active;
  const [list, ...boxes] = await Promise.all([input.list.measure(), ...starts.map(({ view }) => view.measure())]);
  if (!list) return active;
  const line = list.pagePosition.y + list.bounds.size.height * READ_LINE_VIEWPORT_FACTOR;
  boxes.forEach((box, at) => {
    if (box && box.pagePosition.y <= line) active = starts[at].turnId;
  });
  return active;
}

const CHOSEN_TURN_HOLD_MS = 2500;

export function createChosenTurn(now: () => number = Date.now) {
  let chosen: { turnId: string; until: number } | null = null;
  return {
    choose: (turnId: string) => { chosen = { turnId, until: now() + CHOSEN_TURN_HOLD_MS }; },
    forget: () => { chosen = null; },
    accepts: (turnId: string | null): boolean => {
      if (chosen && turnId !== chosen.turnId && now() < chosen.until) return false;
      chosen = null;
      return true;
    },
  };
}
