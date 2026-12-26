import type { Handler, PageElement, Value } from "./dom";
import type { EngineInput, PageSeam } from "./seam";
import { pathOf } from "./walk";

export const NO_HANDLERS: Map<string, Handler> = new Map();

export type Handlers = {
  readonly seam: PageSeam;
  readonly root: PageElement;
  readonly input: EngineInput;
  connect(input: EngineInput): void;
  hears(element: PageElement, name: string): boolean;
  run(element: PageElement, handler: Handler, payload: Value): void;
  call(element: PageElement, name: string, payload: Value): void;
  bubble(target: PageElement | null, name: string, payload: (element: PageElement) => Value): void;
  batch(act: () => void): void;
};

export function createHandlers(seam: PageSeam): Handlers {
  const { reactive, root } = seam;
  let engine: EngineInput | undefined;
  const hears = (element: PageElement, name: string) => {
    const facts = element.$page;
    return !!facts && (facts.handlers.has(name) || (facts.also?.get(name)?.size ?? 0) > 0);
  };
  const run = (element: PageElement, handler: Handler, payload: Value) => {
    reactive.batch(() => reactive.runWithOwner(element.$page!.owner, () => reactive.untracked(() => reactive.protect(() => handler(payload)))));
  };
  const call = (element: PageElement, name: string, payload: Value) => {
    const { handlers, also } = element.$page!;
    const handler = handlers.get(name);
    const more = [...also?.get(name) ?? []];
    if (handler) run(element, handler, payload);
    for (const own of more) run(element, own, payload);
  };
  const batch = (act: () => void) => reactive.batch(() => reactive.untracked(act));
  const bubble = (target: PageElement | null, name: string, payload: (element: PageElement) => Value) => {
    const heard = pathOf(target, root).filter((element) => hears(element, name));
    if (heard.length) batch(() => { for (const element of heard) call(element, name, payload(element)); });
  };
  return { seam, root, get input() { return engine!; }, connect(input) { engine = input; }, hears, run, call, bubble, batch };
}
