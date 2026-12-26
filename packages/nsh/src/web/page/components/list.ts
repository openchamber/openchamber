import type { PageComponent } from "../components";
import type { PageElement, PageNode, Value } from "../dom";
import { fieldsOf, isHandler, isList, isNumber, isReader } from "../guards";
import { lacks } from "../lacks";
import type { InstalledLayer } from "../layer";
import { changesAbove, createWays, heightOf, scrollerAround, topIn } from "../list-place";
import { prepareMeasure } from "../measure";
import { createRows, viewable, type KeyOf, type RowSource } from "../list-rows";
import { setProp } from "../props";
import type { Scrolling } from "../scroll";
import type { PageProps, PageSeam } from "../seam";

type RowMaker = (item: () => Value, index: () => number) => Value;
type Cell = {
  node: PageElement;
  track: PageElement | undefined;
  body: PageElement;
  spacer: PageElement | undefined;
  index: { (): number; set(value: number): void };
  at: number;
  gone: boolean;
  sticky: boolean;
  holds: number;
  dispose(): void;
};
type Target = { offset: number } | { index: number; position: number; lead: number } | "end";
type Pin = { target: Target; smooth: boolean; at: number; sent: number };

const OWN = new Set([
  "children", "each", "ref", "keyExtractor", "estimatedItemSize", "viewport", "header", "footer", "empty", "separator",
  "initialScrollIndex", "initialScrollAtEnd", "onViewableItemsChange", "viewabilityConfig", "onLoadMore", "loadMoreThreshold",
  "onLoadMoreAtStart", "loadMoreAtStartThreshold", "maintainVisibleContentPosition", "alignment", "keptIndices", "contentStyle",
  "stickyHeaderIndices", "stickyHeaderOffset", "horizontal", "inverted", "numColumns", "fitWidth",
]);
const MISSING = ["separator", "horizontal", "inverted", "numColumns", "fitWidth"];
const OVERSCAN_ROWS = 8;
const SLACK = 2;
const MOST_ROUNDS = 12;
const MOST_RESENDS = 4;
const EMPTY: RowSource = { length: 0, at: () => undefined };

const isRowMaker = (value: Value): value is Value & RowMaker => isHandler(value);
const isKeyOf = (value: Value): value is Value & KeyOf => isHandler(value);
const isSource = (value: Value): value is Value & RowSource => isList(value) || isHandler(fieldsOf(value).at);

const cells = new WeakMap<PageNode, { cell: Cell; key(): string }>();
const cellAround = (node: PageNode) => {
  for (let at: PageNode | null = node; at; at = at.parentNode) {
    const found = cells.get(at);
    if (found) return found;
  }
  return undefined;
};

export function rowOf(node: PageNode): { key: string; index: number } | undefined {
  const found = cellAround(node);
  return found && { key: found.key(), index: found.cell.at };
}

export function keepRow(node: PageNode): () => void {
  const held = cellAround(node)?.cell;
  if (held) held.holds++;
  let kept = true;
  return () => {
    if (held && kept) held.holds--;
    kept = false;
  };
}

export type ListKit = Pick<InstalledLayer, "insert" | "ref" | "events"> & {
  seam: PageSeam;
  scrolling: Scrolling;
  element(tag: string): PageElement;
  spread(element: PageElement, props: PageProps, skip: ReadonlySet<string>): void;
};

