import { host, signal, View } from "nsh";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { TerminalTabRenameDialog } from "../../src/ui/terminal-tab-rename-dialog";
import { terminalRenameOpeningLabel, terminalRenameState } from "../../src/ui/terminal-tab-rename-dialog.states";
import { probe } from "../probe";

export function TerminalTabRenameDialogFixture() {
  const state = terminalRenameState(String(host.params.state ?? host.params.unit ?? ""));
  const label = signal(state.props.currentLabel);
  const renamed = probe(`${state.id}:rename`);
  const closed = probe(`${state.id}:close`);
  if (locale() !== state.locale) void showLocale(state.locale);

  return (
    <View testID="fixture" class="w-full flex-1 bg-background p-4 text-foreground" style={{ direction: state.direction }}>
      {locale() === state.locale ? (
        <>
          <View accessibilityElementsHidden={label() !== null} class="items-start">
            <Button
              testID={`${state.id}-trigger`}
              size="sm"
              variant="ghost"
              label={t("terminalView.tabs.renameDialog.title")}
              onPress={() => label.set(terminalRenameOpeningLabel(state))}
            />
          </View>
          <TerminalTabRenameDialog
            testID={state.id}
            currentLabel={label()}
            bottomSheet={state.props.bottomSheet}
            onRename={(next) => {
              renamed();
              probe(`${state.id}:label:${next}`)();
            }}
            onClose={() => {
              closed();
              label.set(null);
            }}
          />
        </>
      ) : null}
    </View>
  );
}
