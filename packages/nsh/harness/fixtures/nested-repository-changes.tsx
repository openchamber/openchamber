import { host, View } from "nsh";

import { NestedRepositoryChanges } from "../../src/ui/nested-repository-changes";
import { directory, findKeyPrefix, fixtureGit, nestedChangesState } from "../../src/ui/nested-repository-changes.states";
import type { GitPathUnavailableReason } from "@/lib/api/git-path-diff";
import { probe } from "../probe";

class FixtureUnavailable extends Error {
  constructor(readonly reason: GitPathUnavailableReason) { super(reason); }
}

export function NestedRepositoryChangesFixture() {
  const state = nestedChangesState(String(host.params.state ?? ""));
  const record = (name: string) => probe(name)();
  const git = fixtureGit(state, record, (reason) => new FixtureUnavailable(reason));
  const reveal = state.expanded && state.autoReveal ? { key: `${findKeyPrefix}${state.expanded}`, nonce: 1 } : null;
  return (
    <View testID="fixture" class="self-start bg-background p-4 text-foreground" style={{ direction: state.rtl ? "rtl" : "ltr" }}>
      <View testID={`${state.id}-frame`} style={{ width: state.width }}>
        <NestedRepositoryChanges testID={state.id} directory={directory} revision={1} renderSideBySide={false} wrapLines hideWhitespace={false} findKeyPrefix={findKeyPrefix} findReveal={reveal} git={git} initialExpandedPaths={state.expanded && !state.autoReveal ? [state.expanded] : undefined}
          unavailableReason={(error) => error instanceof FixtureUnavailable ? error.reason : undefined}
          addProject={async (path) => { record(`project:${path}`); return state.projectFails ? null : { id: "nested-project", path }; }}
          openNewSessionDraft={({ selectedProjectId, directoryOverride }) => record(`draft:${selectedProjectId}:${directoryOverride}`)} />
      </View>
    </View>
  );
}
