import { signal, Text, View } from "nsh";

import type { SharePageGroup } from "@/lib/share-pages/api";

import { SharedPageCard } from "../../src/ui/shared-page-card";
import type { SharePageGroupState } from "../../src/ui/shared-page-card";
import { sharedPageCardStates, toolPartOf } from "../../src/ui/shared-page-card.states";
import type { SharedPageCardState } from "../../src/ui/shared-page-card.states";
import { probe } from "../probe";

function groupStateOf(state: SharedPageCardState): SharePageGroupState {
  const group = signal<SharePageGroup | null>(state.load === "ready" ? state.group : null);
  return {
    get group() {
      return group();
    },
    error: state.load === "failed" || state.load === "missing" ? "Could not read the shared page" : null,
    missing: state.load === "missing",
    turnedOff: false,
    sentBeforeTurnedOff: false,
    reload: async () => probe(`${state.id}:reload`)(),
    accept: (next) => {
      probe(`${state.id}:accept`)();
      group.set(next);
    },
    turnOff: probe(`${state.id}:turnOff`),
  };
}

export function SharedPageCardFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {sharedPageCardStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <SharedPageCard
            testID={state.id}
            part={toolPartOf(state)}
            page={state.page}
            plainPage={<Text>{state.page.title}</Text>}
            sharePageGroup={groupStateOf(state)}
            sendSharePageMessage={async (_session, _call, text) => {
              probe(`${state.id}:send:${text}`)();
              const group = state.group;
              if (!group) throw new Error("no group");
              return { ...group, recipients: group.recipients.map((recipient) => ({ ...recipient, status: "preparing" as const })) };
            }}
          />
        </View>
      ))}
    </View>
  );
}
