import { signal, untracked } from "nsh";

import {
  FOLD_DURATION_S, GROW_DURATION_S, HeightMotion, heightFrameStyle, prefersReducedMotion, type MotionPlace,
} from "../ui/motion/height-motion";
import type { FrameLoop } from "@/lib/motion/springLoop";
import type { Row } from "./rows";

type Region = {
  readonly rows: readonly Row[];
  readonly fold: boolean;
  afterKey: string | null;
  readonly motion: HeightMotion;
};

export type ClosingRows = { readonly key: string; readonly rows: readonly Row[]; readonly style: () => ReturnType<typeof heightFrameStyle> };

type RowMotionsDeps = {
  place: (afterKey: string) => Promise<MotionPlace | null>;
  viewportHeight: () => number;
  loop?: FrameLoop;
};

const ESTIMATED_ROW = 28;
const TURN_GAP = 8;
const CLIPPED = { height: 0, overflow: "hidden" as const };

const takeWhile = (rows: readonly Row[], member: (row: Row) => boolean): Row[] => {
  const stop = rows.findIndex((row) => !member(row));
  return stop < 0 ? [...rows] : rows.slice(0, stop);
};

const handedOver = (above: Row | undefined, last: Row): number =>
  above && !above.gapBelow && above.turnId === last.turnId && (last.gapBelow || last.kind === "footer") ? TURN_GAP : 0;

const runs = (rows: readonly Row[], member: (row: Row, index: number) => boolean): Row[][] => {
  const found: Row[][] = [];
  let run: Row[] = [];
  const close = () => {
    if (run.length > 0) found.push(run);
    run = [];
  };
  rows.forEach((row, index) => {
    if (!member(row, index)) {
      close();
      return;
    }
    if (row.kind === "user" || row.kind === "origin" || run[0]?.kind === "user" || run[0]?.kind === "origin" || (run.length > 0 && run[0].turnId !== row.turnId)) close();
    run.push(row);
  });
  close();
  return found;
};

const groupsOf = (rows: readonly Row[]): Map<string, Extract<Row, { kind: "group" }>> => {
  const groups = new Map<string, Extract<Row, { kind: "group" }>>();
  let group: Extract<Row, { kind: "group" }> | null = null;
  for (const row of rows) {
    if (row.kind === "group") group = row;
    else if (!("depth" in row) || row.depth === 0) group = null;
    else if (group) groups.set(row.key, group);
  }
  return groups;
};

const selfClosing = (previous: readonly Row[], next: readonly Row[]): string | null => {
  const fold = next.findLast((row) => row.kind === "fold");
  if (fold?.kind === "fold" && !fold.live) {
    const before = previous.find((row) => row.key === fold.key);
    if (before?.kind === "fold" && before.live) {
      const kept = new Set(next.map((row) => row.key));
      if (previous.some((row) => row.turnId === fold.turnId && !kept.has(row.key))) return fold.key;
    }
  }
  const group = previous.findLast((row) => row.kind === "group");
  if (group?.kind !== "group" || !group.live || !group.open) return null;
  const after = next.find((row) => row.key === group.key);
  return after?.kind === "group" && !after.open ? group.key : null;
};

