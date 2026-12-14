import { useState } from "react";

import { ReferenceBranchRow } from "@/components/references/ReferenceBranchRow";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import type { SourceControlBindingRead } from "@/lib/api/types";
import { I18nProvider } from "@/lib/i18n";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";

import { createWebAPIs } from "../../../../web/src/api/index";
import { referenceBranchContext, referenceBranchDescriptors, referenceBranchRowStates } from "../../../src/ui/reference-branch-row.states";
import type { ReferenceBranchRowState } from "../../../src/ui/reference-branch-row.states";
import { Tagger } from "./tag";

const descriptors = [referenceBranchDescriptors.changeable, referenceBranchDescriptors.fixed];
useSourceControlProviderRegistry.setState({
  ordered: descriptors,
  byId: new Map(descriptors.map((descriptor) => [descriptor.id, descriptor])),
  holdsList: true,
  status: "ready",
});

const endpoint = { displayUrl: "https://forge.example.com/acme/app.git", fingerprint: "fetch-origin" };

const bindingRead = (state: ReferenceBranchRowState, directory: string): SourceControlBindingRead => {
  const context = referenceBranchContext(directory, state.reference.provider);
  const repository = { repositoryId: context.repositoryId, configRevision: "config-1", bare: false, remotes: [{ name: "origin", fetch: endpoint, push: endpoint }] };
  return {
    status: "bound",
    revision: context.bindingRevision,
    repository,
    binding: {
      repositoryId: context.repositoryId,
      configRevision: "config-1",
      revision: context.bindingRevision,
      state: "bound",
      providers: state.bound
        ? [{ provider: context.provider, instance: context.instance, accountId: context.accountId, primaryRemote: "origin", readiness: "ready", endpoint }]
        : [],
      remotes: [],
      auxiliary: [],
    },
  };
};

function Row({ state }: { state: ReferenceBranchRowState }) {
  const [api] = useState(() => {
    const web = createWebAPIs();
    return {
      ...web,
      sourceControl: {
        ...web.sourceControl,
        repositoryBinding: async (directory: string) => bindingRead(state, directory),
        projectBranches: async () => ["main", "develop", "release/1.0"],
      },
    };
  });
  return (
    <RuntimeAPIContext.Provider value={api}>
      <dl
        data-testid={state.id}
        dir={state.direction}
        className="grid grid-cols-[max-content_minmax(0,1fr)] items-center gap-x-4 gap-y-1.5"
        style={{ width: state.width }}
      >
        <ReferenceBranchRow
          reference={state.reference}
          branchHeads={state.branchHeads}
          directory={state.directory}
          branchWriteAccess={state.branchWriteAccess}
          onChanged={state.withOnChanged ? async () => undefined : undefined}
        />
      </dl>
    </RuntimeAPIContext.Provider>
  );
}

export function ReferenceBranchRowFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {referenceBranchRowStates.map((state) => <Row key={state.id} state={state} />)}
          <Tagger
            apply={(root) => {
              for (const state of referenceBranchRowStates) {
                const scope = root.querySelector(`[data-testid="${state.id}"]`);
                scope?.querySelector("dt")?.setAttribute("data-testid", `${state.id}-row-label`);
                scope?.querySelector("dd")?.setAttribute("data-testid", `${state.id}-row-value`);
                scope?.querySelector("dd button")?.setAttribute("data-testid", `${state.id}-row-change-base`);
              }
            }}
          />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
