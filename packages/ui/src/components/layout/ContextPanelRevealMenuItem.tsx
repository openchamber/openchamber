import { Icon } from '@/components/icon/Icon';
import { ContextMenuItem } from '@/components/ui/context-menu';
import { useI18n, type I18nKey } from '@/lib/i18n';

export const ContextPanelRevealMenuItem = ({ filePath, labelKey, onReveal }: {
  filePath: string;
  labelKey: I18nKey;
  onReveal: (path: string) => void;
}) => {
  const { t } = useI18n();
  return (
    <ContextMenuItem onClick={() => onReveal(filePath)}>
      <Icon name="folder-received" className="me-2 size-4" /> {t(labelKey)}
    </ContextMenuItem>
  );
};
