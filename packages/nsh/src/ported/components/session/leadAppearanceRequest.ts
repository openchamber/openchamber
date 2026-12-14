import { create } from "zustand";

import { captureRuntimeInstance } from "@/lib/runtime-switch";
import type { Session } from "@/lib/opencode/model";
import { getLeadMarkAt } from "@/lib/sessionLead";

export type MeasuredRect = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
};

type Measured = { getBoundingClientRect: () => MeasuredRect };

export type LeadAppearanceAnchor = { at: Measured; side: "inline-end" | "bottom" };

export type LeadAppearanceRequest = { session: Session; markAt: number | null; anchor: LeadAppearanceAnchor | null; isCurrent: () => boolean };

export const useLeadAppearanceRequest = create<{ request: LeadAppearanceRequest | null }>(() => ({ request: null }));

type OpeningClick = { clientX: number; clientY: number; detail: number; currentTarget: Measured };

type FindElement = (selector: string) => Measured | null;

const SESSION_MARKS = [
  { attribute: "data-session-row", side: "inline-end" },
  { attribute: "data-session-tab", side: "bottom" },
] as const;

export type SessionMarkAttribute = (typeof SESSION_MARKS)[number]["attribute"];

export const measuredRect = (x: number, y: number, width: number, height: number): MeasuredRect => ({
  x, y, width, height, left: x, top: y, right: x + width, bottom: y + height,
});

const sessionMarks = new Map<string, Measured>();

export const registerSessionMark = (attribute: SessionMarkAttribute, sessionId: string, mark: Measured | null): void => {
  const selector = `[${attribute}="${sessionId}"]`;
  if (mark) sessionMarks.set(selector, mark);
  else sessionMarks.delete(selector);
};

const findSessionMark: FindElement = (selector) => sessionMarks.get(selector) ?? null;

const distanceTo = (rect: MeasuredRect, x: number, y: number): number => (
  Math.max(rect.left - x, 0, x - rect.right) + Math.max(rect.top - y, 0, y - rect.bottom)
);

const anchorOf = (sessionId: string, click: OpeningClick | null, find: FindElement): LeadAppearanceAnchor | null => {
  if (!click) return null;
  const item = click.currentTarget.getBoundingClientRect();
  const byKeyboard = click.detail === 0;
  const x = byKeyboard ? item.left + item.width / 2 : click.clientX;
  const y = byKeyboard ? item.top + item.height / 2 : click.clientY;
  const shown = SESSION_MARKS.flatMap(({ attribute, side }) => {
    const at = find(`[${attribute}="${sessionId}"]`);
    const rect = at?.getBoundingClientRect();
    return at && rect && rect.width > 0 && rect.height > 0 ? [{ at, side, distance: distanceTo(rect, x, y) }] : [];
  });
  const nearest = shown.reduce<(typeof shown)[number] | null>((best, mark) => (best && best.distance <= mark.distance ? best : mark), null);
  if (nearest) return { at: nearest.at, side: nearest.side };
  const point = byKeyboard ? item : measuredRect(x, y, 0, 0);
  return { at: { getBoundingClientRect: () => point }, side: "bottom" };
};

export const openLeadAppearance = (session: Session, click: OpeningClick | null, find: FindElement = findSessionMark): void => {
  useLeadAppearanceRequest.setState({ request: { session, markAt: getLeadMarkAt(session), anchor: anchorOf(session.id, click, find), isCurrent: captureRuntimeInstance() } });
};

export const closeLeadAppearance = (): void => useLeadAppearanceRequest.setState({ request: null });
