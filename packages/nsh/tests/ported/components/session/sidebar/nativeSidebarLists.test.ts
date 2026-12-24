import "../../../../../src/host/install";

import { signal } from "nsh";
import { afterEach, describe, expect, test } from "nsh/test";

import {
  bindNativeSidebarLists,
  nativeSidebarLists,
  type NativeDirectorySessions,
  type NativeSessionRow,
} from "../../../../../src/ported/components/session/sidebar/nativeSidebarLists";
import { sameData } from "../../../../../src/state/same-data";

const row = (id: string, title = id): NativeSessionRow => ({
  id, title, updated: 1, busy: false, projectId: "project", directory: "/repo", created: 1, cost: 0, metadata: '{"kept":[1,2]}',
});

let unbind: (() => void) | null = null;
afterEach(() => {
  unbind?.();
  unbind = null;
});

describe("the sidebar's session lists", () => {
  test("stay the same objects when a read brings the same content, and change only where it differs", () => {
    const entries = signal<readonly NativeDirectorySessions[]>([{ directory: "/repo", items: [row("a"), row("b")] }]);
    unbind = bindNativeSidebarLists({ sessions: () => ({ entries: entries() }) });
    const first = nativeSidebarLists();

    entries.set([{ directory: "/repo", items: [row("a"), row("b")] }]);
    expect(nativeSidebarLists() === first).toBe(true);

    entries.set([{ directory: "/repo", items: [row("a"), row("b", "renamed")] }]);
    const renamed = nativeSidebarLists();
    expect(renamed.sessions.map(({ title }) => title)).toEqual(["a", "renamed"]);
    expect(renamed.sessions[0] === first.sessions[0]).toBe(true);
    expect(renamed.loadedDirectories === first.loadedDirectories).toBe(true);

    entries.set([{ directory: "/repo", items: [row("b", "renamed"), row("a")] }]);
    expect(nativeSidebarLists().sessions.map(({ id }) => id)).toEqual(["b", "a"]);

    entries.set([{ directory: "/repo", items: [row("b", "renamed")] }]);
    expect(nativeSidebarLists().sessions.map(({ id }) => id)).toEqual(["b"]);
  });
});

describe("sameData", () => {
  test("compares content, order and kind", () => {
    const run = () => undefined;
    expect(sameData({ a: [1, { b: new Map([["k", new Set([1])]]) }], run }, { a: [1, { b: new Map([["k", new Set([1])]]) }], run })).toBe(true);
    expect(sameData([1, 2], [2, 1])).toBe(false);
    expect(sameData(new Map([["k", 1]]), new Map([["k", 2]]))).toBe(false);
    expect(sameData<object>(new Set(), new Map())).toBe(false);
    expect(sameData<object>({ a: undefined }, {})).toBe(false);
    expect(sameData<object>([], {})).toBe(false);
    expect(sameData({ run }, { run: () => undefined })).toBe(false);
    expect(sameData(new Date(1), new Date(2))).toBe(false);
  });
});
