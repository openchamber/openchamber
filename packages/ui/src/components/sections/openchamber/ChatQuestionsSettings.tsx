import React from 'react';

import { SettingsCheckboxRow, SettingsSection, SETTINGS_OPTION_STACK_CLASS } from '@/components/sections/shared/SettingsSection';
import { useI18n } from '@/lib/i18n';
import { updateDesktopSettings } from '@/lib/persistence';
import { useUIStore } from '@/stores/useUIStore';

export const ChatQuestionsSettings: React.FC = () => {
  const { t } = useI18n();
  const autoExpandAnsweredQuestions = useUIStore((state) => state.autoExpandAnsweredQuestions);
  const setAutoExpandAnsweredQuestions = useUIStore((state) => state.setAutoExpandAnsweredQuestions);
  const listQuestionsInPromptSelector = useUIStore((state) => state.listQuestionsInPromptSelector);
  const setListQuestionsInPromptSelector = useUIStore((state) => state.setListQuestionsInPromptSelector);

  return (
    <SettingsSection
      title={t('settings.layout.chat.section.questions')}
      settingsItem="chat.questions"
      contentClassName={SETTINGS_OPTION_STACK_CLASS}
    >
      <SettingsCheckboxRow
        checked={autoExpandAnsweredQuestions}
        onChange={(enabled) => {
          setAutoExpandAnsweredQuestions(enabled);
          void updateDesktopSettings({ autoExpandAnsweredQuestions: enabled });
        }}
        label={t('settings.openchamber.visual.field.autoExpandAnsweredQuestions')}
        ariaLabel={t('settings.openchamber.visual.field.autoExpandAnsweredQuestionsAria')}
        info={t('settings.openchamber.visual.field.autoExpandAnsweredQuestionsInfo')}
        settingsItem="chat.auto-expand-questions"
      />
      <SettingsCheckboxRow
        checked={listQuestionsInPromptSelector}
        onChange={(enabled) => {
          setListQuestionsInPromptSelector(enabled);
          void updateDesktopSettings({ listQuestionsInPromptSelector: enabled });
        }}
        label={t('settings.openchamber.visual.field.questionsInPromptSelector')}
        ariaLabel={t('settings.openchamber.visual.field.questionsInPromptSelectorAria')}
        info={t('settings.openchamber.visual.field.questionsInPromptSelectorInfo')}
        settingsItem="chat.questions-in-prompt-selector"
      />
    </SettingsSection>
  );
};
