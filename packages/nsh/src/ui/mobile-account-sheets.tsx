import { MobileAccountKeysSheet } from "./mobile-account-keys-sheet";
import { MobileNotificationsAsk } from "./mobile-notifications-ask";

export type MobileAccountSheetsProps = {
  keysSheet?: Parameters<typeof MobileAccountKeysSheet>[0];
  notificationsAsk?: Parameters<typeof MobileNotificationsAsk>[0];
};

export function MobileAccountSheets(props: MobileAccountSheetsProps = {}) {
  return (
    <>
      <MobileAccountKeysSheet {...(props.keysSheet ?? {})} />
      <MobileNotificationsAsk {...(props.notificationsAsk ?? {})} />
    </>
  );
}
