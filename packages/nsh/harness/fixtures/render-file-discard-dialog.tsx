import { host, signal, View } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { renderFileDiscardDialog } from "../../src/ui/render-file-discard-dialog";
import { fileDiscardState, renderFileDiscardDialogStates } from "../../src/ui/render-file-discard-dialog.states";
import { probe } from "../probe";

export function FileDiscardDialogFixture() {
  const state = fileDiscardState(String(host.params.state ?? host.params.unit ?? ""));
  const { id, width, height, direction, locale, props } = state;
  const ready = signal(locale === "en");
  if (locale !== "en") void showLocale(locale).then((loaded) => ready.set(loaded));
  const canvas = signal(props.confirmDiscardOpen ?? false);
  const drafts = signal(props.paths !== undefined);
  const open = () => canvas() || drafts();
  const startsClosed = !open();
  const discardCanvas = probe(`${id}:discardAndContinue`);
  const discardDrafts = probe(`${id}:discardDraftsAndClose`);
  const saveCanvas = probe(`${id}:saveAndContinue`);
  const saveDrafts = probe(`${id}:saveDraftsAndClose`);
  const keepCanvas = probe(`${id}:keepCanvas`);
  const pending = { paths: props.paths ?? [], close: () => drafts.set(false) };
  let retrySave = state.retrySave;

  return (
    <View testID="fixture" class="bg-background text-foreground" style={{ width, height, direction }}>
      {ready() ? (
        <>
          {startsClosed || !open() ? (
            <View class="items-start p-4" accessibilityElementsHidden={open()}>
              <Button testID={`${id}-trigger`} label={t("filesView.unsaved.title")} onPress={() => canvas.set(true)} />
            </View>
          ) : null}
          {renderFileDiscardDialog({
            testID: id,
            closeState: {
              get confirmDiscardOpen() { return canvas(); },
              setConfirmDiscardOpen: (next) => {
                if (next === true) keepCanvas();
              },
            },
            draft: { isSaving: props.isSaving },
            fileClosing: {
              get askedDraftClose() { return drafts() ? pending : null; },
              savingDrafts: props.savingDrafts,
              discardAndContinue: () => { discardCanvas(); canvas.set(false); },
              discardDraftsAndClose: () => { discardDrafts(); pending.close(); },
              saveAndContinue: async () => { saveCanvas(); canvas.set(false); },
              saveDraftsAndClose: async () => {
                saveDrafts();
                if (retrySave) {
                  retrySave = false;
                  return;
                }
                pending.close();
              },
            },
          })}
        </>
      ) : null}
    </View>
  );
}

export const fileDiscardDialogStateFixtures = renderFileDiscardDialogStates.map(
  ({ id }) => [id, FileDiscardDialogFixture] as const,
);
