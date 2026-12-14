import { cleanup, createAnimatedValue, reduceMotion, signal, untracked, View } from "nsh";
import type { JSX, ViewRef } from "nsh";

import { ROW_DISCLOSURE_MS } from "@/lib/motion/rowDisclosure";

type Phase = "opening" | "closing";
type Transition<Row> = { id: number; path: string; phase: Phase; rows: readonly Row[] };

export type FileTreeDisclosureSegment<Row> =
  | { kind: "row"; row: Row }
  | { kind: "block"; id: number; phase: Phase; rows: readonly Row[] };

// React waits this long for an opened folder's listing before it gives up on the motion.
const PENDING_LIMIT_MS = 1500;

const isInside = (path: string | null, folder: string) => path !== null && path.startsWith(`${folder}/`);

/**
 * A folder's rows clip open and closed while the rows after them slide, as React's
 * useFileTreeDisclosure does. The tree renders `segments(rows)`: plain rows, and one block
 * around the folder's children while they move. A closing block keeps the children the tree
 * no longer lists until the clip ends; `pathOf` gives a row's path, or an error row's folder.
 */
export function createFileTreeDisclosure<Row>(options: { pathOf: (row: Row) => string | null; onSettled?: () => void }) {
  const transition = signal<Transition<Row> | null>(null);
  let lastRows: readonly Row[] = [];
  let nextId = 1;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const settle = (id?: number) => {
    const current = untracked(transition);
    if (!current || (id !== undefined && current.id !== id)) return;
    clearTimeout(timer);
    transition.set(null);
    options.onSettled?.();
  };
  cleanup(() => clearTimeout(timer));

  const begin = (next: Transition<Row>) => {
    clearTimeout(timer);
    transition.set(next);
    timer = setTimeout(() => settle(next.id), PENDING_LIMIT_MS);
  };

  const toggle = (path: string, expanded: boolean, commit: () => void) => {
    settle();
    if (untracked(reduceMotion)) {
      commit();
      options.onSettled?.();
      return;
    }
    if (expanded) {
      const children = lastRows.filter((row) => isInside(options.pathOf(row), path));
      if (children.length === 0) {
        commit();
        options.onSettled?.();
        return;
      }
      begin({ id: nextId++, path, phase: "closing", rows: children });
    } else {
      begin({ id: nextId++, path, phase: "opening", rows: [] });
    }
    commit();
  };

  const segments = (rows: readonly Row[]): FileTreeDisclosureSegment<Row>[] => {
    lastRows = rows;
    const plain = () => rows.map((row) => ({ kind: "row" as const, row }));
    const current = transition();
    if (!current) return plain();
    const header = rows.findIndex((row) => options.pathOf(row) === current.path);
    if (header < 0) return plain();
    let end = header + 1;
    while (end < rows.length && isInside(options.pathOf(rows[end]), current.path)) end += 1;
    const listed = rows.slice(header + 1, end);
    // Opening waits for the listing; closing waits until the tree has dropped the children.
    if (current.phase === "opening" ? listed.length === 0 : listed.length > 0) return plain();
    const block = { kind: "block" as const, id: current.id, phase: current.phase, rows: current.phase === "opening" ? listed : current.rows };
    return [...plain().slice(0, header + 1), block, ...plain().slice(end)];
  };

  return { toggle, segments, settled: (id: number) => settle(id) };
}

/** The clip around a moving folder block. Its height change animates natively with the rows it pushes. */
export function FileTreeDisclosureBlock(props: { phase: Phase; onSettled: () => void; children: JSX.Element }) {
  const opening = props.phase === "opening";
  const collapsed = signal(opening);
  const opacity = createAnimatedValue(opening ? 0 : 1);
  let view: ViewRef | undefined;
  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    view?.animateLayout({ type: "easeOut", duration: ROW_DISCLOSURE_MS });
    collapsed.set(!opening);
    void opacity.timing(opening ? 1 : 0, { duration: ROW_DISCLOSURE_MS, easing: "easeOut" }).then(() => props.onSettled());
  };
  return (
    <View
      ref={(ref: ViewRef) => (view = ref)}
      accessibilityElementsHidden={!opening}
      class="overflow-hidden"
      style={collapsed() ? { height: 0, opacity } : { opacity }}
      onLayout={start}
    >
      {props.children}
    </View>
  );
}
