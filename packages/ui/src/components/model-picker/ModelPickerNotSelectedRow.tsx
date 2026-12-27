import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';

export function ModelPickerNotSelectedRow({ label, selected, onSelect }: { label?: string; selected: boolean; onSelect?: () => void }) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      className="oc-control-focus flex min-h-7 w-full items-center gap-2 rounded-md px-2 py-1 typography-meta text-muted-foreground outline-none hover:bg-interactive-hover"
      onClick={onSelect}
    >
      <Icon name="close" className="h-3.5 w-3.5" />
      <span>{label ?? t('settings.agents.modelSelector.notSelected')}</span>
      {selected ? <Icon name="check" className="h-4 w-4 text-inherit ms-auto" /> : null}
    </button>
  );
}
