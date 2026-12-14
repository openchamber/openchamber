import { host, platform, signal, View } from "nsh";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { MobileDeleteWorktreeDialog } from "../../src/ui/mobile-delete-worktree-dialog";
import type { WorktreeRemovalRequest } from "../../src/ui/mobile-delete-worktree-dialog";
import { getMobileDeleteWorktreeDialogState } from "../../src/ui/mobile-delete-worktree-dialog.states";
import { probe } from "../probe";

export function MobileDeleteWorktreeDialogFixture() {
  const { id, width, direction, locale: language, props } = getMobileDeleteWorktreeDialogState(String(host.params.state ?? host.params.unit));
  const open = signal(props.open);
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(language);

  const close = () => {
    probe(`${id}:onClose`)();
    open.set(false);
  };
  const remove = (request: WorktreeRemovalRequest): Promise<boolean> => {
    probe(`${id}:remove`)();
    probe(`${id}:remove:${JSON.stringify(request)}`)();
    return Promise.resolve(host.params.removalResult !== "failed");
  };
  return (
    <View testID="fixture" class="h-full bg-background antialiased" style={{ width }}>
      <View testID={`${id}-frame`} class="h-full w-full items-start" style={{ direction }}>
        {props.worktree && !open() ? (
          <Button testID={`${id}-open`} label={t("mobile.projectEdit.deleteWorktreeTitle")} onPress={() => {
            probe(`${id}:open`)();
            open.set(true);
          }} />
        ) : null}
        {locale() === language ? (
          <MobileDeleteWorktreeDialog
            {...props}
            testID={id}
            open={open()}
            onClose={close}
            onDeleted={probe(`${id}:onDeleted`)}
            removeWorktreeInBackground={remove}
          />
        ) : null}
      </View>
    </View>
  );
}
