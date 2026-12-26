import { Icon } from '@/components/icon/Icon';
import type { ModelPickerEntry } from '@/components/model-picker/ModelPickerList';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toast';
import { copyTextToClipboard } from '@/lib/clipboard';
import { useI18n } from '@/lib/i18n';
import { formatModelSelection } from '@/lib/modelIdentifier';
import { cn } from '@/lib/utils';
import { useCopyConfirmation } from './useCopyConfirmation';

interface CopyModelIdButtonProps {
    entry: ModelPickerEntry;
    variant?: string;
    isSelected: boolean;
}

export function CopyModelIdButton({ entry, variant, isSelected }: CopyModelIdButtonProps) {
    const { t } = useI18n();
    const { copied, confirm } = useCopyConfirmation();
    const reference = formatModelSelection({ ...entry, variant });
    if (!reference) return null;

    const copyLabel = `${t('chat.modelControls.copyId')}: ${reference}`;
    const done = copied === reference;
    return (
        <span className={cn('relative flex', isSelected && 'hidden group-hover/row:flex')}>
            <Button
                variant="ghost"
                size="xs"
                data-replaces-check={isSelected || undefined}
                className="-m-1 w-6 px-0 has-[>svg]:px-0"
                aria-label={copyLabel}
                title={copyLabel}
                onPointerDown={(event) => event.stopPropagation()}
                onMouseDown={(event) => event.preventDefault()}
                onClick={async (event) => {
                    event.stopPropagation();
                    const focused = document.activeElement;
                    const result = await copyTextToClipboard(reference);
                    if (document.activeElement === document.body && focused instanceof HTMLInputElement) {
                        focused.focus({ preventScroll: true });
                    }
                    if (result.ok) confirm(reference);
                    else toast.error(t('chat.messageSelection.toast.copyFailed'));
                }}
            >
                <Icon name={done ? 'check' : 'file-copy'} className="size-3.5" />
            </Button>
            <span role="status" className="sr-only">{done ? t('chat.modelControls.idCopied') : null}</span>
        </span>
    );
}
