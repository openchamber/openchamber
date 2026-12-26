import type { JSX } from "nsh";

import type { PageElement, PageFacts, PageNode, Value } from "./dom";
import { isElement, isReader, owns } from "./guards";
import { NO_HANDLERS } from "./handlers";
import type { PageLayer, PageSeam } from "./seam";
import { mark } from "./walk";

const MARK = "stamp:";

export const hole = (name: string): string => MARK + name;

type Tools = { seam: PageSeam; ref: PageLayer["ref"]; prop: PageLayer["prop"] };

const isDrawn = (value: Value): value is Value & JSX.Element => owns(value);

type Named = { node: number; name: string; rest: string };

type Plan = { whole: PageElement; facts: readonly (PageFacts | undefined)[]; names: readonly Named[]; words: ReadonlyMap<string, number> };

export type Stamped = {
  root: PageElement;
  drawn: JSX.Element;
  at(name: string): PageElement;
  write(name: string, words: string): void;
};

let tools: Tools | undefined;

export function connectStamps(given: Tools): void {
  tools = given;
}

export const stampTools = (): Tools => tools!;

function nodesOf(root: PageNode): PageNode[] {
  const nodes: PageNode[] = [];
  const walk = (node: PageNode) => {
    nodes.push(node);
    for (let child = node.firstChild; child; child = child.nextSibling) walk(child);
  };
  walk(root);
  return nodes;
}

function copiedFacts(facts: PageFacts): PageFacts {
  if (facts.set ?? facts.spread ?? facts.settle ?? facts.content ?? facts.guest) throw new Error(`a ${facts.tag} cannot be part of a stamped piece`);
  return { ...facts, owner: undefined, handlers: NO_HANDLERS, heard: undefined, also: undefined, ref: undefined, sized: undefined, frame: undefined };
}

function joinLabels(sample: PageElement): void {
  for (const label of nodesOf(sample)) {
    const button = label.parentNode;
    const words = label.firstChild;
    if (!isElement(label) || !button || !isElement(button) || !words || isElement(words) || words.nextSibling) continue;
    if (label.$page?.tag !== "text" || button.$page?.tag !== "view" || !button.classList.contains("pg-p") || button.firstChild !== label) continue;
    const end = label.nextSibling;
    if (end && (end.data !== "" || end.nextSibling)) continue;
    if (label.className !== "pg-t" || label.getAttributeNames().length > 1) continue;
    if (!button.classList.contains("whitespace-nowrap") || button.classList.contains("pg-sel")) continue;
    button.insertBefore(words, label);
    label.remove();
    end?.remove();
    mark(button, "pg-w");
  }
}

function planOf(sample: PageElement): Plan {
  joinLabels(sample);
  const nodes = nodesOf(sample);
  const names: Named[] = [];
  const words = new Map<string, number>();
  for (const [node, each] of nodes.entries()) {
    if (!isElement(each)) {
      if (each.data?.startsWith(MARK)) words.set(each.data.slice(MARK.length), node);
      continue;
    }
    const id = each.getAttribute("data-testid");
    if (!id?.startsWith(MARK)) continue;
    const [name = "", ...rest] = id.slice(MARK.length).split("-");
    names.push({ node, name, rest: rest.map((part) => `-${part}`).join("") });
  }
  const whole = sample.cloneNode(true);
  const copies = nodesOf(whole);
  for (const { node } of names) {
    const element = copies[node]!;
    if (isElement(element)) element.removeAttribute("data-testid");
  }
  return { whole, facts: nodes.map((node) => owns(node) ? copiedFacts(node.$page!) : undefined), names, words };
}

export function createStamp(draw: () => Value): (ids: Readonly<Record<string, string | undefined>>) => Stamped {
  let plan: Plan | undefined;
  const learn = ({ reactive }: PageSeam): Plan => reactive.untracked(() => reactive.root((dispose) => {
    let sample = draw();
    while (isReader(sample)) sample = sample();
    if (!owns(sample)) throw new Error("a stamped piece is one page element");
    const learned = planOf(sample);
    dispose();
    return learned;
  }));
  return (ids) => {
    const { seam } = stampTools();
    const { whole, facts, names, words } = plan ??= learn(seam);
    const root = whole.cloneNode(true);
    const nodes = nodesOf(root);
    const owner = seam.reactive.getOwner();
    const named = new Map<string, PageElement>();
    for (const [i, node] of nodes.entries()) if (facts[i] && isElement(node)) node.$page = { ...facts[i], owner };
    for (const { node, name, rest } of names) {
      const element = nodes[node]!;
      if (!isElement(element)) continue;
      const id = ids[name];
      if (id) element.setAttribute("data-testid", id + rest);
      if (!rest) named.set(name, element);
    }
    return {
      root,
      drawn: isDrawn(root) ? root : null,
      at: (name) => named.get(name)!,
      write(name, text) {
        const node = nodes[words.get(name) ?? -1];
        if (!node) throw new Error(`the sample has no text "${name}"`);
        if (node.data !== text) node.data = text;
      },
    };
  };
}
