import { host, platform, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { ComposerActionButtons } from "../../src/ui/composer-action-buttons";
import { composerActionButtonsInsets, composerActionButtonsStates } from "../../src/ui/composer-action-buttons.states";
import type { ComposerActionButtonsState } from "../../src/ui/composer-action-buttons.states";
import { probe } from "../probe";

const { horizontal, vertical, gap, actionGap } = composerActionButtonsInsets;

function ActionsFixture({ mode }: { mode: ComposerActionButtonsState["mode"] }) {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  if (mode === "offline") void showLocale("ar");
  return (
    <View testID="fixture" class="self-start items-start bg-background text-foreground antialiased" style={{ paddingHorizontal: horizontal, paddingVertical: vertical, gap }}>
      {mode !== "offline" || locale() === "ar" ? composerActionButtonsStates.filter((state) => state.mode === mode).map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} class="bg-oc-composer-background" style={{ width, direction }}>
          <View testID={id} class="flex-row items-center" style={{ gap: actionGap }}>
            <ComposerActionButtons {...props} testID={id} onPrimaryAction={probe(`${id}:onPrimaryAction`)} onAbort={probe(`${id}:onAbort`)} />
          </View>
        </View>
      )) : null}
    </View>
  );
}

export const ComposerActionButtonsFixture = () => <ActionsFixture mode="online" />;
export const ComposerActionButtonsOfflineFixture = () => <ActionsFixture mode="offline" />;
export const ComposerActionButtonsSteerFixture = () => <ActionsFixture mode="steer" />;
export const ComposerActionButtonsVSCodeFixture = () => <ActionsFixture mode="vscode" />;
