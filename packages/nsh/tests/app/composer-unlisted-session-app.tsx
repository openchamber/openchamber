import "../../src/host/install";

import { host, mount, View } from "nsh";

import type { ModelRef, Session } from "@/lib/opencode/model";
import { useConfigStore } from "@/stores/useConfigStore";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";

import { fixtureCatalog } from "../../harness/model-catalog";
import { ComposerHost } from "../../src/app/composer/ComposerHost";
import { Button } from "../../src/ui/button";
import { modelControlsSeed } from "../../src/ui/model-controls.states";
import { installComposerContextProviders } from "./composer-context-providers";
import { installComposerSync } from "./composer-sync";

const DIRECTORY = "/work/app/nested";

installComposerContextProviders();
installComposerSync(DIRECTORY, [{
  id: "ses_nested", projectId: "p1", directory: DIRECTORY, title: "Nested", created: 1, updated: 1, busy: false, cost: 0, subagents: 0, additions: 0, deletions: 0,
  ...(host.params.held === "folder" && { model: "anthropic/claude-opus-5-5" }),
}]);
const activateCatalog = () => useConfigStore.setState({
  ...JSON.parse(JSON.stringify({ ...modelControlsSeed, providers: fixtureCatalog(modelControlsSeed.providers) })),
  activeDirectoryKey: DIRECTORY,
});
useConfigStore.setState({ activateDirectory: async () => activateCatalog() });
useDirectoryStore.getState().setDirectory(DIRECTORY, { showOverlay: false });
activateCatalog();

const record = (model: ModelRef): Session => ({
  id: "ses_nested", projectID: "p1", directory: DIRECTORY, title: "Nested", cost: 0, model,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 1, idle: 2 },
});
const setModel = (providerID: string, id: string) => useGlobalSessionsStore.getState().upsertSessions([record({ providerID, id })]);
if (host.params.held !== "folder") setModel("anthropic", "claude-opus-5-5");

mount(() => (
  <View class="flex-1 bg-background">
    <ComposerHost sessionId="ses_nested" directory={DIRECTORY} draft={false} testID="composer-host" />
    <Button testID="switch-model" label="Switch the model elsewhere" onPress={() => setModel("openai", "gpt-5.5-mini")} />
  </View>
));
