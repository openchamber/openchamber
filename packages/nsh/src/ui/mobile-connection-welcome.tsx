import { MobileAccountSheets } from "./mobile-account-sheets";
import { MobileConnectionsView } from "./mobile-connections-view";
import type { MobileConnectionNotice, MobileConnectionsViewProps } from "./mobile-connections-view";

export type { MobileConnectionNotice };

export type MobileConnectionWelcomeProps = {
  onConnected: () => void;
  notice?: MobileConnectionNotice | null;
  connection?: MobileConnectionsViewProps["connection"];
};

export function MobileConnectionWelcome(props: MobileConnectionWelcomeProps) {
  return (
    <>
      <MobileConnectionsView mode="welcome" onConnected={props.onConnected} notice={props.notice ?? null} connection={props.connection} />
      <MobileAccountSheets />
    </>
  );
}
