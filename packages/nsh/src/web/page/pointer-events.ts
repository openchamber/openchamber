import type { PageElement, PageEvent, PageTransfer } from "./dom";
import { axesOf } from "./activation";
import type { Handlers } from "./handlers";
import type { createKeys } from "./keys";
import { buttonName, modifiersOf, mouseOf, positions } from "./payloads";
import { guestTakes } from "./pieces/hosts";
import { domPathOf, isField, pathOf } from "./walk";

const SAME_SCROLL_MS = 200;
const DROPS = ["onFileDrop", "onFileDragEnter", "onFileDragLeave"];
const DROP_LIMIT = 100;
const DROP_BYTES = 512 * 1024 * 1024;

export function createHover(page: Handlers) {
  const { root } = page;
  let over: PageElement[] = [];
  let moved: PageEvent | null = null;
  const go = (next: PageElement[], event: PageEvent) => {
    const left = over.filter((element) => !next.includes(element) && element.isConnected && page.hears(element, "onMouseLeave"));
    const entered = next.filter((element) => !over.includes(element) && page.hears(element, "onMouseEnter")).reverse();
    over = next;
    if (!left.length && !entered.length) return;
    page.batch(() => {
      for (const element of left) page.call(element, "onMouseLeave", mouseOf(page.input, element, event));
      for (const element of entered) page.call(element, "onMouseEnter", mouseOf(page.input, element, event));
    });
  };
  const flush = () => {
    const event = moved;
    moved = null;
    if (event) page.bubble(event.target, "onMouseMove", (element) => mouseOf(page.input, element, event));
  };
  const released = (event: PageEvent) => {
    const button = buttonName(event.button);
    if (button) page.bubble(event.target, "onMouseUp", (element) => mouseOf(page.input, element, event, button));
  };
  root.addEventListener("pointerover", (event) => { if (event.pointerType === "mouse") go(domPathOf(event.target, root), event); }, { passive: true });
  root.addEventListener("pointerout", (event) => { if (event.pointerType === "mouse" && !root.contains(event.relatedTarget)) go([], event); }, { passive: true });
  root.addEventListener("pointermove", (event) => {
    if (event.pointerType !== "mouse") return;
    if (event.button >= 0 && !(event.buttons & [1, 4, 2, 8, 16][event.button]!)) released(event);
    if (!moved) {
      if (!pathOf(event.target, root).some((element) => page.hears(element, "onMouseMove"))) return;
      requestAnimationFrame(flush);
    }
    moved = event;
  }, { passive: true });
  return { flush, released };
}

export function guardWheel(page: Handlers, element: PageElement): void {
  if (element.$page!.tag !== "scroll" && page.hears(element, "onWheel")) element.addEventListener("wheel", page.input.guardedWheel, { passive: false });
  else element.removeEventListener("wheel", page.input.guardedWheel);
}

export function createWheel(page: Handlers, scrollerOf: ReturnType<typeof createKeys>["scrollerOf"]) {
  let taker: { element: PageElement; time: number } | null = null;
  let scrolling = 0;
  return (event: PageEvent, guarded: boolean): boolean => {
    if (!guarded) taker = null;
    const path = pathOf(event.target, page.root);
    if (!path.length || guestTakes(event.target, "wheel")) return false;
    const scrollsInside = guestTakes(event.target, "scroll");
    const now = event.timeStamp;
    const sideways = Math.abs(event.deltaX) > Math.abs(event.deltaY) || (event.shiftKey && !event.deltaX);
    let listener = taker && now - taker.time < SAME_SCROLL_MS && taker.element.isConnected && page.hears(taker.element, "onWheel") ? taker.element : null;
    let takes = !!listener;
    if (!listener) {
      const at = path.findIndex((element) => page.hears(element, "onWheel"));
      listener = path[at] ?? null;
      takes = !!listener && !scrollsInside && !path.slice(0, at + 1).some(({ $page }) => $page!.tag === "scroll");
      if (listener && takes && !event.ctrlKey) takes = axesOf(listener.$page!.activation)[sideways ? "x" : "y"] && now - scrolling > SAME_SCROLL_MS;
    }
    taker = listener && takes ? { element: listener, time: now } : null;
    if (listener) {
      page.call(listener, "onWheel", {
        ...positions(page.input, listener, event), modifiers: modifiersOf(event),
        delta: { x: event.deltaX, y: event.deltaY }, deltaMode: event.deltaMode === 1 ? "lines" : "points",
      });
    }
    if (takes) {
      if (guarded) event.preventDefault();
      return true;
    }
    if (scrollsInside || event.ctrlKey || !(now - scrolling < SAME_SCROLL_MS || scrollerOf(event.target, sideways ? "x" : "y"))) return false;
    scrolling = now;
    return true;
  };
}

