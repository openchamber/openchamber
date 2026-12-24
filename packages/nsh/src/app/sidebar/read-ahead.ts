import { cleanup, effect, untracked, type Accessor } from "nsh";

import { isDirectoryOffline } from "@/lib/locations/liveness";
import type { Session } from "@/lib/opencode/model";

import { memo } from "../../state/bind";

const HOVER_MS = 180;
const SETTLE_MS = 150;
const IDLE_MS = 2000;
const TOP_ROWS = 4;
const AT_ONCE = 2;
const WAITING_LIMIT = 8;

export type ReadAheadTarget = { id: string; directory: string | null | undefined };

export type SidebarReadAhead = {
  hover: (target: ReadAheadTarget) => void;
  leave: (id: string) => void;
  press: (target: ReadAheadTarget) => void;
};

type Input = {
  current: Accessor<string | null>;
  lists: Accessor<readonly (readonly Session[])[]>;
  pressOnly: Accessor<boolean>;
  read: (sessionId: string) => Promise<void>;
};

export function sidebarReadAhead(input: Input): SidebarReadAhead {
  const timers = new Map<string, { timer: ReturnType<typeof setTimeout>; hover: boolean }>();
  const reading = new Set<string>();
  let waiting: ReadAheadTarget[] = [];

  const readable = ({ id, directory }: ReadAheadTarget) => Boolean(directory) && id !== untracked(input.current) && !isDirectoryOffline(directory);
  const read = async (id: string) => {
    if (reading.has(id)) return;
    reading.add(id);
    await input.read(id).catch(() => undefined);
    reading.delete(id);
    pump();
  };
  const pump = () => {
    while (reading.size < AT_ONCE) {
      const next = waiting.shift();
      if (!next) return;
      if (readable(next)) void read(next.id);
    }
  };
  const schedule = (target: ReadAheadTarget, hover: boolean) => {
    const { id } = target;
    if (untracked(input.pressOnly) || !readable(target) || reading.has(id) || waiting.some((entry) => entry.id === id)) return;
    const earlier = timers.get(id);
    if (earlier) {
      if (hover && !earlier.hover) return;
      clearTimeout(earlier.timer);
    }
    timers.set(id, { hover, timer: setTimeout(() => {
      timers.delete(id);
      waiting = hover ? [target, ...waiting].slice(0, WAITING_LIMIT) : [...waiting, target].slice(-WAITING_LIMIT);
      pump();
    }, HOVER_MS) });
  };
  const clear = () => {
    for (const { timer } of timers.values()) clearTimeout(timer);
    timers.clear();
    waiting = [];
  };

  effect(() => {
    input.current();
    clear();
  });
  cleanup(clear);
  const neighbours = memo((): readonly string[] => {
    const current = input.current();
    if (!current || input.pressOnly()) return [];
    return input.lists().flatMap((list) => {
      const at = list.findIndex(({ id }) => id === current);
      return at < 0 ? [] : [list[at - 1], list[at + 1]].flatMap((session) => session?.directory ? [session.id, session.directory] : []);
    });
  });
  effect(() => {
    const near = neighbours();
    if (!near.length) return;
    const timer = setTimeout(() => {
      for (let at = 0; at < near.length; at += 2) schedule({ id: near[at]!, directory: near[at + 1] }, false);
    }, SETTLE_MS);
    cleanup(() => clearTimeout(timer));
  });

  const top = memo(() => (
    input.pressOnly() ? "" : input.lists().flatMap((list) => list.slice(0, TOP_ROWS)).map(({ id }) => id).join(" ")
  ));
  effect(() => {
    if (!top() || !input.current()) return;
    const timer = setTimeout(() => {
      for (const list of untracked(input.lists)) for (const session of list.slice(0, TOP_ROWS)) schedule(session, false);
    }, IDLE_MS);
    cleanup(() => clearTimeout(timer));
  });

  return {
    hover: (target) => schedule(target, true),
    leave: (id) => {
      const entry = timers.get(id);
      if (!entry?.hover) return;
      clearTimeout(entry.timer);
      timers.delete(id);
    },
    press: (target) => { if (readable(target)) void read(target.id); },
  };
}
