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

export const ownsSelection = (container: HTMLElement, range: Range): boolean => {
  const start = elementOf(range.startContainer);
  if (container.matches(QUOTE_ROOT_SELECTOR) && container.contains(start) && start?.closest(QUOTE_ROOT_SELECTOR) !== container) return false;
  const commonAncestor = range.commonAncestorContainer;
  if (container.contains(renderedDiffHost(commonAncestor) ?? commonAncestor)) return true;
  if (!container.contains(start)) return false;
  const messageId = messageIdOf(container);
  return messageId !== null && messageId === messageIdOf(range.endContainer);
};

export const answerRootOfSelection = (range: Range): HTMLElement | null => {
  const root = elementOf(range.startContainer)?.closest(QUOTE_ROOT_SELECTOR);
  return root instanceof HTMLElement && root.hasAttribute('data-message-text-export-root') && ownsSelection(root, range) ? root : null;
};
