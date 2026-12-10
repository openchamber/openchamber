import {
  ACTIVITY,
  CONSUMER,
  CONTEXT,
  FORWARD_REF,
  FRAGMENT,
  MEMO,
  PROFILER,
  Fiber,
  childrenOf,
  isElement,
  renderComponent,
  type ClassType,
  type ConsumerType,
  type Element,
  type ElementType,
  type ExoticType,
  type FunctionComponent,
  type Node,
  type Props,
} from "./fiber";

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");

type AttributeScalar = string | number | bigint | boolean | symbol | null | undefined;
type StyleMap = Readonly<Record<string, AttributeScalar>>;
type HtmlProp = { readonly __html?: string };
type AttributeValue = AttributeScalar | Props[keyof Props] | StyleMap | HtmlProp | ((...args: never[]) => void);

interface MarkupProps extends Props {
  readonly [name: string]: AttributeValue;
  readonly dangerouslySetInnerHTML?: HtmlProp;
}

function attributes(props: MarkupProps): string {
  let out = "";
  for (const [name, value] of Object.entries(props)) {
    if (name === "children" || name === "dangerouslySetInnerHTML" || /^on[A-Z]/.test(name)) continue;
    if (value === null || value === undefined || value === false || value instanceof Function) continue;
    const attribute = name === "className" ? "class" : name === "htmlFor" ? "for" : name;
    if (name === "style" && Object(value) === value) {
      const css = Object.entries(value)
        .map(([key, item]) => `${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}:${String(item)}`)
        .join(";");
      out += ` style="${escape(css)}"`;
      continue;
    }
    out += value === true ? ` ${attribute}=""` : ` ${attribute}="${escape(String(value))}"`;
  }
  return out;
}

function renderConsumer<T>(consumer: ConsumerType<T>, props: Props, parent: Fiber): string {
  const { context } = consumer;
  let provider: Fiber | null = parent;
  while (provider && !(provider.kind === "provider" && provider.type === context)) provider = provider.parent;
  const provided = context.provided.at(-1);
  // SAFETY: a provider whose type is this context receives a value of that context's type.
  const value = provider ? (provider.props as Props & { value: T }).value : provided ? provided() : context.defaultValue;
  // SAFETY: a Consumer's child is a render function taking the Consumer's context value.
  const child = props.children as (value: T) => Node;
  return renderNode(child(value), parent);
}

function isClass(type: FunctionComponent | ClassType): type is ClassType {
  return type.prototype instanceof Object && "isReactComponent" in type.prototype;
}

function isExotic(type: ElementType): type is ExoticType {
  return type instanceof Object && "$$typeof" in type;
}

function renderCallable(element: Element, parent: Fiber): string {
  const { props } = element;
  let render = element.type;
  while (isExotic(render) && render.$$typeof === MEMO) render = render.type;
  if (isExotic(render) && render.$$typeof === FORWARD_REF) {
    const fiber = new Fiber("component", render.render, element.key, props, parent, null);
    fiber.ref = element.ref;
    return renderNode(renderComponent(fiber, render.render, props), fiber);
  }
  if (!(render instanceof Function)) throw new Error("This element type is not a function component");
  if (isClass(render)) {
    const fiber = new Fiber("class", render, element.key, props, parent, null);
    return renderNode(new render(props).renderWith(props, true), fiber);
  }
  const fiber = new Fiber("component", render, element.key, props, parent, null);
  return renderNode(renderComponent(fiber, render, props), fiber);
}

function renderElement(element: Element, parent: Fiber): string {
  const { type, props } = element;
  if (type === FRAGMENT) return renderNode(childrenOf(props), parent);
  if (type instanceof Function || type === ACTIVITY || type === PROFILER) return renderCallable(element, parent);
  if (isExotic(type)) {
    if (type.$$typeof === CONTEXT) {
      const provider = new Fiber("provider", type, null, props, parent, null);
      return renderNode(childrenOf(props), provider);
    }
    if (type.$$typeof === CONSUMER) return renderConsumer(type, props, parent);
    return renderCallable(element, parent);
  }
  // SAFETY: a string element type names an intrinsic element, whose extra props are markup attributes or HTML content.
  const markup = props as MarkupProps;
  const inner = markup.dangerouslySetInnerHTML?.__html ?? renderNode(childrenOf(props), parent);
  return VOID.has(type) ? `<${type}${attributes(markup)}/>` : `<${type}${attributes(markup)}>${inner}</${type}>`;
}

function renderNode(node: Node, parent: Fiber): string {
  if (node === null || node === undefined || node === true || node === false) return "";
  if (Array.isArray(node)) return node.map((item: Node) => renderNode(item, parent)).join("");
  if (isElement(node)) return renderElement(node, parent);
  if (Object(node) === node) throw new Error("Objects are not valid as a React child");
  return escape(String(node));
}

export function renderToStaticMarkup(element: Node): string {
  return renderNode(element, new Fiber("root", null, null, {}, null, null));
}

export const renderToString = renderToStaticMarkup;
