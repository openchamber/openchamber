import type { Accessor } from "nsh";

import { defineCss } from "../base-css";
import { definePageComponent, type EngineComponent } from "../components";
import type { EngineNode, PageAnimationRun, PageElement, Value, Values } from "../dom";
import { definePageElement } from "../elements";
import { partLeft } from "../focus";
import { isNothing, isRef, isWords } from "../guards";
import { lacks } from "../lacks";
import { setClass } from "../props";
import { PageHost, pageRoots } from "../page-host";
import type { PagePiece } from "../piece";
import { type GuestInput, type PageProps, pageSeam } from "../seam";
import { sizeMoves } from "../size-moves";
import { collectStyle, setStyle } from "../style";
import { refersTo } from "../view-ref";
import { partAround } from "../walk";

defineCss(`
:where(.pg-h) :where(div:not(.pg-h .pg,.pg-h .pg *)){display:revert;flex-direction:revert;position:revert;flex-shrink:revert;border:revert;}
:where(.pg-h) :where(.pg) :where(.pg-h) :where(div){display:revert;flex-direction:revert;position:revert;flex-shrink:revert;border:revert;}
:where(.pg .pg-h){position:relative;}
.nsh-desktop .pg-p .nsh-autoselect:not(.nsh-area *),.nsh-desktop .pg-p .nsh-autoselect:not(.nsh-area *) *{user-select:none;-webkit-user-select:none;}
.pg-h{white-space:normal;overflow-wrap:normal;letter-spacing:normal;text-align:start;}
.pg-h>.nsh-v{left:0!important;top:0!important;width:100%!important;height:100%!important;}
`);

const LEAVES = ["canvas", "webview", "video"];
const PLACED = ["Terminal", "Editor", "DiffView", "DataTable", "Plot", "EngineArea"];

const HOLDS_SIZE = "Terminal";

const PADDING_CLASS = /(?:^|:)!?p[xytrblse]?-/;
const PADDING_STYLE = /^padding/;
const DIRECTION_STYLE = new Set(["direction", "writingDirection"]);
const FILL = { position: "absolute", left: 0, top: 0, width: "100%", height: "100%" };

type Host = {
  element: PageElement;
  view: EngineNode;
  parent: EngineNode;
  root: PageElement;
  leaf: boolean;
  box: { width: number; height: number };
  inside?: EngineNode;
  frame: Written;
  observed: PageElement[];
  glide?: Glide;
};

type Glide = { held: Accessor<boolean> & { set(value: boolean): void }; runs: Set<PageAnimationRun> };

type Written = { written?: string };

type Mirror = { view: EngineNode; content: EngineNode; frame: Written; size: Written };

type Place = { inside: EngineNode; left: number; top: number };

const words = (value: Value): string[] => isWords(value) ? String(value).split(/\s+/).filter(Boolean) : [];
const paddingClass = (value: Value) => words(value).filter((word) => PADDING_CLASS.test(word)).join(" ");
const outerClass = (value: Value) => words(value).filter((word) => !PADDING_CLASS.test(word)).join(" ");
const pick = (value: Value, wanted: (name: string) => boolean): Values => Object.fromEntries(Object.entries(collectStyle(value)).filter(([name]) => wanted(name)));
const innerStyle = (value: Value): Values => ({ ...pick(value, (name) => PADDING_STYLE.test(name) || DIRECTION_STYLE.has(name)), ...FILL });
const outerStyle = (value: Value): Values => pick(value, (name) => !PADDING_STYLE.test(name));

export function guestTakes(target: PageElement, kind: GuestInput): boolean {
  const part = partAround(target);
  return part !== null && pageSeam()!.takesInside(target, part, kind);
}

