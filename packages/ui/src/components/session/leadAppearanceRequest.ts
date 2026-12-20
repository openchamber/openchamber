import { create } from 'zustand';
import type { Session } from '@/lib/opencode/model';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { getLeadMarkAt } from '@/lib/sessionLead';

type Measured = Pick<Element, 'getBoundingClientRect'>;

export type LeadAppearanceAnchor = { at: Measured; side: 'inline-end' | 'bottom' };

export type LeadAppearanceRequest = { session: Session; markAt: number | null; anchor: LeadAppearanceAnchor | null; isCurrent: () => boolean };

export const useLeadAppearanceRequest = create<{ request: LeadAppearanceRequest | null }>(() => ({ request: null }));

type OpeningClick = { clientX: number; clientY: number; detail: number; currentTarget: Measured };

type FindElement = (selector: string) => Measured | null;

const SESSION_MARKS = [
  { attribute: 'data-session-row', side: 'inline-end' },
  { attribute: 'data-session-tab', side: 'bottom' },
] as const;

const distanceTo = (rect: DOMRect, x: number, y: number): number => (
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
  const point = byKeyboard ? item : new DOMRect(x, y, 0, 0);
  return { at: { getBoundingClientRect: () => point }, side: 'bottom' };
};

export const openLeadAppearance = (session: Session, click: OpeningClick | null, find: FindElement = (selector) => document.querySelector(selector)): void => {
  useLeadAppearanceRequest.setState({ request: { session, markAt: getLeadMarkAt(session), anchor: anchorOf(session.id, click, find), isCurrent: captureRuntimeInstance() } });
};

export const closeLeadAppearance = (): void => useLeadAppearanceRequest.setState({ request: null });
