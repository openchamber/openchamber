import { MachineIcon } from '@/components/icon/MachineIcon';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';

export function MobileInstanceButton({ label, onClick }: { label: string; onClick: () => void }) {
  const { t } = useI18n();
  return (
    <Button
      type="button"
      variant="info"
      size="lg"
      className="min-w-0 shrink justify-start"
      onClick={onClick}
      aria-label={t('mobile.menu.instances')}
      style={{ touchAction: 'manipulation' }}
    >
      <MachineIcon nodeId={null} className="size-[18px]" />
      <span className="block min-w-0 truncate">{label}</span>
    </Button>
  );
}
