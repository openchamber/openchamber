import { colorScheme } from "nsh";

import { direction } from "../../lib/i18n";
import { pageComponent } from "./components";
import { createContent } from "./content";
import type { PageElement, Value } from "./dom";
import { pageElement } from "./elements";
import { createEvents, type PageEvents } from "./events";
import { fontList } from "./font";
import { fieldsOf, isHandler, isSettable, isWords, owns } from "./guards";
import { NO_HANDLERS } from "./handlers";
import { createImages } from "./images";
import { lacks } from "./lacks";
import { PageHost } from "./page-host";
import { PIECES } from "./pieces";
import { placeIn } from "./place";
import { isPlain } from "./plain-ref";
import { defineProps, setClass, setProp, isLazyProp } from "./props";
import { createScrolling } from "./scroll";
import type { PageLayer, PageProps, PageSeam } from "./seam";
import { addSheets } from "./sheet";
import { createStartPlace } from "./start-place";
import { setStyle } from "./style";
import { createTemplates } from "./template";
import { viewRef } from "./view-ref";

const BASE_CLASS = new Map([["text", "pg-t"], ["image", "pg-i"], ["scroll", "pg-s"]]);

export type InstalledLayer = PageLayer & { events: PageEvents; root(): PageElement };

function createSizes(seam: PageSeam, run: () => PageEvents["run"]) {
  const window = seam.root.ownerDocument.defaultView;
  return new window.ResizeObserver((entries) => seam.reactive.batch(() => {
    for (const { target, borderBoxSize: [box] } of entries) {
      const facts = target.$page;
      if (facts && box) facts.frame = { width: box.inlineSize, height: box.blockSize };
      const onLayout = facts?.handlers.get("onLayout");
      if (onLayout && target.isConnected) {
        const bounds = { origin: placeIn(target), size: { width: target.offsetWidth, height: target.offsetHeight } };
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
  const make = (tag: string, name = "div", base?: string): PageElement => {
    const element = document.createElement(name);
    element.$page = { tag, owner: reactive.getOwner(), handlers: NO_HANDLERS };
    if (base) element.className = element.$page.base = base;
    return element;
  };
  const element = (tag: string): PageElement => {
    const own = pageElement(tag);
    if (own) return own();
    const base = BASE_CLASS.get(tag);
    if (!base && tag !== "view") lacks(`element ${tag}`);
    return make(tag, "div", base);
  };
  defineProps({
    contentOffset: createStartPlace(observe),
    class(target, value) {
      setClass(target, value);
      if (target.$page!.tag === "image") showImage(target);
    },
    style(target, value) {
      setStyle(target, value);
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
  const toWatch: PageElement[] = [];
  const watchSoon = (target: PageElement) => {
    if (toWatch.push(target) > 1) return;
    queueMicrotask(() => {
      for (const each of toWatch.splice(0)) {
        const { owner } = each.$page!;
        const gone = reactive.runWithOwner(owner, () => owner && !reactive.getOwner());
        if (!gone && !isPlain(viewRef(each, seam))) observe(each);
      }
    });
  };
  const refOf = (target: PageElement) => {
    if (!target.$page!.ref && !target.$page!.guest && target.$page!.tag === "view") watchSoon(target);
    return target.$page!.guest ?? viewRef(target, seam);
  };
  const prop = (target: PageElement, name: string, value: Value) => {
    const own = target.$page!.set;
    if (own) return own(name, value);
    if (name === "ref") {
      const ref = refOf(target);
      if (isHandler(value)) reactive.untracked(() => engine.isSignal(value) && isSettable(value) ? value.set(ref) : value(ref));
    } else if (/^on[A-Z]/.test(name)) events.listen(target, name, value);
    else setProp(target, name, value);
  };
  const bind = (target: PageElement, name: string, read: () => Value) => {
    if (!isLazyProp(name)) return false;
    prop(target, name, read);
    return true;
  };
  const text = (value: Value) => document.createTextNode(String(value));
  const content = createContent(seam);
  const spread = (target: PageElement, props: PageProps, skip?: ReadonlySet<string>) => {
    const own = target.$page!.spread;
    if (own) return own(props);
    let names: string[] = [];
    let held: Value[] = [];
    let readers: Map<string, () => Value> | undefined;
    const readerOf = (key: string) => {
      readers ??= new Map();
      const reader = readers.get(key) ?? (() => props[key]);
      readers.set(key, reader);
      return reader;
    };
    reactive.renderEffect(() => {
      const first = !names.length;
      const keys: string[] = [];
      const next: Value[] = [];
      for (const key of Object.keys(props)) if (key !== "children" && !skip?.has(key)) keys.push(key);
      for (const name of names) if (!keys.includes(name)) prop(target, name, undefined);
      for (const [i, key] of keys.entries()) {
        const value = isLazyProp(key) ? readerOf(key) : props[key];
        const at = first ? -1 : names[i] === key ? i : names.indexOf(key);
        if (at < 0 ? value !== undefined : held[at] !== value) prop(target, key, value);
        next.push(value);
      }
      names = keys;
      held = next;
    });
  };
  const component: PageLayer["component"] = (name, props, drawnByEngine) => {
    const own = pageComponent(name);
    if (own) return own(props, drawnByEngine);
    lacks(`component ${name}`);
    return foreign(seam, () => drawnByEngine(props));
  };
  const scrolling = createScrolling(seam, () => events);
  const root = (): PageElement => {
    const made = make("view");
    made.className = "pg";
    reactive.renderEffect(() => { made.style.fontFamily = fontList(seam.token("font-sans")); });
    reactive.renderEffect(() => made.setAttribute("dir", direction()));
    reactive.renderEffect(() => { made.classList.toggle("nsh-dark", colorScheme() === "dark"); });
    return made;
  };
  const kit = { seam, scrolling, make, root, element, prop, spread, insert: content.insert, ref: refOf, observe, events, run: events.run };
  for (const piece of PIECES) piece(kit);
  return {
    owns, element, ref: refOf, prop, bind, spread, component, events, root,
    text, made: createTemplates(seam, { element, text, prop }),
    insert: content.insert,
    append: content.append,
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
