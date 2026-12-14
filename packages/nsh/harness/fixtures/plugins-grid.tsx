import { host, signal, Text, View } from "nsh";

import { PluginsGrid } from "../../src/ui/plugins-grid";
import type { PluginsGridProps } from "../../src/ui/plugins-grid";
import { pluginRegistryKey, pluginsGridStates, pluginsID } from "../../src/ui/plugins-grid.states";
import { probe } from "../probe";

function GridFrame({ state }: { state: typeof pluginsGridStates[number] }) {
  const id = pluginsID(state.id);
  const entries = signal(state.entries ?? []);
  const policy = signal(state.policy);
  const replies = new Map<string, (result: { ok: boolean }) => void>();
  const data: NonNullable<PluginsGridProps["data"]> = {
    get entries() { return entries(); },
    files: state.files ?? [],
    setSelected: (entryId) => {
      const entry = entries().find((entry) => entry.id === entryId);
      probe(`${id}:select:${entryId}:${JSON.stringify(entry?.options ?? null)}`)();
    },
    loadPlugins: async () => true,
    loadRegistryInfo: async () => { probe(`${id}:refresh`)(); return true; },
    checkUpdates: async () => { probe(`${id}:check`)(); return true; },
    isLoadingRegistry: state.refreshing === true,
    isCheckingUpdates: false,
    runtimeScope: id,
    runtime: state.state === "failed" ? { kind: "failed", scope: id } : state.state === "idle" ? { kind: "idle" } : { kind: "ready", scope: id, plugins: state.runtime ?? [] },
    registryFor: (entry) => state.registry?.[pluginRegistryKey(entry)],
    packageIsUpdating: () => false,
    updateToLatest: async (entry) => { probe(`${id}:registry-update:${entry}`)(); return { ok: true }; },
    updatePackage: async (target) => { probe(`${id}:package-update:${target}`)(); return true; },
    setEntryEnabled: async (entry, enabled) => {
      probe(`${id}:toggle:${entry}:${enabled}`)();
      if (state.id === "parallel") return new Promise((resolve) => { replies.set(entry, resolve); });
      entries.set(entries().map((item) => item.id === entry ? { ...item, switchState: enabled ? "on" : "off" } : item));
      return { ok: true };
    },
    setFileEnabled: async (entry, enabled) => { probe(`${id}:file-toggle:${entry}:${enabled}`)(); return { ok: true }; },
    bumpPolicyRevision: () => undefined,
    get policy(): NonNullable<PluginsGridProps["data"]>["policy"] {
      const mode = policy();
      return {
        status: mode === "error" ? "error" : "ready", hasRead: mode !== "error",
        isBlocked: (resource) => mode === "deny" && resource.startsWith("plugin:users-"),
        isBlockedByRule: (resource) => mode === "deny" && resource.startsWith("plugin:users-"),
        isAllowedByRule: () => mode === "allow",
      };
    },
  };
  return (
    <View testID={`${id}-frame`} style={{ width: state.width, height: 465, direction: state.direction ?? "ltr" }}>
      {host.params.only && state.id === "parallel" ? (
        <View class="flex-row gap-2">
          {["first", "second"].map((entry) => <View testID={`finish-${entry}`} role="button" onPress={() => replies.get(entry)?.({ ok: true })}><Text>{entry}</Text></View>)}
        </View>
      ) : null}
      {host.params.only && state.id === "deny" ? <View testID="clear-policy" role="button" onPress={() => policy.set(undefined)}><Text>Clear policy</Text></View> : null}
      <PluginsGrid testID={id} data={data} onAdd={probe(`${id}:add`)} onDelete={(target) => probe(`${id}:delete:${JSON.stringify(target)}`)()} />
    </View>
  );
}

export function PluginsGridFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {pluginsGridStates.filter(({ id }) => !host.params.only || host.params.only === id).map((state) => <GridFrame state={state} />)}
    </View>
  );
}
