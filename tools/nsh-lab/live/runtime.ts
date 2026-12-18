import { batch, signal } from "nsh";

// One weakly lived realm per version. The map stores factories, never component instances.
const slots = new Map();
const slot = (key) => {
  let value = slots.get(key);
  if (!value) {
    value = signal(null);
    slots.set(key, value);
  }
  return value;
};
export function read(key, original, run) {
  const replacement = slot(key)();
  return replacement ? run(replacement) : original();
}
let revision = 0;
let undo;
function replace(updates) {
  batch(() => {
    for (const [key, replacement] of updates) slot(key).set(replacement);
  });
}
globalThis.__ocLive = {
  get revision() { return revision; },
  apply(previous, code) {
    if (revision !== previous) throw Error("stale live revision");
    const updates = new Function("modules", '"use strict";' + code)(globalThis.__nsh_browser_realm.modules);
    for (const [key, replacement] of updates) {
      if (key !== String(key) || !/^[a-f0-9]{16}:\d+$/.test(key)) {
        throw Error("invalid live slot");
      }
      if (replacement !== null && !(replacement instanceof Function)) {
        throw Error("invalid replacement");
      }
    }
    undo = updates.map(([key]) => [key, slot(key)()]);
    revision++;
    replace(updates);
    return revision;
  },
  rollback(previous) {
    if (revision === previous) return revision;
    if (revision !== previous + 1 || !undo) throw Error("cannot roll back this revision");
    replace(undo);
    undo = undefined;
    return --revision;
  }
};
