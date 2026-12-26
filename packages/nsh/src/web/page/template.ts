import type { PageElement, PageFacts, PageNode, Template, Value } from "./dom";
import { isElement, isList, isWords, owns } from "./guards";
import { NO_HANDLERS } from "./handlers";
import type { PageSeam } from "./seam";

type Makes = {
  element(tag: string): PageElement;
  text(value: Value): PageNode;
  prop(element: PageElement, name: string, value: Value): void;
};

type Kept = { from: number; steps: readonly number[]; facts: PageFacts | undefined; content: PageFacts | undefined };

type Plan = { whole: PageNode; kept: readonly Kept[] };

const NOT_COPIED = new Set(["contentOffset", "autoFocus", "disabled", "panActivation", "scrollbar"]);

export function defineUncopiedProps(...names: string[]): void {
  for (const name of names) NOT_COPIED.add(name);
}

function stepsTo(node: PageNode, from: PageNode): number[] {
  const steps: number[] = [];
  for (let at: PageNode = node; at !== from && at.parentNode; at = at.parentNode) {
    let index = 0;
    for (let before = at.previousSibling; before; before = before.previousSibling) index++;
    steps.unshift(index);
  }
  return steps;
}

function follow(from: PageNode, steps: readonly number[]): PageNode {
  let node = from;
  for (const step of steps) {
    node = node.firstChild!;
    for (let i = 0; i < step; i++) node = node.nextSibling!;
  }
  return node;
}

const waits = ({ tag, source, shown, class: classes }: PageFacts) => tag === "image" && source !== undefined && classes !== undefined && shown === undefined;

const acts = ({ set, spread, settle }: PageFacts) => Boolean(set ?? spread ?? settle);

export function createTemplates(seam: PageSeam, makes: Makes): (template: Template) => PageNode[] {
  const { getOwner } = seam.reactive;
  const plans = new WeakMap<Template, Plan>();
  const factsFor = (known: PageFacts): PageFacts => ({ ...known, owner: getOwner(), handlers: NO_HANDLERS, heard: undefined });

  const build = (template: Template): PageNode[] => {
    const nodes: PageNode[] = [];
    const above: number[] = [];
    let same = true;
    const make = (part: string | Template, ancestor: number): PageNode => {
      if (isWords(part)) return makes.text(part);
      const [tag, kept, props, ...children] = part;
      const own = kept ? nodes.length : ancestor;
      const keep = <N extends PageNode>(node: N): N => {
        if (kept) {
          nodes.push(node);
          above.push(ancestor);
        }
        return node;
      };
      if (!isList(props)) return keep(makes.text(props));
      const element = keep(makes.element(tag));
      for (let i = 0; i < props.length; i += 2) {
        const name = String(props[i]);
        if (NOT_COPIED.has(name)) same = false;
        makes.prop(element, name, props[i + 1]);
      }
      const holder = element.$page!.content ?? element;
      for (const child of children) holder.appendChild(make(child, own));
      if (acts(element.$page!) || waits(element.$page!)) same = false;
      return element;
    };
    const root = make(template, 0);
    if (!same) return nodes;
    const kept = nodes.map((node, i) => {
      const facts = owns(node) ? node.$page : undefined;
      const content = facts?.content?.$page;
      return { from: above[i]!, steps: i === 0 ? [] : stepsTo(node, nodes[above[i]!]!), facts: facts && { ...facts }, content: content && { ...content } };
    });
    plans.set(template, { whole: root.cloneNode(true), kept });
    return nodes;
  };

  return (template) => {
    const plan = plans.get(template);
    if (!plan) return build(template);
    const nodes: PageNode[] = [];
    for (const { from, steps, facts, content } of plan.kept) {
      const node = nodes.length === 0 ? plan.whole.cloneNode(true) : follow(nodes[from]!, steps);
      if (facts && isElement(node)) {
        node.$page = factsFor(facts);
        const inner = content && node.firstElementChild;
        if (inner) {
          inner.$page = factsFor(content);
          node.$page.content = inner;
        }
      }
      nodes.push(node);
    }
    return nodes;
  };
}
