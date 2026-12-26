import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { ProseInput } from '@/components/ui/prose-field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  SETTINGS_ICON_BUTTON_CLASS,
  SettingsStackedField,
} from '@/components/sections/shared/SettingsSection';
import { useI18n, type I18nKey } from '@/lib/i18n';
import {
  SELECTION_QUICK_REPLIES_MAX,
  SELECTION_QUICK_REPLY_ICONS,
  SELECTION_QUICK_REPLY_PROMPT_MAX,
  selectionQuickReplyIconSchema,
  type SelectionQuickReply,
  type SelectionQuickReplyIcon,
} from '@/lib/selectionQuickReplies';
import { useUIStore } from '@/stores/useUIStore';

const ICON_LABEL_KEYS = {
  'thumb-up': 'settings.openchamber.visual.field.selectionQuickReplyIcon.thumbUp',
  'question-mark': 'settings.openchamber.visual.field.selectionQuickReplyIcon.question',
  check: 'settings.openchamber.visual.field.selectionQuickReplyIcon.check',
  lightbulb: 'settings.openchamber.visual.field.selectionQuickReplyIcon.lightbulb',
  'book-open': 'settings.openchamber.visual.field.selectionQuickReplyIcon.book',
  bug: 'settings.openchamber.visual.field.selectionQuickReplyIcon.bug',
  fire: 'settings.openchamber.visual.field.selectionQuickReplyIcon.fire',
  search: 'settings.openchamber.visual.field.selectionQuickReplyIcon.search',
  sparkling: 'settings.openchamber.visual.field.selectionQuickReplyIcon.sparkles',
} satisfies Record<SelectionQuickReplyIcon, I18nKey>;

const IconLabel: React.FC<{ icon: SelectionQuickReplyIcon }> = ({ icon }) => {
  const { t } = useI18n();
  return (
    <span className="flex min-w-0 items-center gap-2">
      <Icon name={icon} className="h-3.5 w-3.5 flex-shrink-0" />
      <span className="truncate">{t(ICON_LABEL_KEYS[icon])}</span>
    </span>
  );
};

export const SelectionQuickRepliesField: React.FC = () => {
  const { t } = useI18n();
  const replies = useUIStore((state) => state.selectionQuickReplies);
  const setReplies = useUIStore((state) => state.setSelectionQuickReplies);
  const label = t('settings.openchamber.visual.field.selectionQuickReplies');

  const inputRefs = React.useRef<Array<HTMLInputElement | null>>([]);

  const replace = (index: number, next: SelectionQuickReply) => {
    setReplies(replies.map((reply, current) => (current === index ? next : reply)));
  };

  const addReply = () => {
    const blank = replies.findIndex((reply) => !reply.prompt.trim());
    if (blank >= 0) {
      inputRefs.current[blank]?.focus();
      return;
    }
    if (replies.length < SELECTION_QUICK_REPLIES_MAX) {
      setReplies([...replies, { icon: 'question-mark', prompt: '' }]);
    }
  };

  return (
    <SettingsStackedField
      label={label}
      info={t('settings.openchamber.visual.field.selectionQuickRepliesInfo')}
      settingsItem="chat.selection-quick-replies"
      controlClassName="flex-col items-stretch w-full max-w-[34rem]"
    >
      {replies.length > 0 ? (
        <ul className="w-full space-y-2">
          {replies.map((reply, index) => {
            const position = index + 1;
            return (
              <li key={index} className="flex flex-wrap items-center gap-2">
                <Select
                  value={reply.icon}
                  onValueChange={(value) => {
                    const icon = selectionQuickReplyIconSchema.safeParse(value);
                    if (icon.success) replace(index, { ...reply, icon: icon.data });
                  }}
                >
                  <SelectTrigger
                    className="h-8 w-[10.5rem] flex-shrink-0"
                    aria-label={t('settings.openchamber.visual.field.selectionQuickReplyIconAria', { index: position })}
                  >
                    <SelectValue><IconLabel icon={reply.icon} /></SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {SELECTION_QUICK_REPLY_ICONS.map((icon) => (
                      <SelectItem key={icon} value={icon}><IconLabel icon={icon} /></SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <ProseInput
                  ref={(element) => { inputRefs.current[index] = element; }}
                  value={reply.prompt}
                  maxLength={SELECTION_QUICK_REPLY_PROMPT_MAX}
                  placeholder={t('settings.openchamber.visual.field.selectionQuickReplyPromptPlaceholder')}
                  aria-label={t('settings.openchamber.visual.field.selectionQuickReplyPromptAria', { index: position })}
                  onChange={(event) => replace(index, { ...reply, prompt: event.target.value })}
                  className="h-8 min-w-[12rem] flex-1"
                  dir="auto"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => setReplies(replies.filter((_, current) => current !== index))}
                  className={SETTINGS_ICON_BUTTON_CLASS}
                  aria-label={t('settings.openchamber.visual.field.selectionQuickReplyRemoveAria', { index: position })}
                  title={t('settings.openchamber.visual.field.selectionQuickReplyRemove')}
                >
                  <Icon name="delete-bin" className="h-3.5 w-3.5" />
                </Button>
              </li>
            );
          })}
        </ul>
      ) : null}
      <Button
        type="button"
        variant="outline"
        size="xs"
        disabled={replies.length >= SELECTION_QUICK_REPLIES_MAX}
        onClick={addReply}
        className="w-fit !font-normal"
      >
        <Icon name="add" className="h-3.5 w-3.5" />
        {t('settings.openchamber.visual.field.selectionQuickReplyAdd')}
      </Button>
    </SettingsStackedField>
  );
};
