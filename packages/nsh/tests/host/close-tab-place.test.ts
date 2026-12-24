import { afterEach, expect, test } from "nsh/test";

import { createCloseTabPlace, watchCloseTabTargets } from "../../src/host/close-tab-place";

const closed: string[] = [];
const releases: Array<() => void> = [];
const press = () => window.dispatchEvent(new Event("openchamber:close-tab"));
const hold = (place: ReturnType<typeof createCloseTabPlace>, name: string, priority?: number) => {
  const release = place.register(() => closed.push(name), priority);
  releases.push(release);
  return release;
};

afterEach(() => {
  for (const release of releases.splice(0)) release();
  closed.length = 0;
});

test("the shortcut closes a tab in the place used last", () => {
  const files = createCloseTabPlace();
  const terminal = createCloseTabPlace();
  hold(files, "file");
  hold(terminal, "shell");
  press();
  files.markUsed();
  press();
  terminal.markUsed();
  press();
  expect(closed).toEqual(["shell", "file", "shell"]);
});

test("a tab that is gone gives the shortcut to the next place", () => {
  const files = createCloseTabPlace();
  const terminal = createCloseTabPlace();
  const release = hold(files, "file");
  hold(terminal, "shell");
  files.markUsed();
  release();
  press();
  expect(closed).toEqual(["shell"]);
});

test("a covering page closes before the tabs, whichever was used last", () => {
  const main = createCloseTabPlace();
  const files = createCloseTabPlace();
  hold(main, "page", 1);
  hold(files, "file");
  files.markUsed();
  press();
  expect(closed).toEqual(["page"]);
});

test("the desktop learns when there is nothing left to close, and using a place changes nothing", () => {
  const seen: boolean[] = [];
  releases.push(watchCloseTabTargets((active) => seen.push(active)));
  const files = createCloseTabPlace();
  const release = hold(files, "file");
  files.markUsed();
  release();
  release();
  expect(seen).toEqual([false, true, false]);
});
