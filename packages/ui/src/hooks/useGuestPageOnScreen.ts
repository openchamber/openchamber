import React from 'react';

const HIDDEN_SELECTOR = '[inert],[aria-hidden="true"],[data-base-ui-inert],[data-context-panel-open="false"]';
const MODAL_SELECTOR = '[role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]';
const HIDDEN_ATTRIBUTES = ['aria-modal', 'aria-hidden', 'inert', 'data-base-ui-inert', 'data-context-panel-open'];

const DOCUMENT_POSITION_FOLLOWING = 4;

const zIndexOf = (element: HTMLElement): number => {
  const view = element.ownerDocument.defaultView;
  const value = Number.parseInt(view ? view.getComputedStyle(element).zIndex : '', 10);
  return Number.isFinite(value) ? value : 0;
};

const isCovered = (element: HTMLElement): boolean => {
  if (!element.isConnected) return true;
  const doc = element.ownerDocument;
  if (doc.documentElement.classList.contains('oc-dialog-open')) return true;
  if (element.closest(HIDDEN_SELECTOR) !== null) return true;
  const ownModal = element.closest<HTMLElement>(MODAL_SELECTOR);
  return Array.from(doc.querySelectorAll<HTMLElement>(MODAL_SELECTOR)).some((modal) => {
    if (modal.contains(element) || modal.closest(HIDDEN_SELECTOR) !== null || modal.getClientRects().length === 0) return false;
    if (!ownModal) return true;
    if (zIndexOf(modal) !== zIndexOf(ownModal)) return zIndexOf(modal) > zIndexOf(ownModal);
    return (ownModal.compareDocumentPosition(modal) & DOCUMENT_POSITION_FOLLOWING) !== 0;
  });
};

export const useGuestPageOnScreen = (ref: React.RefObject<HTMLElement | null>): boolean => {
  const [onScreen, setOnScreen] = React.useState(true);
  React.useEffect(() => {
    const element = ref.current;
    const doc = element?.ownerDocument;
    const view = doc?.defaultView;
    const body = doc?.body;
    if (!element || !doc || !view || !body) return;
    const update = () => setOnScreen(!isCovered(element));
    update();
    const relevantNode = (node: Node): boolean => {
      if (node === element || node.contains(element)) return true;
      if (!(node instanceof view.Element)) return false;
      return node.matches(MODAL_SELECTOR) || node.querySelector(MODAL_SELECTOR) !== null;
    };
    const bodyObserver = new view.MutationObserver((records) => {
      const changed = records.some((record) => {
        if (record.type === 'attributes') {
          const target = record.target;
          if (target === doc.body || target === doc.documentElement) return true;
          if (!(target instanceof view.Element)) return false;
          return target.contains(element) || target.matches(MODAL_SELECTOR) || target.querySelector(MODAL_SELECTOR) !== null;
        }
        return [...Array.from(record.addedNodes), ...Array.from(record.removedNodes)].some(relevantNode);
      });
      if (changed) update();
    });
    bodyObserver.observe(body, { childList: true, subtree: true, attributes: true, attributeFilter: HIDDEN_ATTRIBUTES });
    const rootObserver = new view.MutationObserver(update);
    rootObserver.observe(doc.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => {
      bodyObserver.disconnect();
      rootObserver.disconnect();
    };
  }, [ref]);
  return onScreen;
};
