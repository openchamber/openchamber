import { effect, host, keymap, platform, signal, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { GitIdentityEditorDialog } from "../../src/ui/git-identity-editor-dialog";
import { gitIdentityEditorDialogStates, profileById } from "../../src/ui/git-identity-editor-dialog.states";
import type { GitIdentityEditorDialogState } from "../../src/ui/git-identity-editor-dialog.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

function EditorFrame(props: { state: GitIdentityEditorDialogState }) {
  const { id, profileId } = props.state;
  const open = signal(false);
  const storedProfile = signal(profileById(profileId));
  const shownProfileId = signal(profileId);
  let finishCreate: (() => void) | undefined;
  const openAnother = () => {
    shownProfileId.set("work");
    finishCreate?.();
  };
  const replaceAccount = () => {
    const current = storedProfile();
    if (!open() || !current?.account) return;
    storedProfile.set({ ...current, account: { ...current.account, accountId: "bob" } });
    probe(`${id}:account-replaced`)();
  };
  effect(() => {
    if (open() && host.params.create === "held") return keymap.bind("mod+shift+e", openAnother, { when: "always", overFocused: true });
  });
  effect(() => {
    if (open()) return keymap.bind("mod+shift+y", replaceAccount, { when: "always", overFocused: true });
  });
  return (
    <>
      <Button testID={`${id}-trigger`} size="sm" variant="outline" label={t("settings.gitIdentities.editor.title.editIdentity")} onPress={() => open.set(true)} />
      <GitIdentityEditorDialog
        testID={id}
        open={open()}
        onOpenChange={(next) => {
          probe(`${id}:open:${String(next)}`)();
          open.set(next);
        }}
        profileId={shownProfileId()}
        getProfileById={(requestedId) => requestedId === profileId ? storedProfile() : profileById(requestedId)}
        createProfile={async (profile) => {
          probe(`${id}:create:${profile.userName}`)();
          if (host.params.create === "held") await new Promise<void>((resolve) => { finishCreate = resolve; });
          return true;
        }}
        updateProfile={async (profileIdToSave, profile) => {
          probe(`${id}:update:${profileIdToSave}:${profile.userName}:${profile.account?.accountId ?? "none"}`)();
          if (profileIdToSave === profileId) storedProfile.set({ ...profile, id: profileId });
          return true;
        }}
        deleteProfile={async (profileIdToDelete) => {
          probe(`${id}:delete:${profileIdToDelete}`)();
          return true;
        }}
        refreshAccounts={probe(`${id}:refresh`)}
      />
    </>
  );
}

export function GitIdentityEditorDialogFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {gitIdentityEditorDialogStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <EditorFrame state={state} />
        </View>
      ))}
      <Toaster />
    </View>
  );
}
