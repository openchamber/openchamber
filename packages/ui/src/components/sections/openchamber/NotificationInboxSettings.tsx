import React from 'react';
import { useI18n } from '@/lib/i18n';
import { useUIStore } from '@/stores/useUIStore';
import { maybePlayNotificationSound } from '@/lib/notificationSound';
import {
  SETTINGS_OPTION_STACK_CLASS,
  SettingsCheckboxRow,
  SettingsSection,
} from '@/components/sections/shared/SettingsSection';

export const NotificationInboxSettings: React.FC = () => {
  const { t } = useI18n();
  const notificationSoundEnabled = useUIStore(state => state.notificationSoundEnabled);
  const setNotificationSoundEnabled = useUIStore(state => state.setNotificationSoundEnabled);
  const notificationInboxEnabled = useUIStore(state => state.notificationInboxEnabled);
  const setNotificationInboxEnabled = useUIStore(state => state.setNotificationInboxEnabled);
  const notificationInboxFilter = useUIStore(state => state.notificationInboxFilter);
  const setNotificationInboxFilter = useUIStore(state => state.setNotificationInboxFilter);

  return (
    <SettingsSection
      settingsItem="notifications.inbox"
      title={t('settings.notifications.page.inbox.title')}
      info={t('settings.notifications.page.inbox.info')}
    >
      <div className={SETTINGS_OPTION_STACK_CLASS}>
        <SettingsCheckboxRow
          checked={notificationInboxEnabled}
          onChange={setNotificationInboxEnabled}
          label={t('settings.notifications.page.inbox.enableLabel')}
          ariaLabel={t('settings.notifications.page.inbox.enableAria')}
          settingsItem="notifications.inbox.enable"
        />

        {notificationInboxEnabled && (
          <>
            <SettingsCheckboxRow
              checked={notificationSoundEnabled}
              onChange={(checked) => {
                setNotificationSoundEnabled(checked);
                if (checked) maybePlayNotificationSound('test');
              }}
              label={t('settings.notifications.page.inbox.soundLabel')}
              info={t('settings.notifications.page.inbox.soundInfo')}
              ariaLabel={t('settings.notifications.page.inbox.soundAria')}
              settingsItem="notifications.sound"
            />
            <SettingsCheckboxRow
              checked={notificationInboxFilter.sessionFinished}
              onChange={(checked) => setNotificationInboxFilter({ sessionFinished: checked })}
              label={t('settings.notifications.page.inbox.sessionFinishedLabel')}
              ariaLabel={t('settings.notifications.page.inbox.sessionFinishedAria')}
            />
            <SettingsCheckboxRow
              checked={notificationInboxFilter.sessionError}
              onChange={(checked) => setNotificationInboxFilter({ sessionError: checked })}
              label={t('settings.notifications.page.inbox.sessionErrorLabel')}
              ariaLabel={t('settings.notifications.page.inbox.sessionErrorAria')}
            />
            <SettingsCheckboxRow
              checked={notificationInboxFilter.sessionSubtask}
              onChange={(checked) => setNotificationInboxFilter({ sessionSubtask: checked })}
              label={t('settings.notifications.page.inbox.sessionSubtaskLabel')}
              ariaLabel={t('settings.notifications.page.inbox.sessionSubtaskAria')}
            />
            <SettingsCheckboxRow
              checked={notificationInboxFilter.permissionQuestion}
              onChange={(checked) => setNotificationInboxFilter({ permissionQuestion: checked })}
              label={t('settings.notifications.page.inbox.permissionQuestionLabel')}
              ariaLabel={t('settings.notifications.page.inbox.permissionQuestionAria')}
            />
            <SettingsCheckboxRow
              checked={notificationInboxFilter.appErrorWarning}
              onChange={(checked) => setNotificationInboxFilter({ appErrorWarning: checked })}
              label={t('settings.notifications.page.inbox.appErrorWarningLabel')}
              ariaLabel={t('settings.notifications.page.inbox.appErrorWarningAria')}
            />
            <SettingsCheckboxRow
              checked={notificationInboxFilter.info}
              onChange={(checked) => setNotificationInboxFilter({ info: checked })}
              label={t('settings.notifications.page.inbox.infoLabel')}
              ariaLabel={t('settings.notifications.page.inbox.infoAria')}
            />
            <SettingsCheckboxRow
              checked={notificationInboxFilter.success}
              onChange={(checked) => setNotificationInboxFilter({ success: checked })}
              label={t('settings.notifications.page.inbox.successLabel')}
              ariaLabel={t('settings.notifications.page.inbox.successAria')}
            />
          </>
        )}
      </div>
    </SettingsSection>
  );
};
