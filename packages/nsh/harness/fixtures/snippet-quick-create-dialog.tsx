import { host, platform, View } from "nsh";

import type { SnippetQuickCreate } from "@/stores/useSnippetsStore";

import { SnippetQuickCreateDialog } from "../../src/ui/snippet-quick-create-dialog";
import type { CreateSnippet, SnippetWriteResult } from "../../src/ui/snippet-quick-create-dialog";
import { snippetQuickCreateDialogState, snippetQuickCreateSnippets } from "../../src/ui/snippet-quick-create-dialog.states";
import { probe } from "../probe";

export function SnippetQuickCreateDialogFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const state = snippetQuickCreateDialogState(String(host.params.state ?? host.params.unit ?? ""));
  const request: SnippetQuickCreate = {
    name: state.name,
    content: state.content,
    onSaved: (name) => probe(`${state.id}:onSaved:${name}`)(),
  };
  const createSnippet: CreateSnippet = (name, content, options) => {
    probe(`${state.id}:createSnippet:${name}:${options?.scope ?? ""}:${content.length}`)();
    if (state.save === "pending") return new Promise<SnippetWriteResult>(() => undefined);
    if (state.save === "taken") return Promise.resolve({ ok: false, reason: "taken" });
    if (state.save === "failed") return Promise.resolve({ ok: false, reason: "failed" });
    return Promise.resolve({ ok: true });
  };
  return (
    <View
      testID="fixture"
      class="self-start bg-background text-foreground"
      style={{ width: state.frame.width, height: state.frame.height, direction: state.direction }}
    >
      <SnippetQuickCreateDialog
        testID={state.id}
        quickCreate={request}
        closeQuickCreate={probe(`${state.id}:closeQuickCreate`)}
        snippets={snippetQuickCreateSnippets}
        loadSnippets={() => {
          probe(`${state.id}:loadSnippets`)();
          return Promise.resolve(true);
        }}
        createSnippet={createSnippet}
      />
    </View>
  );
}
