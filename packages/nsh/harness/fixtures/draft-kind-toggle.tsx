import { host, platform, View } from "nsh";

import { useSessionUIStore } from "@/sync/session-ui-store";

import { locale, showLocale } from "../../src/lib/i18n";
import { DraftKindToggle } from "../../src/ui/draft-kind-toggle";
import { draftKindToggleStates } from "../../src/ui/draft-kind-toggle.states";
import type { DraftKindToggleState } from "../../src/ui/draft-kind-toggle.states";
import { probe } from "../probe";

const recordSession = probe("select-session");
const recordLead = probe("select-lead");

function chooseDraftKind(lead: boolean) {
  const { newSessionDraft } = useSessionUIStore.getState();
  if (!newSessionDraft.open) return;
  if (lead) recordLead();
  else recordSession();
  if ((newSessionDraft.lead === true) !== lead) {
    useSessionUIStore.setState({ newSessionDraft: { ...newSessionDraft, lead: lead ? true : undefined } });
  }
}

function DraftKindFrames({ variant }: { variant?: DraftKindToggleState["fixture"] }) {
  const states = draftKindToggleStates.filter((state) => state.fixture === variant);
  const initial = states[0];
  const { newSessionDraft } = useSessionUIStore.getState();
  useSessionUIStore.setState({ newSessionDraft: { ...newSessionDraft, open: true, lead: initial?.lead ? true : undefined } });
  if (initial?.locale) void showLocale(initial.locale);

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background px-32 pt-24 pb-4 text-foreground antialiased">
      {(!initial?.locale || locale() === initial.locale) && states.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} class="flex-row items-start" style={{ width, direction }}>
          <DraftKindToggle testID={id} setDraftLead={chooseDraftKind} {...props} />
        </View>
      ))}
    </View>
  );
}

export function DraftKindToggleFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return <DraftKindFrames />;
}

export function DraftKindToggleTranslatedFixture() {
  return <DraftKindFrames variant="translated" />;
}

export function DraftKindToggleVSCodeFixture() {
  return <DraftKindFrames variant="vscode" />;
}
