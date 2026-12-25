import { Icon } from '@/components/icon/Icon';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';

export function DesktopHostConnectButton({ pending, onConnect }: { pending: boolean; onConnect: () => void }) {
  const { t } = useI18n();
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="h-8 px-2.5"
      disabled={pending}
      aria-busy={pending}
      onClick={(event) => {
        event.stopPropagation();
        onConnect();
      }}
    >
      <ButtonFeedback state={pending ? 'pending' : null}>
        <Icon name="plug-2" className="h-3.5 w-3.5" />
        {t('desktopHostSwitcher.actions.connect')}
      </ButtonFeedback>
    </Button>
  );
}
