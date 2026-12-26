import type { EngineNode, PageElement, Value, Values } from "./dom";
import { isList, isRecord } from "./guards";
import { lacks } from "./lacks";
import type { PageSeam } from "./seam";

const PLACES = ["translate", "rotate", "scale", "transform"];

const isAnimated = (value: Value): boolean => {
  if (isList(value)) return value.some(isAnimated);
  if (!isRecord(value)) return false;
  return "__av" in value || Object.values(value).some((amount) => isRecord(amount) && "__av" in amount);
};

const movesOf = (values: Values): string[] => [...new Set(Object.keys(values).map((key) => PLACES.includes(key) ? "transform" : key))].sort();

type Bind = (element: PageElement, values: Values | null) => void;

let bind: Bind | undefined;
export function withoutAnimated(element: PageElement, values: Values): Values {
  let moving: Values | null = null;
  for (const [key, value] of Object.entries(values)) if (isAnimated(value)) (moving ??= {})[key] = value;
  if (!moving) {
    if (element.$page!.follows) bind?.(element, null);
    return values;
  }
  if (PLACES.some((key) => key in moving!)) for (const key of PLACES) if (values[key] != null) moving[key] = values[key];
  if (bind) bind(element, moving);
  else lacks("an animated style without a layer");
  const still: Values = {};
  for (const key of Object.keys(values)) if (!(key in moving)) still[key] = values[key];
  return still;
}
export function createAnimated(seam: PageSeam, hostOf: () => EngineNode | null): void {
  const { engine, reactive } = seam;
  bind = (element, values) => {
    const facts = element.$page!;
    const moves = movesOf(values ?? {});
    const before = facts.follows;
    if (before && String(before.moves) !== String(moves)) {
      before.end();
      for (const name of before.moves) if (!moves.includes(name)) element.style[name] = "";
    }
    if (!values) return;
    if (!facts.follows) {
      const host = reactive.runWithOwner(facts.owner, hostOf);
      if (!host) return lacks("an animated style without a host");
      const node = engine.element("view");
      engine.prop(node, "class", "absolute size-0");
      engine.append(host, node);
      seam.follow(node, element);
      const end = () => {
        if (facts.follows?.node !== node) return;
        facts.follows = undefined;
        seam.follow(node, null);
        engine.remove(host, node);
      };
      facts.follows = { node, moves, end };
      reactive.runWithOwner(facts.owner, () => reactive.cleanup(end));
    }
    engine.prop(facts.follows!.node, "style", values);
  };
}
