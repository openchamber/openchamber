import { DEFAULT_PIN_LIST, SIDEBAR_PIN_LISTS_MAX } from "@/lib/sidebarSections";
import type { SidebarPinList } from "@/lib/sidebarSections";

import { t } from "../lib/i18n";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { MobileSheetRow } from "./mobile-sheet-list/mobile-sheet-list";

export type MobilePinToSheetProps = {
  pinToRequest?: {
    current: string | null;
    pin: (list: string | null) => void;
    unpin: () => void;
  } | null;
  pinLists?: readonly SidebarPinList[];
  canAddSidebarSection?: boolean;
  closePinToRequest?: () => void;
  requestNewPinList?: (pin: (listId: string) => void) => void;
  testID?: string;
};

export function MobilePinToSheet(props: MobilePinToSheetProps = {}) {
  const close = () => props.closePinToRequest?.();
  const choose = (action: () => void) => {
    close();
    action();
  };
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  const rows = () => {
    const request = props.pinToRequest;
    if (!request) return null;
    const pinLists = props.pinLists ?? [];
    const canCreateList = pinLists.length < SIDEBAR_PIN_LISTS_MAX && (props.canAddSidebarSection ?? true);
    const chooseCurrent = (action: () => void) => {
      if (props.pinToRequest === request) choose(action);
    };
    const pinTo = (list: string | null) => chooseCurrent(() => {
      if (request.current !== (list ?? DEFAULT_PIN_LIST)) request.pin(list);
    });

    return (
      <>
        <MobileSheetRow
          testID={id("pinned")}
          rowTestID={id("pinned-row")}
          icon="pushpin"
          selected={request.current === DEFAULT_PIN_LIST}
          label={t("sessions.sidebar.activity.pinnedTitle")}
          onPress={() => pinTo(null)}
        />
        {pinLists.map((list) => (
          <MobileSheetRow
            testID={id(`list-${list.id}`)}
            rowTestID={id(`list-${list.id}-row`)}
            icon="pushpin"
            selected={request.current === list.id}
            label={list.name}
            onPress={() => pinTo(list.id)}
          />
        ))}
        {canCreateList ? (
          <MobileSheetRow
            testID={id("new-list")}
            rowTestID={id("new-list-row")}
            icon="add"
            label={t("sessions.sidebar.pinTo.newList")}
            onPress={() => chooseCurrent(() => props.requestNewPinList?.((listId) => request.pin(listId)))}
          />
        ) : null}
        {request.current ? (
          <MobileSheetRow
            testID={id("unpin")}
            rowTestID={id("unpin-row")}
            icon="unpin"
            label={t("sessions.sidebar.session.menu.unpin")}
            onPress={() => chooseCurrent(request.unpin)}
          />
        ) : null}
      </>
    );
  };

  return (
    <MobileOverlayPanel
      open={props.pinToRequest != null}
      title={t("sessions.sidebar.pinTo.label")}
      closeLabel={t("dialog.common.actions.close")}
      onClose={close}
    >
      {rows()}
    </MobileOverlayPanel>
  );
}
