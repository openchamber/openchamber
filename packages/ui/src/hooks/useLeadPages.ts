import React from 'react';

function page<T>(selection: T, back = '', key = 0) {
  return { selection, back, key, top: 0, values: new Map<string, number>() };
}

export const LeadPageValues = React.createContext<Map<string, number> | null>(null);

export function usePageValue(key: string, initial = 0) {
  const values = React.useContext(LeadPageValues);
  const [value, set] = React.useState(() => values?.get(key) ?? initial);
  return [value, (next: number) => {
    values?.set(key, next);
    set(next);
  }] as const;
}

export function useLeadPages<T>(root: T, overviewTitle: string) {
  const [pages, setPages] = React.useState(() => [page(root)]);
  const current = pages[pages.length - 1];
  const scroll = React.useRef<HTMLElement>(null);
  const visit = (next: T, back: string, sidebar = false) => {
    const previous = sidebar ? pages.slice(0, 1) : pages.slice();
    if (!sidebar || pages.length === 1) {
      previous[previous.length - 1] = { ...current, top: scroll.current?.scrollTop ?? 0 };
    }
    if (next !== root) previous.push(page(next, back, current.key + 1));
    setPages(previous);
  };
  const replace = (selection: T) => setPages([...pages.slice(0, -1), { ...current, selection, top: 0 }]);
  const select = (next: T) => visit(next, overviewTitle, true);
  const back = () => setPages(pages.slice(0, -1));
  React.useLayoutEffect(() => {
    const node = scroll.current;
    const content = node?.firstElementChild;
    if (!node || !content) return;
    if (!current.top) {
      node.scrollTop = 0;
      return;
    }
    const stop = () => {
      observer.disconnect();
      node.removeEventListener('wheel', stop);
      node.removeEventListener('touchstart', stop);
      node.removeEventListener('keydown', stop);
      node.removeEventListener('pointerdown', stop);
    };
    const restore = () => {
      node.scrollTop = current.top;
      if (Math.abs(node.scrollTop - current.top) < 1) stop();
    };
    const observer = new ResizeObserver(restore);
    observer.observe(content);
    node.addEventListener('wheel', stop);
    node.addEventListener('touchstart', stop);
    node.addEventListener('keydown', stop);
    node.addEventListener('pointerdown', stop);
    restore();
    return stop;
  }, [current]);
  return { current, visit, replace, select, back, scroll };
}
