import { rowOf } from "./components/list";
import type { PageElement, PageNode, PageSelection } from "./dom";
import type { Handlers } from "./handlers";
import { partAround, pathOf } from "./walk";

const selectionOf = (element: PageElement) => element.ownerDocument.defaultView.getSelection();
const elementAt = (node: PageNode | null): PageElement | null => node && ("$page" in node || !node.parentNode ? null : node.parentNode);

export function clearSelection(element: PageElement): void {
  const selection = selectionOf(element);
  if (selection?.rangeCount && selection.getRangeAt(0).intersectsNode(element)) selection.removeAllRanges();
}

export function hasSelection(element: PageElement): boolean {
  const selection = selectionOf(element);
  return !!selection?.rangeCount && !selection.isCollapsed && (element.contains(selection.anchorNode) || element.contains(selection.focusNode));
}

export function selectAll(element: PageElement): void {
  let area = element;
  for (let around: PageElement | null = element; around; around = around.parentNode) if (around.$page?.selectable) area = around;
  selectionOf(element)?.selectAllChildren(area);
}

export function createSelection(page: Handlers) {
  const { root } = page;
  let area: PageElement | null = null;
  let told = "";
  let dragging = false;
  const areaOf = (selection: PageSelection | null) => {
    const node = selection?.rangeCount && !selection.isCollapsed ? selection.anchorNode : null;
    if (!node || !root.contains(node)) return null;
    const start = "$page" in node ? [...root.querySelectorAll(".pg-sel")].find((element) => element === node) ?? elementAt(node) : node.parentNode;
    if (!start || partAround(start)) return null;
    return pathOf(start, root).findLast((element) => element.$page!.selectable && page.hears(element, "onSelectionChange")) ?? null;
  };
  const report = () => {
    const selection = root.ownerDocument.defaultView.getSelection();
    const next = areaOf(selection);
    if (area && area !== next && told) {
      told = "";
      if (area.isConnected) page.call(area, "onSelectionChange", { text: "", start: 0, dragging: false });
    }
    area = next;
    if (!area || !selection) return;
    const text = selection.toString();
    const range = selection.getRangeAt(0);
    const box = range.getBoundingClientRect();
    const key = [text, box.left, box.top, box.width, box.height, dragging].join();
    if (key === told) return;
    told = key;
    const own = area.getBoundingClientRect();
    const [x, y] = page.input.point({ clientX: box.left, clientY: box.top, target: area });
    const before = range.cloneRange();
    before.selectNodeContents(area);
    before.setEnd(range.startContainer, range.startOffset);
    const size = { width: box.width, height: box.height };
    page.call(area, "onSelectionChange", {
      text, start: before.toString().length, dragging,
      anchor: selection.anchorNode && rowOf(selection.anchorNode), focus: selection.focusNode && rowOf(selection.focusNode),
      bounds: { origin: { x: box.left - own.left, y: box.top - own.top }, size }, pageBounds: { origin: { x, y }, size },
    });
  };
  root.ownerDocument.addEventListener("selectionchange", report);
  return {
    press(on: boolean) {
      if (dragging === on) return;
      dragging = on;
      if (!on && area) report();
    },
    selects(target: PageElement): boolean {
      const element = partAround(target) ? undefined : pathOf(target, root)[0];
      if (!element) return false;
      const { userSelect } = root.ownerDocument.defaultView.getComputedStyle(element);
      return (element.$page!.tag === "text" || pathOf(element, root).some(({ $page }) => $page!.selectable)) && userSelect !== "none";
    },
  };
}
