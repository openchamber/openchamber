import { cleanup, signal } from "nsh";
import type { ViewRef } from "nsh";

import { plainRef } from "../web/page/plain-ref";

const HIGHLIGHT_MS = 1600;
const NOTIFICATION_FALLBACK = "notifications.delivery";
const NOTIFICATION_KINDS = new Set(["notifications.workDone", "notifications.waitingOnYou", "notifications.extensions"]);

export const SETTINGS_SEARCH_HIGHLIGHT_CLASS = "rounded bg-primary-base/7";

type Registration = { id: string; view: ViewRef };
type Owner = { current: Registration | null };

const anchors = new Map<string, Owner[]>();
const highlighted = signal<Owner | null>(null);
let clearTimer: ReturnType<typeof setTimeout> | null = null;

export type SettingsAnchor = {
  ref: (view: ViewRef) => void;
  highlightClass: () => string | undefined;
};

export function settingsAnchor(id: () => string | undefined): SettingsAnchor {
  const owner: Owner = { current: null };
  const release = () => {
    if (!owner.current) return;
    const { id: key } = owner.current;
    owner.current = null;
    const left = (anchors.get(key) ?? []).filter((other) => other !== owner);
    if (left.length > 0) anchors.set(key, left);
    else anchors.delete(key);
  };
  cleanup(release);
  return {
    ref: plainRef((view) => {
      release();
      const key = id();
      if (!key) return;
      owner.current = { id: key, view };
      anchors.set(key, [...(anchors.get(key) ?? []), owner]);
    }),
    highlightClass: () => (highlighted() === owner ? SETTINGS_SEARCH_HIGHLIGHT_CLASS : undefined),
  };
}

const anchorFor = (id: string): string | null => {
  if (anchors.has(id)) return id;
  return NOTIFICATION_KINDS.has(id) && anchors.has(NOTIFICATION_FALLBACK) ? NOTIFICATION_FALLBACK : null;
};

async function topmost(owners: readonly Owner[]): Promise<Owner | undefined> {
  const placed = await Promise.all(owners.map(async (owner) => ({ owner, box: (await owner.current?.view.measure()) ?? null })));
  return placed
    .filter(({ owner, box }) => owner.current !== null && box !== null)
    .sort((a, b) => (a.box?.pagePosition.y ?? 0) - (b.box?.pagePosition.y ?? 0))[0]?.owner;
}

let revealRun = 0;

export function revealSettingsAnchor(id: string): boolean {
  const key = anchorFor(id);
  if (key === null) return false;
  const owners = anchors.get(key) ?? [];
  const run = ++revealRun;
  if (owners.length === 1) mark(owners[0]);
  else void topmost(owners).then((owner) => { if (owner && run === revealRun) mark(owner); });
  return true;
}

function mark(owner: Owner): void {
  owner.current?.view.reveal({ vertical: "center", animated: true });
  highlighted.set(owner);
  if (clearTimer) clearTimeout(clearTimer);
  clearTimer = setTimeout(() => {
    clearTimer = null;
    highlighted.set(null);
  }, HIGHLIGHT_MS);
}
