import { host, platform, signal, View } from "nsh";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { NewFolderDialog } from "../../src/ui/new-folder-dialog";
import type { NewFolderDialogProps } from "../../src/ui/new-folder-dialog";
import { newFolderDialogId, newFolderDialogState, newFolderDialogStates } from "../../src/ui/new-folder-dialog.states";
import { probe } from "../probe";

function NewFolderDialogFrame(state: ReturnType<typeof newFolderDialogState>) {
  const id = (part: string) => newFolderDialogId(state.id, part);
  const active = signal<NewFolderDialogProps["request"]>(null);
  const makeRequest = () => ({
    projectLabel: state.projectLabel,
    create: (name: string) => probe(`create:${name}`)(),
  });
  if (state.open) active.set(makeRequest());
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  if (state.locale !== locale()) void showLocale(state.locale);

  return (
    <View testID="fixture" class="w-full flex-1 bg-background text-foreground" style={{ direction: state.direction }}>
      {locale() === state.locale ? (
        <>
          <View testID={id("frame")} class="w-full flex-1 items-start p-4" accessibilityElementsHidden={active() != null}>
            <Button
              testID={id("open")}
              variant="outline"
              label={t("sessions.sidebar.folders.newFolderTitle")}
              onPress={() => {
                probe("open")();
                active.set(makeRequest());
              }}
            />
            {active() == null ? <View testID={id("idle")} class="size-px" /> : null}
          </View>
          <NewFolderDialog
            testID={state.id}
            request={active()}
            sheet={state.sheet}
            closeNewFolderRequest={() => {
              probe("close")();
              active.set(null);
            }}
          />
        </>
      ) : null}
    </View>
  );
}

export function NewFolderDialogFixture() {
  return NewFolderDialogFrame(newFolderDialogState(String(host.params.state ?? host.params.unit ?? "")));
}

export const newFolderDialogFixtures = newFolderDialogStates.map((state): [string, typeof NewFolderDialogFixture] => [
  state.id,
  () => NewFolderDialogFrame(state),
]);
