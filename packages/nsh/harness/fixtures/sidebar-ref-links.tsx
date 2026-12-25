import { cleanup, host, View } from "nsh";
import { addTranslations, t as catalogText } from "nsh/i18n";

import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import type { SourceControlBindingRead } from "@/lib/api/types";
import { githubLikeDescriptor } from "@/lib/source-control/providers/descriptor.fixture";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";
import { useGitStore } from "@/stores/useGitStore";

import { t } from "../../src/lib/i18n";
import ar from "../../src/lib/i18n/catalogs/ar.json";
import { provide, provideToEveryHook } from "../../src/state/hooks/use-hook";
import { bridgeRuntimeAPIs } from "../../src/state/runtime-apis-bridge";
import { SidebarRefLinks } from "../../src/ui/sidebar-ref-links";
import { completedStatusKey, referenceItems, sidebarRefLinksStates } from "../../src/ui/sidebar-ref-links.states";
import { probe } from "../probe";

const readyRemotes = new Map(sidebarRefLinksStates.flatMap(({ directory, remote }) =>
  directory && remote ? [[directory, remote] as const] : [],
));

const repositoryBinding = async (directory: string): Promise<SourceControlBindingRead> => {
  const displayUrl = readyRemotes.get(directory);
  if (!displayUrl) throw new Error(`Unexpected repository read: ${directory}`);
  const endpoint = { displayUrl, fingerprint: displayUrl };
  return {
    status: "missing",
    binding: null,
    revision: 1,
    repository: { repositoryId: directory, configRevision: "1", bare: false, remotes: [{ name: "origin", fetch: endpoint, push: endpoint }] },
  };
};

function installRepositories() {
  const web = bridgeRuntimeAPIs();
  const apis = {
    ...web,
    sourceControl: {
      ...web.sourceControl,
      repositoryBinding,
      authStatus: async (identity: Parameters<typeof web.sourceControl.authStatus>[0]) => ({ ...identity, connected: false, status: "disconnected" } as const),
    },
  };
  provideToEveryHook(provide(RuntimeAPIContext, () => apis));
  const provider = githubLikeDescriptor();
  const previousProviders = useSourceControlProviderRegistry.getState();
  const previousGit = useGitStore.getState();
  useSourceControlProviderRegistry.setState({ ordered: [provider], byId: new Map([[provider.id, provider]]), status: "ready" });
  for (const { directory } of sidebarRefLinksStates) {
    if (directory) previousGit.setActiveDirectory(directory);
  }
  const directories = new Map(useGitStore.getState().directories);
  const nestedReposByRoot = new Map(previousGit.nestedReposByRoot);
  for (const { directory, discovery } of sidebarRefLinksStates) {
    if (!directory || discovery === "pending") continue;
    const entry = directories.get(directory);
    if (entry) directories.set(directory, { ...entry, isGitRepo: discovery === "ready" });
    nestedReposByRoot.set(directory, discovery === "failed" ? null : "unsupported");
  }
  useGitStore.setState({
    directories, nestedReposByRoot, activeDirectory: previousGit.activeDirectory,
    ensureStatus: async () => {}, ensureNestedRepos: async () => {},
  });
  cleanup(() => {
    useSourceControlProviderRegistry.setState(previousProviders);
    useGitStore.setState(previousGit);
  });
}

export function SidebarRefLinksFixture() {
  installRepositories();
  addTranslations({ ar });
  const openTrackerItem = host.params.externalFallback === "true" ? undefined
    : (...args: [string, string | null, object]) => probe(JSON.stringify(args))();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {sidebarRefLinksStates.map(({ id, width, direction, directory, items }) => (
        <View testID={`${id}-frame`} class="text-[12px] leading-[16px] antialiased" style={{ width, direction }}
          focusable={false} onPress={probe("parent")}>
          <SidebarRefLinks
            testID={id}
            items={referenceItems(items, direction === "rtl" ? catalogText(completedStatusKey, { locale: "ar" }) : t(completedStatusKey))}
            directory={directory}
            openTrackerItem={openTrackerItem}
          />
        </View>
      ))}
    </View>
  );
}
