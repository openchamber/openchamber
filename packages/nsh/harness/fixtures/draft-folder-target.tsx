import { cleanup, host, platform, signal, View } from "nsh";

import { useSessionUIStore } from "@/sync/session-ui-store";

import { applyLocale, locale, showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { DraftFolderTarget } from "../../src/ui/draft-folder-target";
import { draftFolderActions, draftFolderTargetStates, initialFolderName, renamedFolderName, type DraftFolderTargetState } from "../../src/ui/draft-folder-target.states";
import { probe } from "../probe";

function Fixture({ state }: { state: DraftFolderTargetState }) {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  const previous = locale();
  const ready = signal(false);
  let active = true;
  void showLocale(state.direction === "rtl" ? "ar" : "es").then((loaded) => { if (active) ready.set(loaded); });
  const { newSessionDraft } = useSessionUIStore.getState();
  useSessionUIStore.setState({ newSessionDraft: { ...newSessionDraft, open: state.props.open === true } });
  cleanup(() => {
    active = false;
    applyLocale(previous);
    useSessionUIStore.setState({ newSessionDraft });
  });
  const folder = signal(state.props.folderName);
  const inScope = signal(true);
  const actions = [() => folder.set(renamedFolderName), () => inScope.set(!inScope()), () => folder.set(null)];
  const interactive = state.id === draftFolderTargetStates[0].id;

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      <View testID={`${state.id}-frame`} class="flex-row" style={{ width: state.width, direction: state.direction }}>
        {ready() ? <DraftFolderTarget testID={state.id} folderName={inScope() ? folder() : null} /> : null}
      </View>
      {ready() && interactive ? (
        <View class="flex-row gap-2">
          {draftFolderActions.map(({ id, labelKey }, index) => (
            <Button testID={id} size="sm" variant="ghost"
              label={labelKey === "chat.chatInput.draftPicker.projectTitle" ? t(labelKey) : t(labelKey, { folderName: initialFolderName })}
              onPress={() => { probe(id)(); actions[index](); }}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

export function DraftFolderTargetFixture() {
  return <Fixture state={draftFolderTargetStates[0]} />;
}

export const draftFolderTargetFixtures = draftFolderTargetStates.map((state) => [state.id, () => <Fixture state={state} />] as const);
