import type { DragMoves, Handler, PageElement, PageEvent, Value } from "../dom";
import type { PageEvents } from "../events";
import { isHandler } from "../guards";
import { attribute } from "../props";
import type { PageLayer, PageProps, PageSeam } from "../seam";

export type ControlHost = Pick<PageLayer, "element" | "prop" | "spread" | "insert"> & {
  seam: PageSeam;
  observe(target: PageElement): void;
  run: PageEvents["run"];
  events: PageEvents;
};

type Reads = Record<string, () => Value>;

export type ControlKit = ReturnType<typeof createKit>;

function controlProps(props: PageProps, own: ReadonlySet<string>, reads: Reads): PageProps {
  return new Proxy<PageProps>({}, {
    get: (_, name) => (reads[String(name)] ?? (() => props[String(name)]))(),
    ownKeys: () => [...new Set([...Object.keys(reads), ...Object.keys(props).filter((name) => !own.has(name))])],
    getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
  });
}

export function createKit(host: ControlHost) {
  const { element, prop, spread, insert, run, events, seam } = host;
  const { renderEffect, computed, untracked, batch } = seam.reactive;

  const control = (props: PageProps, own: ReadonlySet<string>, reads: Reads, tag = "view"): PageElement => {
    const made = element(tag);
    spread(made, controlProps(props, own, reads));
    return made;
  };
  const part = (props: PageProps, name: string, base = ""): PageElement => {
    const made = element("view");
    renderEffect(() => prop(made, "class", `${base} ${props[`${name}Class`] ?? ""}`));
    renderEffect(() => prop(made, "style", props[`${name}Style`]));
    return made;
  };
  const attributes = (target: PageElement, reads: Reads): void => {
    renderEffect(() => { for (const [name, read] of Object.entries(reads)) attribute(target, name, read()); });
  };
  const fill = (target: PageElement, props: PageProps, name = "children"): void => {
    if (name in props) insert(target, computed(() => props[name]));
  };
  const emit = (target: PageElement, props: PageProps, name: string, payload: Value): void => {
    const handler = untracked(() => props[name]);
    if (isHandler(handler)) run(target, handler, payload);
  };
  const keys = (target: PageElement, act: (event: PageEvent) => boolean): void => {
    events.keys(target, (event) => !event.altKey && !event.ctrlKey && !event.metaKey && act(event));
  };
  const drags = (surface: PageElement, thumb: PageElement, start: (event: PageEvent) => DragMoves | undefined, touchAction = "pan-y"): void => {
    let held = false;
    events.drag(surface, (event) => {
      if (event.button !== 0 || held) return undefined;
      const drag = batch(() => start(event));
      if (!drag) return undefined;
      held = true;
      return { move: drag.move, end() { held = false; drag.end(); } };
    }, touchAction);
    surface.addEventListener("mousedown", (event) => {
      event.preventDefault();
      if (thumb.hasAttribute("tabindex")) thumb.focus({ preventScroll: true, focusVisible: false });
    });
  };
  const handler = (act: () => void): Handler => () => act();
  return { ...host, control, part, attributes, fill, emit, keys, drags, handler, idle: handler(() => {}) };
}

export function isInside(node: PageElement, ancestor: PageElement): boolean {
  for (let at: PageElement | null = node; at; at = at.parentNode) if (at === ancestor) return true;
  return false;
}
