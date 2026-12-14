import { signal, Text, View } from "nsh";

import { Button } from "../../src/ui/button";
import { PluginsPage } from "../../src/ui/plugins-page";
import type { PluginsPageProps } from "../../src/ui/plugins-page";
import { pluginEntryDraft, pluginEntryState, pluginFileDraft, pluginFileState, pluginPageStates } from "../../src/ui/plugins-page.states";
import type { PluginPageState } from "../../src/ui/plugins-page.states";
import { probe } from "../probe";

export function PluginsPageFixture() {
  const state = signal<PluginPageState>("entry");
  const draft = signal(pluginEntryDraft(pluginEntryState("entry")));
  const finish = signal<(() => void) | null>(null);
  const select = (next: PluginPageState) => {
    draft.set(next === "file" || next === "rtl" ? pluginFileDraft(pluginFileState(next)) : pluginEntryDraft(pluginEntryState(next)));
    state.set(next);
  };
  const editor = (): PluginsPageProps["editor"] => {
    const current = state();
    if (current === "grid") return { kind: "grid" };
    if (current === "file-loading" || current === "stale") return { kind: "loading" };
    if (current === "file-error") return { kind: "failed", file: pluginFileState(current) };
    if (current === "file" || current === "rtl") return { kind: "file", file: pluginFileState(current), draft: draft(), loading: false };
    const entry = pluginEntryState(current);
    return { kind: "entry", entry, draft: draft(), registryKey: entry.spec, blockedByConfig: current === "blocked" };
  };
  return (
    <View testID="fixture" class="self-start gap-2 bg-background p-4">
      <View class="flex-row flex-wrap gap-1">
        {pluginPageStates.map((item) => <Button testID={`plugins-state-${item}`} size="xs" variant="ghost" onPress={() => select(item)}><Text>{item}</Text></Button>)}
        <Button testID="plugins-finish-delete" size="xs" variant="ghost" onPress={() => finish()?.()}><Text>Finish delete</Text></Button>
      </View>
      <View testID="plugins-page-frame" style={{ width: state() === "rtl" ? 300 : 600, height: 680, direction: state() === "rtl" ? "rtl" : "ltr" }}>
        <PluginsPage editor={editor()} setDraft={draft.set} onSelect={() => select("grid")}
          requestSave={(current) => {
            if (current.kind === "entry") probe(`entry:${current.entry.id}:${current.draft.spec}:${current.draft.optionsJson}`)();
            else probe(`file:${current.file.id}:${current.draft.content}`)();
          }}
          deletePlugin={(target) => new Promise((resolve) => {
            probe(`delete:${target.kind}:${target.id}:${target.label}`)();
            finish.set(() => { resolve({ ok: true }); select("grid"); finish.set(null); });
          })}
          notify={(tone, text) => probe(`${tone}:${text}`)()}
        />
      </View>
    </View>
  );
}
