import { CONSUMER, CONTEXT, ELEMENT, FORWARD_REF, FRAGMENT, MEMO, Fiber, renderComponent, type Context, type Element } from "./fiber";

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");

function attributes(props: Record<string, unknown>): string {
  let out = "";
  for (const [name, value] of Object.entries(props)) {
    if (name === "children" || name === "dangerouslySetInnerHTML" || /^on[A-Z]/.test(name)) continue;
    if (value === null || value === undefined || value === false || typeof value === "function") continue;
    const attribute = name === "className" ? "class" : name === "htmlFor" ? "for" : name;
    if (name === "style" && typeof value === "object") {
      const css = Object.entries(value as Record<string, unknown>)
        .map(([key, item]) => `${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}:${String(item)}`)
        .join(";");
      out += ` style="${escape(css)}"`;
      continue;
    }
    out += value === true ? ` ${attribute}=""` : ` ${attribute}="${escape(String(value))}"`;
  }
  return out;
}

function renderNode(node: unknown, parent: Fiber): string {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number" || typeof node === "bigint") return escape(String(node));
  if (Array.isArray(node)) return node.map((item) => renderNode(item, parent)).join("");
  const element = node as Element;
  if (element.$$typeof !== ELEMENT) throw new Error("Objects are not valid as a React child");
  const { type, props } = element;
  if (typeof type === "string") {
    const inner = (props.dangerouslySetInnerHTML as { __html?: string } | undefined)?.__html ?? renderNode(props.children, parent);
    return VOID.has(type) ? `<${type}${attributes(props)}/>` : `<${type}${attributes(props)}>${inner}</${type}>`;
  }
  if (type === FRAGMENT) return renderNode(props.children, parent);
  const tag = typeof type === "object" && type !== null ? (type as { $$typeof?: symbol }).$$typeof : undefined;
  if (tag === CONTEXT) {
    const provider = new Fiber("provider", type, null, props, parent, null);
    return renderNode(props.children, provider);
  }
  if (tag === CONSUMER) {
    const context = (type as { _context: Context<unknown> })._context;
    let fiber: Fiber | null = parent;
    while (fiber && !(fiber.kind === "provider" && fiber.type === context)) fiber = fiber.parent;
    return renderNode((props.children as (value: unknown) => unknown)(fiber ? fiber.props.value : context.defaultValue), parent);
  }
  let render = type;
  if (tag === MEMO) render = (type as { type: unknown }).type;
  const forward = typeof render === "object" && render !== null && (render as { $$typeof?: symbol }).$$typeof === FORWARD_REF;
  if (forward) render = (render as { render: unknown }).render;
  const fiber = new Fiber("component", render, element.key, props, parent, null);
  fiber.ref = forward ? element.ref : null;
  return renderNode(renderComponent(fiber), fiber);
}

export function renderToStaticMarkup(element: unknown): string {
  return renderNode(element, new Fiber("root", null, null, {}, null, null));
}

export const renderToString = renderToStaticMarkup;
