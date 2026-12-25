import { cleanup, computed, context, effect, signal, untracked, View } from "nsh";
import type { JSX } from "nsh";

import { z } from "zod";

import { getRuntimeKey } from "@/lib/runtime-switch";
import { useUIStore } from "@/stores/useUIStore";

import { locale } from "../lib/i18n";
import { localStorage } from "../state/storage";
import { builtRows } from "./built-rows";
import { rem } from "./root-size";
import { settingsWindowHeight, settingsWindowWidth } from "./settings-window-size";

const SPARE = 150;

type Places = { look: string; tops: Map<string, { top: number; height: number }> };
type Parts = {
  known: Places["tops"] | undefined;
  add: () => () => boolean;
  follow: (id: string) => (end: number) => void;
};

const placesSchema = z.object({ look: z.string(), tops: z.array(z.tuple([z.string(), z.object({ top: z.number(), height: z.number() })])) });
const keyOf = (page: string) => `openchamber.settings-places.${page}`;
const savedPlaces = (page: string): Places | undefined => {
  try {
    const { look, tops } = placesSchema.parse(JSON.parse(localStorage.getItem(keyOf(page)) ?? ""));
    return { look, tops: new Map(tops) };
  } catch {
    return undefined;
  }
};
const remembered = new Map<string, Places>();
const unfinished = new Set<() => void>();
const PartsContext = context<Parts | null>(null);

const lookNow = () => untracked(() => {
  const { uiFont, customUiFont, uiFontWeight, padding, isMobile } = useUIStore.getState();
  return JSON.stringify([getRuntimeKey(), settingsWindowWidth(), rem(1), locale(), uiFont, customUiFont, uiFontWeight, padding, isMobile]);
});

export const finishLaterParts = (): void => { for (const finish of [...unfinished]) finish(); };

export function LaterParts(props: { page: string; children: JSX.Element }) {
  const page = untracked(() => props.page);
  const last = remembered.get(page) ?? savedPlaces(page);
  const known = last?.look === lookNow() && !useUIStore.getState().isMobile ? last.tops : undefined;
  const order: string[] = [];
  const ends = new Map<string, number>();
  let noted = false;
  const hurried = signal(false);
  let later = 0;
  const rows = builtRows(0, () => later, 1);
  const built = () => (hurried() ? later : rows());
  const finish = () => hurried.set(true);
  unfinished.add(finish);
  let gone = false;
  cleanup(() => {
    gone = true;
    unfinished.delete(finish);
  });

  const remember = () => {
    noted = false;
    if (gone || untracked(built) < later) return;
    const tops: Places["tops"] = new Map();
    let top = 0;
    for (const id of order) {
      const end = ends.get(id);
      if (end === undefined) return;
      tops.set(id, { top, height: end - top });
      top = end;
    }
    if (top === 0) return;
    const look = lookNow();
    remembered.set(page, { look, tops });
    localStorage.setItem(keyOf(page), JSON.stringify({ look, tops: [...tops] }));
  };

  effect(() => { if (built() >= later) queueMicrotask(remember); });

  const parts: Parts = {
    known,
    add: () => {
      const position = later++;
      return computed(() => position < built());
    },
    follow: (id) => {
      order.push(id);
      return (end) => {
        ends.set(id, end);
        if (!noted) queueMicrotask(remember);
        noted = true;
      };
    },
  };
  return (
    <View class="w-full flex-col">
      <PartsContext.Provider value={parts}>{props.children}</PartsContext.Provider>
    </View>
  );
}

export function LaterPart(props: { id: string; when?: boolean; atOnce?: boolean; children: JSX.Element }) {
  if (untracked(() => props.when) === false) return null;
  const parts = PartsContext();
  const id = untracked(() => props.id);
  const place = parts?.known?.get(id);
  const ready = parts && place && !untracked(() => props.atOnce) && place.top >= untracked(settingsWindowHeight) + SPARE ? parts.add() : null;
  const ended = parts?.follow(id);
  return () => (
    <>
      {ready && !ready() ? <View style={{ height: place?.height }} /> : props.children}
      <View class="h-0" onLayout={({ bounds }) => ended?.(bounds.origin.y)} />
    </>
  );
}
