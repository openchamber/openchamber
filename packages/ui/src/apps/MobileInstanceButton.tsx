import { MachineIcon } from '@/components/icon/MachineIcon';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';

export function MobileInstanceButton({ label, onClick }: { label: string; onClick: () => void }) {
  const { t } = useI18n();
  return (
    <Button
      type="button"
      variant="chip"
      size="lg"
      className="min-w-0 shrink justify-start text-foreground"
      onClick={onClick}
      aria-label={t('mobile.menu.instances')}
      style={{ touchAction: 'manipulation' }}
    >
      <MachineIcon nodeId={null} className="size-[18px] text-muted-foreground transition-colors group-hover:text-foreground group-active:text-foreground" />
      <span className="block min-w-0 truncate">{label}</span>
    </Button>
  );
}
