import type { PageElement } from "../dom";
import { beforeMeasure } from "../measure";
import { attribute } from "../props";
import type { followBlocks, Place } from "./blocks";
import { fillColumns, fitColumns, headingWidth } from "./columns";
import { blocksText, inlineText, liveCustom, liveTable, type Block, type BlockOf, type Cell } from "./document";
import { whenFormulasDrawn } from "./formula";
import { dropPieces, followInlines, onlyImages, type Pieces } from "./inline";
import { createTableMemory, type TableMemory } from "./table-memory";
import { dropAll, read, type Drawn, type MarkdownView } from "./view";

type Table = BlockOf<"table">;
type DrawnCell = Drawn<Cell>;
type FollowBlocks = typeof followBlocks;
type Row = { element: PageElement; cells: DrawnCell[] };

const spanOf = (cell: Cell): number => Math.max(1, cell.colspan ?? 1);
const columnsOf = (table: Table): number => Math.max(table.align?.length ?? 0, ...[table.head, ...table.rows ?? []].map((row) => row.reduce((sum, cell) => sum + spanOf(cell), 0)));

export type TableMeasures = { add(table: MeasuredTable): void; remove(table: MeasuredTable): void; wait(attach: () => void): void; attached(attach: () => void): void; memory: TableMemory };
type MeasuredTable = { frame: PageElement; name(): (() => void) | undefined; measure(width: number): boolean; fit(): void };

export function createTableMeasures(view: Pick<MarkdownView, "seam">): TableMeasures {
  const window = view.seam.root.ownerDocument.defaultView;
  const tables = new Map<PageElement, Set<MeasuredTable>>();
  const widths = new Map<PageElement, number>();
  const waiting = new Set<() => void>();
  const fresh = new Set<PageElement>();
  const memory = createTableMemory();
  view.seam.root.ownerDocument.fonts.addEventListener("loadingdone", memory.fontsLoaded);
  const measure = (frames: readonly PageElement[]) => {
    const changed: MeasuredTable[] = [];
    const recalls: (() => void)[] = [];
    for (const target of frames) for (const table of tables.get(target) ?? []) {
      const recall = table.name();
      if (recall) recalls.push(recall);
    }
    for (const recall of recalls) recall();
    for (const target of frames) {
      const { paddingInlineStart, paddingInlineEnd } = window.getComputedStyle(target);
      const width = target.clientWidth - (Number.parseFloat(paddingInlineStart) || 0) - (Number.parseFloat(paddingInlineEnd) || 0);
      if (!(width > 0) || (widths.get(target) === width && !fresh.has(target))) continue;
      widths.set(target, width);
      fresh.delete(target);
      for (const table of tables.get(target) ?? []) {
        if (table.measure(width)) changed.push(table);
      }
    }
    for (const table of changed) table.fit();
  };
  const observer = new window.ResizeObserver((entries) => { measure(entries.map(({ target }) => target)); });
  beforeMeasure(() => {
    for (const attach of waiting) attach();
    waiting.clear();
    measure([...fresh].filter((frame) => frame.isConnected));
  });
  return {
    memory,
    add(table) {
      const own = tables.get(table.frame) ?? new Set();
      if (!own.size) observer.observe(table.frame);
      tables.set(table.frame, own.add(table));
      fresh.add(table.frame);
    },
    remove(table) {
      const own = tables.get(table.frame);
      if (!own?.delete(table) || own.size) return;
      tables.delete(table.frame);
      widths.delete(table.frame);
      fresh.delete(table.frame);
      observer.unobserve(table.frame);
    },
    wait: (attach) => void waiting.add(attach),
    attached: (attach) => void waiting.delete(attach),
  };
}

