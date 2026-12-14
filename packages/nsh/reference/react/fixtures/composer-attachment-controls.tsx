import { ComposerAttachmentControls } from "@/components/chat/composer/ui/ComposerAttachmentControls";
import { I18nProvider, useI18n } from "@/lib/i18n";

import {
  COMPOSER_FOOTER_ICON_BUTTON_CLASS,
  COMPOSER_GUEST,
  COMPOSER_ICON_SIZE_CLASS,
  COMPOSER_TRACKER,
  composerAttachmentControlsStates,
} from "../../../src/ui/composer-attachment-controls.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const noop = () => {};
const trackers = [{ ...COMPOSER_TRACKER, open: noop }];
const guests = [COMPOSER_GUEST];

function makeTag(t: (key: string) => string) {
  return (root: HTMLElement) => {
    for (const { id } of composerAttachmentControlsStates) {
      const unit = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
      if (!unit) continue;
      unit.setAttribute("data-testid", id);
      unit.querySelector(`button[aria-label="${t("chat.chatInput.actions.addAttachment")}"]`)?.setAttribute("data-testid", `${id}-add`);
      unit.querySelector(`button[aria-label="${t("chat.chatInput.actions.attachFiles")}"]`)?.setAttribute("data-testid", `${id}-attach-files`);
      unit.querySelector(`button[aria-label="${t("chat.chatInput.actions.modelAgentSettings")}"]`)?.setAttribute("data-testid", `${id}-settings`);
    }
    const menu = document.querySelector('[role="menu"]');
    const items = menu ? [...menu.querySelectorAll('[role="menuitem"]')] : [];
    const owner = composerAttachmentControlsStates[0].id;
    const names = ["item-files", "item-repository", `item-tracker-${COMPOSER_TRACKER.provider}`, `item-guest-${COMPOSER_GUEST.id}`];
    items.forEach((item, index) => {
      if (names[index]) item.setAttribute("data-testid", `${owner}-${names[index]}`);
    });
  };
}

function Frames() {
  const { t } = useI18n();
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      <Tagger apply={makeTag(t)} />
      <PortalsInFixture />
      {composerAttachmentControlsStates.map(({ id, width, direction, isVSCode, filesOnly, mobileSheet, settings }) => (
        <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
          <ComposerAttachmentControls
            isVSCode={isVSCode}
            filesOnly={filesOnly}
            footerIconButtonClass={COMPOSER_FOOTER_ICON_BUTTON_CLASS}
            iconSizeClass={COMPOSER_ICON_SIZE_CLASS}
            handlePickLocalFiles={noop}
            openGitHubPicker={noop}
            repositoryProvider={null}
            trackerPickers={trackers}
            attachGuests={guests}
            onOpenGuestAttach={noop}
            onOpenSettings={settings ? noop : undefined}
            onOpenMobileSheet={mobileSheet ? noop : undefined}
          />
        </div>
      ))}
    </div>
  );
}

export function ComposerAttachmentControlsFixture() {
  return (
    <I18nProvider>
      <Frames />
    </I18nProvider>
  );
}
