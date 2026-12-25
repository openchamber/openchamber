import { Text, View } from "nsh";

import type { TimeFormatPreference } from "@/stores/useUIStore";

import { t, translate } from "../lib/i18n";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { SettingsSection } from "./settings-section";
import { BADGE_TONE_CLASSES, formatAbsoluteTime, SESSION_BADGES } from "./tunnel-settings-model";
import type { LoadedTunnel } from "./tunnel-settings-state";

export function TunnelSessions(own: { tunnel: LoadedTunnel; timeFormatPreference: () => TimeFormatPreference }) {
  const { tunnel, timeFormatPreference } = own;
  const { renderedSessionRecords, part } = tunnel;

  return (
    <SettingsSection title={t('settings.openchamber.tunnel.section.redeemedAccessLinks')} contentClass="gap-1">
      {renderedSessionRecords.map((record) => {
        const badge = SESSION_BADGES[record.mode];
        const modeBadgeClass = BADGE_TONE_CLASSES[badge.tone].badge;
        const statusDotClass = record.isActive ? BADGE_TONE_CLASSES[badge.tone].dot : 'text-muted-foreground/50';
        const modeLabel = translate(badge.labelKey);

        return (
          <View
            testID={part(`session-${record.sessionId}`)}
            class="flex-row flex-wrap items-center gap-x-2 gap-y-1 bg-surface-elevated rounded-md px-3 py-2"
          >
            <Icon name="checkbox-blank-circle-fill" class={cx('size-2.5 shrink-0', statusDotClass)} />
            <Text class={cx('rounded-full px-2 py-0.5 text-[0.625rem] font-medium', modeBadgeClass)}>
              {modeLabel}
            </Text>
            <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
              {t('settings.openchamber.tunnel.session.redeemedAt', { time: formatAbsoluteTime(record.createdAt, timeFormatPreference()) })}
            </Text>
            <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">
              {record.isActive
                ? t('settings.openchamber.tunnel.session.expiresIn', { remaining: record.remainingTextForSession })
                : (record.inactiveLabel === t('settings.openchamber.tunnel.state.inactive')
                  ? t('settings.openchamber.tunnel.state.inactive')
                  : t('settings.openchamber.tunnel.session.inactiveWithReason', { reason: record.inactiveLabel }))}
            </Text>
          </View>
        );
      })}
    </SettingsSection>
  );
}
