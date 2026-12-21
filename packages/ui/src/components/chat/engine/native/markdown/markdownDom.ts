import type { Element as HastElement, ElementContent } from 'hast';
import { cn } from '@/lib/utils';
import type { MarkdownActions } from '@/hooks/useNativeMarkdownNavigation';
import { iconElement, el } from '../dom';
import { alertIconName, alertTitleKey } from '../../../markdown/markdownAlertPresentation';
import { markdownAlertKind } from '../../../markdown/remarkAlerts';

const STREAMDOWN_TAGS = new Map<string, [kind: string, className: string]>([
  ['h1', ['heading-1', 'mt-6 mb-2 font-semibold text-3xl']],
  ['h2', ['heading-2', 'mt-6 mb-2 font-semibold text-2xl']],
  ['h3', ['heading-3', 'mt-6 mb-2 font-semibold text-xl']],
  ['h4', ['heading-4', 'mt-6 mb-2 font-semibold text-lg']],
  ['h5', ['heading-5', 'mt-6 mb-2 font-semibold text-base']],
  ['h6', ['heading-6', 'mt-6 mb-2 font-semibold text-sm']],
  ['ol', ['ordered-list', 'list-inside list-decimal whitespace-normal [li_&]:ps-6']],
  ['ul', ['unordered-list', 'list-inside list-disc whitespace-normal [li_&]:ps-6']],
  ['hr', ['horizontal-rule', 'my-6 border-border']],
  ['sup', ['superscript', 'text-sm']],
  ['sub', ['subscript', 'text-sm']],
]);

const MATH = 'http://www.w3.org/1998/Math/MathML';
const SVG = 'http://www.w3.org/2000/svg';
const HTML = 'http://www.w3.org/1999/xhtml';
const BOOLEAN = new Set(['checked', 'controls', 'disabled', 'open', 'playsInline', 'reversed']);
const ATTRIBUTE = new Map([
  ['className', 'class'], ['htmlFor', 'for'], ['tabIndex', 'tabindex'], ['srcSet', 'srcset'],
  ['colSpan', 'colspan'], ['rowSpan', 'rowspan'], ['ariaDescribedBy', 'aria-describedby'],
]);
const kebab = (name: string) => name.replace(/[A-Z]/g, (part) => `-${part.toLowerCase()}`);

export function writeHastProperties(element: Element, properties: HastElement['properties']): void {
  for (const [name, value] of Object.entries(properties)) {
    if (value == null || Number.isNaN(value) || name === 'key' || name === 'ref') continue;
    const attribute = ATTRIBUTE.get(name) ?? (/^(?:data|aria)[A-Z]/.test(name) ? kebab(name) : name);
    if (BOOLEAN.has(name)) {
      if (value) element.setAttribute(attribute, '');
    } else if ((value !== true && value !== false) || /^(?:data|aria)-/.test(attribute)) {
      element.setAttribute(attribute, Array.isArray(value) ? value.join(' ') : String(value));
    }
  }
}

function createHastElement(node: HastElement, namespace: string): Element {
  const element = namespace === HTML ? document.createElement(node.tagName) : document.createElementNS(namespace, node.tagName);
  if (node.tagName === 'li' || node.tagName === 'blockquote') element.setAttribute('dir', 'auto');
  writeHastProperties(element, node.properties);
  const streamdown = STREAMDOWN_TAGS.get(node.tagName);
  if (streamdown && namespace === HTML) {
    const own = element.getAttribute('class');
    const base = own === 'sr-only' ? streamdown[1].replace('mt-6 mb-2 ', '') : streamdown[1];
    element.setAttribute('class', cn(base, own));
    element.setAttribute('data-streamdown', streamdown[0]);
  }
  if (node.tagName === 'p' && !node.children.some((child) => child.type === 'element' && child.tagName === 'code')) {
    element.setAttribute('data-streamdown', 'paragraph');
  }
  return element;
}

function addDisclosureIcon(summary: Element): HTMLElement {
  const icon = el('span', undefined, { 'data-oc-disclosure-icon': '', 'aria-hidden': 'true' });
  icon.append(iconElement('arrow-right-s', 'size-3.5'));
  const content = el('span');
  summary.append(icon, content);
  return content;
}

function addAlertTitle(quote: Element, node: HastElement, t: MarkdownActions['t']): void {
  const kind = markdownAlertKind(node.properties.dataOcAlert);
  if (!kind) return;
  const title = el('p', undefined, { 'data-oc-alert-title': kind.toUpperCase() });
  const label = el('span');
  label.textContent = t(alertTitleKey[kind]);
  title.append(iconElement(alertIconName[kind], 'size-4 shrink-0'), label);
  quote.append(title);
}

export function renderHast(
  parent: Node,
  nodes: readonly (ElementContent | { type: 'doctype' })[],
  decorate: (parent: Node, node: HastElement) => boolean,
  t: MarkdownActions['t'],
  namespace = HTML,
): void {
  for (const node of nodes) {
    if (node.type === 'text') {
      parent.appendChild(document.createTextNode(node.value));
      continue;
    }
    if (node.type !== 'element') continue;
    if (namespace === HTML && decorate(parent, node)) continue;
    const contentNamespace = node.tagName === 'math' ? MATH : node.tagName === 'svg' ? SVG : namespace;
    const element = createHastElement(node, contentNamespace);
    if (node.tagName === 'blockquote') addAlertTitle(element, node, t);
    const childParent = node.tagName === 'summary' ? addDisclosureIcon(element) : element;
    renderHast(childParent, node.children, decorate, t, contentNamespace);
    parent.appendChild(element);
  }
}
