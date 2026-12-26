import type { PageElement, PageNode, Value } from "./dom";
import { isList, isNothing, isReader, isTextNode, isWords, owns } from "./guards";
import { lacks } from "./lacks";
import type { PageSeam } from "./seam";

export function createContent(seam: PageSeam) {
  const { reactive, engine } = seam;
  const document = seam.root.ownerDocument;
  const written = new WeakSet<PageNode>();
  const flatten = (value: Value, spare: PageNode[], out: PageNode[], depth: number): void => {
    if (isNothing(value) || depth > 64) return;
    if (isReader(value)) return flatten(value(), spare, out, depth + 1);
    if (isList(value)) {
      for (const item of value) flatten(item, spare, out, depth + 1);
      return;
    }
    if (owns(value) || isTextNode(value)) {
      if (owns(value)) value.$page!.settle?.();
      out.push(value);
      return;
    }
    if (!isWords(value)) return lacks(engine.isNode(value) ? "an engine node inside a page element" : "a value that is not JSX");
    const text = String(value);
    if (text === "") return;
    const node = spare.shift() ?? document.createTextNode(text);
    written.add(node);
    if (node.data !== text) node.data = text;
    out.push(node);
  };
  const place = (parent: PageElement, value: Value, before: PageNode | null, previous: PageNode[]): PageNode[] => {
    const next: PageNode[] = [];
    const first = previous.length === 0;
    flatten(value, first ? [] : previous.filter((node) => written.has(node)), next, 0);
    if (previous.length === next.length && previous.every((node, i) => node === next[i])) return previous;
    if (!first) {
      const kept = new Set(next);
      for (const node of previous) if (!kept.has(node) && node.parentNode === parent) node.remove();
    }
    let anchor = before;
    for (let i = next.length - 1; i >= 0; i--) {
      const node = next[i]!;
      if (node.parentNode !== parent || node.nextSibling !== anchor) parent.insertBefore(node, anchor);
      anchor = node;
    }
    return next;
  };
  const insert = (host: PageElement, value: Value, before: PageNode | null = null): void => {
    const parent = host.$page!.content ?? host;
    let previous: PageNode[] = [];
    let end = before;
    let changes = isReader(value);
    const markEnd = (at: PageNode | null = null) => { end ??= parent.insertBefore(document.createTextNode(""), at); };
    const write = (words: string) => {
      const [only] = previous;
      if (only) {
        if (only.data !== words) only.data = words;
        return;
      }
      const node = document.createTextNode(words);
      written.add(node);
      parent.insertBefore(node, end);
      previous = [node];
    };
    const show = (shown: Value) => {
      if (isWords(shown) && shown !== "" && (!previous.length || (previous.length === 1 && written.has(previous[0]!)))) return write(String(shown));
      const last = previous.at(-1);
      const next = end ?? (last?.parentNode === parent ? last.nextSibling : null);
      previous = place(parent, shown, next, previous);
      if (changes && !(previous.length && previous.every((node) => written.has(node)))) markEnd(next);
    };
    const follow = (given: Value): void => {
      let shown = given;
      if (isReader(shown)) {
        shown = shown();
        if (isReader(shown)) return reactive.renderEffect(() => follow(shown));
      }
      if (isList(shown) && seam.dynamic(shown)) {
        const items = seam.memoize(shown);
        reactive.renderEffect(() => show(items));
      } else show(shown);
    };
    if (isReader(value)) {
      reactive.renderEffect(() => follow(value));
      if (!previous.length) markEnd();
      return;
    }
    if (isList(value) && seam.dynamic(value)) changes = true;
    reactive.protect(() => follow(value));
    if (changes && !previous.length) markEnd();
  };
  const append = (host: PageElement, child: Value): void => {
    if (owns(child)) {
      child.$page!.settle?.();
      (host.$page!.content ?? host).appendChild(child);
    } else insert(host, child);
  };
  return { insert, append };
}