function drawCell(view: MarkdownView, first: Cell, head: boolean, column: number, columns: number, align: string, place: Place, follow: FollowBlocks): DrawnCell {
  const span = spanOf(first);
  const element = view.make(head ? "th" : "td", "", "tableCell",
    ...(head ? ["tableHeaderCell"] as const : []), ...(column === 0 ? ["tableFirstCell"] as const : []), ...(column + span >= columns ? ["tableLastCell"] as const : []));
  if (span > 1) element.setAttribute("colspan", String(span));
  element.setAttribute("data-align", align);
  const { custom } = view.options;
  const [only] = first.content;
  if (view.options.table.blockCells() && first.content.length === 1 && only?.type === "custom" && custom) {
    const node = view.seam.reactive.signal(only);
    const shown = liveCustom(node);
    const slot = view.slot("div", "md-cu", () => custom(shown));
    element.appendChild(slot.element);
    return {
      element, drop: slot.drop,
      change(next) {
        const [now] = next.content;
        if (spanOf(next) !== span || next.content.length !== 1 || now?.type !== "custom" || now.name !== only.name) return false;
        node.set(now);
        return true;
      },
    };
  }
  const pieces: Pieces = [];
  const drawn: Drawn<Block>[] = [];
  const within = head ? ["tableHeaderStrong"] as const : [];
  const below = Boolean(first.children?.length);
  const led = first.content.length > 0;
  const line = below && led ? view.make("span", "md-ct") : element;
  if (line !== element) element.appendChild(line);
  const show = (cell: Cell) => {
    if (led || !below) followInlines(view, line, pieces, cell.content, within);
    line.classList.toggle("md-im", onlyImages(cell.content));
    if (cell.children?.length) follow(view, element, drawn, cell.children, { ...place, within, inQuote: false, inBlock: true }, 0, led ? 1 : 0);
  };
  show(first);
  return {
    element,
    drop() {
      dropPieces(pieces);
      dropAll(drawn);
    },
    change(next) {
      if (spanOf(next) !== span || Boolean(next.children?.length) !== below || (below && next.content.length > 0 !== led) || (view.options.table.blockCells() && next.content.length === 1 && next.content[0]?.type === "custom")) return false;
      show(next);
      return true;
    },
  };
}

