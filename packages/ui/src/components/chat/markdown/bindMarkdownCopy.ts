import { copyMarkdownToClipboard, copyTextToClipboard } from '@/lib/clipboard';
import { useUIStore } from '@/stores/useUIStore';
import { getMarkdownSelectionText, normalizeMarkdownCopyContent } from './selectionMarkdown';
import { cloneSelectionContent } from './selectionRange';
import { markCopiedContent } from './copyMarker';

function selectedCopyPayload(element: HTMLElement): { text: string; html: string | null } | null {
  const selection = element.ownerDocument.getSelection();
  if (!selection || selection.rangeCount !== 1 || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  if (!element.contains(range.startContainer)) return null;

  const containingCode = (node: Node) => (node instanceof Element ? node : node.parentElement)?.closest('pre code');
  const code = containingCode(range.startContainer);
  const codeOnly = code && code === containingCode(range.endContainer);
  if (codeOnly) {
    const full = element.ownerDocument.createRange();
    full.selectNodeContents(code);
    const source = code.closest('[data-streamdown="code-block-body"]')
      ? code.closest('[data-oc-code-source]')?.getAttribute('data-oc-code-source') : null;
    if (
      source !== null && source !== undefined
      && range.compareBoundaryPoints(Range.START_TO_START, full) <= 0
      && range.compareBoundaryPoints(Range.END_TO_END, full) >= 0
    ) return { text: source, html: null };
  }

  const format = codeOnly || useUIStore.getState().copyMessagesAsPlainText ? 'plain' : 'markdown';
  const text = getMarkdownSelectionText(range, format);
  if (text === null) return null;
  if (codeOnly) return { text, html: null };

  const holder = element.ownerDocument.createElement('div');
  holder.appendChild(cloneSelectionContent(range));
  normalizeMarkdownCopyContent(holder);
  markCopiedContent(holder);
  return { text, html: holder.innerHTML };
}

export function bindMarkdownCopy(element: HTMLElement): () => void {
  const copy = (event: ClipboardEvent) => {
    if (event.defaultPrevented || !event.clipboardData) return;
    const payload = selectedCopyPayload(element);
    if (!payload) return;
    event.preventDefault();
    event.stopPropagation();
    event.clipboardData.setData('text/plain', payload.text);
    if (payload.html) event.clipboardData.setData('text/html', payload.html);
  };

  const menuCopy = (event: Event) => {
    if (event.defaultPrevented) return;
    const payload = selectedCopyPayload(element);
    if (!payload) return;
    event.preventDefault();
    if (!payload.html) {
      void copyTextToClipboard(payload.text);
      return;
    }
    const options = useUIStore.getState().copyMessagesAsPlainText ? { plainText: payload.text } : {};
    void copyMarkdownToClipboard(payload.text, payload.html, options);
  };

  element.ownerDocument.addEventListener('copy', copy, true);
  element.ownerDocument.defaultView?.addEventListener('openchamber:copy', menuCopy);
  return () => {
    element.ownerDocument.removeEventListener('copy', copy, true);
    element.ownerDocument.defaultView?.removeEventListener('openchamber:copy', menuCopy);
  };
}
