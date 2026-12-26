import type { ReactNode } from 'react';
import { ButtonTooltip } from '@/components/ui/action-toolbar';
import { Banner } from '@/components/ui/banner';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';

export function TerminalConnectionError({ message, background, isRestarting, onHardRestart }: {
    message: string;
    background: string | undefined;
    isRestarting: boolean;
    onHardRestart: (() => void) | undefined;
}): ReactNode {
    const { t } = useI18n();
    return (
        <div dir="auto" role="alert" className="absolute inset-x-0 bottom-0" style={{ backgroundColor: background }}>
            <Banner
                tone="error"
                className="rounded-none py-2"
                action={onHardRestart ? (
                    <ButtonTooltip label={t('terminalView.actions.hardRestartTitle')} side="top">
                        <Button
                            size="sm"
                            variant="secondary"
                            onClick={onHardRestart}
                            disabled={isRestarting}
                            aria-busy={isRestarting}
                            type="button"
                        >
                            <ButtonFeedback state={isRestarting ? 'pending' : null}>{t('terminalView.actions.hardRestart')}</ButtonFeedback>
                        </Button>
                    </ButtonTooltip>
                ) : undefined}
            >
                {message}
            </Banner>
        </div>
    );
}
