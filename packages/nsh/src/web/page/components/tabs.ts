import { context, effect, reduceMotion } from "nsh";

import { springCss } from "@/lib/motion/springs";
import { direction } from "../../../lib/i18n";
import { definePageComponent } from "../components";
import type { PageElement, PageEvent, Value } from "../dom";
import type { PageProps } from "../seam";
import type { ControlKit } from "./kit";

type Member = { element: PageElement; selected: () => boolean; disabled: () => boolean; activate: () => void };
type TabList = { join(member: Member): () => void };

const TabListContext = context<TabList | null>(null);
const TABS = new Set(["orientation", "indicatorClass", "indicatorStyle"]);
const TAB = new Set(["selected"]);
const TRAVEL = springCss({ duration: 0.28, bounce: 0.15 });

function destination({ key }: PageEvent, orientation: Value, at: number, count: number): number | undefined {
  const across = orientation !== "vertical";
  const down = orientation !== "horizontal";
  const [back, on] = direction() === "rtl" ? ["ArrowRight", "ArrowLeft"] : ["ArrowLeft", "ArrowRight"];
  if ((across && key === on) || (down && key === "ArrowDown")) return (at + 1) % count;
  if ((across && key === back) || (down && key === "ArrowUp")) return (at + count - 1) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return undefined;
}

function tabs(kit: ControlKit, props: PageProps): Value {
  const { signal, renderEffect, untracked, cleanup } = kit.seam.reactive;
  const members = new Map<PageElement, Member>();
  const changed = signal(0);
  const focused = signal<PageElement | null>(null);
  const bump = () => changed.set(untracked(changed) + 1);
  const root = kit.control(props, TABS, { role: () => "tablist" });
  kit.attributes(root, { "aria-orientation": () => props.orientation });
  const inOrder = () => [...root.querySelectorAll("[role=tab]")].flatMap((element) => members.get(element) ?? []);
  const selected = () => { changed(); return inOrder().find((member) => member.selected()); };

  effect(() => {
    changed();
    const enabled = inOrder().filter((member) => !member.disabled());
    const stop = enabled.find((member) => member.element === focused()) ?? enabled.find((member) => member.selected()) ?? enabled[0];
    for (const member of enabled) member.element.tabIndex = member === stop ? 0 : -1;
  });
  root.addEventListener("focusin", ({ target }) => { if (members.has(target)) focused.set(target); });
  root.addEventListener("focusout", () => focused.set(null));
  kit.keys(root, (event) => {
    if (event.shiftKey || !members.has(event.target)) return false;
    const enabled = inOrder().filter((member) => !member.disabled());
    const next = destination(event, props.orientation, enabled.findIndex(({ element }) => element === event.target), enabled.length);
    if (next === undefined || !enabled[next]) return false;
    enabled[next].element.focus();
    enabled[next].activate();
    return true;
  });

  const place = (indicator: PageElement, travels: boolean) => {
    const tab = untracked(selected)?.element;
    indicator.style.display = tab ? "" : "none";
    if (!tab || !root.isConnected) return;
    const list = root.getBoundingClientRect();
    if (list.width <= 0) return;
    const box = tab.getBoundingClientRect();
    const drawn = root.offsetWidth / list.width;
    const left = `${(box.left - list.left) * drawn}px`;
    const right = `${(list.left + list.width - box.left - box.width) * drawn}px`;
    if (indicator.style.left === left && indicator.style.right === right) return;
    const glides = travels && !untracked(reduceMotion) && indicator.style.left !== "";
    indicator.style.transition = glides ? `left ${TRAVEL.durationMs}ms ${TRAVEL.easing}, right ${TRAVEL.durationMs}ms ${TRAVEL.easing}` : "none";
    indicator.style.left = left;
    indicator.style.right = right;
  };
  const watch = (target: PageElement, changedSize: () => void) => {
    (target.$page!.sized ??= new Set()).add(changedSize);
    kit.observe(target);
  };
  let resized = () => {};
  renderEffect(() => {
    if (!props.indicatorClass && !props.indicatorStyle) return;
    const indicator = kit.part(props, "indicator", "pointer-events-none absolute");
    indicator.setAttribute("aria-hidden", "true");
    root.insertBefore(indicator, root.firstElementChild);
    resized = () => place(indicator, false);
    effect(() => { if (selected()) place(indicator, true); else indicator.style.display = "none"; });
    const moves = new root.ownerDocument.defaultView.MutationObserver(() => resized());
    moves.observe(root, { childList: true });
    cleanup(() => { resized = () => {}; moves.disconnect(); indicator.remove(); });
  });
  watch(root, () => resized());

  const list: TabList = {
    join(member) {
      members.set(member.element, member);
      watch(member.element, () => resized());
      bump();
      return () => { members.delete(member.element); bump(); };
    },
  };
  TabListContext.Provider({ value: list, get children() { kit.fill(root, props); return null; } });
  return root;
}

function tab(kit: ControlKit, props: PageProps): Value {
  const list = TabListContext();
  const selected = () => props.selected === true;
  const made = kit.control(props, TAB, {
    role: () => "tab",
    accessibilityState: () => ({ selected: selected() }),
    onPress: () => props.onPress ?? kit.idle,
  });
  if (list) kit.seam.reactive.cleanup(list.join({ element: made, selected, disabled: () => props.disabled === true, activate: () => kit.emit(made, props, "onPress", {}) }));
  kit.fill(made, props);
  return made;
}

export function defineTabs(kit: ControlKit): void {
  definePageComponent("Tabs", (props) => tabs(kit, props));
  definePageComponent("Tab", (props) => tab(kit, props));
}
