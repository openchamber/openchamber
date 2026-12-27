import { keyboardFrame, safeAreaInsets } from "nsh";

import type { Handler, PageElement, PageEvent, PageNode, PageRect, Value } from "./dom";
import { keepRow } from "./components/list";
import { fieldsOf, isNumber, isReader, isRecord, isRef, owns } from "./guards";
import { inset, overlap, originOf, place, type Inset, type Placed, type Placing } from "./position";
import { adopt } from "./walk";
import type { PieceKit } from "./piece";
import { elementOf } from "./view-ref";

const EDGE = 8;
const ROOT_VIEW = ".pg-modal, .nsh-modal, .nsh-root";
const TOP_LAYER = "nsh-top-layer";
const LINES = ["start", "center", "end"] as const;
const SIDES = ["top", "bottom", "left", "right"] as const;
const ROOMS = ["flip", "shift", "none"] as const;

export type LayerOptions = {
  anchor?: Value | (() => PageRect);
  trigger?: PageElement;
  placement?: Value;
  align?: Value;
  offset?: Value;
  alignOffset?: Value;
  anchorInset?: Value;
  margin?: Value;
  collisionPadding?: Value;
  collisionBoundary?: Value;
  collisionSide?: Value;
  collisionAlign?: "flip";
  onPressOutside?: Handler;
  onPosition?: Handler;
  onBackdropPress?: () => void;
  onPlaced?: () => void;
};

export type Layer = {
  readonly root: PageElement;
  readonly box: PageElement;
  set(options: LayerOptions): void;
  update(): void;
  leave(leaving: boolean): void;
  raise(top: boolean): void;
  close(): void;
};

export type LayerRequest = { from: PageNode; options: LayerOptions };

export type Overlays = { open(request: LayerRequest): Layer };

type Shown = Layer & { from: PageNode; host: PageElement | null; backdrop: PageElement | null; options: LayerOptions; leaving: boolean };


const known = <T extends string>(value: Value | undefined, names: readonly T[]): T | undefined => names.find((name) => name === value);
const numberOr = (value: Value | undefined, otherwise: number) => isNumber(value) ? value : otherwise;

function placingOf(options: LayerOptions): Placing {
  return {
    placement: known(options.placement, SIDES),
    align: known(options.align, LINES),
    offset: numberOr(options.offset, 0),
    alignOffset: numberOr(options.alignOffset, 0),
    anchorInset: isNumber(options.anchorInset) ? options.anchorInset : undefined,
    collisionSide: known(options.collisionSide, ROOMS),
    collisionAlign: options.collisionAlign,
  };
}

function edgesOf({ collisionPadding, margin }: LayerOptions): Inset {
  if (isRecord(collisionPadding)) {
    const { top, right, bottom, left } = fieldsOf(collisionPadding);
    return { top: numberOr(top, 0), right: numberOr(right, 0), bottom: numberOr(bottom, 0), left: numberOr(left, 0) };
  }
  const every = numberOr(collisionPadding, numberOr(margin, EDGE));
  return { top: every, right: every, bottom: every, left: every };
}

