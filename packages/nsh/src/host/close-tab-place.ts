import { context } from "nsh";

import { registerCloseTabTarget } from "@/lib/closeTabTarget";

import "./window";

const NO_AREA = { current: null };

type Held = { close: () => void; priority: number; release: () => void };

export type RegisterCloseTab = (close: () => void, priority?: number) => () => void;

let active = 0;
const watchers = new Set<(active: boolean) => void>();
const count = (change: number) => {
  const before = active > 0;
  active += change;
  if (before !== active > 0) for (const watch of watchers) watch(active > 0);
};

export const watchCloseTabTargets = (watch: (active: boolean) => void): (() => void) => {
  watchers.add(watch);
  watch(active > 0);
  return () => { watchers.delete(watch); };
};

export const registerCloseTab: RegisterCloseTab = (close, priority = 0) => {
  const release = registerCloseTabTarget(close, NO_AREA, priority);
  count(1);
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    release();
    count(-1);
  };
};

export function createCloseTabPlace() {
  const held = new Set<Held>();
  const register: RegisterCloseTab = (close, priority = 0) => {
    const target: Held = { close, priority, release: registerCloseTab(close, priority) };
    held.add(target);
    return () => {
      held.delete(target);
      target.release();
    };
  };
  const markUsed = () => {
    for (const target of held) {
      const outdated = target.release;
      target.release = registerCloseTab(target.close, target.priority);
      outdated();
    }
  };
  return { register, markUsed };
}

export const RegisterCloseTabContext = context<RegisterCloseTab>(registerCloseTab);
