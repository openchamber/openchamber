import { View } from "nsh";

import { useProjectsStore } from "@/stores/useProjectsStore";

import { SessionDraftRow } from "../../src/ui/session-draft-row";
import { SESSION_DRAFT_ROW_PROJECTS, sessionDraftRowStates } from "../../src/ui/session-draft-row.states";
import { probe } from "../probe";

export function SessionDraftRowFixture() {
  useProjectsStore.setState({ projects: SESSION_DRAFT_ROW_PROJECTS });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {sessionDraftRowStates.map(({ id, width, direction, draft, selected, branch, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <SessionDraftRow
            testID={id}
            {...props}
            draft={draft}
            selected={selected}
            branch={branch ?? null}
            setSessionSwitcherOpen={(open) => probe(`${id}:setSessionSwitcherOpen:${String(open)}`)()}
            onOpen={probe(`${id}:open`)}
            onDiscard={probe(`${id}:discard`)}
          />
        </View>
      ))}
    </View>
  );
}
