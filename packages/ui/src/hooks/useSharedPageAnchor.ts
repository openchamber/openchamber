import React from 'react';

export function useSharedPageAnchor(formRef: React.RefObject<HTMLFormElement | null>, link: string) {
  const [anchor, setAnchor] = React.useState<HTMLElement | null>(null);
  React.useLayoutEffect(() => {
    const form = formRef.current;
    if (!form) return;
    const chip = () => Array.from(form.querySelectorAll<HTMLElement>('[data-chip-open]'))
      .find((node) => node.dataset.chipOpen === `link:${link}`);
    const target = chip();
    setAnchor(target ?? form);
    if (target) return;
    const observer = new MutationObserver(() => {
      const next = chip();
      if (!next) return;
      observer.disconnect();
      setAnchor(next);
    });
    observer.observe(form, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [formRef, link]);
  return anchor;
}
