import { cleanup, effect, signal, untracked } from "nsh";

import { useAccountStorage, useAccountStorageDraft } from "@/hooks/useAccountStorage";
import { failureText, useEnrolmentFlows } from "@/hooks/useEnrolmentFlows";
import { usePendingAccountLink } from "@/hooks/usePendingAccountLink";
import { accountDevicesUrl } from "@/lib/account/accountDevicesUrl";
import type { AccountSummary } from "@/lib/account/status";
import { StorageRequestError } from "@/lib/account/storage";
import { accountActions, useOpenChamberAccountStore } from "@/stores/useOpenChamberAccountStore";

import { downloadBrowserFile } from "../../host/download";
import { translate } from "../../lib/i18n";
import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { AccountPage } from "../../ui/account-page";
import { ExtensionRemovalsHost } from "./extension-removals-host";
import { SignInsHereTooHost } from "./sign-ins-here-too-host";

type Avatar = { key: string; url: string | null; release: string | null };

const avatarKey = (account: AccountSummary) => `${account.id}:${account.hasAvatar}:${account.checkedAt}`;

function accountAvatars(accounts: () => readonly AccountSummary[]) {
  const avatars = signal<ReadonlyMap<string, Avatar>>(new Map());
  const revoke = (avatar: Avatar | undefined) => { if (avatar?.release) URL.revokeObjectURL(avatar.release); };
  effect(() => {
    const list = accounts();
    untracked(() => {
      const current = avatars();
      const next = new Map<string, Avatar>();
      for (const account of list) {
        const key = avatarKey(account);
        const known = current.get(account.id);
        if (known?.key === key) {
          next.set(account.id, known);
          continue;
        }
        revoke(known);
        next.set(account.id, { key, url: null, release: null });
        if (!account.hasAvatar) continue;
        void accountActions.avatar(account.id).then((avatar) => {
          const release = avatar?.revoke ? avatar.url : null;
          const latest = avatars().get(account.id);
          if (!avatar || latest?.key !== key) {
            if (release) URL.revokeObjectURL(release);
            return;
          }
          avatars.set(new Map(avatars()).set(account.id, { key, url: avatar.url, release }));
        });
      }
      for (const [id, avatar] of current) if (!next.has(id)) revoke(avatar);
      avatars.set(next);
    });
  });
  cleanup(() => { for (const avatar of avatars().values()) revoke(avatar); });
  return (account: AccountSummary) => avatars().get(account.id)?.url ?? null;
}

const accountPageActions = {
  refresh: () => accountActions.refresh(),
  startSignIn: () => accountActions.startSignIn(),
  cancelSignIn: () => accountActions.cancelSignIn(),
  signOut: (accountId: string) => accountActions.signOut(accountId),
};

export function AccountPageHost(props: { testID?: string }) {
  const status = select(useOpenChamberAccountStore, (state) => state.status);
  const loadFailed = select(useOpenChamberAccountStore, (state) => state.loadFailed);
  const accounts = () => {
    const current = status();
    return current?.available ? current.accounts : [];
  };
  const avatarSource = accountAvatars(accounts);
  const section = useHook(() => {
    const storage = useAccountStorage(accounts().length > 0);
    const keys = storage.keys?.find((entry) => entry.syncs) ?? null;
    const storageDraft = useAccountStorageDraft(storage.backend, keys);
    const enrolmentFlows = useEnrolmentFlows(storage, keys);
    const pendingLink = usePendingAccountLink(keys);
    return { storage, storageDraft, enrolmentFlows, pendingLink };
  });
  return (
    <AccountPage
      testID={props.testID}
      status={status()}
      loadFailed={loadFailed()}
      actions={accountPageActions}
      avatarSource={avatarSource}
      devicesUrl={accountDevicesUrl}
      storage={section().storage}
      storageDraft={section().storageDraft}
      enrolmentFlows={section().enrolmentFlows}
      pendingLink={section().pendingLink}
      failureMessage={(error) => failureText(translate, error)}
      saveArchive={({ blob, filename }) => downloadBrowserFile(filename, blob)}
      storageRequestErrorCode={(error) => error instanceof StorageRequestError ? error.code : undefined}
      signInsHereToo={() => <SignInsHereTooHost testID="sign-ins-here-too" />}
      extensionRemovals={(sync) => <ExtensionRemovalsHost testID="extension-removals" enabled={sync.enabled} />}
      onStorageSignOut={async (accountId) => { await accountActions.signOut(accountId); }}
    />
  );
}