export function createOverlays({ seam, make, root: makeRoot, run }: PieceKit): Overlays {
  const { reactive } = seam;
  const window = seam.root.ownerDocument.defaultView;
  const shown: Shown[] = [];

  const elementBehind = (value: LayerOptions["anchor"]): PageElement | null => {
    if (owns(value)) return value;
    if (isRef(value)) return elementOf(value) ?? seam.engine.viewOf(value) ?? null;
    return null;
  };
  const rectOf = (value: LayerOptions["anchor"], frame: PageRect): PageRect | null => {
    const element = elementBehind(value);
    if (element) return element.isConnected ? element.getBoundingClientRect() : null;
    if (isReader(value)) return rectOf(value(), frame);
    const { x, y, origin, size, left, top, width, height } = fieldsOf(value);
    if (isNumber(left) && isNumber(top)) return { left, top, width: numberOr(width, 0), height: numberOr(height, 0) };
    if (isNumber(x) && isNumber(y)) return { left: frame.left + x, top: frame.top + y, width: 0, height: 0 };
    if (!isRecord(origin)) return null;
    const at = fieldsOf(origin);
    const extent = fieldsOf(size);
    return { left: frame.left + numberOr(at.x, 0), top: frame.top + numberOr(at.y, 0), width: numberOr(extent.width, 0), height: numberOr(extent.height, 0) };
  };

  const layerAround = (node: PageNode) => {
    const around = node.parentNode?.closest(".pg-layer");
    return shown.find(({ root }) => root === around);
  };
  const isInside = (layer: Shown, target: PageElement) => {
    const { root, host, options } = layer;
    if ([root, elementBehind(options.anchor), options.trigger].some((part) => part?.contains(target))) return true;
    const pressedLayer = shown.find(({ root: other, backdrop }) => other.contains(target) || backdrop === target);
    for (let at = pressedLayer; at; at = layerAround(at.from)) if (at === layer) return true;
    for (let next = root.nextElementSibling; next; next = next.nextElementSibling) {
      if (next.contains(target)) return host !== null && !next.classList.contains("pg-layer") && !next.classList.contains(TOP_LAYER);
    }
    return false;
  };
  const pressed = (event: PageEvent) => {
    if (event.button === 1) return;
    const frame = seam.root.getBoundingClientRect();
    const pagePosition = { x: event.clientX - frame.left, y: event.clientY - frame.top };
    for (const layer of [...shown]) {
      const { onPressOutside } = layer.options;
      if (!onPressOutside || layer.leaving || isInside(layer, event.target)) continue;
      run(layer.box, onPressOutside, { pagePosition });
    }
  };
  const moved = () => { for (const layer of shown) layer.update(); };
  const listen = (on: boolean) => {
    if (on) {
      seam.root.addEventListener("pointerdown", pressed, { capture: true, passive: true });
      seam.root.addEventListener("scroll", moved, { capture: true, passive: true });
    } else {
      seam.root.removeEventListener("pointerdown", pressed, { capture: true });
      seam.root.removeEventListener("scroll", moved, { capture: true });
    }
  };

  const open = ({ from, options }: LayerRequest): Layer => {
    const root = makeRoot();
    const box = make("view", "div", "pg-box");
    root.classList.add("pg-layer");
    root.appendChild(box);
    let gone = false;
    let releaseRow = () => {};
    let top = false;
    let waiting = false;
    let told = "";
    let watched: PageElement | null = null;
    let sight: { disconnect(): void } | null = null;
    const insets = safeAreaInsets();

    const areaOf = (frame: PageRect): PageRect => {
      const safe = insets();
      const keyboard = layer.host === seam.root ? keyboardFrame().height : 0;
      const area = inset(frame, { top: safe.top, right: safe.right, bottom: Math.max(safe.bottom, keyboard), left: safe.left });
      const boundary = layer.options.collisionBoundary ? rectOf(layer.options.collisionBoundary, frame) : null;
      return inset(boundary ? overlap(area, boundary) : area, edgesOf(layer.options));
    };
    const tell = (placed: Placed, frame: PageRect, size: { width: number; height: number }) => {
      const { onPosition } = layer.options;
      if (!onPosition) return false;
      const payload = {
        placement: placed.placement,
        bounds: { origin: { x: placed.left - frame.left, y: placed.top - frame.top }, size },
        available: placed.available,
      };
      const next = JSON.stringify(payload);
      if (next === told) return false;
      told = next;
      run(box, onPosition, payload);
      return true;
    };
    const sizeOf = () => {
      const { width, height } = window.getComputedStyle(box);
      return { width: Number.parseFloat(width) || 0, height: Number.parseFloat(height) || 0 };
    };
    const grow = ({ placement, align }: Placed, asked: Placing, rtl: boolean) => {
      if (!asked.collisionAlign) return;
      const moved = placement !== asked.placement || align !== asked.align;
      box.style.transformOrigin = moved ? originOf(placement, align, rtl) : "";
    };
    const show = ({ left, top: down }: Placed, frame: PageRect) => {
      const ratio = window.devicePixelRatio;
      root.style.left = `${Math.round((left - frame.left) * ratio) / ratio}px`;
      root.style.top = `${Math.round((down - frame.top) * ratio) / ratio}px`;
    };
    const watch = () => {
      const target = elementBehind(layer.options.anchor);
      if (target === watched) return;
      if (watched) sizes.unobserve(watched);
      sight?.disconnect();
      watched = target;
      if (!target) return;
      sizes.observe(target);
      sight = followMoves(window, target, layer.update);
    };
    const cover = () => {
      const wanted = Boolean(layer.options.onBackdropPress) && !layer.leaving && !gone;
      if (!wanted) {
        layer.backdrop?.remove();
        layer.backdrop = null;
      } else if (!layer.backdrop && layer.host) {
        const backdrop = seam.root.ownerDocument.createElement("div");
        backdrop.className = "pg-backdrop";
        backdrop.addEventListener("click", () => reactive.runWithOwner(box.$page!.owner, () => reactive.batch(() => layer.options.onBackdropPress?.())));
        layer.host.insertBefore(backdrop, root);
        layer.backdrop = backdrop;
      }
    };
    const placeNow = () => {
      if (gone || !root.isConnected || !layer.host) return;
      cover();
      const frame = layer.host.getBoundingClientRect();
      const anchor = rectOf(layer.options.anchor, frame);
      watch();
      root.classList.toggle("pg-at", anchor !== null);
      if (anchor) {
        const area = areaOf(frame);
        const placing = placingOf(layer.options);
        const rtl = window.getComputedStyle(root).direction === "rtl";
        const size = sizeOf();
        let placed = place(anchor, size, area, placing, rtl);
        show(placed, frame);
        if (tell(placed, frame, size)) {
          const fitted = sizeOf();
          placed = place(anchor, fitted, area, { ...placing, placement: placed.placement }, rtl);
          show(placed, frame);
          tell(placed, frame, fitted);
        }
        grow(placed, placing, rtl);
      } else root.style.left = root.style.top = "";
      const { onPlaced } = layer.options;
      layer.options.onPlaced = undefined;
      onPlaced?.();
    };
    const sizes = new window.ResizeObserver(() => reactive.batch(placeNow));

    const layer: Shown = {
      root, box, from, options, host: null, backdrop: null, leaving: false,
      set(next) {
        layer.options = next;
        layer.update();
      },
      update() {
        if (waiting || gone) return;
        waiting = true;
        queueMicrotask(() => {
          waiting = false;
          if (!gone) reactive.runWithOwner(box.$page!.owner, () => reactive.untracked(() => reactive.batch(placeNow)));
        });
      },
      leave(leaving) {
        layer.leaving = leaving;
        if (leaving) root.setAttribute("inert", "");
        else root.removeAttribute("inert");
        cover();
      },
      raise(next) {
        top = next;
        root.classList.toggle(TOP_LAYER, top);
        Reflect.set(root, "_topLayer", top);
      },
      close() {
        if (gone) return;
        gone = true;
        releaseRow();
        cover();
        sizes.disconnect();
        sight?.disconnect();
        root.remove();
        const at = shown.indexOf(layer);
        if (at >= 0) shown.splice(at, 1);
        if (at >= 0 && shown.length === 0) listen(false);
      },
    };
    const attach = () => {
      if (gone) return;
      const parent = from.isConnected ? from.parentNode : null;
      if (!parent) {
        requestAnimationFrame(attach);
        return;
      }
      const { direction } = window.getComputedStyle(parent);
      const host = top ? seam.root : parent.closest(ROOT_VIEW) ?? seam.root;
      if (root.getAttribute("dir") !== direction) root.setAttribute("dir", direction);
      adopt(root, parent);
      releaseRow = keepRow(parent);
      host.appendChild(root);
      layer.host = host;
      if (shown.push(layer) === 1) listen(true);
      sizes.observe(box);
      sizes.observe(host);
      reactive.runWithOwner(box.$page!.owner, () => reactive.untracked(() => reactive.batch(placeNow)));
    };
    queueMicrotask(attach);
    reactive.renderEffect(() => {
      insets();
      keyboardFrame();
      layer.update();
    });
    reactive.cleanup(layer.close);
    return layer;
  };
  return { open };
}

type Watcher = PageElement["ownerDocument"]["defaultView"];

function followMoves(window: Watcher, target: PageElement, moved: () => void) {
  let observer: { disconnect(): void } | null = null;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const watch = (threshold: number) => {
    observer?.disconnect();
    const { left, top, width, height } = target.getBoundingClientRect();
    if (!width || !height) return;
    const { clientWidth, clientHeight } = window.document.documentElement;
    const margins = [top, clientWidth - left - width, clientHeight - top - height, left];
    let first = true;
    const seen = new window.IntersectionObserver((entries) => {
      const ratio = entries[0]!.intersectionRatio;
      const now = target.getBoundingClientRect();
      if (now.left !== left || now.top !== top) {
        moved();
        watch(1);
      } else if (ratio !== threshold && first) {
        if (ratio > 0) watch(ratio);
        else retry = setTimeout(() => watch(1e-7), 1000);
      } else if (ratio !== threshold) watch(1);
      first = false;
    }, { rootMargin: margins.map((margin) => `${-Math.floor(margin)}px`).join(" "), threshold });
    observer = seen;
    seen.observe(target);
  };
  watch(1);
  return {
    disconnect() {
      clearTimeout(retry);
      observer?.disconnect();
    },
  };
}