export function drawTable(view: MarkdownView, first: Table, place: Place, follow: FollowBlocks): Drawn<Block> {
  const { table: options } = view.options;
  const document = view.seam.root.ownerDocument;
  const { reactive } = view.seam;
  const columns = columnsOf(first);
  const headed = first.head.length > 0;
  const aligns = JSON.stringify(first.align ?? []);
  const block = reactive.signal(first);
  const shownTable = liveTable(block);
  const element = view.make("div", "md-tw", "table");
  const slots: { drop(): void }[] = [];
  const expandable = reactive.signal(false);
  const { actions, expansion } = options;
  const canGrow = expansion && !place.inQuote && !place.key.includes(".") ? expansion : undefined;
  if (actions || canGrow) {
    const row = view.make("div", "md-ta");
    if (canGrow) {
      const toggle = view.slot("div", "md-cas", () => expandable()
        ? canGrow.button(() => canGrow.expanded(place.key), () => canGrow.toggle(place.key, !canGrow.expanded(place.key)))
        : null);
      slots.push(toggle);
      row.appendChild(toggle.element);
    }
    if (actions) {
      const own = view.slot("div", "md-tac", () => actions(shownTable));
      slots.push(own);
      row.appendChild(own.element);
    }
    element.appendChild(row);
  }
  const scroll = view.make("div", "md-ts", "tableScroll", "tableGrid");
  const grid = document.createElement("table");
  const widths = document.createElement("colgroup");
  const head = view.make("thead", "", "tableRow", "tableHead");
  const body = document.createElement("tbody");
  if (headed) grid.appendChild(head);
  grid.appendChild(body);
  scroll.appendChild(grid);
  element.appendChild(scroll);

  const rows: Row[] = [];
  let name = "";
  const showRow = (parent: PageElement, at: number, cells: readonly Cell[], isHead: boolean) => {
    const row = rows[at] ?? { element: isHead ? document.createElement("tr") : view.make("tr", "", "tableRow"), cells: [] };
    if (!rows[at]) {
      parent.appendChild(row.element);
      rows[at] = row;
    }
    const placed: { cell: Cell; column: number }[] = [];
    let column = 0;
    for (const cell of cells) {
      if (column >= columns) break;
      placed.push({ cell, column });
      column += spanOf(cell);
    }
    for (; column < columns; column++) placed.push({ cell: { content: [] }, column });
    for (const gone of row.cells.splice(placed.length)) {
      gone.drop?.();
      gone.element.remove();
    }
    placed.forEach(({ cell, column: from }, i) => {
      const now = row.cells[i];
      if (now?.change(cell)) return;
      const made = drawCell(view, cell, isHead, from, columns, first.align?.[from] ?? "none", { ...place, key: `${place.key}.${at}.${from}` }, follow);
      row.element.insertBefore(made.element, now ? now.element : null);
      now?.drop?.();
      now?.element.remove();
      row.cells[i] = made;
    });
  };
  const show = (table: Table) => {
    name = "";
    const all = headed ? [table.head, ...table.rows ?? []] : table.rows ?? [];
    for (const gone of rows.splice(all.length)) {
      for (const cell of gone.cells) cell.drop?.();
      gone.element.remove();
    }
    all.forEach((cells, i) => showRow(headed && i === 0 ? head : body, i, cells, headed && i === 0));
    read(element, all.map((cells) => cells.map((cell: Cell) => inlineText(cell.content, true) + blocksText(cell.children ?? [])).join(" ")).join(" "));
  };
  show(first);

  let natural: number[] | undefined;
  let available = 0;
  let measuring = false;
  let recalled = false;
  let readWith = 0;
  let formulasWait = false;
  const nameNow = () => {
    const text = JSON.stringify([reactive.untracked(block), options.wrap(), options.headingScale()]);
    const cell = rows.at(-1)?.cells[0]?.element;
    if (!cell || /"type":"(?:image|custom)"/.test(text)) return "";
    const codes = [...grid.querySelectorAll("code")].map((code) => code.classList.contains("md-cl")).join();
    const { fontFamily, fontSize, fontWeight, paddingInlineStart, paddingInlineEnd } = document.defaultView.getComputedStyle(cell);
    return [text, codes, view.seam.token("font-mono"), fontFamily, fontSize, fontWeight, paddingInlineStart, paddingInlineEnd].join("\n");
  };
  const cellsOf = (row: Row) => row.cells.map((cell) => cell.element);
  const layout = (name: "pending" | "natural" | "fixed") => grid.setAttribute("data-layout", name);
  const readNatural = () => {
    readWith = view.tables.memory.fonts();
    const found: number[] = Array.from({ length: columns }, () => 0);
    const bodyRows = headed ? rows.slice(1) : rows;
    const see = (row: Row, measure: (cell: PageElement, index: number) => number) => {
      let column = 0;
      for (const [i, cell] of cellsOf(row).entries()) {
        const span = Number(row.cells[i]!.element.getAttribute("colspan") ?? 1);
        if (span === 1) found[column] = Math.max(found[column] ?? 0, measure(cell, i));
        column += span;
      }
    };
    const seeBody = () => { for (const row of bodyRows.length ? bodyRows : rows) see(row, (cell) => Math.ceil(cell.getBoundingClientRect().width)); };
    const [first] = rows;
    if (headed && bodyRows.length && first) {
      const holder = document.createElement("div");
      holder.className = "md-hold";
      const copies = cellsOf(first).map((cell) => (["max-content", "min-content"] as const).map((width) => {
        const copy = cell.cloneNode(true);
        copy.style.display = "block";
        copy.style.width = width;
        holder.appendChild(copy);
        return copy;
      }));
      scroll.appendChild(holder);
      seeBody();
      see(first, (_, index) => {
        const [full, word] = copies[index]!;
        return headingWidth(full!.getBoundingClientRect().width, word!.getBoundingClientRect().width);
      });
      holder.remove();
    } else seeBody();
    return found;
  };
  const wrap = () => reactive.untracked(options.wrap);
  const fit = () => {
    if (!natural) return;
    if (!formulasWait) view.tables.memory.remember(name, { natural, available }, readWith);
    const total = natural.reduce((sum, width) => sum + width, 0);
    const room = canGrow ? reactive.untracked(() => canGrow.width()) : 0;
    const grows = room > available + 48 && total > available + 1;
    if (reactive.untracked(expandable) !== grows) expandable.set(grows);
    const open = grows && canGrow !== undefined && reactive.untracked(() => canGrow.expanded(place.key));
    const shown = open ? room : available;
    const fitted = fitColumns(natural, shown, wrap());
    const final = options.fill() ? fillColumns(fitted, shown) : fitted;
    widths.replaceChildren(...final.map((width) => {
      const column = document.createElement("col");
      column.style.width = `${width}px`;
      return column;
    }));
    if (!widths.parentNode) grid.insertBefore(widths, grid.firstElementChild);
    grid.style.width = `${final.reduce((sum, width) => sum + width, 0)}px`;
    layout("fixed");
    const capped = final.map((width, i) => natural![i]! > width);
    for (const row of rows) row.cells.forEach((cell, i) => attribute(cell.element, "data-capped", capped[i] === true));
    element.style.width = grows ? `${available + 2}px` : "";
    scroll.style.width = open ? `${shown + 2}px` : "";
    const outset = (shown - available) / 2;
    scroll.style.transform = open ? `translateX(${element.getAttribute("dir") === "rtl" ? Math.max(0, outset - 2) : -outset}px)` : "";
  };
  const measured: MeasuredTable = {
    frame: element,
    name() {
      if (natural) return undefined;
      name = reactive.untracked(nameNow);
      const last = view.tables.memory.find(name);
      return last && (() => {
        ({ natural, available } = last);
        recalled = true;
        readWith = view.tables.memory.fonts();
        fit();
      });
    },
    measure(width) {
      const room = Math.max(0, width - 2);
      const settled = recalled && room === available;
      recalled = false;
      if (settled) return false;
      available = room;
      if (!natural) {
        layout("natural");
        natural = readNatural();
      }
      return true;
    },
    fit,
  };
  const start = (settled: boolean) => {
    if (settled === measuring) return;
    measuring = settled;
    if (!settled) {
      if (measured.frame !== element) view.tables.remove(measured);
      natural = undefined;
      widths.remove();
      grid.style.width = "";
      layout("pending");
      return;
    }
    layout("natural");
    requestFrame();
  };
  const requestFrame = () => {
    const frame = element.parentNode;
    if (frame) {
      measured.frame = frame;
      view.tables.add(measured);
      return;
    }
    const attach = () => {
      view.tables.attached(attach);
      if (measuring && element.parentNode && measured.frame === element) requestFrame();
    };
    view.tables.wait(attach);
    queueMicrotask(attach);
  };
  const measureAgain = () => {
    if (!measuring || !natural) return;
    layout("natural");
    widths.remove();
    grid.style.width = "";
    if (scroll.offsetWidth === 0) {
      natural = undefined;
      view.tables.remove(measured);
      view.tables.add(measured);
      return;
    }
    natural = readNatural();
    fit();
  };
  const followFormulas = () => {
    formulasWait ||= whenFormulasDrawn(grid, () => {
      formulasWait = false;
      measureAgain();
    });
  };
  followFormulas();
  layout("pending");
  const live = view.slot("span", "", () => {
    const settled = !view.options.streaming();
    const now = options.wrap();
    attribute(element, "data-wrap", now);
    if (canGrow) {
      canGrow.width();
      canGrow.expanded(place.key);
    }
    reactive.untracked(() => {
      start(settled);
      if (settled) fit();
    });
    return null;
  });
  slots.push(live);
  if (options.headingScale() !== 1) grid.style.setProperty("--md-scale", String(options.headingScale()));
  return {
    element,
    drop() {
      measuring = false;
      natural = undefined;
      view.tables.remove(measured);
      for (const slot of slots) slot.drop();
      for (const row of rows) for (const cell of row.cells) cell.drop?.();
    },
    change(next) {
      if (next.type !== "table" || columnsOf(next) !== columns || (next.head.length > 0) !== headed || JSON.stringify(next.align ?? []) !== aligns) return false;
      show(next);
      block.set(next);
      measureAgain();
      followFormulas();
      return true;
    },
  };
}
