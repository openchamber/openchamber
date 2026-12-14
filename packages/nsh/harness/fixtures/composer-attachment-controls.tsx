import { host, platform, View } from "nsh";

import { ComposerAttachmentControls } from "../../src/ui/composer-attachment-controls";
import {
  COMPOSER_FOOTER_ICON_BUTTON_CLASS,
  COMPOSER_GUEST,
  COMPOSER_ICON_SIZE_CLASS,
  COMPOSER_TRACKER,
  composerAttachmentControlsStates,
} from "../../src/ui/composer-attachment-controls.states";
import { probe } from "../probe";

export function ComposerAttachmentControlsFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {composerAttachmentControlsStates.map(({ id, width, direction, isVSCode, filesOnly, mobileSheet, settings }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <ComposerAttachmentControls
            testID={id}
            isVSCode={isVSCode}
            filesOnly={filesOnly}
            footerIconButtonClass={COMPOSER_FOOTER_ICON_BUTTON_CLASS}
            iconSizeClass={COMPOSER_ICON_SIZE_CLASS}
            handlePickLocalFiles={probe(`${id}:pickFiles`)}
            openGitHubPicker={probe(`${id}:repositoryPicker`)}
            repositoryProvider={null}
            trackerPickers={[{ ...COMPOSER_TRACKER, open: probe(`${id}:tracker`) }]}
            attachGuests={[COMPOSER_GUEST]}
            onOpenGuestAttach={(guestId) => probe(`${id}:guest:${guestId}`)()}
            onOpenSettings={settings ? probe(`${id}:settings`) : undefined}
            onOpenMobileSheet={mobileSheet ? probe(`${id}:mobileSheet`) : undefined}
            onMenuOpenChange={(open) => probe(`${id}:menuOpen:${open}`)()}
          />
        </View>
      ))}
    </View>
  );
}