export function createList({ seam, scrolling, element, insert, spread, ref, events }: ListKit): PageComponent {
  const { reactive } = seam;
  const window = seam.root.ownerDocument.defaultView;
  const ways = createWays(seam);

  return (props) => {
    const owner = reactive.getOwner();
    const inParent = reactive.untracked(() => props.viewport) === "parent";
    const view = element(inParent ? "view" : "scroll");
    const content = element("view");
    const body = element("view");
    const tail = element("view");
    content.className = content.$page!.base = "pg-l";
    body.className = "pg-lb";
    tail.className = "pg-ls";
    content.appendChild(body);
    view.appendChild(content);
    view.$page!.content = content;

    const rows = createRows<Cell>();
    const stickies = "stickyHeaderIndices" in props;
    let built: Cell[] = [];
    let source: RowSource | undefined;
    let scroller = inParent ? undefined : view;
    let pin: Pin | undefined;
    let lastTop = 0;
    let knownEnd = Number.NaN;
    let moved = false;
    let places: { cell: Cell; top: number }[] = [];
    let shift = 0;
    let unplaced = true;
    let busy = false;
    let again = false;
    let gone = false;
    let seen: readonly [number, number] = [-1, -1];
    let told: readonly [number, number] = [-1, -1];
    let telling: ReturnType<typeof setTimeout> | undefined;
    let askedAtEnd = -1;
    let askedAtStart = -1;
    let given = { sticky: new Set<number>(), order: [0], stickyTop: 0, kept: [0], follow: Number.NaN, estimate: 50 };

    const keyAt = (index: number): string => reactive.untracked(() => {
      const item = source!.at(index);
      const { key, id } = fieldsOf(item);
      return String(isKeyOf(props.keyExtractor) ? props.keyExtractor(item, index) : key ?? id ?? index);
    });
    const call = (name: string, payload: Value) => {
      const handler = reactive.untracked(() => props[name]);
      if (isHandler(handler)) events.run(view, handler, payload);
    };

    const items = reactive.computed((): RowSource => {
      const each = props.each;
      const next: RowSource = isSource(each) ? each : EMPTY;
      if (next === source) return next;
      const before = source;
      source = next;
      reactive.untracked(() => {
        const keyOf = props.keyExtractor;
        rows.follow(before, next, isKeyOf(keyOf) ? (item, index) => keyOf(item, index) : undefined);
        for (const cell of built) cell.gone = true;
        rows.each((cell, index) => {
          cell.gone = false;
          cell.at = index;
          cell.index.set(index);
        });
      });
      return next;
    });

    const sizes = new window.ResizeObserver((entries) => {
      for (const { target, borderBoxSize } of entries) {
        const cell = cells.get(target)?.cell;
        const size = borderBoxSize[0]?.blockSize ?? 0;
        if (!cell || cell.gone || rows.cell(cell.at) !== cell || (size === 0 && view.offsetWidth === 0)) continue;
        if (rows.measured(cell.at, size)) unplaced = true;
      }
      settle();
    });
    const wake = () => {
      sizes.unobserve(view);
      sizes.observe(view);
    };

    const build = (at: number): Cell => reactive.runWithOwner(owner, () => reactive.root((dispose) => {
      const index = reactive.signal(at);
      const node = element("view");
      let last: Value;
      const cell: Cell = { node, track: undefined, body: node, spacer: undefined, index, at, gone: false, sticky: false, holds: 0, dispose };
      const item = reactive.computed(() => {
        const from = items();
        const row = index();
        if (!cell.gone && row < from.length) last = from.at(row);
        return last;
      });
      node.className = "pg-lr";
      if (stickies) {
        cell.track = element("view");
        cell.body = element("view");
        cell.track.className = "pg-lt";
        cell.body.className = "pg-lh";
        cell.track.appendChild(cell.body);
        node.appendChild(cell.track);
      }
      cells.set(cell.body, { cell, key: () => keyAt(cell.at) });
      reactive.protect(() => {
        const make = props.children;
        if (isRowMaker(make)) insert(cell.body, reactive.untracked(() => make(item, index)));
      });
      return cell;
    }));
    const drop = (cell: Cell) => {
      sizes.unobserve(cell.body);
      cell.spacer?.remove();
      cell.node.remove();
      if (!cell.gone) rows.hold(cell.at, undefined);
      cell.gone = true;
      cell.dispose();
    };

    const arrange = () => {
      if (!unplaced) return;
      unplaced = false;
      let cursor = body.firstChild;
      let next = 0;
      const put = (node: PageElement) => {
        if (cursor && node === cursor.nextSibling) cursor = node;
        if (node === cursor) {
          cursor = node.nextSibling;
          return;
        }
        if (node.isConnected && body.moveBefore) body.moveBefore(node, cursor);
        else body.insertBefore(node, cursor);
      };
      const lift = (spacer: PageElement | undefined) => {
        if (cursor && cursor === spacer) cursor = spacer.nextSibling;
        spacer?.remove();
      };
      const space = (spacer: PageElement, to: number) => {
        const height = `${rows.top(to) - rows.top(next)}px`;
        if (spacer.style.height !== height) spacer.style.height = height;
        put(spacer);
      };
      built.sort((a, b) => a.at - b.at);
      for (const cell of built) {
        if (cell.at > next) {
          if (!cell.spacer) {
            cell.spacer = element("view");
            cell.spacer.className = "pg-ls";
          }
          space(cell.spacer, cell.at);
        } else lift(cell.spacer);
        put(cell.node);
        next = cell.at + 1;
      }
      if (next < rows.count) space(tail, rows.count);
      else lift(tail);
      stick();
    };
    const stick = () => {
      if (!stickies) return;
      const { sticky, order, stickyTop } = given;
      for (const cell of built) {
        const on = sticky.has(cell.at);
        const { node, track, body: inner } = cell;
        if (on !== cell.sticky) {
          cell.sticky = on;
          node.classList.toggle("pg-lk", on);
          if (!on) node.style.height = track!.style.height = "";
        }
        if (!on) continue;
        const following = order.find((index) => index > cell.at) ?? rows.count;
        const set = (target: PageElement, name: "height" | "top", value: string) => { if (target.style[name] !== value) target.style[name] = value; };
        set(node, "height", `${rows.sizeOf(cell.at)}px`);
        set(track!, "height", `${rows.top(following) - rows.top(cell.at)}px`);
        set(inner, "top", `${stickyTop}px`);
      }
    };

    const limit = () => Math.max(0, scroller!.scrollHeight - scroller!.clientHeight);
    const targetOf = (target: Target): number => {
      const height = scroller!.clientHeight;
      const end = limit();
      if (target === "end") return inParent ? Math.max(0, Math.min(end, topIn(view, scroller!) + view.offsetHeight - height)) : end;
      if (!("index" in target)) return Math.max(0, Math.min(end, (inParent ? topIn(view, scroller!) : 0) + target.offset));
      const index = Math.max(0, Math.min(target.index, rows.count - 1));
      const cell = rows.cell(index);
      const at = cell?.node.isConnected ? topIn(cell.node, scroller!) : topIn(body, scroller!) + rows.top(index);
      return Math.max(0, Math.min(end, at - target.position * (height - rows.sizeOf(index)) - target.lead));
    };
    const write = (top: number, smooth = false) => {
      if (smooth) return scroller!.scrollTo({ top, behavior: "smooth" });
      scroller!.scrollTop = top;
      lastTop = scroller!.scrollTop;
      places = rowsOnScreen();
    };
    const send = (next: Pin) => {
      next.at = targetOf(next.target);
      if (next.smooth && Math.abs(scroller!.scrollTop - next.at) <= SLACK) next.smooth = false;
      if (next.smooth) write(next.at, true);
    };

    const listen = (target: PageElement) => { for (const [name, heard] of heardHere) target.addEventListener(name, heard, { passive: true }); };
    const attach = (): boolean => {
      if (inParent && view.isConnected && !scroller?.contains(view)) {
        leave();
        scroller = scrollerAround(view);
        if (scroller) {
          listen(scroller);
          for (const around of changesAbove(view, scroller)) sizes.observe(around);
        }
      }
      return !gone && view.isConnected && !!scroller && scroller.clientHeight > 0 && view.offsetWidth > 0;
    };
    const leave = () => {
      if (!scroller) return;
      for (const [name, heard] of heardHere) scroller.removeEventListener(name, heard);
      if (inParent) {
        for (const around of changesAbove(view, scroller)) sizes.unobserve(around);
        sizes.observe(view);
      }
    };

    const fill = (): boolean => {
      const { count } = rows;
      if (count === 0) return false;
      const height = scroller!.clientHeight;
      const at = pin && !pin.smooth ? targetOf(pin.target) : scroller!.scrollTop;
      const start = at - topIn(body, scroller!);
      const over = Math.min(height, OVERSCAN_ROWS * given.estimate);
      const wanted = new Set<number>();
      const reaches = (from: number, to: number) => to >= 0 && from <= rows.total();
      const add = (index: number) => { if (index >= 0 && index < count) wanted.add(index); };
      if (reaches(start - over, start + height + over)) {
        const last = rows.at(start + height + over);
        for (let index = rows.at(start - over); index <= last; index++) wanted.add(index);
      }
      for (const index of given.kept) add(index);
      if (given.order.length) {
        const active = given.order.findLastIndex((index) => rows.top(index) <= start + given.stickyTop);
        for (const index of given.order.slice(Math.max(0, active - 1), active + 1)) add(index);
      }
      const [near, far] = [rows.at(start - 2 * over), rows.at(start + height + 2 * over)];
      const leaving: Cell[] = [];
      for (const cell of built) {
        if (cell.gone) leaving.push(cell);
        else if (cell.node.matches(":focus-within")) for (const index of [cell.at - 1, cell.at, cell.at + 1]) add(index);
      }
      for (const cell of built) {
        const stays = cell.gone || wanted.has(cell.at) || (cell.at >= near && cell.at <= far) || cell.holds > 0
          || scrolling.touches(cell.node) || ways.selects(cell.node);
        if (!stays) leaving.push(cell);
      }
      const fresh = [...wanted].filter((index) => !rows.cell(index)).sort((a, b) => a - b);
      if (!fresh.length && !leaving.length) return false;
      for (const cell of leaving) drop(cell);
      built = built.filter((cell) => !leaving.includes(cell));
      unplaced = true;
      const added = fresh.map((index) => {
        const cell = build(index);
        rows.hold(index, cell);
        built.push(cell);
        return cell;
      });
      arrange();
      prepareMeasure();
      for (const cell of added) sizes.observe(cell.body);
      for (const cell of added) if (rows.measured(cell.at, heightOf(cell.body))) unplaced = true;
      return true;
    };

    const rowsOnScreen = () => {
      const top = scroller!.scrollTop;
      const end = top + scroller!.clientHeight;
      const over = topIn(body, scroller!);
      const found: typeof places = [];
      for (const cell of built) {
        if (cell.gone || cell.sticky || !cell.node.isConnected) continue;
        const from = over + cell.node.offsetTop;
        if (from >= end) break;
        if (from >= top - SLACK || from + cell.node.offsetHeight > top + SLACK) found.push({ cell, top: from });
      }
      return found;
    };
    const keepPlace = (): void => {
      const top = scroller!.scrollTop;
      const scrolledBy = top - lastTop;
      const wasAtStart = lastTop < 1;
      lastTop = top;
      const held = places.find(({ cell }) => !cell.gone && cell.node.isConnected);
      const by = held ? topIn(held.cell.node, scroller!) - held.top : 0;
      const kept = Math.abs(by) < 0.5 || Math.abs(by - scrolledBy) < Math.abs(by) / 2
        || (wasAtStart && (inParent || !isHandler(reactive.untracked(() => props.onLoadMoreAtStart))));
      if (!kept && !scrolling.dragging(scroller!)) {
        write(top + by);
        if (pin?.smooth) pin.at = -Infinity;
        return;
      }
      if (!kept) {
        shift -= by;
        body.style.marginTop = `${shift}px`;
      }
      places = rowsOnScreen();
    };
    const settleShift = () => {
      if (!shift || scrolling.dragging(scroller!)) return;
      const by = shift;
      shift = 0;
      body.style.marginTop = "";
      write(scroller!.scrollTop - by);
    };

    const followEnd = (): boolean => {
      const end = limit();
      const was = knownEnd;
      knownEnd = end;
      if (inParent || pin || Number.isNaN(given.follow) || scrolling.dragging(scroller!)) return false;
      if (!(end > was) || was - lastTop > given.follow) return false;
      write(end);
      return true;
    };
    const followPin = (): boolean => {
      if (!pin) return false;
      const target = targetOf(pin.target);
      if (pin.smooth) {
        if (pin.at === -Infinity) send(pin);
        return false;
      }
      if (Math.abs(scroller!.scrollTop - target) < 1) return false;
      const before = scroller!.scrollTop;
      write(target);
      return lastTop !== before;
    };

    const report = () => {
      const { count } = rows;
      const height = scroller!.clientHeight;
      const top = scroller!.scrollTop;
      const start = top - topIn(body, scroller!);
      const rules = fieldsOf(reactive.untracked(() => props.viewabilityConfig));
      seen = viewable(rows, start, height, {
        area: isNumber(rules.viewAreaCoverageThreshold) ? rules.viewAreaCoverageThreshold : undefined,
        visible: isNumber(rules.itemVisibleThreshold) ? rules.itemVisibleThreshold : undefined,
      });
      if (seen[0] !== told[0] || seen[1] !== told[1]) {
        clearTimeout(telling);
        const wait = Number(rules.minimumViewTime ?? 0);
        if (wait > 0) telling = setTimeout(tell, wait);
        else tell();
      }
      const ahead = (name: string) => height * Number(reactive.untracked(() => props[name]) ?? 1);
      const listStart = inParent ? topIn(view, scroller!) : 0;
      const listEnd = inParent ? listStart + view.offsetHeight : scroller!.scrollHeight;
      if (top + height >= listEnd - ahead("loadMoreThreshold") && askedAtEnd !== count && count > 0) {
        askedAtEnd = count;
        call("onLoadMore", undefined);
      }
      if (top - listStart > ahead("loadMoreAtStartThreshold")) askedAtStart = -1;
      else if (moved && askedAtStart !== count && count > 0) {
        askedAtStart = count;
        call("onLoadMoreAtStart", undefined);
      }
    };
    const tell = () => {
      const [first, last] = seen;
      const [before, after] = told;
      if (gone || !source || (first === before && last === after)) return;
      told = seen;
      const { length } = source;
      const from = source;
      const token = (index: number, isViewable: boolean) => ({ item: from.at(index), key: keyAt(index), index, isViewable });
      const viewableItems = [];
      const changed = [];
      if (first >= 0) for (let i = first; i <= Math.min(last, length - 1); i++) {
        viewableItems.push(token(i, true));
        if (i < before || i > after) changed.push(token(i, true));
      }
      if (before >= 0) for (let i = before; i <= Math.min(after, length - 1); i++) if (i < first || i > last) changed.push(token(i, false));
      call("onViewableItemsChange", { viewableItems, changed });
    };

    const settle = () => {
      if (busy) {
        again = true;
        return;
      }
      if (!attach()) return;
      busy = true;
      try {
        settleNow();
      } finally {
        busy = false;
      }
      report();
    };
    const settleNow = () => {
      reactive.batch(() => reactive.untracked(() => {
        let rounds = MOST_ROUNDS;
        do {
          again = false;
          arrange();
          keepPlace();
          const filled = fill();
          arrange();
          keepPlace();
          const pinned = followPin();
          const followed = followEnd();
          if (filled || pinned || followed) again = true;
        } while (again && --rounds > 0);
        if (pin && !pin.smooth && rows.count > 0) pin = undefined;
        settleShift();
        lastTop = scroller!.scrollTop;
        places = rowsOnScreen();
      }));
    };
    const scrolled = () => {
      if (!scroller || busy || !attach()) return;
      const top = scroller.scrollTop;
      if (Math.abs(top - lastTop) > SLACK) moved = true;
      if (pin?.smooth && Math.abs(top - targetOf(pin.target)) <= SLACK) pin.smooth = false;
      lastTop = top;
      places = rowsOnScreen();
      settle();
    };

    const rested = () => {
      if (!pin?.smooth || !attach()) return;
      if (++pin.sent < MOST_RESENDS) send(pin);
      else pin.smooth = false;
      settle();
    };
    const takenOver = () => { if (pin?.smooth) pin = undefined; };

    const heardHere = [["scroll", scrolled], ["scrollend", rested], ["wheel", takenOver], ["touchstart", takenOver], ["pointerdown", takenOver], ["keydown", takenOver]] as const;

    const go = (target: Target, animated: Value) => {
      moved = true;
      places = [];
      pin = { target, smooth: ways.smooth(animated !== false), at: 0, sent: 0 };
      if (!attach()) {
        pin.smooth = false;
        return;
      }
      send(pin);
      settle();
    };
    Object.assign(ref(view), {
      scrollToIndex: (options: Value) => {
        const { index, viewPosition, viewOffset, animated } = fieldsOf(options);
        go({ index: Number(index), position: Number(viewPosition ?? 0), lead: Number(viewOffset ?? 0) }, animated);
      },
      scrollToOffset: (options: Value) => {
        const { offset, animated } = fieldsOf(options);
        go({ offset: Number(offset) }, animated);
      },
      scrollTo: (options: Value) => {
        const { y, animated } = fieldsOf(options);
        go({ offset: Number(y ?? 0) }, animated);
      },
      scrollToEnd: (options: Value) => { go("end", fieldsOf(options).animated); },
      measureScrollPosition: async () => {
        if (!attach() || rows.count === 0) return null;
        for (const cell of built) if (!cell.gone && cell.node.isConnected && rows.measured(cell.at, heightOf(cell.body))) unplaced = true;
        const start = scroller!.scrollTop - topIn(body, scroller!);
        const index = rows.at(start);
        const cell = rows.cell(index);
        const top = cell?.node.isConnected ? topIn(cell.node, body) : rows.top(index);
        return { index, offset: start - top };
      },
    });

    for (const name of MISSING) if (reactive.untracked(() => props[name])) lacks(`list ${name}`);
    spread(view, props, OWN);
    reactive.renderEffect(() => setProp(content, "style", props.contentStyle));
    reactive.renderEffect(() => {
      const follow = fieldsOf(props.maintainVisibleContentPosition).autoscrollToBottomThreshold;
      const bottom = props.alignment === "bottom";
      const numbers = (value: Value) => isList(value) ? value.filter(isNumber).sort((a, b) => a - b) : [];
      const order = numbers(props.stickyHeaderIndices);
      given = {
        sticky: new Set(order), order, stickyTop: Number(props.stickyHeaderOffset ?? 0), kept: numbers(props.keptIndices),
        follow: isNumber(follow) ? follow : bottom ? SLACK : Number.NaN, estimate: Number(props.estimatedItemSize ?? 50),
      };
      content.classList.toggle("pg-le", bottom);
      rows.guess(given.estimate);
      unplaced = true;
      wake();
    });
    const slot = (name: string, before: PageElement | null) => {
      if (!(name in props)) return;
      const host = element("view");
      content.insertBefore(host, before);
      const value = props[name];
      insert(host, isReader(value) && !seam.engine.isSignal(value) ? reactive.untracked(() => value()) : value);
    };
    slot("header", body);
    slot("footer", null);
    if ("empty" in props) {
      const none = element("view");
      content.insertBefore(none, body);
      const isEmpty = reactive.computed(() => items().length === 0);
      insert(none, () => {
        const value = isEmpty() ? props.empty : null;
        return isReader(value) && !seam.engine.isSignal(value) ? reactive.untracked(() => value()) : value;
      });
    }
    let count = 0;
    reactive.renderEffect(() => {
      items();
      reactive.untracked(() => {
        const left = built.filter((cell) => cell.gone);
        built = built.filter((cell) => !cell.gone);
        for (const cell of left) drop(cell);
        unplaced = true;
        arrange();
        if (left.length > 0 || rows.count !== count) queueMicrotask(settle);
        count = rows.count;
        wake();
      });
    });
    if (!inParent) listen(view);
    const unheard = scrolling.onRest(() => { if (shift) settle(); });
    reactive.untracked(() => {
      const { initialScrollIndex: index, initialScrollAtEnd: atEnd } = props;
      if (atEnd || props.alignment === "bottom") pin = { target: "end", smooth: false, at: 0, sent: 0 };
      else if (isNumber(index)) pin = { target: { index, position: 0, lead: 0 }, smooth: false, at: 0, sent: 0 };
      if (pin) moved = props.alignment !== "bottom";
      if (isHandler(props.ref)) props.ref(ref(view));
    });
    reactive.cleanup(() => {
      gone = true;
      clearTimeout(telling);
      unheard();
      leave();
      sizes.disconnect();
      for (const cell of built) cell.dispose();
      built = [];
    });
    return view;
  };
}
