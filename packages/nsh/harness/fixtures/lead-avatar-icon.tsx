import { View } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { LeadAvatarIcon } from "../../src/ui/lead-avatar-icon";
import { leadAvatarIconStates } from "../../src/ui/lead-avatar-icon.states";

export function LeadAvatarIconFixture() {
  void showLocale("ar");
  return (
    <View testID="fixture" class="self-start items-start gap-1 bg-background p-4 text-foreground" style={{ direction: "ltr" }}>
      {leadAvatarIconStates.map(({ id, width, direction, avatar, pick, className, labelKey }) => (
        <View testID={`${id}-frame`} class="flex-row" style={{ width, direction }}>
          <LeadAvatarIcon
            testID={id}
            sessionId={id}
            avatar={avatar}
            shownLeadAvatar={pick?.current ? pick.avatar : undefined}
            className={className}
            role={labelKey ? "img" : undefined}
            aria-hidden={labelKey ? false : undefined}
            aria-label={labelKey ? t(labelKey) : undefined}
          />
        </View>
      ))}
    </View>
  );
}
