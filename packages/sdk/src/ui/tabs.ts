import { button, el, ensureStyle, setText, type Handle } from './dom.ts';
import { moveListSelection, navigationKey } from './navigation.ts';
import { UI_CSS } from './style.ts';

export type TabItem = {
  id: string;
  label: string;
  count?: number;
};

export type TabsProps = {
  items: TabItem[];
  activeId: string;
  onChange: (id: string) => void;
  trackBackground?: boolean;
};

export type TabsHandle = Handle<TabsProps>;

export const mountTabs = (root: Element, initial: TabsProps): TabsHandle => {
  ensureStyle(UI_CSS);
  let props = initial;
  const track = el('div', 'oc-sdk oc-sdk-tabs');
  track.setAttribute('role', 'tablist');
  root.append(track);

  const indicator = el('span', 'oc-sdk-tabs-indicator');
  indicator.setAttribute('aria-hidden', 'true');
  indicator.hidden = true;
  let tabs: Array<{ id: string; node: HTMLButtonElement; label: HTMLElement; count: HTMLElement }> = [];

  const placeIndicator = (): void => {
    const active = tabs.find((tab) => tab.id === props.activeId)?.node;
    if (!props.trackBackground || !active?.offsetWidth) {
      indicator.hidden = true;
      return;
    }
    const { offsetWidth, offsetHeight, offsetLeft, offsetTop } = active;
    indicator.style.width = `${offsetWidth}px`;
    indicator.style.height = `${offsetHeight}px`;
    indicator.style.transform = `translate(${offsetLeft}px, ${offsetTop}px)`;
    indicator.hidden = false;
  };
  const resize = 'ResizeObserver' in globalThis ? new ResizeObserver(placeIndicator) : null;

  const createTab = (id: string): (typeof tabs)[number] => {
    const node = button('oc-sdk-tab');
    node.setAttribute('role', 'tab');
    node.dataset.id = id;
    const label = el('span');
    const count = el('span', 'oc-sdk-tab-count');
    node.append(label);
    node.addEventListener('click', () => {
      if (id !== props.activeId) props.onChange(id);
    });
    return { id, node, label, count };
  };

  const paint = (): void => {
    track.dataset.track = props.trackBackground ? 'true' : 'false';
    if (tabs.length !== props.items.length || tabs.some((tab, index) => tab.id !== props.items[index]?.id)) {
      resize?.disconnect();
      tabs = props.items.map((item) => createTab(item.id));
      track.replaceChildren(indicator, ...tabs.map((tab) => tab.node));
      for (const tab of tabs) resize?.observe(tab.node);
    }
    props.items.forEach((item, index) => {
      const tab = tabs[index];
      if (!tab) return;
      const active = item.id === props.activeId;
      tab.node.setAttribute('aria-selected', active ? 'true' : 'false');
      tab.node.tabIndex = active ? 0 : -1;
      setText(tab.label, item.label);
      if (item.count === undefined) {
        tab.count.remove();
      } else {
        setText(tab.count, String(item.count));
        if (!tab.count.parentNode) tab.node.append(tab.count);
      }
    });
    placeIndicator();
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    const step = navigationKey(event, 'horizontal');
    if (!step) {
      return;
    }
    const next = moveListSelection(props.items, props.activeId, step);
    if (next && next !== props.activeId) {
      event.preventDefault();
      props.onChange(next);
      const tab = track.querySelector(`[data-id="${CSS.escape(next)}"]`);
      if (tab instanceof HTMLElement) tab.focus();
    }
  };
  track.addEventListener('keydown', onKeyDown);
  paint();

  return {
    update: (next) => {
      props = { ...props, ...next };
      paint();
    },
    dispose: () => {
      resize?.disconnect();
      track.removeEventListener('keydown', onKeyDown);
      track.remove();
    },
  };
};
