import { Storage, Text, View, mount, signal } from "nsh";
import { createContext, useContext } from "react";
import { create } from "zustand";

import type { SourceControlRepositoryContext } from "@/lib/api/types";
import { switchRuntimeEndpoint } from "@/lib/runtime-switch";
import { useExistingRepositorySummary } from "@/components/session/useExistingRepositorySummary";
import { useSessionRowMenuState } from "@/components/session/sidebar/sessions/useSessionRowMenuState";
import { createLeadAvatarPicks, useShownLeadAvatar } from "@/sync/lead-avatar-picks";
import { provide, useHook } from "../../src/state/hooks/use-hook";
import { HOSTS, RUNS_KEY } from "./use-hook-keys";

const runs: Record<string, number> = {};
const requests: string[] = [];

function ran(name: string) {
  runs[name] = (runs[name] ?? 0) + 1;
  void Storage.setItem(RUNS_KEY, JSON.stringify({ runs, requests }));
}

const pending = new Map<string, Array<(context: SourceControlRepositoryContext) => void>>();

const context = (directory: string): SourceControlRepositoryContext => ({
  repositoryId: `repo:${directory}`,
  configRevision: "1",
  bare: false,
  remotes: [],
});

const apis = {
  sourceControl: {
    repositoryContext: (directory: string) =>
      new Promise<SourceControlRepositoryContext>((resolve) => {
        requests.push(directory);
        ran("request");
        pending.set(directory, [...(pending.get(directory) ?? []), resolve]);
      }),
  },
  git: {},
};

const resolveAll = (directory: string) => {
  for (const resolve of pending.get(directory) ?? []) resolve(context(directory));
  pending.delete(directory);
};

const Theme = createContext("default");

const useNoise = create<{ tick: number }>()(() => ({ tick: 0 }));
const stream = signal(0);
const pickAvatar = createLeadAvatarPicks(() => new Promise<void>(() => undefined));

function Host(props: { index: number; directory: () => string }) {
  const summary = useHook(() => {
    ran(`render-${props.index}`);
    return useExistingRepositorySummary(props.directory(), apis, true);
  });
  return (
    <Text testID={`host-${props.index}`}>
      {(() => {
        ran(`view-${props.index}`);
        const value = summary();
        return `${props.index}:${value ? value.repositoryId : "none"}`;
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

function HookApp() {
  const directories = Array.from({ length: HOSTS }, (_, index) => signal(`/repo/${index}`));
  const openKey = signal<string | null>(null);
  const menu = useHook(() => {
    ran("render-menu");
    return useSessionRowMenuState({
      menuInstanceKey: "row-1",
      contextMenuInstanceKey: null,
      openSidebarMenuKey: openKey(),
      setOpenSidebarMenuKey: (key) => openKey.set(key),
      hasDeferredCloseWork: () => true,
      onCloseComplete: () => undefined,
    });
  });
  const avatar = useHook(() => {
    ran("render-avatar");
    return useShownLeadAvatar("ses_a", { icon: "cat", color: null }).icon;
  });
  const theme = signal("light");
  const themed = useHook(() => {
    ran("render-theme");
    return useContext(Theme);
  }, [provide(Theme, theme)]);
  const unprovided = useHook(() => useContext(Theme));
  return (
    <View testID="fixture" class="flex-1">
      <Each of={directories}>{(directory, index) => <Host index={index()} directory={directory()} />}</Each>
      <Text testID="menu">{`menu:${String(menu().isMenuOpen)}`}</Text>
      <Text testID="avatar">{`avatar:${avatar()}`}</Text>
      <Text testID="theme">{`theme:${themed()}:${unprovided()}`}</Text>
      <Text testID="stream">{`stream:${stream()}`}</Text>
      <Button id="resolve-3" onPress={() => resolveAll("/repo/3")} />
      <Button id="resolve-5-old" onPress={() => resolveAll("/repo/5")} />
      <Button id="resolve-5-new" onPress={() => resolveAll("/repo/5b")} />
      <Button id="move-5" onPress={() => directories[5].set("/repo/5b")} />
      <Button id="open-menu" onPress={() => openKey.set("row-1")} />
      <Button id="close-menu" onPress={() => menu().handleMenuOpenChange(false)} />
      <Button id="pick-b" onPress={() => pickAvatar("ses_b", { at: 1, avatar: { icon: "bear", color: null } }, () => undefined)} />
      <Button id="pick-a" onPress={() => pickAvatar("ses_a", { at: 1, avatar: { icon: "bear", color: null } }, () => undefined)} />
      <Button
        id="stream-1000"
        onPress={() => {
          for (let step = 0; step < 1000; step++) {
            stream.set(step + 1);
            useNoise.setState({ tick: step });
          }
        }}
      />
      <Button id="theme-dark" onPress={() => theme.set("dark")} />
      <Button id="runtime-b" onPress={() => switchRuntimeEndpoint({ apiBaseUrl: "https://b.test", runtimeKey: "runtime-b" })} />
      <Button id="resolve-7" onPress={() => resolveAll("/repo/7")} />
    </View>
  );
}

mount(HookApp);
