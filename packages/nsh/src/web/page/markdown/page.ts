import { definePageComponent } from "../components";
import type { PageElement, PageNode, PageRect, PageWindow, Value } from "../dom";
import type { PageProps } from "../seam";

export type PageText = PageNode & { data: string; appendData(text: string): void };

export type TextRange = {
  setStart(node: PageNode, offset: number): void;
  setEnd(node: PageNode, offset: number): void;
  selectNodeContents(node: PageNode): void;
  getClientRects(): ArrayLike<PageRect> & Iterable<PageRect>;
};

export type PageHighlight = { add(range: TextRange): void; delete(range: TextRange): void };

type Highlights = Map<string, PageHighlight>;

declare module "../dom" {
  interface PageElement {
    readonly childNodes: ArrayLike<PageNode> & Iterable<PageNode>;
  }
  interface PageDocument {
    createTextNode(text: string): PageText;
    createRange(): TextRange;
  }
  interface PageStyle {
    paddingInlineStart: string;
    paddingInlineEnd: string;
  }
  interface PageWindow {
    readonly Highlight?: new () => PageHighlight;
  }
}

const paints = (css: PageWindow["CSS"]): css is PageWindow["CSS"] & { readonly highlights: Highlights } => "highlights" in css;

export const highlightsOf = ({ CSS }: PageWindow): Highlights | undefined => paints(CSS) ? CSS.highlights : undefined;

const accepts = <P>(props: PageProps): props is PageProps & P => props !== null;

export function defineTypedComponent<P>(name: string, component: (props: P, given: PageProps) => Value): void {
  definePageComponent(name, (props) => accepts<P>(props) ? component(props, props) : null);
}
