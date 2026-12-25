import { Button, ButtonFeedback } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';

export function DeclinePageButton({ onDecline, disabled, sending }: { onDecline: () => void; disabled: boolean; sending: boolean }) {
    const { t } = useI18n();
    return (
        <Button type="button" variant="secondary" className="w-fit" disabled={disabled || sending} aria-busy={sending} onClick={onDecline}>
            <ButtonFeedback state={sending ? 'pending' : null}>{t('chat.htmlRender.decline')}</ButtonFeedback>
        </Button>
    );
}