export function createContextMenu(page: Handlers) {
  return (event: PageEvent, keyboard: boolean): boolean | undefined => {
    if (guestTakes(event.target, "menu")) return undefined;
    const path = pathOf(event.target, page.root);
    for (const element of path) {
      if (page.hears(element, "onContextMenu")) {
        event.preventDefault();
        const asked = keyboard || event.button === -1;
        let at = { clientX: event.clientX, clientY: event.clientY };
        if (asked) {
          const box = path[0]!.getBoundingClientRect();
          const rtl = page.root.ownerDocument.defaultView.getComputedStyle(path[0]!).direction === "rtl";
          at = { clientX: rtl ? box.left + box.width : box.left, clientY: box.top + box.height };
        }
        page.call(element, "onContextMenu", { ...positions(page.input, element, at), modifiers: modifiersOf(event), pointerType: asked ? null : event.pointerType || "mouse" });
        return true;
      }
      if (isField(element) || element.$page!.selectable) return false;
    }
    return undefined;
  };
}

export function createFileDrop(page: Handlers) {
  let current: PageElement | null = null;
  let waiting: ReturnType<typeof setTimeout> | undefined;
  const has = (transfer: PageTransfer | null, type: string) => !!transfer && [...transfer.types].includes(type);
  const receiverOf = (event: PageEvent) => (has(event.dataTransfer, "Files") || has(event.dataTransfer, "text/uri-list")) && !guestTakes(event.target, "file")
    ? pathOf(event.target, page.root).find((element) => DROPS.some((name) => page.hears(element, name))) ?? null : null;
  const leave = () => {
    clearTimeout(waiting);
    const old = current;
    current = null;
    if (old && page.hears(old, "onFileDragLeave")) page.call(old, "onFileDragLeave", {});
  };
  const read = async (file: File, budget: { left: number }) => {
    const fits = file.size <= budget.left;
    if (fits) budget.left -= file.size;
    return { file: fits ? file : null, name: file.name, type: file.type, size: file.size, status: fits ? "read" : "tooLarge" };
  };
  return {
    fileOver(event: PageEvent): boolean {
      const element = receiverOf(event);
      clearTimeout(waiting);
      if (element !== current) {
        leave();
        current = element;
        const mimeTypes = [...event.dataTransfer!.items].filter(({ kind }) => kind === "file").map(({ type }) => type);
        if (element && page.hears(element, "onFileDragEnter")) page.call(element, "onFileDragEnter", { uris: [], mimeTypes, links: [] });
      }
      if (!element) return false;
      if (page.hears(element, "onFileDrop")) {
        event.preventDefault();
        event.dataTransfer!.dropEffect = "copy";
      }
      return true;
    },
    fileLeave({ relatedTarget }: PageEvent): void {
      if (!current || (relatedTarget && page.root.contains(relatedTarget))) return;
      clearTimeout(waiting);
      waiting = setTimeout(leave, 50);
    },
    fileDrop(event: PageEvent): boolean {
      const element = receiverOf(event);
      const entered = current;
      clearTimeout(waiting);
      current = null;
      if (entered && entered !== element && page.hears(entered, "onFileDragLeave")) page.call(entered, "onFileDragLeave", {});
      if (!element) return false;
      if (!page.hears(element, "onFileDrop")) return true;
      event.preventDefault();
      const transfer = event.dataTransfer!;
      const { pagePosition } = positions(page.input, element, event);
      const items = [...transfer.items].filter(({ kind }) => kind === "file");
      const mimeTypes = items.map(({ type }) => type);
      const links = items.length ? [] : transfer.getData("text/uri-list").split(/\r?\n/).map((line) => line.trim()).filter((line) => /^https?:/i.test(line));
      if (!items.length && !links.length) {
        if (page.hears(element, "onFileDragLeave")) page.call(element, "onFileDragLeave", {});
        return true;
      }
      const files = items.flatMap((item) => item.webkitGetAsEntry?.()?.isDirectory ? [] : item.getAsFile() ?? []).slice(0, DROP_LIMIT);
      const budget = { left: DROP_BYTES };
      void Promise.all(files.map((file) => read(file, budget))).then((dropped) => page.call(element, "onFileDrop", { uris: [], mimeTypes, pagePosition, links, files: dropped }));
      return true;
    },
  };
}