export function createRowMotions(deps: RowMotionsDeps) {
  const regions = new Map<string, Region>();
  const closing = new Map<string, Region[]>();
  const heights = new Map<string, number>();
  const version = signal(0);
  const changed = () => version.set(untracked(version) + 1);
  let fold: string | null = null;
  let still = false;

  const heightOf = (row: Row) => heights.get(row.key) ?? 0;
  const total = (rows: readonly Row[]) => rows.reduce((sum, row) => sum + heightOf(row), 0);
  const drawn = (region: Region) => (region.fold
    ? region.rows.slice(0, Math.ceil(deps.viewportHeight() / ESTIMATED_ROW) + 1)
    : region.rows);
  const natural = (region: Region) => {
    let sum = 0;
    for (const row of drawn(region)) {
      const height = heights.get(row.key);
      if (height === undefined) break;
      sum += height;
    }
    return sum;
  };

  const forgetClosing = (region: Region) => {
    if (region.afterKey === null) return;
    const rest = (closing.get(region.afterKey) ?? []).filter((other) => other !== region);
    if (rest.length > 0) closing.set(region.afterKey, rest);
    else closing.delete(region.afterKey);
    region.afterKey = null;
  };
  const closeAfter = (region: Region, key: string) => {
    region.afterKey = key;
    closing.set(key, [...(closing.get(key) ?? []), region]);
  };

  const start = (rows: readonly Row[], at: { open: boolean; fold: boolean; from: number; beforeKey: string | null }): Region => {
    for (const row of rows) regions.get(row.key)?.motion.finish();
    let place: MotionPlace | null | undefined = at.beforeKey === null ? null : undefined;
    const motion = new HeightMotion({
      from: at.from,
      open: at.open,
      durationS: at.fold ? FOLD_DURATION_S : GROW_DURATION_S,
      fold: at.fold,
      natural: () => natural(region),
      place: () => place,
      loop: deps.loop,
      onRest: () => {
        forgetClosing(region);
        for (const row of region.rows) if (regions.get(row.key) === region) regions.delete(row.key);
        changed();
      },
    });
    const region: Region = { rows, fold: at.fold, afterKey: null, motion };
    for (const row of rows) regions.set(row.key, region);
    if (at.beforeKey !== null) {
      void deps.place(at.beforeKey).then((found) => {
        place = found;
        if (!found || (at.fold && found.top <= found.viewportTop)) motion.finish();
      }, () => motion.finish());
    }
    return region;
  };

  const finishAll = () => {
    for (const region of new Set(regions.values())) region.motion.finish();
  };

  const plan = (previous: readonly Row[], next: readonly Row[], live: boolean) => {
    const asked = fold;
    const lands = !live || still;
    fold = null;
    still = false;
    if (lands || prefersReducedMotion()) {
      finishAll();
      return;
    }
    const listed = new Set(next.map((row) => row.key));
    const known = new Set(previous.map((row) => row.key));
    const removed = previous.filter((row) => !listed.has(row.key));
    if (removed.length === 0 && next.length === previous.length) return;
    const isFresh = (row: Row) => !known.has(row.key);
    const revived = new Set<string>();

    for (const region of new Set(regions.values())) {
      if (region.motion.open) continue;
      const back = region.rows.filter((row) => listed.has(row.key));
      if (back.length === 0) continue;
      if (back.length < region.rows.length) {
        region.motion.finish();
        continue;
      }
      forgetClosing(region);
      region.motion.show();
      for (const row of region.rows) revived.add(row.key);
    }

    const before = groupsOf(previous);
    const after = groupsOf(next);
    const groups = new Map(next.flatMap((row) => (row.kind === "group" ? [[row.key, row] as const] : [])));
    const swapped = (row: Row) => {
      const group = before.get(row.key);
      return group !== undefined && groups.get(group.key)?.more !== undefined;
    };
    const claimed = new Set(revived);
    for (const region of new Set(regions.values())) {
      if (!region.fold && region.motion.open && region.rows.some(swapped)) region.motion.finish();
    }
    const precedes = (row: Row) => {
      const row0 = previous[previous.indexOf(row) - 1];
      return row0 && listed.has(row0.key) ? row0.key : null;
    };
    for (const row of removed) {
      const region = regions.get(row.key);
      if (!region || !region.motion.open) continue;
      const key = precedes(region.rows[0]);
      if (key === null || swapped(row) || region.rows.some((member) => listed.has(member.key))) {
        region.motion.finish();
        continue;
      }
      closeAfter(region, key);
      region.motion.hide();
    }
    for (const row of removed) if (regions.has(row.key) || swapped(row)) claimed.add(row.key);

    const startClosing = (rows: readonly Row[], folds: boolean) => {
      const key = precedes(rows[0]);
      const from = total(rows);
      if (key === null || from < 1) return;
      closeAfter(start(rows, { open: false, fold: folds, from, beforeKey: key }), key);
    };
    const startOpening = (rows: readonly Row[], folds: boolean) => {
      const at = next.indexOf(rows[0]);
      start(rows, { open: true, fold: folds, from: folds ? 0 : handedOver(next[at - 1], rows[rows.length - 1]), beforeKey: next[at - 1]?.key ?? null });
    };

    const headerKey = asked ?? selfClosing(previous, next);
    const header = headerKey === null ? -1 : next.findIndex((row) => row.key === headerKey);
    if (header >= 0) {
      const line = next[header];
      const opened = takeWhile(next.slice(header + 1), isFresh);
      const below = previous.slice(previous.findIndex((row) => row.key === headerKey) + 1);
      const left = line.kind === "fold"
        ? below.filter((row) => !listed.has(row.key) && row.turnId === line.turnId)
        : takeWhile(below, (row) => !listed.has(row.key));
      const opens = opened.filter((row) => !claimed.has(row.key));
      const leaves = new Set(left.filter((row) => !claimed.has(row.key)).map((row) => row.key));
      for (const row of [...opened, ...left]) claimed.add(row.key);
      for (const run of runs(opens, () => true)) startOpening(run, true);
      for (const run of runs(previous, (row) => leaves.has(row.key))) startClosing(run, true);
    }

    const firstOld = next.findIndex((row) => !isFresh(row));
    const grows = (row: Row, index: number) => {
      if (firstOld < 0 || index < firstOld || !isFresh(row) || claimed.has(row.key)) return false;
      const more = after.get(row.key)?.more;
      return more === undefined || more.open;
    };
    for (const run of runs(next, grows)) startOpening(run, false);
    const shrinks = (row: Row) => !listed.has(row.key) && !claimed.has(row.key);
    for (const run of runs(previous, shrinks)) startClosing(run, false);
    changed();
  };

  return {
    plan,
    finishAll,
    intendStill: () => {
      still = true;
    },
    intendFold: (key: string) => {
      fold = key;
    },
    forget: () => {
      finishAll();
      heights.clear();
      fold = null;
      still = false;
    },
    measured: (key: string, height: number) => {
      heights.set(key, height);
    },
    assumed: (key: string, height: number) => {
      if (!heights.has(key)) heights.set(key, height);
    },
    regrow: (row: Row) => {
      const from = heights.get(row.key);
      if (from === undefined || regions.has(row.key) || prefersReducedMotion()) return;
      start([row], { open: true, fold: false, from, beforeKey: null });
      changed();
    },
    closingAfter: (key: string): readonly ClosingRows[] => {
      version();
      return (closing.get(key) ?? []).map((region) => ({
        key: region.rows[0].key,
        rows: drawn(region),
        style: () => heightFrameStyle(region.motion.frame()),
      }));
    },
    withheld: (key: string): boolean => {
      version();
      const region = regions.get(key);
      return region !== undefined && region.fold && !drawn(region).some((row) => row.key === key);
    },
    styleOf: (key: string) => {
      version();
      const region = regions.get(key);
      const frame = region?.motion.frame();
      if (!region || !frame) return undefined;
      if (region.rows.length === 1) return heightFrameStyle(frame);
      let offset = 0;
      for (const row of region.rows) {
        if (row.key === key) break;
        const height = heights.get(row.key);
        if (height === undefined) return CLIPPED;
        offset += height;
      }
      const left = frame.height - offset;
      if (left <= 0) return CLIPPED;
      const height = heights.get(key);
      if (height === undefined) return CLIPPED;
      if (left - frame.feather >= height) return undefined;
      const style = heightFrameStyle({ height: left, feather: frame.feather });
      return { ...style, height: Math.min(left, height) };
    },
  };
}

export type RowMotions = ReturnType<typeof createRowMotions>;
