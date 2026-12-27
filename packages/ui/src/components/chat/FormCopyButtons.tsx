import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { toast } from '@/components/ui';
import { Button } from '@/components/ui/button';
import { HoverTooltip } from '@/components/ui/row-tooltip';
import { copyTextToClipboard } from '@/lib/clipboard';
import { useI18n } from '@/lib/i18n';
import type { FormRequest } from '@/lib/opencode/model';
import { serializeFormAsJson, serializeFormAsMarkdown } from './formSerializers';
import { useCopyConfirmation } from './useCopyConfirmation';

const FORMATS = [
    { id: 'markdown', icon: 'file-text', label: 'chat.questionCard.copyMarkdown', done: 'chat.questionCard.copiedMarkdown', serialize: serializeFormAsMarkdown },
    { id: 'json', icon: 'code', label: 'chat.questionCard.copyJson', done: 'chat.questionCard.copiedJson', serialize: serializeFormAsJson },
] as const;

export const FormCopyButtons: React.FC<{ form: FormRequest }> = ({ form }) => {
    const { t } = useI18n();
    const { copied, confirm } = useCopyConfirmation();
    const done = FORMATS.find((format) => format.id === copied);

    const copy = async (format: (typeof FORMATS)[number]) => {
        const result = await copyTextToClipboard(format.serialize(form));
        if (!result.ok) {
            toast.error(t('chat.questionCard.copyFailed'));
            return;
        }
        confirm(format.id);
    };

    return (
        <span className="flex shrink-0 items-center gap-0.5">
            {FORMATS.map((format) => (
                <HoverTooltip key={format.id} label={t(done === format ? format.done : format.label)}>
                    <Button variant="ghost" size="xs" className="w-6 px-0 has-[>svg]:px-0" onClick={() => void copy(format)} aria-label={t(format.label)}>
                        <Icon name={done === format ? 'check' : format.icon} className="size-3.5" />
                    </Button>
                </HoverTooltip>
            ))}
            <span role="status" className="sr-only">{done ? t(done.done) : null}</span>
        </span>
    );
};
