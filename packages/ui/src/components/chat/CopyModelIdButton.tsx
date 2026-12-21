import { Icon } from '@/components/icon/Icon';
import type { ModelPickerEntry } from '@/components/model-picker/ModelPickerList';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toast';
import { copyTextToClipboard } from '@/lib/clipboard';
import { useI18n } from '@/lib/i18n';
import { formatModelSelection } from '@/lib/modelIdentifier';
import { cn } from '@/lib/utils';

interface CopyModelIdButtonProps {
    entry: ModelPickerEntry;
    variant?: string;
    isSelected: boolean;
}

export function CopyModelIdButton({ entry, variant, isSelected }: CopyModelIdButtonProps) {
    const { t } = useI18n();
    const reference = formatModelSelection({ ...entry, variant });
    if (!reference) return null;

    const copyLabel = `${t('chat.modelControls.copyId')}: ${reference}`;
    return (
        <Button
            variant="ghost"
            size="xs"
            data-replaces-check={isSelected || undefined}
            className={cn(
                '-m-1 w-6 text-interactive-selection-foreground/70 hover:text-interactive-selection-foreground',
                isSelected && 'hidden group-hover/row:inline-flex',
            )}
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
                if (result.ok) toast.success(t('chat.modelControls.idCopied'), { description: reference });
                else toast.error(t('chat.messageSelection.toast.copyFailed'));
            }}
        >
            <Icon name="file-copy" className="size-3.5" />
        </Button>
    );
}
