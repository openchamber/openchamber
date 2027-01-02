import { isLinkIdentifier } from '@/lib/router/messageFocus';

const QUOTE_ROOT_SELECTOR = '[data-chat-quote-root]';

export const renderedDiffHost = (node: Node): Element | null => {
  const root = node.getRootNode();
  const view = node.ownerDocument?.defaultView;
  const host = view && root instanceof view.ShadowRoot ? root.host : null;
  return host?.closest('[data-streamdown="code-block-body"][data-language="diff"]') ? host : null;
};

const elementOf = (node: Node): Element | null => (
  renderedDiffHost(node) ?? (node instanceof Element ? node : node.parentElement)
);

const messageIdOf = (node: Node): string | null => (
  elementOf(node)?.closest('[data-message-id]')?.getAttribute('data-message-id') ?? null
);

const MEDIA_SELECTOR = [
  'img:not([aria-hidden="true"])', 'video', 'audio', 'iframe', 'hr',
  '[data-oc-media-source]', '[data-oc-mermaid-source]', '[data-oc-svg-source]',
].join(',');

const addsNothingAfter = (container: HTMLElement, range: Range): boolean => {
  const beyond = container.ownerDocument.createRange();
  beyond.setStartAfter(container);
  beyond.setEnd(range.endContainer, range.endOffset);
  const takes = (node: Node, parentSelect?: string): boolean => {
    const isEnd = node === range.endContainer;
    if (!isEnd && !beyond.intersectsNode(node)) return false;
    const element = elementOf(node);
    const style = element && container.ownerDocument.defaultView?.getComputedStyle(element);
    if (style?.display === 'none') return false;
    const ownSelect = style?.userSelect ?? style?.webkitUserSelect;
    const select = ownSelect === 'auto' ? parentSelect : ownSelect;
    const selectable = select !== 'none' && style?.visibility !== 'hidden';
    if (node.nodeType === 3) return selectable && /\S/.test((node.textContent ?? '').slice(0, isEnd ? range.endOffset : undefined));
    if (selectable && !isEnd && node instanceof Element && node.matches(MEDIA_SELECTOR)) return true;
    for (let child = node.firstChild; child; child = child.nextSibling) if (takes(child, select)) return true;
    return false;
  };
  return !takes(beyond.commonAncestorContainer);
};

export const ownsSelection = (container: HTMLElement, range: Range): boolean => {
  const start = elementOf(range.startContainer);
  if (container.matches(QUOTE_ROOT_SELECTOR) && container.contains(start) && start?.closest(QUOTE_ROOT_SELECTOR) !== container) return false;
  const commonAncestor = range.commonAncestorContainer;
  if (container.contains(renderedDiffHost(commonAncestor) ?? commonAncestor)) return true;
  if (!container.contains(start)) return false;
  const messageId = messageIdOf(container);
  if (messageId !== null && messageId === messageIdOf(range.endContainer)) return true;
  return addsNothingAfter(container, range);
};

export const answerRootOfSelection = (range: Range): HTMLElement | null => {
  const root = elementOf(range.startContainer)?.closest(QUOTE_ROOT_SELECTOR);
  return root instanceof HTMLElement && root.hasAttribute('data-message-text-export-root') && ownsSelection(root, range) ? root : null;
};

export const rangeWithinOwner = (owner: HTMLElement, range: Range): Range => {
  if (owner.contains(renderedDiffHost(range.endContainer) ?? range.endContainer) || !addsNothingAfter(owner, range)) return range;
  const within = range.cloneRange();
  const footer = owner.querySelector('[data-message-footer]');
  if (footer && !footer.contains(range.startContainer)) within.setEndBefore(footer);
  else within.setEnd(owner, owner.childNodes.length);
  return within;
};

export const rangeWithinContainer = (container: HTMLElement, range: Range): Range | null => {
  if (!container.contains(elementOf(range.startContainer))) return null;
  if (container.contains(renderedDiffHost(range.endContainer) ?? range.endContainer)) return range;
  if (!addsNothingAfter(container, range)) return null;
  const within = range.cloneRange();
  within.setEnd(container, container.childNodes.length);
  return within;
};

export const ownedSelectionRange = (container: HTMLElement, selected: Range, answerSelection: boolean): Range | null => {
  const owner = answerSelection ? answerRootOfSelection(selected) : ownsSelection(container, selected) ? container : null;
  return owner && container.contains(owner) ? rangeWithinOwner(owner, selected) : null;
};

export const noteOrigin = (sessionId: string, messageId: string | null): { sessionId: string; messageId?: string } => (
  messageId && isLinkIdentifier(messageId) ? { sessionId, messageId } : { sessionId }
);