export const hosts: PagePiece = ({ seam, make: element }) => {
  const { engine, reactive } = seam;
  const window = seam.root.ownerDocument.defaultView;
  const held = new Map<PageElement, Host>();
  const placed = new Set<Host>();
  const mirrors = new WeakMap<PageElement, Mirror>();
  const watchers = new Map<PageElement, number>();
  let changed = false;

  const write = (node: EngineNode, facts: Written, style: Values) => {
    const written = JSON.stringify(style);
    if (facts.written === written) return;
    facts.written = written;
    changed = true;
    engine.prop(node, "style", style);
  };

  const scrollerOf = (element: PageElement): PageElement | null => {
    for (let around = element.parentNode; around && around !== seam.root; around = around.parentNode) if (around.$page?.tag === "scroll") return around;
    return null;
  };

  const mirrorOf = (scroller: PageElement, host: Host): Mirror => {
    const known = mirrors.get(scroller);
    if (known) return known;
    return reactive.runWithOwner(scroller.$page!.owner, () => {
      const mirror: Mirror = { view: engine.element("scroll"), content: engine.element("view"), frame: {}, size: {} };
      seam.mirror(mirror.view, scroller);
      engine.prop(mirror.view, "scrollbar", false);
      if (scroller.classList.contains("pg-sx")) engine.prop(mirror.view, "horizontal", true);
      engine.append(mirror.view, mirror.content);
      mirrors.set(scroller, mirror);
      const { inside } = placeOf(scroller, host);
      engine.append(inside, mirror.view);
      reactive.cleanup(() => {
        mirrors.delete(scroller);
        if (engine.isNode(mirror.view)) engine.remove(inside, mirror.view);
      });
      return mirror;
    });
  };

  const placeOf = (element: PageElement, host: Host): Place => {
    const box = element.getBoundingClientRect();
    const scroller = scrollerOf(element);
    const around = (scroller ?? host.root).getBoundingClientRect();
    const place = { left: box.left - around.left, top: box.top - around.top };
    if (!scroller) return { ...place, inside: host.parent };
    const mirror = mirrorOf(scroller, host);
    const { left, top } = placeOf(scroller, host);
    write(mirror.view, mirror.frame, { position: "absolute", left, top, width: scroller.clientWidth, height: scroller.clientHeight });
    write(mirror.content, mirror.size, { position: "relative", flexShrink: 0, width: scroller.scrollWidth, height: scroller.scrollHeight });
    return { inside: mirror.content, left: place.left + scroller.scrollLeft, top: place.top + scroller.scrollTop };
  };

  const watch = (element: PageElement) => {
    const count = watchers.get(element) ?? 0;
    watchers.set(element, count + 1);
    if (count === 0) sizes.observe(element);
  };
  const unwatch = (element: PageElement) => {
    const count = watchers.get(element) ?? 0;
    if (count > 1) watchers.set(element, count - 1);
    else {
      watchers.delete(element);
      sizes.unobserve(element);
    }
  };
  const watchAround = (host: Host) => {
    const around: PageElement[] = [];
    for (let node = host.element.parentNode; node && node !== seam.root; node = node.parentNode) if (node.$page) around.push(node);
    if (around.length === host.observed.length && around.every((node, i) => node === host.observed[i])) return;
    const before = host.observed;
    host.observed = around;
    around.forEach(watch);
    before.forEach(unwatch);
  };

  const release = (host: Host) => {
    const { glide, element } = host;
    if (!glide?.held() || glide.runs.size || held.get(element) !== host || !element.isConnected) return;
    const box = { width: element.clientWidth, height: element.clientHeight };
    if (box.width <= 0 || box.height <= 0) return;
    host.box = box;
    put(host);
    if (glide.runs.size) return;
    seam.settle();
    changed = false;
    glide.held.set(false);
    seam.settle();
  };
  const followGlide = (host: Host, glide: Glide) => {
    for (const run of sizeMoves(host.element)) {
      if (glide.runs.has(run)) continue;
      glide.runs.add(run);
      const ended = () => {
        glide.runs.delete(run);
        release(host);
      };
      run.finished.then(ended, ended);
    }
    if (glide.runs.size) glide.held.set(true);
  };

  const put = (host: Host) => {
    const { element, view, leaf } = host;
    if (!element.isConnected) return;
    if (host.glide) followGlide(host, host.glide);
    const { width, height } = host.box;
    if (width <= 0 || height <= 0) {
      if (host.inside) write(view, host.frame, { ...FILL, display: "none" });
      return;
    }
    const { inside, left, top } = leaf ? { inside: host.parent, left: 0, top: 0 } : placeOf(element, host);
    write(view, host.frame, { position: "absolute", left, top, width, height, direction: window.getComputedStyle(element).direction });
    if (host.inside === inside) return;
    if (host.inside) engine.remove(host.inside, view);
    host.inside = inside;
    engine.append(inside, view);
    changed = true;
  };
  const settle = () => {
    if (!changed) return;
    changed = false;
    seam.settle();
  };
  const putAll = (some: Iterable<Host>) => {
    for (const host of some) put(host);
    settle();
  };
  const follow = () => {
    for (let turn = 0; turn < 3; turn++) {
      const grown = [...placed].filter(({ element, box }) => element.isConnected && (Math.abs(element.clientWidth - box.width) >= 1 || Math.abs(element.clientHeight - box.height) >= 1));
      if (!grown.length) return;
      for (const host of grown) host.box = { width: host.element.clientWidth, height: host.element.clientHeight };
      putAll(placed);
    }
  };

  const sizes = new window.ResizeObserver((entries) => {
    const due = new Set<Host>();
    for (const { target, contentRect: { width, height } } of entries) {
      const host = held.get(target);
      if (host) {
        host.box = { width, height };
        due.add(host);
      }
      if (!host?.leaf) for (const each of placed) due.add(each);
    }
    for (const host of due) if (!host.leaf && host.element.isConnected) watchAround(host);
    putAll(due);
    if (placed.size) follow();
    due.forEach(release);
  });

  const refresh = ({ target }: { target: PageElement }) => {
    for (let around: PageElement | null = target; around && around !== seam.root; around = around.parentNode) {
      const host = held.get(around);
      if (host) return host.leaf ? undefined : putAll([host]);
    }
  };
  for (const type of ["pointerdown", "focusin"]) seam.root.addEventListener(type, refresh, { capture: true, passive: true });

  const hold = (element: PageElement, guest: EngineNode, leaf: boolean, glide?: Glide) => {
    const parent = PageHost();
    const root = parent && pageRoots.get(parent);
    if (!parent || !root) return lacks("an engine part without a host");
    refersTo(guest, element);
    const view = engine.element("view");
    const host: Host = { element, view, parent, root, leaf, box: { width: 0, height: 0 }, frame: {}, observed: [], glide };
    seam.place(view, element);
    engine.append(view, guest);
    held.set(element, host);
    if (!leaf) placed.add(host);
    sizes.observe(element);
    reactive.cleanup(() => {
      partLeft(element);
      sizes.unobserve(element);
      host.observed.forEach(unwatch);
      held.delete(element);
      placed.delete(host);
      if (host.inside && engine.isNode(view)) engine.remove(host.inside, view);
    });
  };

  const make = (tag: string) => element(tag, "div", "pg-h");

  const component = (leaf: boolean, holdsSize = false) => (props: PageProps, build: EngineComponent): PageElement => {
    const element = make("host");
    reactive.renderEffect(() => setClass(element, outerClass(props.class)));
    reactive.renderEffect(() => setStyle(element, outerStyle(props.style)));
    const glide: Glide | undefined = holdsSize ? { held: reactive.signal(false), runs: new Set() } : undefined;
    const inside = new Proxy<PageProps>({}, {
      get: (_, name) => name === "class" ? paddingClass(props.class) : name === "style" ? innerStyle(props.style) : glide && name === "holdSize" ? glide.held() : props[String(name)],
      has: (_, name) => name === "class" || name === "style" || (glide !== undefined && name === "holdSize") || name in props,
      ownKeys: () => [...new Set([...Reflect.ownKeys(props), "class", "style", ...(glide ? ["holdSize"] : [])])],
      getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
    });
    const guest = seam.within(false, () => build(inside));
    if (engine.isNode(guest) && isRef(guest)) {
      element.$page!.guest = guest;
      hold(element, guest, leaf, glide);
    } else if (!isNothing(guest)) lacks("an engine part that is no view");
    return element;
  };

  for (const name of PLACED) definePageComponent(name, component(false, name === HOLDS_SIZE));
  definePageComponent("Canvas", component(true));

  const part = (tag: string): PageElement => {
    const element = make(tag);
    const guest = engine.element(tag);
    const facts = element.$page!;
    facts.guest = guest;
    facts.set = (name, value) => {
      if (name === "class") {
        setClass(element, outerClass(value));
        engine.prop(guest, name, paddingClass(value));
      } else if (name === "style") {
        setStyle(element, outerStyle(value));
        engine.prop(guest, name, innerStyle(value));
      } else engine.prop(guest, name, value);
    };
    engine.prop(guest, "style", FILL);
    hold(element, guest, true);
    return element;
  };
  for (const tag of LEAVES) definePageElement(tag, () => part(tag));
};
