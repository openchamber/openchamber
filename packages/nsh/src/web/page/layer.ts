import { colorScheme, context } from "nsh";

import { definePageComponent, pageComponent } from "./components";
import { defineControls } from "./components/controls";
import { createList } from "./components/list";
import { createContent } from "./content";
import type { EngineNode, PageElement, Value } from "./dom";
import { createEvents, type PageEvents } from "./events";
import { fieldsOf, isHandler, isSettable, isWords, owns } from "./guards";
import { createImages } from "./images";
import { lacks } from "./lacks";
import { defineProps, setClass, setProp } from "./props";
import { createScrolling } from "./scroll";
import { createScrollbar } from "./scrollbar";
import type { PageLayer, PageProps, PageSeam } from "./seam";
import { addSheets } from "./sheet";
import { viewRef } from "./view-ref";

const SYSTEM_FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, Roboto, "Helvetica Neue", Arial, "PingFang SC", "Noto Sans SC", "Microsoft YaHei", sans-serif';

const BASE_CLASS = new Map([["text", "pg-t"], ["image", "pg-i"], ["scroll", "pg-s"], ["input", "pg-in"], ["link", "pg-a"]]);
const HTML_NAME = new Map([["input", "input"], ["link", "a"]]);

export const PageHost = context<EngineNode | null>(null);

export type InstalledLayer = PageLayer & { events: PageEvents; root(): PageElement };

function createSizes(seam: PageSeam, run: () => PageEvents["run"]) {
  const window = seam.root.ownerDocument.defaultView;
  return new window.ResizeObserver((entries) => seam.reactive.batch(() => {
    for (const { target } of entries) {
      const facts = target.$page;
      const onLayout = facts?.handlers.get("onLayout");
      if (onLayout && target.isConnected) {
        const bounds = { origin: { x: target.offsetLeft, y: target.offsetTop }, size: { width: target.offsetWidth, height: target.offsetHeight } };
        run()(target, onLayout, { bounds });
      }
      if (facts?.sized) for (const changed of facts.sized) changed();
    }
  }));
}

function createLayer(seam: PageSeam): InstalledLayer {
  const { reactive, engine } = seam;
  const document = seam.root.ownerDocument;
  const sizes = createSizes(seam, () => events.run);
  const observe = (target: PageElement) => {
    sizes.observe(target);
    reactive.runWithOwner(target.$page!.owner, () => reactive.cleanup(() => sizes.unobserve(target)));
  };
  const events = createEvents(seam, observe);
  const showImage = createImages(seam);
  const make = (tag: string, name = "div"): PageElement => {
    const element = document.createElement(name);
    element.$page = { tag, owner: reactive.getOwner(), handlers: new Map(), heard: new Set() };
    return element;
  };
  const element = (tag: string): PageElement => {
    const made = make(tag, HTML_NAME.get(tag));
    const base = BASE_CLASS.get(tag);
    if (base) made.className = made.$page!.base = base;
    else if (tag !== "view") lacks(`element ${tag}`);
    return made;
  };
  defineProps({
    class(target, value) {
      setClass(target, value);
      if (target.$page!.tag === "image") showImage(target);
    },
    src(target, value) {
      const { url, uri: other } = fieldsOf(value);
      const given = url ?? other ?? value;
      const uri = isWords(given) ? String(given) : undefined;
      target.$page!.source = uri ? seam.asset(uri) : undefined;
      showImage(target);
    },
  });
  const refOf = (target: PageElement) => viewRef(target, seam);
  const prop = (target: PageElement, name: string, value: Value) => {
    if (name === "ref") {
      const ref = refOf(target);
      if (isHandler(value)) reactive.untracked(() => engine.isSignal(value) && isSettable(value) ? value.set(ref) : value(ref));
    } else if (/^on[A-Z]/.test(name)) events.listen(target, name, value);
    else setProp(target, name, value);
  };
  const content = createContent(seam);
  const spread = (target: PageElement, props: PageProps, skip?: ReadonlySet<string>) => {
    let names: string[] = [];
    let held: Value[] = [];
    reactive.renderEffect(() => {
      const keys = Object.keys(props).filter((key) => key !== "children" && !skip?.has(key));
      for (const name of names) if (!keys.includes(name)) prop(target, name, undefined);
      const next = keys.map((key, i) => {
        const value = props[key];
        const at = names[i] === key ? i : names.indexOf(key);
        if (at < 0 ? value !== undefined : held[at] !== value) prop(target, key, value);
        return value;
      });
      names = keys;
      held = next;
    });
  };
  const component: PageLayer["component"] = (name, props, drawnByEngine) => {
    const own = pageComponent(name);
    if (own) return own(props);
    lacks(`component ${name}`);
    return foreign(seam, () => drawnByEngine(props));
  };
  const scrolling = createScrolling(seam, () => events);
  definePageComponent("List", createList({ seam, scrolling, element, insert: content.insert, spread, ref: refOf, events }));
  definePageComponent("Scrollbar", createScrollbar(seam, element, prop, observe));
  defineControls({ seam, element, prop, spread, insert: content.insert, observe, run: events.run });
  return {
    owns, element, ref: refOf, prop, spread, component, events,
    text: (value) => document.createTextNode(String(value)),
    insert: content.insert,
    append: content.append,
    root() {
      const root = make("view");
      root.className = "pg";
      const [engineText] = seam.root.querySelectorAll(".nsh-run");
      root.style.fontFamily = engineText ? document.defaultView.getComputedStyle(engineText).fontFamily : SYSTEM_FONT;
      reactive.renderEffect(() => { root.classList.toggle("nsh-dark", colorScheme() === "dark"); });
      events.wire(root);
      return root;
    },
  };
}

function foreign(seam: PageSeam, make: () => Value): null {
  const host = PageHost();
  if (!host) {
    lacks("an engine component without a host");
    return null;
  }
  seam.within(false, () => {
    const node = make();
    if (node == null) return;
    seam.engine.append(host, node);
    seam.reactive.cleanup(() => { if (seam.engine.isNode(node)) seam.engine.remove(host, node); });
  });
  return null;
}

let installed: InstalledLayer | undefined;

export function pageLayer(seam: PageSeam): InstalledLayer {
  if (installed) return installed;
  installed = createLayer(seam);
  seam.install(installed);
  seam.reactive.runWithOwner(null, () => addSheets(seam));
  return installed;
}
