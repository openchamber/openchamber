const COPY_MARKER_ATTRIBUTE = 'data-openchamber-copy';

const BLOCK_SELECTOR = [
  'address', 'article', 'aside', 'blockquote', 'details', 'div', 'dl', 'figure', 'footer', 'h1', 'h2',
  'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'li', 'ol', 'p', 'pre', 'section', 'table', 'ul', '.katex-display',
].join(',');

export function markCopiedContent(root: HTMLElement): void {
  if (!root.firstChild) return;
  const wrapper = root.ownerDocument.createElement(root.querySelector(BLOCK_SELECTOR) ? 'div' : 'span');
  wrapper.setAttribute(COPY_MARKER_ATTRIBUTE, '');
  wrapper.append(...Array.from(root.childNodes));
  root.append(wrapper);
}

export const hasCopyMarker = (doc: Document): boolean => Array.from(doc.body.children).some((element) => element.hasAttribute(COPY_MARKER_ATTRIBUTE));
