import { useLayoutEffect, useState } from "react";

import { ReferenceLinkChipButton } from "@/components/chat/message/parts/ReferenceLinkChipButton";
import { useContextWindowStore } from "@/lib/contextWindow/store";
import { opencodeClient } from "@/lib/opencode/client";
import { githubLikeDescriptor } from "@/lib/source-control/providers/descriptor.fixture";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { fixtureDirectory, referenceLinkChipButtonStates } from "../../../src/ui/reference-link-chip-button.states";
import { Tag } from "./tag";

export function ReferenceLinkChipButtonFixture() {
  const [sync] = useState(() => {
    const childStores = new ChildStoreManager();
    const runtimeKey = "reference:reference-link-chip-button";
    return {
      childStores,
      runtimeKey,
      sdk: opencodeClient.getSdkClient(),
      currentDirectory: { get: () => fixtureDirectory, subscribe: () => () => undefined },
      messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
    };
  });
  const baseUrl = referenceLinkChipButtonStates[0].props.url;
  const opened = useUIStore((state) => state.contextPanelByDirectory[fixtureDirectory]?.tabs.some(
    (tab) => tab.mode === "pr" && tab.targetPath === baseUrl,
  ) ?? false);

  useLayoutEffect(() => {
    const { projects } = useProjectsStore.getState();
    const { followedDirectory } = useContextWindowStore.getState();
    const { ordered, byId } = useSourceControlProviderRegistry.getState();
    const { contextPanelByDirectory } = useUIStore.getState();
    const github = githubLikeDescriptor();
    useProjectsStore.setState({ projects: [{ id: "fixture-app", path: fixtureDirectory }] });
    useContextWindowStore.setState({ followedDirectory: fixtureDirectory });
    useSourceControlProviderRegistry.setState({ ordered: [github], byId: new Map([[github.id, github]]) });
    useUIStore.setState({ contextPanelByDirectory: {} });
    return () => {
      useProjectsStore.setState({ projects });
      useContextWindowStore.setState({ followedDirectory });
      useSourceControlProviderRegistry.setState({ ordered, byId });
      useUIStore.setState({ contextPanelByDirectory });
      sync.messageLoader.dispose();
    };
  }, [sync]);

  return (
    <SyncRuntimeContext.Provider value={sync}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16, fontSize: 14 }}>
        {referenceLinkChipButtonStates.map(({ id, width, direction, props, disabled }) => {
          const frame = (
            <div
              key={id}
              dir={direction}
              data-testid={`${id}-frame`}
              style={{ display: "flex", alignItems: "center", width, height: 20 }}
            >
              <Tag id={id}>
                <ReferenceLinkChipButton {...props} />
              </Tag>
            </div>
          );
          return disabled ? (
            <fieldset key={id} disabled style={{ minInlineSize: 0, border: 0, padding: 0, margin: 0 }}>
              {frame}
            </fieldset>
          ) : frame;
        })}
        {opened ? <div data-testid="reference-link-chip-button-opened" style={{ width: 1, height: 1 }} /> : null}
      </div>
    </SyncRuntimeContext.Provider>
  );
}
