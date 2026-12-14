import { useLayoutEffect, useState } from "react";
import type { CSSProperties } from "react";

import { SidebarRefLinks } from "@/components/session/sidebar/sessions/SidebarRefLinks";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import type { SourceControlBindingRead, SourceControlIdentity } from "@/lib/api/types";
import { formatMessage, I18nProvider, useI18n } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { githubLikeDescriptor } from "@/lib/source-control/providers/descriptor.fixture";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";
import { repositoryBindingOwner } from "@/lib/source-control/repository-binding";
import { useGitStore } from "@/stores/useGitStore";

import { createWebAPIs } from "../../../../web/src/api/index";
import { completedStatusKey, referenceItems, sidebarRefLinksStates } from "../../../src/ui/sidebar-ref-links.states";
import { Tag, Tagger } from "./tag";

const readyRemotes = new Map(sidebarRefLinksStates.flatMap(({ directory, remote }) =>
  directory && remote ? [[directory, remote] as const] : [],
));

function frameStyle(width: number, direction: "ltr" | "rtl"): CSSProperties & { "--oc-ui-start": string } {
  return { width, "--oc-ui-start": direction === "rtl" ? "right" : "left" };
}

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

function tagRows(root: HTMLElement) {
  for (const state of sidebarRefLinksStates) {
    root.querySelector(`[data-testid="${state.id}"]`)?.querySelectorAll("button").forEach((row, index) => {
      const item = state.items[index];
      const id = `${state.id}-${item.key}`;
      row.setAttribute("data-testid", id);
      const parts = row.firstElementChild?.lastElementChild;
      parts?.firstElementChild?.setAttribute("data-testid", `${id}-label`);
      if (parts?.children[1]?.textContent === "·") parts.children[2]?.setAttribute("data-testid", `${id}-repository`);
      if (item.completed || item.status) parts?.lastElementChild?.setAttribute("data-testid", `${id}-status`);
      if (item.title) row.lastElementChild?.setAttribute("data-testid", `${id}-title`);
    });
  }
}

function ReferenceLinksFixture() {
  const { t } = useI18n();
  const [ready, setReady] = useState(false);
  const [api] = useState(() => {
    const web = createWebAPIs();
    return {
      ...web,
      sourceControl: {
        ...web.sourceControl,
        repositoryBinding,
        authStatus: async (identity: SourceControlIdentity) => ({ ...identity, connected: false, status: "disconnected" } as const),
      },
    };
  });

  useLayoutEffect(() => {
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
      if (!directory) continue;
      const entry = directories.get(directory);
      if (entry && discovery !== "pending") directories.set(directory, { ...entry, isGitRepo: discovery === "ready" });
      if (discovery !== "pending") nestedReposByRoot.set(directory, discovery === "failed" ? null : "unsupported");
    }
    useGitStore.setState({
      directories, nestedReposByRoot, activeDirectory: previousGit.activeDirectory,
      ensureStatus: async () => {}, ensureNestedRepos: async () => {},
    });

    const open = window.open;
    window.open = () => null;
    let mounted = true;
    void Promise.all([...readyRemotes.keys()].map((directory) =>
      repositoryBindingOwner.read(repositoryBindingOwner.scope(directory), api.sourceControl),
    )).then(() => { if (mounted) setReady(true); });
    return () => {
      mounted = false;
      window.open = open;
      useSourceControlProviderRegistry.setState(previousProviders);
      useGitStore.setState(previousGit);
    };
  }, [api]);

  if (!ready) return null;
  return (
    <RuntimeAPIContext.Provider value={api}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {sidebarRefLinksStates.map(({ id, width, direction, directory, items }) => (
          <div key={id} dir={direction} className="text-xs" data-testid={`${id}-frame`}
            style={frameStyle(width, direction)}>
            <Tag id={id}>
              <SidebarRefLinks
                items={referenceItems(items, direction === "rtl" ? formatMessage(arabic, completedStatusKey) : t(completedStatusKey))}
                directory={directory}
              />
            </Tag>
          </div>
        ))}
        <Tagger apply={tagRows} />
      </div>
    </RuntimeAPIContext.Provider>
  );
}

export function SidebarRefLinksFixture() {
  return <I18nProvider><ReferenceLinksFixture /></I18nProvider>;
}
