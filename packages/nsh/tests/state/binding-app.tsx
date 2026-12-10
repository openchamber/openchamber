import { Storage, Text, View, mount, signal } from "nsh";
import { createStore, type StoreApi } from "zustand/vanilla";

import { memo, scoped, select, selectIn, track } from "../../src/state/bind";
import { create, useStore } from "../../src/state/zustand";
import { shallow } from "../../src/state/zustand-shallow";
import { useProjectSessionLists } from "@/components/session/sidebar/projects/useProjectSessionLists";
import type { SessionOwnershipIndex } from "@/components/session/sidebar/sessions/sessionOwnership";
import type { Session } from "@/lib/opencode/model";
import { getRuntimeKey, switchRuntimeEndpoint } from "@/lib/runtime-switch";
import { createLeadAvatarPicks, useShownLeadAvatar } from "@/sync/lead-avatar-picks";
import { ROWS, RUNS_KEY } from "./binding-keys";

type Item = { id: string; label: string; done: boolean };
type ListState = { items: Item[]; rename(index: number, label: string): void; toggle(index: number): void; touch(): void };

const runs: Record<string, number> = {};

function ran(name: string) {
  runs[name] = (runs[name] ?? 0) + 1;
  void Storage.setItem(RUNS_KEY, JSON.stringify(runs));
}

const useList = create<ListState>()((set) => ({
  items: Array.from({ length: ROWS }, (_, index) => ({ id: `item-${index}`, label: `Item ${index}`, done: false })),
  rename: (index, label) => set((state) => ({ items: state.items.map((item, at) => (at === index ? { ...item, label } : item)) })),
  toggle: (index) => set((state) => ({ items: state.items.map((item, at) => (at === index ? { ...item, done: !item.done } : item)) })),
  touch: () => set({}),
}));

const doneCount = (state: ListState) => state.items.filter((item) => item.done).length;

const useDoneLabel = (prefix: string) => `${prefix} ${useList(doneCount)}`;

type DirState = { title: string; rename(title: string): void };

const directories = new Map<string, StoreApi<DirState>>();
const pins: string[] = [];

const directoryOwner = {
  ensure(directory: string) {
    let store = directories.get(directory);
    if (!store) {
      store = createStore<DirState>()((set) => ({ title: `Title of ${directory}`, rename: (title) => set({ title }) }));
      directories.set(directory, store);
    }
    return store;
  },
  pin(directory: string) {
    pins.push(`pin:${directory}`);
    void Storage.setItem("__pins__", pins.join("\n"));
  },
  unpin(directory: string) {
    pins.push(`unpin:${directory}`);
    void Storage.setItem("__pins__", pins.join("\n"));
  },
};

const pickAvatar = createLeadAvatarPicks(() => new Promise<void>(() => undefined));

const ownership = (sessions: number): SessionOwnershipIndex => ({
  bySessionId: new Map(),
  sessionsByProject: new Map([["p0", new Array<Session>(sessions)]]),
  archivedSessionsByProject: new Map(),
  sessionsByScope: new Map(),
  directoryResolutions: 0,
});

function Row(props: { index: number }) {
  const label = select(useList, (state) => state.items[props.index].label);
  return (
    <Text testID={`row-${props.index}`}>
      {(() => {
        ran(`row-${props.index}`);
        return label();
      })()}
    </Text>
  );
}

function NaiveRow(props: { index: number }) {
  return (
    <Text testID={`naive-${props.index}`}>
      {(() => {
        ran(`naive-${props.index}`);
        return track(useList).items[props.index].label;
      })()}
    </Text>
  );
}

function Button(props: { id: string; onPress: () => void }) {
  return (
    <View testID={props.id} role="button" accessibilityLabel={props.id} onPress={props.onPress}>
      <Text>{props.id}</Text>
    </View>
  );
}

function BindingApp() {
  const done = select(useList, doneCount);
  const doneIds = (state: ListState) => state.items.filter((item) => item.done).map((item) => item.id);
  const shallowIds = select(useList, doneIds, shallow);
  const plainIds = select(useList, doneIds);
  const doneLabel = memo(() => useDoneLabel("Done:"));
  const directory = signal<string | null>("/a");
  const store = scoped(directory, directoryOwner);
  const title = selectIn(store, (state) => state.title, "");
  const avatar = memo(() => useShownLeadAvatar("ses_a", { icon: "cat", color: null }).icon);
  const owned = signal(ownership(1));
  const listed = memo(() => useProjectSessionLists({ ownership: owned() }).getSessionsForProject("p0").length);
  const naive = Array.from({ length: 5 }, (_, index) => index);
  const items = Array.from({ length: ROWS }, (_, index) => index);
  return (
    <View testID="fixture" class="flex-1">
      <Each of={items}>{(index) => <Row index={index()} />}</Each>
      <Each of={naive}>{(index) => <NaiveRow index={index()} />}</Each>
      <Text testID="done">
        {(() => {
          ran("done");
          return String(done());
        })()}
      </Text>
      <Text testID="done-ids">
        {(() => {
          ran("done-ids");
          return shallowIds().join(",");
        })()}
      </Text>
      <Text testID="done-ids-plain">
        {(() => {
          ran("done-ids-plain");
          return plainIds().join(",");
        })()}
      </Text>
      <Text testID="done-label">
        {(() => {
          ran("done-label");
          return doneLabel();
        })()}
      </Text>
      <Text testID="title">
        {(() => {
          ran("title");
          return title();
        })()}
      </Text>
      <Text testID="runtime">
        {(() => {
          ran("runtime");
          return getRuntimeKey();
        })()}
      </Text>
      <Text testID="avatar">
        {(() => {
          ran("avatar");
          return `avatar:${avatar()}`;
        })()}
      </Text>
      <Text testID="listed">{`p0 sessions:${listed()}`}</Text>
      <Text testID="whole">{String(useStore(useList, (state) => state.items.length))}</Text>
      <Button id="rename-7" onPress={() => useList.getState().rename(7, "Renamed")} />
      <Button id="toggle-3" onPress={() => useList.getState().toggle(3)} />
      <Button id="touch" onPress={() => useList.getState().touch()} />
      <Button id="dir-b" onPress={() => directory.set("/b")} />
      <Button id="dir-none" onPress={() => directory.set(null)} />
      <Button id="rename-a" onPress={() => directoryOwner.ensure("/a").getState().rename("A renamed")} />
      <Button id="rename-b" onPress={() => directoryOwner.ensure("/b").getState().rename("B renamed")} />
      <Button id="pick-a" onPress={() => pickAvatar("ses_a", { at: 1, avatar: { icon: "bear", color: null } }, () => undefined)} />
      <Button id="pick-b" onPress={() => pickAvatar("ses_b", { at: 1, avatar: { icon: "bunny", color: null } }, () => undefined)} />
      <Button id="two-sessions" onPress={() => owned.set(ownership(2))} />
      <Button id="runtime-b" onPress={() => switchRuntimeEndpoint({ apiBaseUrl: "https://b.test", runtimeKey: "runtime-b" })} />
    </View>
  );
}

mount(BindingApp);
